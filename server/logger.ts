import type { NextFunction, Request, Response } from 'express';
import { extractClientIp, getSocketIp, isTrustedProxySocket } from './security.ts';

export interface LoggedRequest extends Request {
  authUser?: { id: string };
  logClientId?: string;
}

const TIMESTAMP_PATCH_FLAG = Symbol.for('taskman.consoleTimestampsInstalled');

function formatIsoTimestamp(): string {
  return new Date().toISOString();
}

export function installConsoleTimestamps(): void {
  const g = globalThis as Record<PropertyKey, unknown>;
  if (g[TIMESTAMP_PATCH_FLAG]) return;
  if (process.env.LOG_TIMESTAMPS === 'false' || process.env.PM2_MANAGED_TIMESTAMPS === 'true') {
    return;
  }

  g[TIMESTAMP_PATCH_FLAG] = true;
  const methods: Array<'log' | 'info' | 'warn' | 'error'> = ['log', 'info', 'warn', 'error'];
  for (const method of methods) {
    const original = console[method].bind(console);
    console[method] = (...args: unknown[]) => {
      const ts = `[${formatIsoTimestamp()}]`;
      if (args.length > 0 && typeof args[0] === 'string') {
        original(`${ts} ${args[0]}`, ...args.slice(1));
      } else {
        original(ts, ...args);
      }
    };
  }
}

const SENSITIVE_QUERY_KEYS = new Set([
  'resettoken',
  'token',
  'password',
  'secret',
  'apikey',
  'api_key',
  'key',
  'authorization',
  'code',
]);

function stripControlChars(input: string): string {
  let out = '';
  for (let i = 0; i < input.length; i += 1) {
    const code = input.charCodeAt(i);
    if (code >= 0x20 && code !== 0x7f) {
      out += input[i];
    }
  }
  return out;
}

export function sanitizeUrlForLog(rawUrl: string): string {
  let cleaned = stripControlChars(rawUrl || '/');
  // Redact personal iCal feed tokens in path (/api/ical/<token>/tasks.ics)
  cleaned = cleaned.replace(/(\/api\/ical\/)[^/?#]+/gi, '$1[redacted]');

  const qIdx = cleaned.indexOf('?');
  if (qIdx === -1) return cleaned;

  const basePath = cleaned.slice(0, qIdx);
  const hashIdx = cleaned.indexOf('#', qIdx);
  const queryRaw = hashIdx === -1 ? cleaned.slice(qIdx + 1) : cleaned.slice(qIdx + 1, hashIdx);
  const params = new URLSearchParams(queryRaw);
  const safeParts: string[] = [];
  for (const [k, v] of params.entries()) {
    const safeVal = SENSITIVE_QUERY_KEYS.has(k.toLowerCase()) ? '[redacted]' : v;
    safeParts.push(`${encodeURIComponent(k)}=${encodeURIComponent(safeVal)}`);
  }
  return safeParts.length > 0 ? `${basePath}?${safeParts.join('&')}` : basePath;
}

function isDevInternalAsset(urlPath: string): boolean {
  return (
    urlPath.startsWith('/@vite') ||
    urlPath.startsWith('/@fs') ||
    urlPath.startsWith('/@id/') ||
    urlPath.startsWith('/@react-refresh') ||
    urlPath.startsWith('/__vite') ||
    urlPath.startsWith('/node_modules/')
  );
}

export function createRequestLogger() {
  const isProd = process.env.NODE_ENV === 'production';

  return (req: LoggedRequest, res: Response, next: NextFunction) => {
    const startNs = process.hrtime.bigint();
    const rawUrl = req.originalUrl || req.url || '/';

    res.on('finish', () => {
      const status = res.statusCode;
      if (!isProd && status < 400 && isDevInternalAsset(rawUrl)) {
        return;
      }

      const elapsedMs = Number(process.hrtime.bigint() - startNs) / 1_000_000;
      const durationMs = elapsedMs < 10 ? elapsedMs.toFixed(1) : String(Math.round(elapsedMs));
      const method = stripControlChars((req.method || 'GET').toUpperCase());
      const safeUrl = sanitizeUrlForLog(rawUrl);
      const clientIp = extractClientIp(req) || 'unknown';
      const socketIp = getSocketIp(req);
      const viaProxy =
        socketIp && socketIp !== clientIp && isTrustedProxySocket(req) ? ` (via ${socketIp})` : '';
      const rawClientId = req.authUser?.id || req.logClientId || 'anon';
      const clientId = stripControlChars(rawClientId) || 'anon';

      const line = `[taskman][http] ${method} ${safeUrl} ${status} ${durationMs}ms ip=${clientIp}${viaProxy} client=${clientId}`;
      if (status >= 500) {
        console.error(line);
      } else if (status >= 400) {
        console.warn(line);
      } else {
        console.info(line);
      }
    });

    next();
  };
}
