import 'dotenv/config';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import express from 'express';
import type { NextFunction, Request, Response } from 'express';
import { createServer as createViteServer } from 'vite';
import { collectDescendantIds, createDatabaseStore, seedStarterWorkspace } from './server/db.ts';
import type { DatabaseStore } from './server/db.ts';
import { buildUserIcsFeed } from './server/ical.ts';
import { createRequestLogger, installConsoleTimestamps } from './server/logger.ts';
import type { LoggedRequest } from './server/logger.ts';
import { getSmtpStatus, sendPasswordResetEmail, sendTestEmail } from './server/mailer.ts';
import {
  evaluateVpnAccess,
  extractClientIp,
  generateToken,
  hashPassword,
  hashToken,
  isTrustedProxySocket,
  resolveTrustProxyConfig,
  verifyPassword,
} from './server/security.ts';
import type {
  DurationUnit,
  RepeatFrequency,
  ShareMode,
  SharePermission,
  TaskPriority,
  UserPublic,
  UserRole,
  WeekdayCode,
} from './src/types/taskman.ts';
import { normalizeRecurrenceRule } from './src/utils/recurrence.ts';
import { normalizePriority } from './src/utils/taskTree.ts';

installConsoleTimestamps();

interface AuthedRequest extends LoggedRequest {
  authUser?: UserPublic;
  authTokenHash?: string;
}

function readPackageVersion(): string {
  try {
    const pkgPath = path.resolve(process.cwd(), 'package.json');
    const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
    return typeof pkg.version === 'string' ? pkg.version : '1.0.0';
  } catch {
    return '1.0.0';
  }
}

function resolveAppBaseUrl(req: Request): string {
  const configured = (process.env.APP_URL || '').trim();
  if (configured && configured !== 'MY_APP_URL') {
    return configured.replace(/\/+$/, '');
  }
  const trustedPeer = isTrustedProxySocket(req);
  const proto = trustedPeer
    ? (req.headers['x-forwarded-proto'] as string)?.split(',')[0]?.trim() || req.protocol || 'http'
    : req.protocol || 'http';
  const host = trustedPeer
    ? (req.headers['x-forwarded-host'] as string)?.split(',')[0]?.trim() || req.get('host') || 'localhost:3000'
    : req.get('host') || 'localhost:3000';
  return `${proto}://${host}`;
}

