import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import mysql from 'mysql2/promise';
import type {
  DurationUnit,
  RepeatFrequency,
  ShareMode,
  SharePermission,
  TaskList,
  TaskListShare,
  TodoItem,
  UserPublic,
  UserRole,
  WeekdayCode,
} from '../src/types/taskman.ts';
import {
  computeNextRepeatDate,
  normalizeMonthDays,
  normalizeRecurrenceRule,
  normalizeWeekdays,
  normalizeYearDates,
  shouldSpawnNextOccurrence,
} from '../src/utils/recurrence.ts';
import { generateToken, hashPassword } from './security.ts';

export interface StoredUser extends UserPublic {
  passwordHash: string;
}

export interface StoredSession {
  id: string;
  userId: string;
  tokenHash: string;
  expiresAt: string;
  createdAt: string;
  ipAddress: string;
  userAgent: string;
}

export interface StoredResetToken {
  id: string;
  userId: string;
  tokenHash: string;
  expiresAt: string;
  usedAt: string | null;
  createdAt: string;
}

export interface CreateUserInput {
  email: string;
  name: string;
  passwordHash: string;
  role: UserRole;
}

export interface CreateListInput {
  ownerId: string;
  title: string;
  description: string;
  color: string;
  shareMode: ShareMode;
  allUsersPermission: SharePermission;
}

export interface UpdateListInput {
  title?: string;
  description?: string;
  color?: string;
  shareMode?: ShareMode;
  allUsersPermission?: SharePermission;
}

export interface CreateTodoInput {
  id?: string;
  listId: string;
  parentId: string | null;
  title: string;
  notes: string;
  startDate: string | null;
  startTime: string | null;
  durationValue: number | null;
  durationUnit: DurationUnit;
  repeatFrequency?: RepeatFrequency;
  repeatWeekdays?: WeekdayCode[];
  repeatMonthDays?: number[];
  repeatYearMonth?: number | null;
  repeatYearDay?: number | null;
  repeatYearDates?: string[];
  repeatEndCount?: number | null;
  repeatOccurrence?: number;
  repeatSpawned?: boolean;
  createdByUserId: string;
  sortOrder?: number;
}

export interface UpdateTodoInput {
  parentId?: string | null;
  title?: string;
  notes?: string;
  startDate?: string | null;
  startTime?: string | null;
  durationValue?: number | null;
  durationUnit?: DurationUnit;
  repeatFrequency?: RepeatFrequency;
  repeatWeekdays?: WeekdayCode[];
  repeatMonthDays?: number[];
  repeatYearMonth?: number | null;
  repeatYearDay?: number | null;
  repeatYearDates?: string[];
  repeatEndCount?: number | null;
  sortOrder?: number;
}

export interface DatabaseStore {
  mode: 'mysql' | 'local-fallback';
  mysqlConfigured: boolean;
  init(): Promise<void>;
  countUsers(): Promise<number>;
  getUserByEmail(email: string): Promise<StoredUser | null>;
  getUserById(id: string): Promise<StoredUser | null>;
  getUserByIcalToken(token: string): Promise<UserPublic | null>;
  listUsers(): Promise<UserPublic[]>;
  listActiveUserDirectory(): Promise<Array<{ id: string; name: string; email: string }>>;
  createUser(input: CreateUserInput): Promise<UserPublic>;
  updateUser(
    id: string,
    patch: { role?: UserRole; isActive?: boolean; name?: string; passwordHash?: string; icalToken?: string; lastLoginAt?: string }
  ): Promise<UserPublic | null>;
  deleteUser(id: string): Promise<boolean>;

  createSession(userId: string, tokenHash: string, expiresAt: string, ipAddress: string, userAgent: string): Promise<void>;
  getSessionUser(tokenHash: string): Promise<UserPublic | null>;
  deleteSession(tokenHash: string): Promise<void>;
  deleteUserSessions(userId: string): Promise<void>;

  createPasswordResetToken(userId: string, tokenHash: string, expiresAt: string): Promise<void>;
  consumePasswordResetToken(tokenHash: string): Promise<string | null>;

  listAccessibleLists(userId: string): Promise<TaskList[]>;
  getListForUser(listId: string, userId: string): Promise<TaskList | null>;
  createList(input: CreateListInput): Promise<TaskList>;
  updateList(listId: string, input: UpdateListInput): Promise<TaskList | null>;
  deleteList(listId: string): Promise<boolean>;
  replaceListShares(
    listId: string,
    shares: Array<{ userId: string; permission: SharePermission }>
  ): Promise<TaskListShare[]>;
  removeListShare(listId: string, targetUserId: string): Promise<boolean>;

  listTodosByListIds(listIds: string[]): Promise<TodoItem[]>;
  getTodoById(todoId: string): Promise<TodoItem | null>;
  createTodo(input: CreateTodoInput): Promise<TodoItem>;
  updateTodo(todoId: string, input: UpdateTodoInput): Promise<TodoItem | null>;
  setTodoCompleted(
    todoId: string,
    completed: boolean,
    actorId: string | null,
    actorName: string | null,
    nextTodoId?: string
  ): Promise<{ todo: TodoItem | null; nextTodo: TodoItem | null }>;
  deleteTodoCascade(todoId: string): Promise<number>;
  getStats(): Promise<{ users: number; lists: number; todos: number; completedTodos: number }>;
}

function nowIso(): string {
  return new Date().toISOString();
}

function toMySqlDatetime(iso: string): string {
  return new Date(iso).toISOString().slice(0, 19).replace('T', ' ');
}

function fromDbDate(val: unknown): string {
  if (val instanceof Date) return val.toISOString();
  if (typeof val === 'string') {
    if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(val)) {
      return val.replace(' ', 'T') + '.000Z';
    }
    return val;
  }
  return nowIso();
}

function fromDbDateNullable(val: unknown): string | null {
  if (val === null || val === undefined) return null;
  return fromDbDate(val);
}

function sanitizeDbName(name: string): string {
  if (!/^[a-zA-Z0-9_]+$/.test(name)) {
    throw new Error('MYSQL_DATABASE may only contain alphanumeric characters and underscores.');
  }
  return name;
}

class MySqlStore implements DatabaseStore {
  mode: 'mysql' = 'mysql';
  mysqlConfigured = true;
  private pool!: mysql.Pool;

  private host: string;
  private port: number;
  private user: string;
  private password: string;
  private database: string;

  constructor() {
    this.host = (process.env.MYSQL_HOST || '').trim();
    this.port = Number(process.env.MYSQL_PORT || 3306);
    this.user = (process.env.MYSQL_USER || '').trim();
    this.password = process.env.MYSQL_PASSWORD || '';
    this.database = sanitizeDbName((process.env.MYSQL_DATABASE || 'taskman').trim());
  }

