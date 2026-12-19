import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const publicDir = path.resolve(__dirname, '..', 'public');
fs.mkdirSync(publicDir, { recursive: true });

// Minimal pure-Node RGBA PNG encoder using node:zlib
const crcTable = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) {
    c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  crcTable[n] = c >>> 0;
}

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcBuf = Buffer.alloc(4);
  const combined = Buffer.concat([typeBuf, data]);
  crcBuf.writeUInt32BE(crc32(combined), 0);
  return Buffer.concat([lenBuf, combined, crcBuf]);
}

function encodePNG(width, height, rgba) {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    const rowStart = y * (stride + 1);
    raw[rowStart] = 0;
    rgba.copy(raw, rowStart + 1, y * stride, (y + 1) * stride);
  }
  const compressed = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([
    signature,
    chunk('IHDR', ihdr),
    chunk('IDAT', compressed),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

function sdRoundedBox(px, py, cx, cy, hw, hh, r) {
  const dx = Math.abs(px - cx) - hw + r;
  const dy = Math.abs(py - cy) - hh + r;
  const out = Math.hypot(Math.max(dx, 0), Math.max(dy, 0));
  const inn = Math.min(Math.max(dx, dy), 0);
  return out + inn - r;
}

function sdSegment(px, py, ax, ay, bx, by) {
  const pax = px - ax;
  const pay = py - ay;
  const bax = bx - ax;
  const bay = by - ay;
  const h = Math.max(0, Math.min(1, (pax * bax + pay * bay) / (bax * bax + bay * bay)));
  return Math.hypot(pax - bax * h, pay - bay * h);
}

function blend(dst, idx, r, g, b, a) {
  if (a <= 0) return;
  const sa = a / 255;
  const da = dst[idx + 3] / 255;
  const outA = sa + da * (1 - sa);
  if (outA <= 0) return;
  dst[idx] = Math.round((r * sa + dst[idx] * da * (1 - sa)) / outA);
  dst[idx + 1] = Math.round((g * sa + dst[idx + 1] * da * (1 - sa)) / outA);
  dst[idx + 2] = Math.round((b * sa + dst[idx + 2] * da * (1 - sa)) / outA);
  dst[idx + 3] = Math.round(outA * 255);
}

function renderTaskmanIcon(size, maskable = false) {
  const rgba = Buffer.alloc(size * size * 4);
  const scale = maskable ? 0.72 : 1.0; // 14% safe padding per side for maskable
  const offset = (1 - scale) * 0.5;

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const idx = (y * size + x) * 4;
      // Normalized coordinates 0..512
      const u = (x + 0.5) / size;
      const v = (y + 0.5) / size;

      if (maskable) {
        // Full-bleed deep slate background
        rgba[idx] = 15;
        rgba[idx + 1] = 23;
        rgba[idx + 2] = 42;
        rgba[idx + 3] = 255;
      } else {
        // Rounded outer tile
        const dTile = sdRoundedBox(u * 512, v * 512, 256, 256, 256, 256, 112);
        const aa = Math.max(0, Math.min(1, 0.5 - dTile * (size / 512)));
        if (aa > 0) {
          blend(rgba, idx, 15, 23, 42, Math.round(aa * 255));
        }
      }

      // Map to inner 512x512 artwork coordinates
      const px = ((u - offset) / scale) * 512;
      const py = ((v - offset) / scale) * 512;
      const pxFactor = (size * scale) / 512;

      // Tree vertical spine (164,156) -> (164,344) and curve to (252,360)
      const dSpineV = sdSegment(px, py, 164, 156, 164, 344) - 12;
      const dSpineB1 = sdSegment(px, py, 164, 248, 252, 248) - 12;
      const dSpineB2 = sdSegment(px, py, 164, 344, 184, 360) - 12;
      const dSpineB3 = sdSegment(px, py, 184, 360, 252, 360) - 12;
      const dLines = Math.min(dSpineV, dSpineB1, dSpineB2, dSpineB3);
      const aaLines = Math.max(0, Math.min(1, 0.5 - dLines * pxFactor));
      if (aaLines > 0) blend(rgba, idx, 96, 165, 250, Math.round(aaLines * 255));

      // Root node blue rounded square (center 164, 156, size 96x96, r 26)
      const dRoot = sdRoundedBox(px, py, 164, 156, 48, 48, 26);
      const aaRoot = Math.max(0, Math.min(1, 0.5 - dRoot * pxFactor));
      if (aaRoot > 0) blend(rgba, idx, 37, 99, 235, Math.round(aaRoot * 255));

      // White check mark inside root node
      const dChk1 = sdSegment(px, py, 142, 156, 158, 172) - 8;
      const dChk2 = sdSegment(px, py, 158, 172, 190, 138) - 8;
      const dChk = Math.min(dChk1, dChk2);
      const aaChk = Math.max(0, Math.min(1, 0.5 - dChk * pxFactor));
      if (aaChk > 0) blend(rgba, idx, 255, 255, 255, Math.round(aaChk * 255));

      // Branch 1 white card (x: 252..396 => cx 324, y: 220..276 => cy 248, hw 72, hh 28, r 18)
      const dCard1 = sdRoundedBox(px, py, 324, 248, 72, 28, 18);
      const aaCard1 = Math.max(0, Math.min(1, 0.5 - dCard1 * pxFactor));
      if (aaCard1 > 0) blend(rgba, idx, 248, 250, 252, Math.round(aaCard1 * 255));

      // Branch 1 blue dot & slate bar
      const dDot1 = Math.hypot(px - 282, py - 248) - 10;
      const aaDot1 = Math.max(0, Math.min(1, 0.5 - dDot1 * pxFactor));
      if (aaDot1 > 0) blend(rgba, idx, 37, 99, 235, Math.round(aaDot1 * 255));

      const dBar1 = sdRoundedBox(px, py, 339, 248, 33, 7, 7);
      const aaBar1 = Math.max(0, Math.min(1, 0.5 - dBar1 * pxFactor));
      if (aaBar1 > 0) blend(rgba, idx, 203, 213, 225, Math.round(aaBar1 * 255));

      // Branch 2 dark slate card (cx 324, cy 360, hw 72, hh 28, r 18)
      const dCard2 = sdRoundedBox(px, py, 324, 360, 72, 28, 18);
      const aaCard2 = Math.max(0, Math.min(1, 0.5 - dCard2 * pxFactor));
      if (aaCard2 > 0) blend(rgba, idx, 30, 41, 59, Math.round(aaCard2 * 255));

      // Branch 2 emerald dot & muted bar
      const dDot2 = Math.hypot(px - 282, py - 360) - 10;
      const aaDot2 = Math.max(0, Math.min(1, 0.5 - dDot2 * pxFactor));
      if (aaDot2 > 0) blend(rgba, idx, 16, 185, 129, Math.round(aaDot2 * 255));

      const dBar2 = sdRoundedBox(px, py, 333, 360, 27, 7, 7);
      const aaBar2 = Math.max(0, Math.min(1, 0.5 - dBar2 * pxFactor));
      if (aaBar2 > 0) blend(rgba, idx, 100, 116, 139, Math.round(aaBar2 * 255));
    }
  }

  return encodePNG(size, size, rgba);
}

const targets = [
  { file: 'pwa-192x192.png', size: 192, maskable: false },
  { file: 'pwa-512x512.png', size: 512, maskable: false },
  { file: 'pwa-maskable-512x512.png', size: 512, maskable: true },
  { file: 'apple-touch-icon.png', size: 180, maskable: true },
];

for (const t of targets) {
  const buf = renderTaskmanIcon(t.size, t.maskable);
  fs.writeFileSync(path.join(publicDir, t.file), buf);
  console.log(`Generated public/${t.file} (${buf.length} bytes)`);
}
