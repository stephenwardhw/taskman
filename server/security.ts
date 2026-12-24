import crypto from 'node:crypto';
import type { Request } from 'express';
import type { VpnStatus } from '../src/types/taskman.ts';

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, keyHex] = parts;
  if (!salt || !keyHex) return false;
  try {
    const expected = Buffer.from(keyHex, 'hex');
    const actual = crypto.scryptSync(password, salt, 64);
    if (expected.length !== actual.length) return false;
    return crypto.timingSafeEqual(expected, actual);
  } catch {
    return false;
  }
}

export function generateToken(bytes = 32): string {
  return crypto.randomBytes(bytes).toString('hex');
}

export function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

function normalizeIp(rawIp: string | undefined | null): string {
  if (!rawIp) return '';
  let ip = rawIp.trim();
  // Strip IPv6 brackets if present
  if (ip.startsWith('[') && ip.includes(']')) {
    ip = ip.slice(1, ip.indexOf(']'));
  }
  // Strip port on IPv4:port
  if (/^\d{1,3}(\.\d{1,3}){3}:\d+$/.test(ip)) {
    ip = ip.split(':')[0];
  }
  // Strip IPv4-mapped IPv6 prefix
  if (ip.toLowerCase().startsWith('::ffff:')) {
    ip = ip.slice(7);
  }
  // Strip IPv6 zone index (e.g. %eth0)
  const zoneIdx = ip.indexOf('%');
  if (zoneIdx !== -1) {
    ip = ip.slice(0, zoneIdx);
  }
  return ip;
}

function ipv4ToInt(ip: string): number | null {
  const parts = ip.split('.');
  if (parts.length !== 4) return null;
  let num = 0;
  for (const part of parts) {
    if (!/^\d+$/.test(part)) return null;
    const val = Number(part);
    if (val < 0 || val > 255) return null;
    num = (num << 8) | val;
  }
  return num >>> 0;
}

function expandIpv6(ip: string): bigint | null {
  if (!ip.includes(':')) return null;
  const halves = ip.split('::');
  if (halves.length > 2) return null;

  const parseSide = (side: string): number[] | null => {
    if (!side) return [];
    const groups = side.split(':');
    const out: number[] = [];
    for (const g of groups) {
      if (g.includes('.')) {
        const v4 = ipv4ToInt(g);
        if (v4 === null) return null;
        out.push((v4 >>> 16) & 0xffff, v4 & 0xffff);
      } else {
        if (!/^[0-9a-fA-F]{1,4}$/.test(g)) return null;
        out.push(parseInt(g, 16));
      }
    }
    return out;
  };

  const left = parseSide(halves[0]);
  if (!left) return null;
  const right = halves.length === 2 ? parseSide(halves[1]) : [];
  if (!right) return null;

  const missing = 8 - (left.length + right.length);
  if (halves.length === 1 && missing !== 0) return null;
  if (halves.length === 2 && missing < 0) return null;

  const full = [...left, ...new Array(Math.max(0, missing)).fill(0), ...right];
  if (full.length !== 8) return null;

  let acc = 0n;
  for (const group of full) {
    acc = (acc << 16n) | BigInt(group);
  }
  return acc;
}

function matchesCidr(ip: string, cidrRaw: string): boolean {
  const cidr = cidrRaw.trim();
  if (!cidr) return false;
  const [netRaw, prefixRaw] = cidr.split('/');
  const net = normalizeIp(netRaw);

  const ipV4 = ipv4ToInt(ip);
  const netV4 = ipv4ToInt(net);
  if (ipV4 !== null && netV4 !== null) {
    const prefix = prefixRaw === undefined ? 32 : Number(prefixRaw);
    if (!Number.isInteger(prefix) || prefix < 0 || prefix > 32) return false;
    if (prefix === 0) return true;
    const mask = (0xffffffff << (32 - prefix)) >>> 0;
    return (ipV4 & mask) === (netV4 & mask);
  }

  const ipV6 = expandIpv6(ip);
  const netV6 = expandIpv6(net);
  if (ipV6 !== null && netV6 !== null) {
    const prefix = prefixRaw === undefined ? 128 : Number(prefixRaw);
    if (!Number.isInteger(prefix) || prefix < 0 || prefix > 128) return false;
    if (prefix === 0) return true;
    const shift = BigInt(128 - prefix);
    return (ipV6 >> shift) === (netV6 >> shift);
  }

  return false;
}