  async init(): Promise<void> {
    const isLoopback = ['127.0.0.1', 'localhost', '::1'].includes(this.host.toLowerCase());
    const useSsl = process.env.MYSQL_SSL === 'true';
    const allowPublicKeyRetrieval =
      process.env.MYSQL_ALLOW_PUBLIC_KEY_RETRIEVAL === 'true' ||
      (isLoopback && process.env.MYSQL_ALLOW_PUBLIC_KEY_RETRIEVAL !== 'false');

    const sslConfig = useSsl
      ? { rejectUnauthorized: process.env.MYSQL_SSL_REJECT_UNAUTHORIZED !== 'false' }
      : undefined;

    const adminConn = await mysql.createConnection({
      host: this.host,
      port: this.port,
      user: this.user,
      password: this.password,
      connectTimeout: 4000,
      ...(sslConfig ? { ssl: sslConfig } : {}),
      ...(allowPublicKeyRetrieval ? { allowPublicKeyRetrieval: true } : {}),
    });
    try {
      await adminConn.query(
        `CREATE DATABASE IF NOT EXISTS \`${this.database}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`
      );
    } finally {
      await adminConn.end();
    }

    this.pool = mysql.createPool({
      host: this.host,
      port: this.port,
      user: this.user,
      password: this.password,
      database: this.database,
      waitForConnections: true,
      connectionLimit: 10,
      timezone: 'Z',
      ...(sslConfig ? { ssl: sslConfig } : {}),
      ...(allowPublicKeyRetrieval ? { allowPublicKeyRetrieval: true } : {}),
    });

    await this.pool.query(`
      CREATE TABLE IF NOT EXISTS users (
        id VARCHAR(36) PRIMARY KEY,
        email VARCHAR(255) NOT NULL UNIQUE,
        name VARCHAR(150) NOT NULL,
        password_hash VARCHAR(255) NOT NULL,
        role ENUM('user', 'admin') NOT NULL DEFAULT 'user',
        is_active TINYINT(1) NOT NULL DEFAULT 1,
        ical_token VARCHAR(64) NOT NULL UNIQUE,
        created_at DATETIME NOT NULL,
        last_login_at DATETIME NULL
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    await this.pool.query(`
      CREATE TABLE IF NOT EXISTS sessions (
        id VARCHAR(36) PRIMARY KEY,
        user_id VARCHAR(36) NOT NULL,
        token_hash VARCHAR(64) NOT NULL UNIQUE,
        expires_at DATETIME NOT NULL,
        created_at DATETIME NOT NULL,
        ip_address VARCHAR(128) NOT NULL DEFAULT '',
        user_agent VARCHAR(255) NOT NULL DEFAULT '',
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    await this.pool.query(`
      CREATE TABLE IF NOT EXISTS password_reset_tokens (
        id VARCHAR(36) PRIMARY KEY,
        user_id VARCHAR(36) NOT NULL,
        token_hash VARCHAR(64) NOT NULL UNIQUE,
        expires_at DATETIME NOT NULL,
        used_at DATETIME NULL,
        created_at DATETIME NOT NULL,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    await this.pool.query(`
      CREATE TABLE IF NOT EXISTS task_lists (
        id VARCHAR(36) PRIMARY KEY,
        owner_id VARCHAR(36) NOT NULL,
        title VARCHAR(180) NOT NULL,
        description TEXT NOT NULL,
        color VARCHAR(32) NOT NULL DEFAULT '#2563EB',
        share_mode ENUM('private', 'shared_users', 'all_users') NOT NULL DEFAULT 'private',
        all_users_permission ENUM('viewer', 'editor') NOT NULL DEFAULT 'viewer',
        created_at DATETIME NOT NULL,
        updated_at DATETIME NOT NULL,
        FOREIGN KEY (owner_id) REFERENCES users(id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    await this.pool.query(`
      CREATE TABLE IF NOT EXISTS task_list_shares (
        id VARCHAR(36) PRIMARY KEY,
        list_id VARCHAR(36) NOT NULL,
        user_id VARCHAR(36) NOT NULL,
        permission ENUM('viewer', 'editor') NOT NULL DEFAULT 'viewer',
        UNIQUE KEY uniq_list_user (list_id, user_id),
        FOREIGN KEY (list_id) REFERENCES task_lists(id) ON DELETE CASCADE,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    await this.pool.query(`
      CREATE TABLE IF NOT EXISTS todos (
        id VARCHAR(36) PRIMARY KEY,
        list_id VARCHAR(36) NOT NULL,
        parent_id VARCHAR(36) NULL,
        title VARCHAR(255) NOT NULL,
        notes TEXT NOT NULL,
        start_date VARCHAR(10) NULL,
        start_time VARCHAR(5) NULL,
        duration_value DOUBLE NULL,
        duration_unit ENUM('hours', 'days') NOT NULL DEFAULT 'hours',
        repeat_frequency ENUM('none', 'daily', 'weekly', 'monthly', 'yearly') NOT NULL DEFAULT 'none',
        repeat_weekdays VARCHAR(64) NULL,
        repeat_month_days VARCHAR(128) NULL,
        repeat_year_month TINYINT NULL,
        repeat_year_day TINYINT NULL,
        repeat_year_dates TEXT NULL,
        repeat_end_count INT NULL,
        repeat_occurrence INT NOT NULL DEFAULT 1,
        repeat_spawned TINYINT(1) NOT NULL DEFAULT 0,
        completed TINYINT(1) NOT NULL DEFAULT 0,
        completed_by_user_id VARCHAR(36) NULL,
        completed_by_name VARCHAR(150) NULL,
        completed_at DATETIME NULL,
        created_by_user_id VARCHAR(36) NULL,
        sort_order INT NOT NULL DEFAULT 0,
        created_at DATETIME NOT NULL,
        updated_at DATETIME NOT NULL,
        INDEX idx_todos_list (list_id),
        INDEX idx_todos_parent (parent_id),
        FOREIGN KEY (list_id) REFERENCES task_lists(id) ON DELETE CASCADE,
        FOREIGN KEY (parent_id) REFERENCES todos(id) ON DELETE CASCADE,
        FOREIGN KEY (completed_by_user_id) REFERENCES users(id) ON DELETE SET NULL,
        FOREIGN KEY (created_by_user_id) REFERENCES users(id) ON DELETE SET NULL
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    const [colRows] = await this.pool.query<mysql.RowDataPacket[]>(
      `SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'todos'`,
      [this.database]
    );
    const existingCols = new Set(colRows.map((r) => String(r.COLUMN_NAME)));
    const todoMigrations: Array<{ col: string; ddl: string }> = [
      {
        col: 'repeat_frequency',
        ddl: "ALTER TABLE todos ADD COLUMN repeat_frequency ENUM('none', 'daily', 'weekly', 'monthly', 'yearly') NOT NULL DEFAULT 'none' AFTER duration_unit",
      },
      {
        col: 'repeat_weekdays',
        ddl: 'ALTER TABLE todos ADD COLUMN repeat_weekdays VARCHAR(64) NULL AFTER repeat_frequency',
      },
      {
        col: 'repeat_month_days',
        ddl: 'ALTER TABLE todos ADD COLUMN repeat_month_days VARCHAR(128) NULL AFTER repeat_weekdays',
      },
      {
        col: 'repeat_year_month',
        ddl: 'ALTER TABLE todos ADD COLUMN repeat_year_month TINYINT NULL AFTER repeat_month_days',
      },
      {
        col: 'repeat_year_day',
        ddl: 'ALTER TABLE todos ADD COLUMN repeat_year_day TINYINT NULL AFTER repeat_year_month',
      },
      {
        col: 'repeat_year_dates',
        ddl: 'ALTER TABLE todos ADD COLUMN repeat_year_dates TEXT NULL AFTER repeat_year_day',
      },
      {
        col: 'repeat_end_count',
        ddl: 'ALTER TABLE todos ADD COLUMN repeat_end_count INT NULL AFTER repeat_year_dates',
      },
      {
        col: 'repeat_occurrence',
        ddl: 'ALTER TABLE todos ADD COLUMN repeat_occurrence INT NOT NULL DEFAULT 1 AFTER repeat_end_count',
      },
      {
        col: 'repeat_spawned',
        ddl: 'ALTER TABLE todos ADD COLUMN repeat_spawned TINYINT(1) NOT NULL DEFAULT 0 AFTER repeat_occurrence',
      },
    ];
    for (const mig of todoMigrations) {
      if (!existingCols.has(mig.col)) {
        await this.pool.query(mig.ddl);
      }
    }
  }

  private mapUser(row: Record<string, unknown>): StoredUser {
    return {
      id: String(row.id),
      email: String(row.email),
      name: String(row.name),
      passwordHash: String(row.password_hash),
      role: (row.role === 'admin' ? 'admin' : 'user') as UserRole,
      isActive: Boolean(row.is_active),
      icalToken: String(row.ical_token),
      createdAt: fromDbDate(row.created_at),
      lastLoginAt: fromDbDateNullable(row.last_login_at),
    };
  }

  private toPublicUser(u: StoredUser): UserPublic {
    const { passwordHash: _ignored, ...pub } = u;
    return pub;
  }

  async countUsers(): Promise<number> {
    const [rows] = await this.pool.query<mysql.RowDataPacket[]>('SELECT COUNT(*) AS cnt FROM users');
    return Number(rows[0]?.cnt ?? 0);
  }

  async getUserByEmail(email: string): Promise<StoredUser | null> {
    const [rows] = await this.pool.query<mysql.RowDataPacket[]>(
      'SELECT * FROM users WHERE LOWER(email) = LOWER(?) LIMIT 1',
      [email.trim()]
    );
    return rows.length ? this.mapUser(rows[0]) : null;
  }

  async getUserById(id: string): Promise<StoredUser | null> {
    const [rows] = await this.pool.query<mysql.RowDataPacket[]>('SELECT * FROM users WHERE id = ? LIMIT 1', [id]);
    return rows.length ? this.mapUser(rows[0]) : null;
  }

  async getUserByIcalToken(token: string): Promise<UserPublic | null> {
    const [rows] = await this.pool.query<mysql.RowDataPacket[]>(
      'SELECT * FROM users WHERE ical_token = ? AND is_active = 1 LIMIT 1',
      [token]
    );
    return rows.length ? this.toPublicUser(this.mapUser(rows[0])) : null;
  }

  async listUsers(): Promise<UserPublic[]> {
    const [rows] = await this.pool.query<mysql.RowDataPacket[]>('SELECT * FROM users ORDER BY created_at ASC');
    return rows.map((r) => this.toPublicUser(this.mapUser(r)));
  }

  async listActiveUserDirectory(): Promise<Array<{ id: string; name: string; email: string }>> {
    const [rows] = await this.pool.query<mysql.RowDataPacket[]>(
      'SELECT id, name, email FROM users WHERE is_active = 1 ORDER BY name ASC'
    );
    return rows.map((r) => ({ id: String(r.id), name: String(r.name), email: String(r.email) }));
  }

  async createUser(input: CreateUserInput): Promise<UserPublic> {
    const id = crypto.randomUUID();
    const icalToken = generateToken(24);
    const createdAt = nowIso();
    await this.pool.query(
      `INSERT INTO users (id, email, name, password_hash, role, is_active, ical_token, created_at, last_login_at)
       VALUES (?, ?, ?, ?, ?, 1, ?, ?, NULL)`,
      [id, input.email.trim().toLowerCase(), input.name.trim(), input.passwordHash, input.role, icalToken, toMySqlDatetime(createdAt)]
    );
    const created = await this.getUserById(id);
    if (!created) throw new Error('Failed to create user');
    return this.toPublicUser(created);
  }

  async updateUser(
    id: string,
    patch: { role?: UserRole; isActive?: boolean; name?: string; passwordHash?: string; icalToken?: string; lastLoginAt?: string }
  ): Promise<UserPublic | null> {
    const sets: string[] = [];
    const params: unknown[] = [];
    if (patch.role !== undefined) {
      sets.push('role = ?');
      params.push(patch.role);
    }
    if (patch.isActive !== undefined) {
      sets.push('is_active = ?');
      params.push(patch.isActive ? 1 : 0);
    }
    if (patch.name !== undefined) {
      sets.push('name = ?');
      params.push(patch.name.trim());
    }
    if (patch.passwordHash !== undefined) {
      sets.push('password_hash = ?');
      params.push(patch.passwordHash);
    }
    if (patch.icalToken !== undefined) {
      sets.push('ical_token = ?');
      params.push(patch.icalToken);
    }
    if (patch.lastLoginAt !== undefined) {
      sets.push('last_login_at = ?');
      params.push(toMySqlDatetime(patch.lastLoginAt));
    }
    if (sets.length === 0) {
      const existing = await this.getUserById(id);
      return existing ? this.toPublicUser(existing) : null;
    }
    params.push(id);
    await this.pool.query(`UPDATE users SET ${sets.join(', ')} WHERE id = ?`, params);
    const updated = await this.getUserById(id);
    return updated ? this.toPublicUser(updated) : null;
  }

  async deleteUser(id: string): Promise<boolean> {
    const [res] = await this.pool.query<mysql.ResultSetHeader>('DELETE FROM users WHERE id = ?', [id]);
    return res.affectedRows > 0;
  }

  async createSession(userId: string, tokenHash: string, expiresAt: string, ipAddress: string, userAgent: string): Promise<void> {
    await this.pool.query(
      `INSERT INTO sessions (id, user_id, token_hash, expires_at, created_at, ip_address, user_agent)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [crypto.randomUUID(), userId, tokenHash, toMySqlDatetime(expiresAt), toMySqlDatetime(nowIso()), ipAddress.slice(0, 128), userAgent.slice(0, 255)]
    );
  }

  async getSessionUser(tokenHash: string): Promise<UserPublic | null> {
    const [rows] = await this.pool.query<mysql.RowDataPacket[]>(
      `SELECT u.* FROM sessions s
       INNER JOIN users u ON u.id = s.user_id
       WHERE s.token_hash = ? AND s.expires_at > UTC_TIMESTAMP() AND u.is_active = 1
       LIMIT 1`,
      [tokenHash]
    );
    return rows.length ? this.toPublicUser(this.mapUser(rows[0])) : null;
  }

  async deleteSession(tokenHash: string): Promise<void> {
    await this.pool.query('DELETE FROM sessions WHERE token_hash = ?', [tokenHash]);
  }

  async deleteUserSessions(userId: string): Promise<void> {
    await this.pool.query('DELETE FROM sessions WHERE user_id = ?', [userId]);
  }

  async createPasswordResetToken(userId: string, tokenHash: string, expiresAt: string): Promise<void> {
    await this.pool.query(
      `INSERT INTO password_reset_tokens (id, user_id, token_hash, expires_at, used_at, created_at)
       VALUES (?, ?, ?, ?, NULL, ?)`,
      [crypto.randomUUID(), userId, tokenHash, toMySqlDatetime(expiresAt), toMySqlDatetime(nowIso())]
    );
  }

  async consumePasswordResetToken(tokenHash: string): Promise<string | null> {
    const [rows] = await this.pool.query<mysql.RowDataPacket[]>(
      `SELECT id, user_id FROM password_reset_tokens
       WHERE token_hash = ? AND used_at IS NULL AND expires_at > UTC_TIMESTAMP()
       LIMIT 1`,
      [tokenHash]
    );
    if (!rows.length) return null;
    const tokenId = String(rows[0].id);
    const userId = String(rows[0].user_id);
    await this.pool.query('UPDATE password_reset_tokens SET used_at = UTC_TIMESTAMP() WHERE id = ?', [tokenId]);
    return userId;
  }

  async listAccessibleLists(userId: string): Promise<TaskList[]> {
    const [rows] = await this.pool.query<mysql.RowDataPacket[]>(
      `SELECT l.*, u.name AS owner_name, s.permission AS explicit_permission
       FROM task_lists l
       INNER JOIN users u ON u.id = l.owner_id
       LEFT JOIN task_list_shares s ON s.list_id = l.id AND s.user_id = ?
       WHERE l.owner_id = ? OR l.share_mode = 'all_users' OR s.user_id IS NOT NULL
       ORDER BY l.created_at ASC`,
      [userId, userId]
    );

    const ownedIds = rows.filter((r) => String(r.owner_id) === userId).map((r) => String(r.id));
    const sharesByList = new Map<string, TaskListShare[]>();
    if (ownedIds.length > 0) {
      const placeholders = ownedIds.map(() => '?').join(',');
      const [shareRows] = await this.pool.query<mysql.RowDataPacket[]>(
        `SELECT s.id, s.list_id, s.user_id, s.permission, u.email AS user_email, u.name AS user_name
         FROM task_list_shares s
         INNER JOIN users u ON u.id = s.user_id
         WHERE s.list_id IN (${placeholders})`,
        ownedIds
      );
      for (const sr of shareRows) {
        const lid = String(sr.list_id);
        const list = sharesByList.get(lid) || [];
        list.push({
          id: String(sr.id),
          listId: lid,
          userId: String(sr.user_id),
          userEmail: String(sr.user_email),
          userName: String(sr.user_name),
          permission: (sr.permission === 'editor' ? 'editor' : 'viewer') as SharePermission,
        });
        sharesByList.set(lid, list);
      }
    }

    return rows.map((r) => {
      const isOwner = String(r.owner_id) === userId;
      const myPermission: 'owner' | SharePermission = isOwner
        ? 'owner'
        : r.explicit_permission === 'editor' || r.explicit_permission === 'viewer'
          ? (r.explicit_permission as SharePermission)
          : ((r.all_users_permission === 'editor' ? 'editor' : 'viewer') as SharePermission);

      return {
        id: String(r.id),
        ownerId: String(r.owner_id),
        ownerName: String(r.owner_name),
        title: String(r.title),
        description: String(r.description || ''),
        color: String(r.color || '#2563EB'),
        shareMode: (r.share_mode as ShareMode) || 'private',
        allUsersPermission: (r.all_users_permission === 'editor' ? 'editor' : 'viewer') as SharePermission,
        createdAt: fromDbDate(r.created_at),
        updatedAt: fromDbDate(r.updated_at),
        myPermission,
        shares: isOwner ? sharesByList.get(String(r.id)) || [] : undefined,
      };
    });
  }

  async getListForUser(listId: string, userId: string): Promise<TaskList | null> {
    const lists = await this.listAccessibleLists(userId);
    return lists.find((l) => l.id === listId) || null;
  }

  async createList(input: CreateListInput): Promise<TaskList> {
    const id = crypto.randomUUID();
    const ts = toMySqlDatetime(nowIso());
    await this.pool.query(
      `INSERT INTO task_lists (id, owner_id, title, description, color, share_mode, all_users_permission, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [id, input.ownerId, input.title.trim(), input.description.trim(), input.color, input.shareMode, input.allUsersPermission, ts, ts]
    );
    const list = await this.getListForUser(id, input.ownerId);
    if (!list) throw new Error('Failed to load created list');
    return list;
  }

  async updateList(listId: string, input: UpdateListInput): Promise<TaskList | null> {
    const sets: string[] = [];
    const params: unknown[] = [];
    if (input.title !== undefined) {
      sets.push('title = ?');
      params.push(input.title.trim());
    }
    if (input.description !== undefined) {
      sets.push('description = ?');
      params.push(input.description.trim());
    }
    if (input.color !== undefined) {
      sets.push('color = ?');
      params.push(input.color);
    }
    if (input.shareMode !== undefined) {
      sets.push('share_mode = ?');
      params.push(input.shareMode);
    }
    if (input.allUsersPermission !== undefined) {
      sets.push('all_users_permission = ?');
      params.push(input.allUsersPermission);
    }
    sets.push('updated_at = ?');
    params.push(toMySqlDatetime(nowIso()));
    params.push(listId);
    await this.pool.query(`UPDATE task_lists SET ${sets.join(', ')} WHERE id = ?`, params);

    const [rows] = await this.pool.query<mysql.RowDataPacket[]>('SELECT owner_id FROM task_lists WHERE id = ? LIMIT 1', [listId]);
    if (!rows.length) return null;
    return this.getListForUser(listId, String(rows[0].owner_id));
  }

  async deleteList(listId: string): Promise<boolean> {
    const [res] = await this.pool.query<mysql.ResultSetHeader>('DELETE FROM task_lists WHERE id = ?', [listId]);
    return res.affectedRows > 0;
  }

  async replaceListShares(
    listId: string,
    shares: Array<{ userId: string; permission: SharePermission }>
  ): Promise<TaskListShare[]> {
    await this.pool.query('DELETE FROM task_list_shares WHERE list_id = ?', [listId]);
    for (const share of shares) {
      await this.pool.query(
        'INSERT INTO task_list_shares (id, list_id, user_id, permission) VALUES (?, ?, ?, ?)',
        [crypto.randomUUID(), listId, share.userId, share.permission]
      );
    }
    const [rows] = await this.pool.query<mysql.RowDataPacket[]>(
      `SELECT s.id, s.list_id, s.user_id, s.permission, u.email AS user_email, u.name AS user_name
       FROM task_list_shares s
       INNER JOIN users u ON u.id = s.user_id
       WHERE s.list_id = ?`,
      [listId]
    );
    return rows.map((sr) => ({
      id: String(sr.id),
      listId: String(sr.list_id),
      userId: String(sr.user_id),
      userEmail: String(sr.user_email),
      userName: String(sr.user_name),
      permission: (sr.permission === 'editor' ? 'editor' : 'viewer') as SharePermission,
    }));
  }

  async removeListShare(listId: string, targetUserId: string): Promise<boolean> {
    const [res] = await this.pool.query<mysql.ResultSetHeader>(
      'DELETE FROM task_list_shares WHERE list_id = ? AND user_id = ?',
      [listId, targetUserId]
    );
    return res.affectedRows > 0;
  }

  private parseJsonArray(val: unknown): unknown[] {
    if (Array.isArray(val)) return val;
    if (typeof val === 'string' && val.trim()) {
      try {
        const parsed = JSON.parse(val);
        return Array.isArray(parsed) ? parsed : [];
      } catch {
        return val.split(',').map((s) => s.trim()).filter(Boolean);
      }
    }
    return [];
  }

  private mapTodo(row: Record<string, unknown>): TodoItem {
    const rawFreq = row.repeat_frequency;
    const repeatFrequency: RepeatFrequency =
      rawFreq === 'daily' || rawFreq === 'weekly' || rawFreq === 'monthly' || rawFreq === 'yearly'
        ? rawFreq
        : 'none';
    const rawYearMonth =
      row.repeat_year_month !== null && row.repeat_year_month !== undefined ? Number(row.repeat_year_month) : null;
    const rawYearDay =
      row.repeat_year_day !== null && row.repeat_year_day !== undefined ? Number(row.repeat_year_day) : null;
    const repeatYearDates = normalizeYearDates(
      this.parseJsonArray(row.repeat_year_dates),
      rawYearMonth,
      rawYearDay
    );
    const repeatYearMonth =
      rawYearMonth ?? (repeatYearDates[0] ? Number(repeatYearDates[0].split('-')[0]) : null);
    const repeatYearDay =
      rawYearDay ?? (repeatYearDates[0] ? Number(repeatYearDates[0].split('-')[1]) : null);
    return {
      id: String(row.id),
      listId: String(row.list_id),
      parentId: row.parent_id ? String(row.parent_id) : null,
      title: String(row.title),
      notes: String(row.notes || ''),
      startDate: row.start_date ? String(row.start_date) : null,
      startTime: row.start_time ? String(row.start_time) : null,
      durationValue: row.duration_value !== null && row.duration_value !== undefined ? Number(row.duration_value) : null,
      durationUnit: (row.duration_unit === 'days' ? 'days' : 'hours') as DurationUnit,
      repeatFrequency,
      repeatWeekdays: normalizeWeekdays(this.parseJsonArray(row.repeat_weekdays)),
      repeatMonthDays: normalizeMonthDays(this.parseJsonArray(row.repeat_month_days)),
      repeatYearMonth,
      repeatYearDay,
      repeatYearDates,
      repeatEndCount: row.repeat_end_count !== null && row.repeat_end_count !== undefined ? Number(row.repeat_end_count) : null,
      repeatOccurrence: row.repeat_occurrence !== null && row.repeat_occurrence !== undefined ? Math.max(1, Number(row.repeat_occurrence)) : 1,
      repeatSpawned: Boolean(row.repeat_spawned),
      completed: Boolean(row.completed),
      completedByUserId: row.completed_by_user_id ? String(row.completed_by_user_id) : null,
      completedByName: row.completed_by_name ? String(row.completed_by_name) : null,
      completedAt: fromDbDateNullable(row.completed_at),
      createdByUserId: row.created_by_user_id ? String(row.created_by_user_id) : null,
      createdByName: row.created_by_name ? String(row.created_by_name) : null,
      sortOrder: Number(row.sort_order ?? 0),
      createdAt: fromDbDate(row.created_at),
      updatedAt: fromDbDate(row.updated_at),
    };
  }

  async listTodosByListIds(listIds: string[]): Promise<TodoItem[]> {
    if (listIds.length === 0) return [];
    const placeholders = listIds.map(() => '?').join(',');
    const [rows] = await this.pool.query<mysql.RowDataPacket[]>(
      `SELECT t.*, cu.name AS created_by_name
       FROM todos t
       LEFT JOIN users cu ON cu.id = t.created_by_user_id
       WHERE t.list_id IN (${placeholders})
       ORDER BY t.sort_order ASC, t.created_at ASC`,
      listIds
    );
    return rows.map((r) => this.mapTodo(r));
  }

  async getTodoById(todoId: string): Promise<TodoItem | null> {
    const [rows] = await this.pool.query<mysql.RowDataPacket[]>(
      `SELECT t.*, cu.name AS created_by_name
       FROM todos t
       LEFT JOIN users cu ON cu.id = t.created_by_user_id
       WHERE t.id = ? LIMIT 1`,
      [todoId]
    );
    return rows.length ? this.mapTodo(rows[0]) : null;
  }

  async createTodo(input: CreateTodoInput): Promise<TodoItem> {
    const id = input.id || crypto.randomUUID();
    const ts = toMySqlDatetime(nowIso());
    const rec = normalizeRecurrenceRule({
      repeatFrequency: input.repeatFrequency,
      repeatWeekdays: input.repeatWeekdays,
      repeatMonthDays: input.repeatMonthDays,
      repeatYearMonth: input.repeatYearMonth,
      repeatYearDay: input.repeatYearDay,
      repeatYearDates: input.repeatYearDates,
      repeatEndCount: input.repeatEndCount,
    });
    const repeatOccurrence =
      input.repeatOccurrence && Number.isInteger(input.repeatOccurrence) && input.repeatOccurrence >= 1
        ? input.repeatOccurrence
        : 1;
    const repeatSpawned = input.repeatSpawned ? 1 : 0;

    await this.pool.query(
      `INSERT INTO todos (
        id, list_id, parent_id, title, notes, start_date, start_time,
        duration_value, duration_unit,
        repeat_frequency, repeat_weekdays, repeat_month_days, repeat_year_month,
        repeat_year_day, repeat_year_dates, repeat_end_count, repeat_occurrence, repeat_spawned,
        completed, completed_by_user_id, completed_by_name,
        completed_at, created_by_user_id, sort_order, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, NULL, NULL, NULL, ?, ?, ?, ?)`,
      [
        id,
        input.listId,
        input.parentId,
        input.title.trim(),
        input.notes.trim(),
        input.startDate,
        input.startTime,
        input.durationValue,
        input.durationUnit,
        rec.repeatFrequency,
        rec.repeatWeekdays.length ? JSON.stringify(rec.repeatWeekdays) : null,
        rec.repeatMonthDays.length ? JSON.stringify(rec.repeatMonthDays) : null,
        rec.repeatYearMonth,
        rec.repeatYearDay,
        rec.repeatYearDates.length ? JSON.stringify(rec.repeatYearDates) : null,
        rec.repeatEndCount,
        repeatOccurrence,
        repeatSpawned,
        input.createdByUserId,
        input.sortOrder ?? 0,
        ts,
        ts,
      ]
    );
    const created = await this.getTodoById(id);
    if (!created) throw new Error('Failed to create todo');
    return created;
  }

  async updateTodo(todoId: string, input: UpdateTodoInput): Promise<TodoItem | null> {
    const sets: string[] = [];
    const params: unknown[] = [];
    if (input.parentId !== undefined) {
      sets.push('parent_id = ?');
      params.push(input.parentId);
    }
    if (input.title !== undefined) {
      sets.push('title = ?');
      params.push(input.title.trim());
    }
    if (input.notes !== undefined) {
      sets.push('notes = ?');
      params.push(input.notes.trim());
    }
    if (input.startDate !== undefined) {
      sets.push('start_date = ?');
      params.push(input.startDate);
    }
    if (input.startTime !== undefined) {
      sets.push('start_time = ?');
      params.push(input.startTime);
    }
    if (input.durationValue !== undefined) {
      sets.push('duration_value = ?');
      params.push(input.durationValue);
    }
    if (input.durationUnit !== undefined) {
      sets.push('duration_unit = ?');
      params.push(input.durationUnit);
    }
    if (
      input.repeatFrequency !== undefined ||
      input.repeatWeekdays !== undefined ||
      input.repeatMonthDays !== undefined ||
      input.repeatYearMonth !== undefined ||
      input.repeatYearDay !== undefined ||
      input.repeatYearDates !== undefined ||
      input.repeatEndCount !== undefined
    ) {
      const existing = await this.getTodoById(todoId);
      const rec = normalizeRecurrenceRule({
        repeatFrequency: input.repeatFrequency !== undefined ? input.repeatFrequency : existing?.repeatFrequency,
        repeatWeekdays: input.repeatWeekdays !== undefined ? input.repeatWeekdays : existing?.repeatWeekdays,
        repeatMonthDays: input.repeatMonthDays !== undefined ? input.repeatMonthDays : existing?.repeatMonthDays,
        repeatYearMonth: input.repeatYearMonth !== undefined ? input.repeatYearMonth : existing?.repeatYearMonth,
        repeatYearDay: input.repeatYearDay !== undefined ? input.repeatYearDay : existing?.repeatYearDay,
        repeatYearDates: input.repeatYearDates !== undefined ? input.repeatYearDates : existing?.repeatYearDates,
        repeatEndCount: input.repeatEndCount !== undefined ? input.repeatEndCount : existing?.repeatEndCount,
      });
      sets.push('repeat_frequency = ?');
      params.push(rec.repeatFrequency);
      sets.push('repeat_weekdays = ?');
      params.push(rec.repeatWeekdays.length ? JSON.stringify(rec.repeatWeekdays) : null);
      sets.push('repeat_month_days = ?');
      params.push(rec.repeatMonthDays.length ? JSON.stringify(rec.repeatMonthDays) : null);
      sets.push('repeat_year_month = ?');
      params.push(rec.repeatYearMonth);
      sets.push('repeat_year_day = ?');
      params.push(rec.repeatYearDay);
      sets.push('repeat_year_dates = ?');
      params.push(rec.repeatYearDates.length ? JSON.stringify(rec.repeatYearDates) : null);
      sets.push('repeat_end_count = ?');
      params.push(rec.repeatEndCount);
    }
    if (input.sortOrder !== undefined) {
      sets.push('sort_order = ?');
      params.push(input.sortOrder);
    }
    sets.push('updated_at = ?');
    params.push(toMySqlDatetime(nowIso()));
    params.push(todoId);
    await this.pool.query(`UPDATE todos SET ${sets.join(', ')} WHERE id = ?`, params);
    return this.getTodoById(todoId);
  }

  async setTodoCompleted(
    todoId: string,
    completed: boolean,
    actorId: string | null,
    actorName: string | null,
    nextTodoId?: string
  ): Promise<{ todo: TodoItem | null; nextTodo: TodoItem | null }> {
    const existing = await this.getTodoById(todoId);
    if (!existing) return { todo: null, nextTodo: null };

    const ts = toMySqlDatetime(nowIso());
    let nextTodo: TodoItem | null = null;

    if (completed) {
      const spawn = shouldSpawnNextOccurrence(existing);
      await this.pool.query(
        `UPDATE todos
         SET completed = 1, completed_by_user_id = ?, completed_by_name = ?, completed_at = ?, repeat_spawned = ?, updated_at = ?
         WHERE id = ?`,
        [actorId, actorName, ts, spawn || existing.repeatSpawned ? 1 : 0, ts, todoId]
      );

      if (spawn) {
        const nextDate = computeNextRepeatDate(existing);
        nextTodo = await this.createTodo({
          id: nextTodoId,
          listId: existing.listId,
          parentId: existing.parentId,
          title: existing.title,
          notes: existing.notes,
          startDate: nextDate,
          startTime: existing.startTime,
          durationValue: existing.durationValue,
          durationUnit: existing.durationUnit,
          repeatFrequency: existing.repeatFrequency,
          repeatWeekdays: existing.repeatWeekdays,
          repeatMonthDays: existing.repeatMonthDays,
          repeatYearMonth: existing.repeatYearMonth,
          repeatYearDay: existing.repeatYearDay,
          repeatYearDates: existing.repeatYearDates,
          repeatEndCount: existing.repeatEndCount,
          repeatOccurrence: existing.repeatOccurrence + 1,
          repeatSpawned: false,
          createdByUserId: existing.createdByUserId || actorId || '',
          sortOrder: existing.sortOrder,
        });
      }
    } else {
      await this.pool.query(
        `UPDATE todos
         SET completed = 0, completed_by_user_id = NULL, completed_by_name = NULL, completed_at = NULL, updated_at = ?
         WHERE id = ?`,
        [ts, todoId]
      );
    }

    const updated = await this.getTodoById(todoId);
    return { todo: updated, nextTodo };
  }

  async deleteTodoCascade(todoId: string): Promise<number> {
    const target = await this.getTodoById(todoId);
    if (!target) return 0;
    const allInList = await this.listTodosByListIds([target.listId]);
    const descendants = collectDescendantIds(allInList, todoId);
    const totalCount = 1 + descendants.size;
    await this.pool.query('DELETE FROM todos WHERE id = ?', [todoId]);
    return totalCount;
  }

  async getStats(): Promise<{ users: number; lists: number; todos: number; completedTodos: number }> {
    const [u] = await this.pool.query<mysql.RowDataPacket[]>('SELECT COUNT(*) AS cnt FROM users');
    const [l] = await this.pool.query<mysql.RowDataPacket[]>('SELECT COUNT(*) AS cnt FROM task_lists');
    const [t] = await this.pool.query<mysql.RowDataPacket[]>(
      'SELECT COUNT(*) AS cnt, SUM(CASE WHEN completed = 1 THEN 1 ELSE 0 END) AS done_cnt FROM todos'
    );
    return {
      users: Number(u[0]?.cnt ?? 0),
      lists: Number(l[0]?.cnt ?? 0),
      todos: Number(t[0]?.cnt ?? 0),
      completedTodos: Number(t[0]?.done_cnt ?? 0),
    };
  }
}

interface LocalStoreData {
  users: StoredUser[];
  sessions: StoredSession[];
  passwordResetTokens: StoredResetToken[];
  taskLists: Array<{
    id: string;
    ownerId: string;
    title: string;
    description: string;
    color: string;
    shareMode: ShareMode;
    allUsersPermission: SharePermission;
    createdAt: string;
    updatedAt: string;
  }>;
  taskListShares: Array<{
    id: string;
    listId: string;
    userId: string;
    permission: SharePermission;
  }>;
  todos: TodoItem[];
}

class LocalFileStore implements DatabaseStore {
  mode: 'local-fallback' = 'local-fallback';
  mysqlConfigured: boolean;
  private filePath: string;
  private data: LocalStoreData = {
    users: [],
    sessions: [],
    passwordResetTokens: [],
    taskLists: [],
    taskListShares: [],
    todos: [],
  };

  constructor(mysqlConfigured: boolean) {
    this.mysqlConfigured = mysqlConfigured;
    this.filePath = path.resolve(process.cwd(), 'data', 'taskman-store.json');
  }

  async init(): Promise<void> {
    fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
    if (fs.existsSync(this.filePath)) {
      try {
        const raw = fs.readFileSync(this.filePath, 'utf8');
        const parsed = JSON.parse(raw) as Partial<LocalStoreData>;
        this.data = {
          users: parsed.users || [],
          sessions: parsed.sessions || [],
          passwordResetTokens: parsed.passwordResetTokens || [],
          taskLists: parsed.taskLists || [],
          taskListShares: parsed.taskListShares || [],
          todos: parsed.todos || [],
        };
      } catch {
        this.save();
      }
    } else {
      this.save();
    }
  }

  private save(): void {
    const tmp = `${this.filePath}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(this.data, null, 2), 'utf8');
    fs.renameSync(tmp, this.filePath);
  }

  private toPublicUser(u: StoredUser): UserPublic {
    const { passwordHash: _ignored, ...pub } = u;
    return pub;
  }

  async countUsers(): Promise<number> {
    return this.data.users.length;
  }

  async getUserByEmail(email: string): Promise<StoredUser | null> {
    const target = email.trim().toLowerCase();
    return this.data.users.find((u) => u.email.toLowerCase() === target) || null;
  }

  async getUserById(id: string): Promise<StoredUser | null> {
    return this.data.users.find((u) => u.id === id) || null;
  }

  async getUserByIcalToken(token: string): Promise<UserPublic | null> {
    const u = this.data.users.find((x) => x.icalToken === token && x.isActive);
    return u ? this.toPublicUser(u) : null;
  }

  async listUsers(): Promise<UserPublic[]> {
    return this.data.users.map((u) => this.toPublicUser(u));
  }

  async listActiveUserDirectory(): Promise<Array<{ id: string; name: string; email: string }>> {
    return this.data.users
      .filter((u) => u.isActive)
      .map((u) => ({ id: u.id, name: u.name, email: u.email }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }

  async createUser(input: CreateUserInput): Promise<UserPublic> {
    const user: StoredUser = {
      id: crypto.randomUUID(),
      email: input.email.trim().toLowerCase(),
      name: input.name.trim(),
      passwordHash: input.passwordHash,
      role: input.role,
      isActive: true,
      icalToken: generateToken(24),
      createdAt: nowIso(),
      lastLoginAt: null,
    };
    this.data.users.push(user);
    this.save();
    return this.toPublicUser(user);
  }

  async updateUser(
    id: string,
    patch: { role?: UserRole; isActive?: boolean; name?: string; passwordHash?: string; icalToken?: string; lastLoginAt?: string }
  ): Promise<UserPublic | null> {
    const u = this.data.users.find((x) => x.id === id);
    if (!u) return null;
    if (patch.role !== undefined) u.role = patch.role;
    if (patch.isActive !== undefined) u.isActive = patch.isActive;
    if (patch.name !== undefined) u.name = patch.name.trim();
    if (patch.passwordHash !== undefined) u.passwordHash = patch.passwordHash;
    if (patch.icalToken !== undefined) u.icalToken = patch.icalToken;
    if (patch.lastLoginAt !== undefined) u.lastLoginAt = patch.lastLoginAt;
    this.save();
    return this.toPublicUser(u);
  }

  async deleteUser(id: string): Promise<boolean> {
    const before = this.data.users.length;
    this.data.users = this.data.users.filter((u) => u.id !== id);
    if (this.data.users.length === before) return false;
    this.data.sessions = this.data.sessions.filter((s) => s.userId !== id);
    this.data.passwordResetTokens = this.data.passwordResetTokens.filter((t) => t.userId !== id);
    const ownedListIds = new Set(this.data.taskLists.filter((l) => l.ownerId === id).map((l) => l.id));
    this.data.taskLists = this.data.taskLists.filter((l) => l.ownerId !== id);
    this.data.taskListShares = this.data.taskListShares.filter((s) => s.userId !== id && !ownedListIds.has(s.listId));
    this.data.todos = this.data.todos.filter((t) => !ownedListIds.has(t.listId));
    for (const t of this.data.todos) {
      if (t.completedByUserId === id) t.completedByUserId = null;
      if (t.createdByUserId === id) t.createdByUserId = null;
    }
    this.save();
    return true;
  }

  async createSession(userId: string, tokenHash: string, expiresAt: string, ipAddress: string, userAgent: string): Promise<void> {
    this.data.sessions.push({
      id: crypto.randomUUID(),
      userId,
      tokenHash,
      expiresAt,
      createdAt: nowIso(),
      ipAddress,
      userAgent,
    });
    this.save();
  }

  async getSessionUser(tokenHash: string): Promise<UserPublic | null> {
    const now = Date.now();
    const sess = this.data.sessions.find((s) => s.tokenHash === tokenHash && new Date(s.expiresAt).getTime() > now);
    if (!sess) return null;
    const u = this.data.users.find((x) => x.id === sess.userId && x.isActive);
    return u ? this.toPublicUser(u) : null;
  }

  async deleteSession(tokenHash: string): Promise<void> {
    this.data.sessions = this.data.sessions.filter((s) => s.tokenHash !== tokenHash);
    this.save();
  }

  async deleteUserSessions(userId: string): Promise<void> {
    this.data.sessions = this.data.sessions.filter((s) => s.userId !== userId);
    this.save();
  }

  async createPasswordResetToken(userId: string, tokenHash: string, expiresAt: string): Promise<void> {
    this.data.passwordResetTokens.push({
      id: crypto.randomUUID(),
      userId,
      tokenHash,
      expiresAt,
      usedAt: null,
      createdAt: nowIso(),
    });
    this.save();
  }

  async consumePasswordResetToken(tokenHash: string): Promise<string | null> {
    const now = Date.now();
    const row = this.data.passwordResetTokens.find(
      (t) => t.tokenHash === tokenHash && !t.usedAt && new Date(t.expiresAt).getTime() > now
    );
    if (!row) return null;
    row.usedAt = nowIso();
    this.save();
    return row.userId;
  }

  async listAccessibleLists(userId: string): Promise<TaskList[]> {
    const userById = new Map(this.data.users.map((u) => [u.id, u]));
    const out: TaskList[] = [];

    for (const l of this.data.taskLists) {
      const isOwner = l.ownerId === userId;
      const explicitShare = this.data.taskListShares.find((s) => s.listId === l.id && s.userId === userId);
      const accessible = isOwner || l.shareMode === 'all_users' || Boolean(explicitShare);
      if (!accessible) continue;

      const owner = userById.get(l.ownerId);
      const myPermission: 'owner' | SharePermission = isOwner
        ? 'owner'
        : explicitShare
          ? explicitShare.permission
          : l.allUsersPermission;

      const shares: TaskListShare[] | undefined = isOwner
        ? this.data.taskListShares
            .filter((s) => s.listId === l.id)
            .map((s) => {
              const u = userById.get(s.userId);
              return {
                id: s.id,
                listId: s.listId,
                userId: s.userId,
                userEmail: u?.email || '',
                userName: u?.name || 'User',
                permission: s.permission,
              };
            })
        : undefined;

      out.push({
        id: l.id,
        ownerId: l.ownerId,
        ownerName: owner?.name || 'User',
        title: l.title,
        description: l.description,
        color: l.color,
        shareMode: l.shareMode,
        allUsersPermission: l.allUsersPermission,
        createdAt: l.createdAt,
        updatedAt: l.updatedAt,
        myPermission,
        shares,
      });
    }
    return out;
  }

  async getListForUser(listId: string, userId: string): Promise<TaskList | null> {
    const lists = await this.listAccessibleLists(userId);
    return lists.find((l) => l.id === listId) || null;
  }

  async createList(input: CreateListInput): Promise<TaskList> {
    const id = crypto.randomUUID();
    const ts = nowIso();
    this.data.taskLists.push({
      id,
      ownerId: input.ownerId,
      title: input.title.trim(),
      description: input.description.trim(),
      color: input.color,
      shareMode: input.shareMode,
      allUsersPermission: input.allUsersPermission,
      createdAt: ts,
      updatedAt: ts,
    });
    this.save();
    const list = await this.getListForUser(id, input.ownerId);
    if (!list) throw new Error('Failed to create list');
    return list;
  }

  async updateList(listId: string, input: UpdateListInput): Promise<TaskList | null> {
    const l = this.data.taskLists.find((x) => x.id === listId);
    if (!l) return null;
    if (input.title !== undefined) l.title = input.title.trim();
    if (input.description !== undefined) l.description = input.description.trim();
    if (input.color !== undefined) l.color = input.color;
    if (input.shareMode !== undefined) l.shareMode = input.shareMode;
    if (input.allUsersPermission !== undefined) l.allUsersPermission = input.allUsersPermission;
    l.updatedAt = nowIso();
    this.save();
    return this.getListForUser(listId, l.ownerId);
  }

  async deleteList(listId: string): Promise<boolean> {
    const before = this.data.taskLists.length;
    this.data.taskLists = this.data.taskLists.filter((l) => l.id !== listId);
    if (this.data.taskLists.length === before) return false;
    this.data.taskListShares = this.data.taskListShares.filter((s) => s.listId !== listId);
    this.data.todos = this.data.todos.filter((t) => t.listId !== listId);
    this.save();
    return true;
  }

  async replaceListShares(
    listId: string,
    shares: Array<{ userId: string; permission: SharePermission }>
  ): Promise<TaskListShare[]> {
    this.data.taskListShares = this.data.taskListShares.filter((s) => s.listId !== listId);
    for (const share of shares) {
      this.data.taskListShares.push({
        id: crypto.randomUUID(),
        listId,
        userId: share.userId,
        permission: share.permission,
      });
    }
    this.save();
    const userById = new Map(this.data.users.map((u) => [u.id, u]));
    return this.data.taskListShares
      .filter((s) => s.listId === listId)
      .map((s) => {
        const u = userById.get(s.userId);
        return {
          id: s.id,
          listId: s.listId,
          userId: s.userId,
          userEmail: u?.email || '',
          userName: u?.name || 'User',
          permission: s.permission,
        };
      });
  }

  async removeListShare(listId: string, targetUserId: string): Promise<boolean> {
    const before = this.data.taskListShares.length;
    this.data.taskListShares = this.data.taskListShares.filter(
      (s) => !(s.listId === listId && s.userId === targetUserId)
    );
    if (this.data.taskListShares.length === before) return false;
    this.save();
    return true;
  }

  private normalizeLocalTodo(t: TodoItem, creatorName: string | null): TodoItem {
    const rawFreq = t.repeatFrequency;
    const repeatFrequency: RepeatFrequency =
      rawFreq === 'daily' || rawFreq === 'weekly' || rawFreq === 'monthly' || rawFreq === 'yearly'
        ? rawFreq
        : 'none';
    const repeatYearDates = normalizeYearDates(t.repeatYearDates, t.repeatYearMonth, t.repeatYearDay);
    const repeatYearMonth =
      t.repeatYearMonth ?? (repeatYearDates[0] ? Number(repeatYearDates[0].split('-')[0]) : null);
    const repeatYearDay =
      t.repeatYearDay ?? (repeatYearDates[0] ? Number(repeatYearDates[0].split('-')[1]) : null);
    return {
      ...t,
      repeatFrequency,
      repeatWeekdays: normalizeWeekdays(t.repeatWeekdays),
      repeatMonthDays: normalizeMonthDays(t.repeatMonthDays),
      repeatYearMonth,
      repeatYearDay,
      repeatYearDates,
      repeatEndCount: t.repeatEndCount ?? null,
      repeatOccurrence: t.repeatOccurrence && t.repeatOccurrence >= 1 ? t.repeatOccurrence : 1,
      repeatSpawned: Boolean(t.repeatSpawned),
      createdByName: creatorName ?? t.createdByName,
    };
  }

  async listTodosByListIds(listIds: string[]): Promise<TodoItem[]> {
    const allowed = new Set(listIds);
    const userById = new Map(this.data.users.map((u) => [u.id, u]));
    return this.data.todos
      .filter((t) => allowed.has(t.listId))
      .map((t) => this.normalizeLocalTodo(t, t.createdByUserId ? userById.get(t.createdByUserId)?.name || null : null))
      .sort((a, b) => a.sortOrder - b.sortOrder || a.createdAt.localeCompare(b.createdAt));
  }

  async getTodoById(todoId: string): Promise<TodoItem | null> {
    const t = this.data.todos.find((x) => x.id === todoId);
    if (!t) return null;
    const creator = t.createdByUserId ? this.data.users.find((u) => u.id === t.createdByUserId) : null;
    return this.normalizeLocalTodo(t, creator?.name || null);
  }

  async createTodo(input: CreateTodoInput): Promise<TodoItem> {
    const creator = this.data.users.find((u) => u.id === input.createdByUserId);
    const ts = nowIso();
    const rec = normalizeRecurrenceRule({
      repeatFrequency: input.repeatFrequency,
      repeatWeekdays: input.repeatWeekdays,
      repeatMonthDays: input.repeatMonthDays,
      repeatYearMonth: input.repeatYearMonth,
      repeatYearDay: input.repeatYearDay,
      repeatYearDates: input.repeatYearDates,
      repeatEndCount: input.repeatEndCount,
    });
    const item: TodoItem = {
      id: input.id || crypto.randomUUID(),
      listId: input.listId,
      parentId: input.parentId,
      title: input.title.trim(),
      notes: input.notes.trim(),
      startDate: input.startDate,
      startTime: input.startTime,
      durationValue: input.durationValue,
      durationUnit: input.durationUnit,
      repeatFrequency: rec.repeatFrequency,
      repeatWeekdays: rec.repeatWeekdays,
      repeatMonthDays: rec.repeatMonthDays,
      repeatYearMonth: rec.repeatYearMonth,
      repeatYearDay: rec.repeatYearDay,
      repeatYearDates: rec.repeatYearDates,
      repeatEndCount: rec.repeatEndCount,
      repeatOccurrence: input.repeatOccurrence && input.repeatOccurrence >= 1 ? input.repeatOccurrence : 1,
      repeatSpawned: Boolean(input.repeatSpawned),
      completed: false,
      completedByUserId: null,
      completedByName: null,
      completedAt: null,
      createdByUserId: input.createdByUserId,
      createdByName: creator?.name || null,
      sortOrder: input.sortOrder ?? 0,
      createdAt: ts,
      updatedAt: ts,
    };
    this.data.todos.push(item);
    this.save();
    return item;
  }

  async updateTodo(todoId: string, input: UpdateTodoInput): Promise<TodoItem | null> {
    const t = this.data.todos.find((x) => x.id === todoId);
    if (!t) return null;
    if (input.parentId !== undefined) t.parentId = input.parentId;
    if (input.title !== undefined) t.title = input.title.trim();
    if (input.notes !== undefined) t.notes = input.notes.trim();
    if (input.startDate !== undefined) t.startDate = input.startDate;
    if (input.startTime !== undefined) t.startTime = input.startTime;
    if (input.durationValue !== undefined) t.durationValue = input.durationValue;
    if (input.durationUnit !== undefined) t.durationUnit = input.durationUnit;
    if (
      input.repeatFrequency !== undefined ||
      input.repeatWeekdays !== undefined ||
      input.repeatMonthDays !== undefined ||
      input.repeatYearMonth !== undefined ||
      input.repeatYearDay !== undefined ||
      input.repeatYearDates !== undefined ||
      input.repeatEndCount !== undefined
    ) {
      const rec = normalizeRecurrenceRule({
        repeatFrequency: input.repeatFrequency !== undefined ? input.repeatFrequency : t.repeatFrequency,
        repeatWeekdays: input.repeatWeekdays !== undefined ? input.repeatWeekdays : t.repeatWeekdays,
        repeatMonthDays: input.repeatMonthDays !== undefined ? input.repeatMonthDays : t.repeatMonthDays,
        repeatYearMonth: input.repeatYearMonth !== undefined ? input.repeatYearMonth : t.repeatYearMonth,
        repeatYearDay: input.repeatYearDay !== undefined ? input.repeatYearDay : t.repeatYearDay,
        repeatYearDates: input.repeatYearDates !== undefined ? input.repeatYearDates : t.repeatYearDates,
        repeatEndCount: input.repeatEndCount !== undefined ? input.repeatEndCount : t.repeatEndCount,
      });
      t.repeatFrequency = rec.repeatFrequency;
      t.repeatWeekdays = rec.repeatWeekdays;
      t.repeatMonthDays = rec.repeatMonthDays;
      t.repeatYearMonth = rec.repeatYearMonth;
      t.repeatYearDay = rec.repeatYearDay;
      t.repeatYearDates = rec.repeatYearDates;
      t.repeatEndCount = rec.repeatEndCount;
    }
    if (input.sortOrder !== undefined) t.sortOrder = input.sortOrder;
    t.updatedAt = nowIso();
    this.save();
    return this.getTodoById(todoId);
  }

  async setTodoCompleted(
    todoId: string,
    completed: boolean,
    actorId: string | null,
    actorName: string | null,
    nextTodoId?: string
  ): Promise<{ todo: TodoItem | null; nextTodo: TodoItem | null }> {
    const t = this.data.todos.find((x) => x.id === todoId);
    if (!t) return { todo: null, nextTodo: null };
    const normalized = this.normalizeLocalTodo(t, null);
    const ts = nowIso();
    let nextTodo: TodoItem | null = null;

    if (completed) {
      const spawn = shouldSpawnNextOccurrence(normalized);
      t.completed = true;
      t.completedByUserId = actorId;
      t.completedByName = actorName;
      t.completedAt = ts;
      t.repeatSpawned = spawn || normalized.repeatSpawned;
      t.updatedAt = ts;

      if (spawn) {
        const nextDate = computeNextRepeatDate(normalized);
        nextTodo = await this.createTodo({
          id: nextTodoId,
          listId: normalized.listId,
          parentId: normalized.parentId,
          title: normalized.title,
          notes: normalized.notes,
          startDate: nextDate,
          startTime: normalized.startTime,
          durationValue: normalized.durationValue,
          durationUnit: normalized.durationUnit,
          repeatFrequency: normalized.repeatFrequency,
          repeatWeekdays: normalized.repeatWeekdays,
          repeatMonthDays: normalized.repeatMonthDays,
          repeatYearMonth: normalized.repeatYearMonth,
          repeatYearDay: normalized.repeatYearDay,
          repeatYearDates: normalized.repeatYearDates,
          repeatEndCount: normalized.repeatEndCount,
          repeatOccurrence: normalized.repeatOccurrence + 1,
          repeatSpawned: false,
          createdByUserId: normalized.createdByUserId || actorId || '',
          sortOrder: normalized.sortOrder,
        });
      } else {
        this.save();
      }
    } else {
      t.completed = false;
      t.completedByUserId = null;
      t.completedByName = null;
      t.completedAt = null;
      t.updatedAt = ts;
      this.save();
    }

    return { todo: await this.getTodoById(todoId), nextTodo };
  }

  async deleteTodoCascade(todoId: string): Promise<number> {
    const target = this.data.todos.find((x) => x.id === todoId);
    if (!target) return 0;
    const descendants = collectDescendantIds(this.data.todos, todoId);
    descendants.add(todoId);
    const before = this.data.todos.length;
    this.data.todos = this.data.todos.filter((t) => !descendants.has(t.id));
    this.save();
    return before - this.data.todos.length;
  }

  async getStats(): Promise<{ users: number; lists: number; todos: number; completedTodos: number }> {
    return {
      users: this.data.users.length,
      lists: this.data.taskLists.length,
      todos: this.data.todos.length,
      completedTodos: this.data.todos.filter((t) => t.completed).length,
    };
  }
}

export function collectDescendantIds(todos: TodoItem[], rootId: string): Set<string> {
  const childrenByParent = new Map<string, string[]>();
  for (const t of todos) {
    if (t.parentId) {
      const arr = childrenByParent.get(t.parentId) || [];
      arr.push(t.id);
      childrenByParent.set(t.parentId, arr);
    }
  }
  const result = new Set<string>();
  const stack = [...(childrenByParent.get(rootId) || [])];
  while (stack.length > 0) {
    const id = stack.pop()!;
    if (!result.has(id)) {
      result.add(id);
      const next = childrenByParent.get(id);
      if (next) stack.push(...next);
    }
  }
  return result;
}

export async function createDatabaseStore(): Promise<DatabaseStore> {
  const mysqlHost = (process.env.MYSQL_HOST || '').trim();
  const mysqlUser = (process.env.MYSQL_USER || '').trim();
  const mysqlConfigured = Boolean(mysqlHost && mysqlUser);

  if (mysqlConfigured) {
    try {
      const mysqlStore = new MySqlStore();
      await mysqlStore.init();
      console.info(`[taskman][db] Connected to MySQL (${mysqlHost})`);
      return mysqlStore;
    } catch (err) {
      console.warn(
        `[taskman][db] MySQL unavailable (${err instanceof Error ? err.message : 'connection error'}). Falling back to local store in data/taskman-store.json.`
      );
    }
  } else {
    console.info('[taskman][db] MYSQL_HOST/MYSQL_USER not configured; using local store in data/taskman-store.json.');
  }

  const local = new LocalFileStore(mysqlConfigured);
  await local.init();
  return local;
}

export async function seedStarterWorkspace(store: DatabaseStore, adminUser: UserPublic): Promise<void> {
  const list = await store.createList({
    ownerId: adminUser.id,
    title: 'Workspace Launch',
    description: 'Initial hierarchical project plan demonstrating sub-tasks, durations, and iCal scheduling.',
    color: '#2563EB',
    shareMode: 'all_users',
    allUsersPermission: 'editor',
  });

  const today = new Date().toISOString().slice(0, 10);
  const root1 = await store.createTodo({
    listId: list.id,
    parentId: null,
    title: 'Server & Database Setup',
    notes: 'Configure local MySQL, SMTP mailer, and VPN CIDR protections in .env.',
    startDate: today,
    startTime: '09:00',
    durationValue: null,
    durationUnit: 'hours',
    createdByUserId: adminUser.id,
    sortOrder: 1,
  });

  const sub1 = await store.createTodo({
    listId: list.id,
    parentId: root1.id,
    title: 'Verify MySQL connection credentials',
    notes: 'Confirm MYSQL_HOST, MYSQL_USER, and MYSQL_DATABASE in .env.',
    startDate: today,
    startTime: '09:30',
    durationValue: 2,
    durationUnit: 'hours',
    createdByUserId: adminUser.id,
    sortOrder: 1,
  });
  await store.setTodoCompleted(sub1.id, true, adminUser.id, adminUser.name);

  await store.createTodo({
    listId: list.id,
    parentId: root1.id,
    title: 'Configure SMTP mail server for password recovery',
    notes: 'Set SMTP_HOST and test delivery from the Admin console.',
    startDate: today,
    startTime: '11:30',
    durationValue: 4,
    durationUnit: 'hours',
    createdByUserId: adminUser.id,
    sortOrder: 2,
  });

  const root2 = await store.createTodo({
    listId: list.id,
    parentId: null,
    title: 'Team Calendar & Mobile Rollout',
    notes: 'Install PWA on mobile devices and subscribe external calendars to the iCal feed.',
    startDate: today,
    startTime: '14:00',
    durationValue: 1,
    durationUnit: 'days',
    createdByUserId: adminUser.id,
    sortOrder: 2,
  });

  await store.createTodo({
    listId: list.id,
    parentId: root2.id,
    title: 'Subscribe desktop calendar to personal iCal URL',
    notes: 'Copy the personal feed link from the Calendar modal.',
    startDate: today,
    startTime: '15:00',
    durationValue: 1.5,
    durationUnit: 'hours',
    createdByUserId: adminUser.id,
    sortOrder: 1,
  });
}

export { hashPassword };