async function startServer() {
  const store: DatabaseStore = await createDatabaseStore();
  const app = express();
  const port = Number(process.env.PORT) || 3000;
  const appVersion = readPackageVersion();
  const trustProxyConfig = resolveTrustProxyConfig();

  app.set('trust proxy', trustProxyConfig.expressValue);
  if (trustProxyConfig.invalidEntries.length > 0) {
    console.warn(
      `[taskman][proxy] Ignored invalid trusted proxy entries: ${trustProxyConfig.invalidEntries.join(', ')}`
    );
  }

  app.use(createRequestLogger());
  app.use(express.json({ limit: '1mb' }));

  const SESSION_COOKIE_NAME = 'taskman_session';
  const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;

  const parseCookies = (cookieHeader: string | undefined): Record<string, string> => {
    const out: Record<string, string> = {};
    if (!cookieHeader) return out;
    for (const part of cookieHeader.split(';')) {
      const eqIdx = part.indexOf('=');
      if (eqIdx <= 0) continue;
      const key = part.slice(0, eqIdx).trim();
      const val = part.slice(eqIdx + 1).trim();
      try {
        out[key] = decodeURIComponent(val);
      } catch {
        out[key] = val;
      }
    }
    return out;
  };

  const isHttpsRequest = (req: Request): boolean => {
    if (!isTrustedProxySocket(req)) return req.secure;
    const xfp = (req.headers['x-forwarded-proto'] as string)?.split(',')[0]?.trim().toLowerCase();
    return req.secure || xfp === 'https';
  };

  const setSessionCookie = (req: Request, res: Response, rawToken: string) => {
    const isHttps = isHttpsRequest(req);
    if (isHttps) {
      res.cookie(SESSION_COOKIE_NAME, rawToken, {
        httpOnly: true,
        secure: true,
        sameSite: 'none',
        partitioned: true,
        path: '/',
        maxAge: SESSION_TTL_MS,
      });
    } else {
      res.cookie(SESSION_COOKIE_NAME, rawToken, {
        httpOnly: true,
        secure: false,
        sameSite: 'lax',
        path: '/',
        maxAge: SESSION_TTL_MS,
      });
    }
  };

  const clearSessionCookie = (req: Request, res: Response) => {
    const isHttps = isHttpsRequest(req);
    if (isHttps) {
      res.clearCookie(SESSION_COOKIE_NAME, {
        httpOnly: true,
        secure: true,
        sameSite: 'none',
        partitioned: true,
        path: '/',
      });
    } else {
      res.clearCookie(SESSION_COOKIE_NAME, {
        httpOnly: true,
        secure: false,
        sameSite: 'lax',
        path: '/',
      });
    }
  };

  const verifyCookieCsrf = (req: Request): boolean => {
    if (req.headers['x-requested-with'] === 'taskman') return true;
    const origin = req.headers.origin;
    if (typeof origin === 'string' && origin) {
      try {
        const originHost = new URL(origin).host;
        const expectedHost = isTrustedProxySocket(req)
          ? (req.headers['x-forwarded-host'] as string)?.split(',')[0]?.trim() || req.get('host') || ''
          : req.get('host') || '';
        return Boolean(expectedHost && originHost === expectedHost);
      } catch {
        return false;
      }
    }
    return false;
  };

  const extractSessionToken = (req: Request): { token: string | null; source: 'bearer' | 'cookie' | null } => {
    const header = req.headers.authorization;
    if (header && header.startsWith('Bearer ')) {
      const tok = header.slice(7).trim();
      if (tok) return { token: tok, source: 'bearer' };
    }
    const cookies = parseCookies(req.headers.cookie);
    const cookieTok = cookies[SESSION_COOKIE_NAME];
    if (cookieTok) return { token: cookieTok, source: 'cookie' };
    return { token: null, source: null };
  };

  const requireAuth = async (req: AuthedRequest, res: Response, next: NextFunction) => {
    try {
      const { token, source } = extractSessionToken(req);
      if (!token) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }
      if (source === 'cookie' && ['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method.toUpperCase())) {
        if (!verifyCookieCsrf(req)) {
          res.status(403).json({ error: 'Invalid request origin.' });
          return;
        }
      }
      const tokenHash = hashToken(token);
      const user = await store.getSessionUser(tokenHash);
      if (!user) {
        clearSessionCookie(req, res);
        res.status(401).json({ error: 'Session expired or invalid.' });
        return;
      }
      req.authUser = user;
      req.authTokenHash = tokenHash;
      next();
    } catch (err) {
      next(err);
    }
  };

  const requireAdminVpn = (req: Request, res: Response, next: NextFunction) => {
    const vpn = evaluateVpnAccess(req);
    if (!vpn.allowed) {
      res.status(403).json({
        error: 'Administration pages are restricted to VPN / private network connections.',
        code: 'VPN_REQUIRED',
        vpn,
      });
      return;
    }
    next();
  };

  const requireAdmin = (req: AuthedRequest, res: Response, next: NextFunction) => {
    if (!req.authUser || req.authUser.role !== 'admin') {
      res.status(403).json({ error: 'Administrator privileges required.' });
      return;
    }
    next();
  };

  // Health & Status
  app.get('/api/health', (req, res) => {
    const smtp = getSmtpStatus();
    res.json({
      version: appVersion,
      dbMode: store.mode,
      mysqlConfigured: store.mysqlConfigured,
      smtpConfigured: smtp.configured,
      vpn: evaluateVpnAccess(req),
    });
  });

  app.get('/api/auth/status', async (req: LoggedRequest, res, next) => {
    try {
      const count = await store.countUsers();
      let user: UserPublic | null = null;
      const { token } = extractSessionToken(req);
      if (token) {
        user = await store.getSessionUser(hashToken(token));
        if (user) {
          req.logClientId = user.id;
        } else {
          clearSessionCookie(req, res);
        }
      }
      res.json({
        needsBootstrap: count === 0,
        user,
        vpn: evaluateVpnAccess(req),
      });
    } catch (err) {
      next(err);
    }
  });

  // One-time First-Run Admin Bootstrap
  app.post('/api/auth/bootstrap-admin', async (req: LoggedRequest, res, next) => {
    try {
      const count = await store.countUsers();
      if (count > 0) {
        res.status(403).json({ error: 'Initial administrator account has already been configured.' });
        return;
      }

      const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
      const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
      const password = typeof req.body?.password === 'string' ? req.body.password : '';

      if (!email || !email.includes('@') || !name || password.length < 8) {
        res.status(400).json({ error: 'Provide a valid email, full name, and a password of at least 8 characters.' });
        return;
      }

      const adminUser = await store.createUser({
        email,
        name,
        passwordHash: hashPassword(password),
        role: 'admin',
      });

      await seedStarterWorkspace(store, adminUser);

      const rawToken = generateToken(32);
      const expiresAt = new Date(Date.now() + SESSION_TTL_MS).toISOString();
      await store.createSession(
        adminUser.id,
        hashToken(rawToken),
        expiresAt,
        extractClientIp(req),
        req.headers['user-agent'] || ''
      );
      req.logClientId = adminUser.id;

      setSessionCookie(req, res, rawToken);
      res.status(201).json({ token: rawToken, user: adminUser });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/auth/register', async (req: LoggedRequest, res, next) => {
    try {
      const count = await store.countUsers();
      if (count === 0) {
        res.status(400).json({ error: 'Initial administrator setup must be completed first.' });
        return;
      }

      const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
      const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
      const password = typeof req.body?.password === 'string' ? req.body.password : '';

      if (!email || !email.includes('@') || !name || password.length < 8) {
        res.status(400).json({ error: 'Valid email, full name, and password (8+ chars) are required.' });
        return;
      }

      const existing = await store.getUserByEmail(email);
      if (existing) {
        res.status(409).json({ error: 'An account with this email already exists.' });
        return;
      }

      const user = await store.createUser({
        email,
        name,
        passwordHash: hashPassword(password),
        role: 'user',
      });

      const rawToken = generateToken(32);
      const expiresAt = new Date(Date.now() + SESSION_TTL_MS).toISOString();
      await store.createSession(
        user.id,
        hashToken(rawToken),
        expiresAt,
        extractClientIp(req),
        req.headers['user-agent'] || ''
      );
      req.logClientId = user.id;

      setSessionCookie(req, res, rawToken);
      res.status(201).json({ token: rawToken, user });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/auth/login', async (req: LoggedRequest, res, next) => {
    try {
      const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
      const password = typeof req.body?.password === 'string' ? req.body.password : '';
      if (!email || !password) {
        res.status(400).json({ error: 'Email and password are required.' });
        return;
      }

      const userRecord = await store.getUserByEmail(email);
      if (!userRecord || !verifyPassword(password, userRecord.passwordHash)) {
        res.status(401).json({ error: 'Invalid email or password.' });
        return;
      }
      if (!userRecord.isActive) {
        res.status(403).json({ error: 'This account has been deactivated by an administrator.' });
        return;
      }

      const updated = await store.updateUser(userRecord.id, { lastLoginAt: new Date().toISOString() });
      const rawToken = generateToken(32);
      const expiresAt = new Date(Date.now() + SESSION_TTL_MS).toISOString();
      await store.createSession(
        userRecord.id,
        hashToken(rawToken),
        expiresAt,
        extractClientIp(req),
        req.headers['user-agent'] || ''
      );
      req.logClientId = userRecord.id;

      setSessionCookie(req, res, rawToken);
      res.json({ token: rawToken, user: updated });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/auth/logout', requireAuth, async (req: AuthedRequest, res, next) => {
    try {
      if (req.authTokenHash) {
        await store.deleteSession(req.authTokenHash);
      }
      clearSessionCookie(req, res);
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/auth/me', requireAuth, (req: AuthedRequest, res) => {
    res.json({ user: req.authUser });
  });

  app.post('/api/auth/forgot-password', async (req, res, next) => {
    try {
      const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
      if (!email || !email.includes('@')) {
        res.status(400).json({ error: 'Please enter a valid email address.' });
        return;
      }

      const user = await store.getUserByEmail(email);
      if (user && user.isActive) {
        const rawResetToken = generateToken(32);
        const expiresAt = new Date(Date.now() + 3600 * 1000).toISOString();
        await store.createPasswordResetToken(user.id, hashToken(rawResetToken), expiresAt);
        const resetUrl = `${resolveAppBaseUrl(req)}/?resetToken=${encodeURIComponent(rawResetToken)}`;
        await sendPasswordResetEmail(user.email, user.name, resetUrl);
      }

      res.json({
        message: 'If an active account matches that email address, password recovery instructions have been sent.',
      });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/auth/reset-password', async (req, res, next) => {
    try {
      const token = typeof req.body?.token === 'string' ? req.body.token.trim() : '';
      const password = typeof req.body?.password === 'string' ? req.body.password : '';
      if (!token || password.length < 8) {
        res.status(400).json({ error: 'Valid reset token and a new password (8+ chars) are required.' });
        return;
      }

      const userId = await store.consumePasswordResetToken(hashToken(token));
      if (!userId) {
        res.status(400).json({ error: 'This password reset link is invalid or has expired.' });
        return;
      }

      await store.updateUser(userId, { passwordHash: hashPassword(password) });
      await store.deleteUserSessions(userId);
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/auth/rotate-ical-token', requireAuth, async (req: AuthedRequest, res, next) => {
    try {
      const updated = await store.updateUser(req.authUser!.id, { icalToken: generateToken(24) });
      res.json({ user: updated });
    } catch (err) {
      next(err);
    }
  });

  // User Directory for List Sharing
  app.get('/api/users/directory', requireAuth, async (_req, res, next) => {
    try {
      const directory = await store.listActiveUserDirectory();
      res.json({ users: directory });
    } catch (err) {
      next(err);
    }
  });

  // User Groups for Group Sharing
  app.get('/api/groups', requireAuth, async (req: AuthedRequest, res, next) => {
    try {
      const groups = await store.listGroupsForUser(req.authUser!.id, req.authUser!.role === 'admin');
      res.json({ groups });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/groups', requireAuth, async (req: AuthedRequest, res, next) => {
    try {
      const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
      const description = typeof req.body?.description === 'string' ? req.body.description.trim() : '';
      const memberIds: string[] = Array.isArray(req.body?.memberIds)
        ? Array.from(
            new Set<string>(
              req.body.memberIds.filter((id: unknown): id is string => typeof id === 'string' && Boolean(id.trim()))
            )
          )
        : [];
      if (!name) {
        res.status(400).json({ error: 'Group name is required.' });
        return;
      }
      const group = await store.createGroup({
        ownerId: req.authUser!.id,
        name: name.slice(0, 120),
        description: description.slice(0, 500),
        memberIds,
      });
      res.status(201).json({ group });
    } catch (err) {
      next(err);
    }
  });

  app.patch('/api/groups/:id', requireAuth, async (req: AuthedRequest, res, next) => {
    try {
      const existing = await store.getGroupById(req.params.id);
      if (!existing) {
        res.status(404).json({ error: 'Group not found.' });
        return;
      }
      if (existing.ownerId !== req.authUser!.id && req.authUser!.role !== 'admin') {
        res.status(403).json({ error: 'Only the group owner or an admin can edit this group.' });
        return;
      }
      const patch: { name?: string; description?: string; memberIds?: string[] } = {};
      if (typeof req.body?.name === 'string') {
        const trimmed = req.body.name.trim();
        if (!trimmed) {
          res.status(400).json({ error: 'Group name cannot be empty.' });
          return;
        }
        patch.name = trimmed.slice(0, 120);
      }
      if (typeof req.body?.description === 'string') {
        patch.description = req.body.description.trim().slice(0, 500);
      }
      if (Array.isArray(req.body?.memberIds)) {
        patch.memberIds = Array.from(
          new Set<string>(
            req.body.memberIds.filter((id: unknown): id is string => typeof id === 'string' && Boolean(id.trim()))
          )
        );
      }
      const updated = await store.updateGroup(existing.id, patch);
      res.json({ group: updated });
    } catch (err) {
      next(err);
    }
  });

  app.delete('/api/groups/:id', requireAuth, async (req: AuthedRequest, res, next) => {
    try {
      const existing = await store.getGroupById(req.params.id);
      if (!existing) {
        res.status(404).json({ error: 'Group not found.' });
        return;
      }
      if (existing.ownerId !== req.authUser!.id && req.authUser!.role !== 'admin') {
        res.status(403).json({ error: 'Only the group owner or an admin can delete this group.' });
        return;
      }
      await store.deleteGroup(existing.id);
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  // Task Lists
  app.get('/api/lists', requireAuth, async (req: AuthedRequest, res, next) => {
    try {
      const lists = await store.listAccessibleLists(req.authUser!.id);
      res.json({ lists });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/lists', requireAuth, async (req: AuthedRequest, res, next) => {
    try {
      const title = typeof req.body?.title === 'string' ? req.body.title.trim() : '';
      const description = typeof req.body?.description === 'string' ? req.body.description.trim() : '';
      const color = typeof req.body?.color === 'string' && /^#[0-9a-fA-F]{6}$/.test(req.body.color) ? req.body.color : '#2563EB';
      const shareMode: ShareMode =
        req.body?.shareMode === 'shared_users' || req.body?.shareMode === 'all_users' ? req.body.shareMode : 'private';
      const allUsersPermission: SharePermission = req.body?.allUsersPermission === 'editor' ? 'editor' : 'viewer';

      if (!title) {
        res.status(400).json({ error: 'List title is required.' });
        return;
      }

      const list = await store.createList({
        ownerId: req.authUser!.id,
        title: title.slice(0, 180),
        description: description.slice(0, 2000),
        color,
        shareMode,
        allUsersPermission,
      });

      if (shareMode === 'shared_users') {
        if (Array.isArray(req.body?.shares)) {
          const sanitizedShares = req.body.shares
            .filter((s: unknown): s is { userId: string; permission: SharePermission } => {
              if (!s || typeof s !== 'object') return false;
              const obj = s as Record<string, unknown>;
              return typeof obj.userId === 'string' && obj.userId !== req.authUser!.id;
            })
            .map((s: { userId: string; permission: unknown }) => ({
              userId: s.userId,
              permission: (s.permission === 'editor' ? 'editor' : 'viewer') as SharePermission,
            }));
          list.shares = await store.replaceListShares(list.id, sanitizedShares);
        }
        if (Array.isArray(req.body?.groupShares)) {
          const gsMap = new Map<string, SharePermission>();
          for (const gs of req.body.groupShares) {
            if (!gs || typeof gs !== 'object') continue;
            const obj = gs as Record<string, unknown>;
            if (typeof obj.groupId === 'string' && obj.groupId.trim()) {
              gsMap.set(obj.groupId.trim(), obj.permission === 'editor' ? 'editor' : 'viewer');
            }
          }
          const sanitizedGroupShares = Array.from(gsMap.entries()).map(([groupId, permission]) => ({
            groupId,
            permission,
          }));
          list.groupShares = await store.replaceListGroupShares(list.id, sanitizedGroupShares);
        }
      }

      res.status(201).json({ list });
    } catch (err) {
      next(err);
    }
  });

  app.patch('/api/lists/:id', requireAuth, async (req: AuthedRequest, res, next) => {
    try {
      const list = await store.getListForUser(req.params.id, req.authUser!.id);
      if (!list) {
        res.status(404).json({ error: 'Task list not found.' });
        return;
      }
      if (list.myPermission !== 'owner') {
        res.status(403).json({ error: 'Only the list owner can modify list settings or sharing.' });
        return;
      }

      const patch: {
        title?: string;
        description?: string;
        color?: string;
        shareMode?: ShareMode;
        allUsersPermission?: SharePermission;
      } = {};

      if (typeof req.body?.title === 'string') {
        if (!req.body.title.trim()) {
          res.status(400).json({ error: 'List title cannot be empty.' });
          return;
        }
        patch.title = req.body.title.trim().slice(0, 180);
      }
      if (typeof req.body?.description === 'string') {
        patch.description = req.body.description.trim().slice(0, 2000);
      }
      if (typeof req.body?.color === 'string' && /^#[0-9a-fA-F]{6}$/.test(req.body.color)) {
        patch.color = req.body.color;
      }
      if (req.body?.shareMode === 'private' || req.body?.shareMode === 'shared_users' || req.body?.shareMode === 'all_users') {
        patch.shareMode = req.body.shareMode;
      }
      if (req.body?.allUsersPermission === 'viewer' || req.body?.allUsersPermission === 'editor') {
        patch.allUsersPermission = req.body.allUsersPermission;
      }

      const updated = await store.updateList(list.id, patch);
      res.json({ list: updated });
    } catch (err) {
      next(err);
    }
  });

  app.put('/api/lists/:id/shares', requireAuth, async (req: AuthedRequest, res, next) => {
    try {
      const list = await store.getListForUser(req.params.id, req.authUser!.id);
      if (!list) {
        res.status(404).json({ error: 'Task list not found.' });
        return;
      }
      if (list.myPermission !== 'owner') {
        res.status(403).json({ error: 'Only the list owner can manage collaborators.' });
        return;
      }
      const rawShares = Array.isArray(req.body?.shares) ? req.body.shares : null;
      const rawGroupShares = Array.isArray(req.body?.groupShares) ? req.body.groupShares : null;

      let shares = list.shares || [];
      if (rawShares !== null) {
        const shareMap = new Map<string, SharePermission>();
        for (const s of rawShares) {
          if (!s || typeof s !== 'object') continue;
          const obj = s as Record<string, unknown>;
          if (typeof obj.userId === 'string' && obj.userId !== req.authUser!.id) {
            shareMap.set(obj.userId, obj.permission === 'editor' ? 'editor' : 'viewer');
          }
        }
        const sanitized = Array.from(shareMap.entries()).map(([userId, permission]) => ({ userId, permission }));
        shares = await store.replaceListShares(list.id, sanitized);
      }

      let groupShares = list.groupShares || [];
      if (rawGroupShares !== null) {
        const gsMap = new Map<string, SharePermission>();
        for (const gs of rawGroupShares) {
          if (!gs || typeof gs !== 'object') continue;
          const obj = gs as Record<string, unknown>;
          if (typeof obj.groupId === 'string' && obj.groupId.trim()) {
            gsMap.set(obj.groupId.trim(), obj.permission === 'editor' ? 'editor' : 'viewer');
          }
        }
        const sanitizedGroups = Array.from(gsMap.entries()).map(([groupId, permission]) => ({ groupId, permission }));
        groupShares = await store.replaceListGroupShares(list.id, sanitizedGroups);
      }

      res.json({ shares, groupShares });
    } catch (err) {
      next(err);
    }
  });

  app.delete('/api/lists/:id/shares/:userId', requireAuth, async (req: AuthedRequest, res, next) => {
    try {
      const list = await store.getListForUser(req.params.id, req.authUser!.id);
      if (!list || list.myPermission !== 'owner') {
        res.status(403).json({ error: 'Only the list owner can remove collaborators.' });
        return;
      }
      await store.removeListShare(list.id, req.params.userId);
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  app.delete('/api/lists/:id/group-shares/:groupId', requireAuth, async (req: AuthedRequest, res, next) => {
    try {
      const list = await store.getListForUser(req.params.id, req.authUser!.id);
      if (!list || list.myPermission !== 'owner') {
        res.status(403).json({ error: 'Only the list owner can remove group access.' });
        return;
      }
      await store.removeListGroupShare(list.id, req.params.groupId);
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  app.delete('/api/lists/:id', requireAuth, async (req: AuthedRequest, res, next) => {
    try {
      const list = await store.getListForUser(req.params.id, req.authUser!.id);
      if (!list) {
        res.status(404).json({ error: 'Task list not found.' });
        return;
      }
      if (list.myPermission !== 'owner') {
        res.status(403).json({ error: 'Only the list owner can delete this task list.' });
        return;
      }
      await store.deleteList(list.id);
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  // Todos
  app.get('/api/todos', requireAuth, async (req: AuthedRequest, res, next) => {
    try {
      const lists = await store.listAccessibleLists(req.authUser!.id);
      const todos = await store.listTodosByListIds(lists.map((l) => l.id));
      res.json({ todos });
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/lists/:id/todos', requireAuth, async (req: AuthedRequest, res, next) => {
    try {
      const list = await store.getListForUser(req.params.id, req.authUser!.id);
      if (!list) {
        res.status(404).json({ error: 'Task list not found.' });
        return;
      }
      const todos = await store.listTodosByListIds([list.id]);
      res.json({ todos });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/lists/:id/todos', requireAuth, async (req: AuthedRequest, res, next) => {
    try {
      const list = await store.getListForUser(req.params.id, req.authUser!.id);
      if (!list) {
        res.status(404).json({ error: 'Task list not found.' });
        return;
      }
      if (list.myPermission === 'viewer') {
        res.status(403).json({ error: 'You have view-only access to this shared list.' });
        return;
      }

      const title = typeof req.body?.title === 'string' ? req.body.title.trim() : '';
      if (!title) {
        res.status(400).json({ error: 'Todo title is required.' });
        return;
      }

      const parentId = typeof req.body?.parentId === 'string' && req.body.parentId.trim() ? req.body.parentId.trim() : null;
      if (parentId) {
        const parent = await store.getTodoById(parentId);
        if (!parent || parent.listId !== list.id) {
          res.status(400).json({ error: 'Parent todo must exist in the same task list.' });
          return;
        }
      }

      const startDate =
        typeof req.body?.startDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.body.startDate)
          ? req.body.startDate
          : null;
      const startTime =
        typeof req.body?.startTime === 'string' && /^\d{2}:\d{2}$/.test(req.body.startTime)
          ? req.body.startTime
          : null;
      const dueDate =
        typeof req.body?.dueDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.body.dueDate)
          ? req.body.dueDate
          : null;
      const dueTime =
        dueDate && typeof req.body?.dueTime === 'string' && /^\d{2}:\d{2}$/.test(req.body.dueTime)
          ? req.body.dueTime
          : null;
      const priority: TaskPriority = normalizePriority(req.body?.priority);
      const rawDur = req.body?.durationValue;
      const durationValue =
        rawDur !== null && rawDur !== undefined && rawDur !== '' && Number.isFinite(Number(rawDur)) && Number(rawDur) > 0
          ? Number(rawDur)
          : null;
      const durationUnit: DurationUnit = req.body?.durationUnit === 'days' ? 'days' : 'hours';
      const notes = typeof req.body?.notes === 'string' ? req.body.notes.slice(0, 4000) : '';
      const clientId =
        typeof req.body?.id === 'string' && /^[0-9a-fA-F-]{36}$/.test(req.body.id) ? req.body.id : undefined;

      const rec = normalizeRecurrenceRule({
        repeatFrequency: req.body?.repeatFrequency,
        repeatInterval: req.body?.repeatInterval,
        repeatWeekdays: req.body?.repeatWeekdays,
        repeatMonthDays: req.body?.repeatMonthDays,
        repeatYearMonth: req.body?.repeatYearMonth,
        repeatYearDay: req.body?.repeatYearDay,
        repeatYearDates: req.body?.repeatYearDates,
        repeatEndCount: req.body?.repeatEndCount,
      });

      const todo = await store.createTodo({
        id: clientId,
        listId: list.id,
        parentId,
        title: title.slice(0, 255),
        notes,
        priority,
        startDate,
        startTime,
        dueDate,
        dueTime,
        durationValue,
        durationUnit,
        repeatFrequency: rec.repeatFrequency,
        repeatInterval: rec.repeatInterval,
        repeatWeekdays: rec.repeatWeekdays,
        repeatMonthDays: rec.repeatMonthDays,
        repeatYearMonth: rec.repeatYearMonth,
        repeatYearDay: rec.repeatYearDay,
        repeatYearDates: rec.repeatYearDates,
        repeatEndCount: rec.repeatEndCount,
        createdByUserId: req.authUser!.id,
      });

      res.status(201).json({ todo });
    } catch (err) {
      next(err);
    }
  });

  app.patch('/api/todos/:id', requireAuth, async (req: AuthedRequest, res, next) => {
    try {
      const existing = await store.getTodoById(req.params.id);
      if (!existing) {
        res.status(404).json({ error: 'Todo not found.' });
        return;
      }
      const list = await store.getListForUser(existing.listId, req.authUser!.id);
      if (!list || list.myPermission === 'viewer') {
        res.status(403).json({ error: 'You do not have permission to edit this todo.' });
        return;
      }

      const patch: {
        parentId?: string | null;
        title?: string;
        notes?: string;
        priority?: TaskPriority;
        startDate?: string | null;
        startTime?: string | null;
        dueDate?: string | null;
        dueTime?: string | null;
        durationValue?: number | null;
        durationUnit?: DurationUnit;
        repeatFrequency?: RepeatFrequency;
        repeatInterval?: number;
        repeatWeekdays?: WeekdayCode[];
        repeatMonthDays?: number[];
        repeatYearMonth?: number | null;
        repeatYearDay?: number | null;
        repeatYearDates?: string[];
        repeatEndCount?: number | null;
      } = {};

      if (typeof req.body?.title === 'string') {
        if (!req.body.title.trim()) {
          res.status(400).json({ error: 'Todo title cannot be empty.' });
          return;
        }
        patch.title = req.body.title.trim().slice(0, 255);
      }
      if (typeof req.body?.notes === 'string') {
        patch.notes = req.body.notes.slice(0, 4000);
      }
      if (req.body?.priority !== undefined) {
        patch.priority = normalizePriority(req.body.priority);
      }
      if (req.body?.parentId !== undefined) {
        const nextParentId =
          typeof req.body.parentId === 'string' && req.body.parentId.trim() ? req.body.parentId.trim() : null;
        if (nextParentId) {
          if (nextParentId === existing.id) {
            res.status(400).json({ error: 'A todo cannot be its own parent.' });
            return;
          }
          const parentTodo = await store.getTodoById(nextParentId);
          if (!parentTodo || parentTodo.listId !== existing.listId) {
            res.status(400).json({ error: 'Parent todo must belong to the same list.' });
            return;
          }
          const listTodos = await store.listTodosByListIds([existing.listId]);
          const descendants = collectDescendantIds(listTodos, existing.id);
          if (descendants.has(nextParentId)) {
            res.status(400).json({ error: 'Cannot move a todo under one of its own sub-todos.' });
            return;
          }
        }
        patch.parentId = nextParentId;
      }
      if (req.body?.startDate !== undefined) {
        patch.startDate =
          typeof req.body.startDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.body.startDate)
            ? req.body.startDate
            : null;
      }
      if (req.body?.startTime !== undefined) {
        patch.startTime =
          typeof req.body.startTime === 'string' && /^\d{2}:\d{2}$/.test(req.body.startTime)
            ? req.body.startTime
            : null;
      }
      if (req.body?.dueDate !== undefined) {
        patch.dueDate =
          typeof req.body.dueDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.body.dueDate)
            ? req.body.dueDate
            : null;
      }
      if (req.body?.dueTime !== undefined) {
        const effectiveDue = patch.dueDate !== undefined ? patch.dueDate : existing.dueDate;
        patch.dueTime =
          effectiveDue && typeof req.body.dueTime === 'string' && /^\d{2}:\d{2}$/.test(req.body.dueTime)
            ? req.body.dueTime
            : null;
      } else if (patch.dueDate === null) {
        patch.dueTime = null;
      }
      if (req.body?.durationValue !== undefined) {
        const val = req.body.durationValue;
        patch.durationValue =
          val !== null && val !== '' && Number.isFinite(Number(val)) && Number(val) > 0 ? Number(val) : null;
      }
      if (req.body?.durationUnit === 'hours' || req.body?.durationUnit === 'days') {
        patch.durationUnit = req.body.durationUnit;
      }
      if (
        req.body?.repeatFrequency !== undefined ||
        req.body?.repeatInterval !== undefined ||
        req.body?.repeatWeekdays !== undefined ||
        req.body?.repeatMonthDays !== undefined ||
        req.body?.repeatYearMonth !== undefined ||
        req.body?.repeatYearDay !== undefined ||
        req.body?.repeatYearDates !== undefined ||
        req.body?.repeatEndCount !== undefined
      ) {
        const rec = normalizeRecurrenceRule({
          repeatFrequency: req.body?.repeatFrequency !== undefined ? req.body.repeatFrequency : existing.repeatFrequency,
          repeatInterval: req.body?.repeatInterval !== undefined ? req.body.repeatInterval : existing.repeatInterval,
          repeatWeekdays: req.body?.repeatWeekdays !== undefined ? req.body.repeatWeekdays : existing.repeatWeekdays,
          repeatMonthDays: req.body?.repeatMonthDays !== undefined ? req.body.repeatMonthDays : existing.repeatMonthDays,
          repeatYearMonth: req.body?.repeatYearMonth !== undefined ? req.body.repeatYearMonth : existing.repeatYearMonth,
          repeatYearDay: req.body?.repeatYearDay !== undefined ? req.body.repeatYearDay : existing.repeatYearDay,
          repeatYearDates: req.body?.repeatYearDates !== undefined ? req.body.repeatYearDates : existing.repeatYearDates,
          repeatEndCount: req.body?.repeatEndCount !== undefined ? req.body.repeatEndCount : existing.repeatEndCount,
        });
        patch.repeatFrequency = rec.repeatFrequency;
        patch.repeatInterval = rec.repeatInterval;
        patch.repeatWeekdays = rec.repeatWeekdays;
        patch.repeatMonthDays = rec.repeatMonthDays;
        patch.repeatYearMonth = rec.repeatYearMonth;
        patch.repeatYearDay = rec.repeatYearDay;
        patch.repeatYearDates = rec.repeatYearDates;
        patch.repeatEndCount = rec.repeatEndCount;
      }

      const updated = await store.updateTodo(existing.id, patch);
      res.json({ todo: updated });
    } catch (err) {
      next(err);
    }
  });

  app.patch('/api/todos/:id/complete', requireAuth, async (req: AuthedRequest, res, next) => {
    try {
      const existing = await store.getTodoById(req.params.id);
      if (!existing) {
        res.status(404).json({ error: 'Todo not found.' });
        return;
      }
      const list = await store.getListForUser(existing.listId, req.authUser!.id);
      if (!list || list.myPermission === 'viewer') {
        res.status(403).json({ error: 'You do not have permission to update this todo.' });
        return;
      }

      const completed = Boolean(req.body?.completed);
      const nextTodoId =
        typeof req.body?.nextTodoId === 'string' && /^[0-9a-fA-F-]{36}$/.test(req.body.nextTodoId)
          ? req.body.nextTodoId
          : undefined;
      const result = await store.setTodoCompleted(
        existing.id,
        completed,
        completed ? req.authUser!.id : null,
        completed ? req.authUser!.name : null,
        nextTodoId
      );
      res.json({ todo: result.todo, nextTodo: result.nextTodo });
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/todos/:id/completion-log', requireAuth, async (req: AuthedRequest, res, next) => {
    try {
      const existing = await store.getTodoById(req.params.id);
      if (!existing) {
        res.status(404).json({ error: 'Todo not found.' });
        return;
      }
      const list = await store.getListForUser(existing.listId, req.authUser!.id);
      if (!list) {
        res.status(404).json({ error: 'Task list not found.' });
        return;
      }
      const entries = await store.listTodoCompletionLogs(existing.id);
      res.json({
        seriesId: existing.repeatSeriesId || existing.id,
        taskTitle: existing.title,
        entries,
      });
    } catch (err) {
      next(err);
    }
  });

  app.delete('/api/todos/:id', requireAuth, async (req: AuthedRequest, res, next) => {
    try {
      const existing = await store.getTodoById(req.params.id);
      if (!existing) {
        res.status(404).json({ error: 'Todo not found.' });
        return;
      }
      const list = await store.getListForUser(existing.listId, req.authUser!.id);
      if (!list || list.myPermission === 'viewer') {
        res.status(403).json({ error: 'You do not have permission to delete this todo.' });
        return;
      }
      const deletedCount = await store.deleteTodoCascade(existing.id);
      res.json({ ok: true, deletedCount });
    } catch (err) {
      next(err);
    }
  });

  // Personal iCal Subscription Feed
  app.get('/api/ical/:token/tasks.ics', async (req: LoggedRequest, res, next) => {
    try {
      const user = await store.getUserByIcalToken(req.params.token);
      if (!user) {
        res.status(404).send('Invalid or expired calendar feed token.');
        return;
      }
      req.logClientId = user.id;
      const lists = await store.listAccessibleLists(user.id);
      const todos = await store.listTodosByListIds(lists.map((l) => l.id));
      const ics = buildUserIcsFeed(user, lists, todos);

      res.setHeader('Content-Type', 'text/calendar; charset=utf-8');
      res.setHeader('Content-Disposition', 'inline; filename="taskman.ics"');
      res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
      res.send(ics);
    } catch (err) {
      next(err);
    }
  });

  // VPN-Protected Administration Routes
  app.get('/api/admin/overview', requireAdminVpn, requireAuth, requireAdmin, async (req, res, next) => {
    try {
      const users = await store.listUsers();
      const stats = await store.getStats();
      const smtp = getSmtpStatus();
      res.json({
        version: appVersion,
        dbMode: store.mode,
        mysqlConfigured: store.mysqlConfigured,
        smtp,
        vpn: evaluateVpnAccess(req),
        stats,
        users,
      });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/admin/users', requireAdminVpn, requireAuth, requireAdmin, async (req, res, next) => {
    try {
      const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
      const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
      const password = typeof req.body?.password === 'string' ? req.body.password : '';
      const role: UserRole = req.body?.role === 'admin' ? 'admin' : 'user';

      if (!email || !email.includes('@') || !name || password.length < 8) {
        res.status(400).json({ error: 'Valid email, name, and password (8+ chars) are required.' });
        return;
      }
      const existing = await store.getUserByEmail(email);
      if (existing) {
        res.status(409).json({ error: 'Email is already registered.' });
        return;
      }

      const user = await store.createUser({
        email,
        name,
        passwordHash: hashPassword(password),
        role,
      });
      res.status(201).json({ user });
    } catch (err) {
      next(err);
    }
  });

  app.patch('/api/admin/users/:id', requireAdminVpn, requireAuth, requireAdmin, async (req: AuthedRequest, res, next) => {
    try {
      const target = await store.getUserById(req.params.id);
      if (!target) {
        res.status(404).json({ error: 'User not found.' });
        return;
      }

      const allUsers = await store.listUsers();
      const activeAdmins = allUsers.filter((u) => u.role === 'admin' && u.isActive);
      const nextRole: UserRole | undefined =
        req.body?.role === 'admin' || req.body?.role === 'user' ? req.body.role : undefined;
      const nextActive: boolean | undefined = typeof req.body?.isActive === 'boolean' ? req.body.isActive : undefined;

      if (
        target.role === 'admin' &&
        target.isActive &&
        activeAdmins.length <= 1 &&
        ((nextRole && nextRole !== 'admin') || nextActive === false)
      ) {
        res.status(400).json({ error: 'At least one active administrator account must remain.' });
        return;
      }

      const updated = await store.updateUser(target.id, {
        role: nextRole,
        isActive: nextActive,
        name: typeof req.body?.name === 'string' && req.body.name.trim() ? req.body.name.trim() : undefined,
      });
      if (nextActive === false) {
        await store.deleteUserSessions(target.id);
      }
      res.json({ user: updated });
    } catch (err) {
      next(err);
    }
  });

  app.delete('/api/admin/users/:id', requireAdminVpn, requireAuth, requireAdmin, async (req: AuthedRequest, res, next) => {
    try {
      if (req.params.id === req.authUser!.id) {
        res.status(400).json({ error: 'You cannot delete your own administrator account.' });
        return;
      }
      const deleted = await store.deleteUser(req.params.id);
      if (!deleted) {
        res.status(404).json({ error: 'User not found.' });
        return;
      }
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/admin/test-email', requireAdminVpn, requireAuth, requireAdmin, async (req: AuthedRequest, res, next) => {
    try {
      const to = typeof req.body?.to === 'string' && req.body.to.includes('@') ? req.body.to.trim() : req.authUser!.email;
      await sendTestEmail(to);
      res.json({ ok: true, to });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to send test email.' });
    }
  });

  // Error handler for API routes
  app.use('/api', (err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    console.error('[taskman][api]', err);
    res.status(500).json({ error: err instanceof Error ? err.message : 'Internal server error.' });
  });

  const httpServer = http.createServer(app);

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        ws: { server: httpServer },
        hmr: process.env.DISABLE_HMR === 'true' ? false : { server: httpServer },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  httpServer.listen(port, '0.0.0.0', () => {
    console.log(
      `[taskman] v${appVersion} listening on http://0.0.0.0:${port} (trustProxy=${trustProxyConfig.label})`
    );
  });
}

startServer().catch((err) => {
  console.error('[taskman] Fatal startup error:', err);
  process.exit(1);
});