const DEFAULT_VPN_CIDRS = [
  '127.0.0.1/32',
  '::1/128',
  '10.0.0.0/8',
  '172.16.0.0/12',
  '192.168.0.0/16',
  '100.64.0.0/10',
  'fc00::/7',
];

const PROXY_KEYWORD_CIDRS: Record<string, string[]> = {
  loopback: ['127.0.0.1/8', '::1/128'],
  linklocal: ['169.254.0.0/16', 'fe80::/10'],
  uniquelocal: ['10.0.0.0/8', '172.16.0.0/12', '192.168.0.0/16', 'fc00::/7'],
};

export interface TrustProxyConfig {
  mode: 'disabled' | 'all' | 'hops' | 'list';
  expressValue: boolean | number | string[];
  entries: string[];
  invalidEntries: string[];
  label: string;
}

function isValidIpOrCidr(entry: string): boolean {
  const [netRaw, prefixRaw] = entry.split('/');
  if (!netRaw || entry.split('/').length > 2) return false;
  const net = normalizeIp(netRaw);
  const v4 = ipv4ToInt(net);
  if (v4 !== null) {
    if (prefixRaw === undefined) return true;
    if (!/^\d+$/.test(prefixRaw)) return false;
    const prefix = Number(prefixRaw);
    return prefix >= 0 && prefix <= 32;
  }
  const v6 = expandIpv6(net);
  if (v6 !== null) {
    if (prefixRaw === undefined) return true;
    if (!/^\d+$/.test(prefixRaw)) return false;
    const prefix = Number(prefixRaw);
    return prefix >= 0 && prefix <= 128;
  }
  return false;
}

function parseTrustedProxyList(rawList: string): TrustProxyConfig {
  const tokens = rawList
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  const entries: string[] = [];
  const invalidEntries: string[] = [];

  for (const token of tokens) {
    const lower = token.toLowerCase();
    if (lower in PROXY_KEYWORD_CIDRS) {
      entries.push(lower);
    } else if (isValidIpOrCidr(token)) {
      entries.push(normalizeIp(token.split('/')[0]) + (token.includes('/') ? `/${token.split('/')[1]}` : ''));
    } else {
      invalidEntries.push(token);
    }
  }

  if (entries.length === 0) {
    return {
      mode: 'disabled',
      expressValue: false,
      entries: [],
      invalidEntries,
      label: 'false (disabled - no valid trusted proxy entries)',
    };
  }

  return {
    mode: 'list',
    expressValue: entries,
    entries,
    invalidEntries,
    label: entries.join(', '),
  };
}

export function resolveTrustProxyConfig(): TrustProxyConfig {
  const explicitIps = (process.env.TRUSTED_PROXY_IPS || '').trim();
  if (explicitIps) {
    return parseTrustedProxyList(explicitIps);
  }

  const raw = (process.env.TRUST_PROXY ?? '').trim();
  if (!raw) {
    return {
      mode: 'all',
      expressValue: true,
      entries: [],
      invalidEntries: [],
      label: 'true (all proxies)',
    };
  }

  const lower = raw.toLowerCase();
  if (lower === 'false' || lower === '0' || lower === 'no' || lower === 'off') {
    return {
      mode: 'disabled',
      expressValue: false,
      entries: [],
      invalidEntries: [],
      label: 'false (disabled)',
    };
  }
  if (lower === 'true' || lower === 'yes' || lower === 'on') {
    return {
      mode: 'all',
      expressValue: true,
      entries: [],
      invalidEntries: [],
      label: 'true (all proxies)',
    };
  }
  if (/^[1-9]\d*$/.test(raw)) {
    const hops = Number(raw);
    return {
      mode: 'hops',
      expressValue: hops,
      entries: [],
      invalidEntries: [],
      label: `${hops} hop${hops === 1 ? '' : 's'}`,
    };
  }

  return parseTrustedProxyList(raw);
}

export function getSocketIp(req: Request): string {
  return normalizeIp(req.socket?.remoteAddress || '');
}

function ipMatchesProxyEntry(ip: string, entry: string): boolean {
  const keywordCidrs = PROXY_KEYWORD_CIDRS[entry.toLowerCase()];
  if (keywordCidrs) {
    return keywordCidrs.some((cidr) => matchesCidr(ip, cidr));
  }
  return matchesCidr(ip, entry);
}

export function isTrustedProxySocket(req: Request): boolean {
  const cfg = resolveTrustProxyConfig();
  if (cfg.mode === 'disabled') return false;
  if (cfg.mode === 'all' || cfg.mode === 'hops') return true;
  const socketIp = getSocketIp(req);
  if (!socketIp) return false;
  return cfg.entries.some((entry) => ipMatchesProxyEntry(socketIp, entry));
}

function isValidIp(ip: string): boolean {
  return ipv4ToInt(ip) !== null || expandIpv6(ip) !== null;
}

export function extractClientIp(req: Request): string {
  const socketIp = getSocketIp(req);
  const cfg = resolveTrustProxyConfig();
  if (cfg.mode === 'disabled' || !isTrustedProxySocket(req)) {
    return socketIp;
  }

  const expressIp = normalizeIp(req.ip);
  if (expressIp && expressIp !== socketIp) {
    return expressIp;
  }

  if (cfg.mode === 'list' || cfg.mode === 'hops') {
    const realIp = req.headers['x-real-ip'];
    if (typeof realIp === 'string' && realIp.trim()) {
      const normalized = normalizeIp(realIp);
      if (normalized && isValidIp(normalized)) return normalized;
    }
    return expressIp || socketIp;
  }

  // mode === 'all'
  const realIp = req.headers['x-real-ip'];
  if (typeof realIp === 'string' && realIp.trim()) {
    const normalized = normalizeIp(realIp);
    if (normalized && isValidIp(normalized)) return normalized;
  }
  return expressIp || socketIp;
}

export function evaluateVpnAccess(req: Request): VpnStatus {
  const enforced = process.env.ADMIN_VPN_ENFORCE === 'true';
  const cidrEnv = process.env.ADMIN_VPN_CIDRS;
  const configuredCidrs = cidrEnv && cidrEnv.trim()
    ? cidrEnv.split(',').map((s) => s.trim()).filter(Boolean)
    : DEFAULT_VPN_CIDRS;

  const trustConfig = resolveTrustProxyConfig();
  const clientIp = extractClientIp(req);
  const headerName = (process.env.ADMIN_VPN_HEADER_NAME || '').trim().toLowerCase();
  const headerValue = (process.env.ADMIN_VPN_HEADER_VALUE || '').trim();
  const headerConfigured = Boolean(headerName && headerValue);

  if (headerConfigured) {
    const actualHeader = req.headers[headerName];
    const headerStr = Array.isArray(actualHeader) ? actualHeader[0] : actualHeader;
    if (headerStr && headerStr === headerValue) {
      return {
        allowed: true,
        enforced,
        clientIp,
        reason: 'Verified via VPN gateway header.',
        configuredCidrs,
        headerConfigured,
        trustedProxy: trustConfig.label,
      };
    }
  }

  const cidrMatched = clientIp ? configuredCidrs.some((cidr) => matchesCidr(clientIp, cidr)) : false;
  if (cidrMatched) {
    return {
      allowed: true,
      enforced,
      clientIp,
      reason: `Client IP ${clientIp} matches configured VPN/private CIDR.`,
      configuredCidrs,
      headerConfigured,
      trustedProxy: trustConfig.label,
    };
  }

  return {
    allowed: !enforced,
    enforced,
    clientIp: clientIp || 'unknown',
    reason: enforced
      ? `Blocked: client IP ${clientIp || 'unknown'} is outside ADMIN_VPN_CIDRS.`
      : `Preview mode (ADMIN_VPN_ENFORCE is not enabled); IP ${clientIp || 'unknown'} is outside private CIDRs.`,
    configuredCidrs,
    headerConfigured,
    trustedProxy: trustConfig.label,
  };
}
