import crypto from 'crypto';
import type { Request, Response, NextFunction } from 'express';
import { db } from './db.ts';

export interface AuthUser {
  id: string;
  full_name: string;
  email: string;
  role: 'ADMIN' | 'INTERN' | 'SUPERVISOR';
  account_status: string;
  phone: string;
  avatar_url: string;
  impersonator_admin_id?: string | null;
}

export interface AuthedRequest extends Request {
  user?: AuthUser;
  requestId?: string;
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string | null): boolean {
  if (!storedHash || !storedHash.includes(':')) return false;
  const [salt, expectedHex] = storedHash.split(':');
  if (!salt || !expectedHex) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(expectedHex, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

export function generateSessionToken(): string {
  return crypto.randomBytes(32).toString('hex');
}

export function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

export function isSafeHttpUrl(raw: string): boolean {
  if (!raw || !raw.trim()) return true;
  try {
    const parsed = new URL(raw.trim());
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '0.0.0.0' ||
      host === '::1' ||
      host === '169.254.169.254' ||
      host.startsWith('10.') ||
      host.startsWith('192.168.')
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

export function getSetting(key: string, fallback: string): string {
  const row = db.prepare('SELECT value FROM system_settings WHERE key = ?').get(key) as { value: string } | undefined;
  return row ? row.value : fallback;
}

export function getCompanyTimezone(): string {
  return getSetting('company_timezone', process.env.VIMP_TIMEZONE || 'Asia/Karachi');
}

export function getCompanyDateString(date: Date = new Date()): string {
  const tz = getCompanyTimezone();
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: tz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);
}

export function getCompanyMinutesOfDay(date: Date = new Date()): number {
  const tz = getCompanyTimezone();
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: tz,
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(date);
  const hour = Number(parts.find((p) => p.type === 'hour')?.value ?? 0);
  const minute = Number(parts.find((p) => p.type === 'minute')?.value ?? 0);
  return hour * 60 + minute;
}

export function createRateLimiter(windowMs: number, maxRequests: number) {
  const hits = new Map<string, { count: number; resetAt: number }>();
  return (req: Request, res: Response, next: NextFunction) => {
    const key = `${req.ip || 'unknown'}:${req.path}`;
    const now = Date.now();
    const record = hits.get(key);
    if (!record || record.resetAt < now) {
      hits.set(key, { count: 1, resetAt: now + windowMs });
      return next();
    }
    if (record.count >= maxRequests) {
      return res.status(429).json({
        error: 'Too many requests. Please wait briefly before trying again.',
      });
    }
    record.count += 1;
    next();
  };
}

export function attachRequestId(req: AuthedRequest, res: Response, next: NextFunction) {
  const id = `req-${crypto.randomBytes(6).toString('hex')}`;
  req.requestId = id;
  res.setHeader('X-Request-Id', id);
  next();
}

export function requireAuth(req: AuthedRequest, res: Response, next: NextFunction) {
  const authHeader = req.headers.authorization;
  let rawToken = '';
  if (authHeader && authHeader.startsWith('Bearer ')) {
    rawToken = authHeader.slice(7).trim();
  }
  if (!rawToken) {
    return res.status(401).json({ error: 'Authentication required. Please sign in.' });
  }

  const tokenHash = hashToken(rawToken);
  const row = db
    .prepare(
      `SELECT s.id as session_id, s.expires_at, s.impersonator_admin_id,
              u.id, u.full_name, u.email, u.role, u.account_status, u.phone, u.avatar_url
       FROM sessions s
       JOIN users u ON u.id = s.user_id
       WHERE s.token_hash = ?`
    )
    .get(tokenHash) as (AuthUser & { session_id: string; expires_at: string }) | undefined;

  if (!row) {
    return res.status(401).json({ error: 'Invalid or expired session. Please sign in again.' });
  }

  if (new Date(row.expires_at).getTime() < Date.now()) {
    db.prepare('DELETE FROM sessions WHERE id = ?').run(row.session_id);
    return res.status(401).json({ error: 'Session expired. Please sign in again.' });
  }

  if (row.account_status !== 'Active' && !row.impersonator_admin_id) {
    return res.status(403).json({
      error: `Your account status is "${row.account_status}". Access to protected internship records is restricted.`,
      account_status: row.account_status,
    });
  }

  req.user = {
    id: row.id,
    full_name: row.full_name,
    email: row.email,
    role: row.role,
    account_status: row.account_status,
    phone: row.phone,
    avatar_url: row.avatar_url,
    impersonator_admin_id: row.impersonator_admin_id,
  };
  next();
}

export function requireAdmin(req: AuthedRequest, res: Response, next: NextFunction) {
  if (!req.user || req.user.role !== 'ADMIN') {
    return res.status(403).json({ error: 'Administrator privileges are required for this action.' });
  }
  next();
}

export function isStaffRole(role?: string): boolean {
  return role === 'ADMIN' || role === 'SUPERVISOR';
}

export function requireSupervisorOrAdmin(req: AuthedRequest, res: Response, next: NextFunction) {
  if (!req.user || !isStaffRole(req.user.role)) {
    return res.status(403).json({ error: 'Administrator or Mentor privileges are required for this action.' });
  }
  next();
}

export function getScopedInternIds(user: AuthUser): string[] | null {
  if (user.role === 'ADMIN') return null;
  if (user.role !== 'SUPERVISOR') return [user.id];
  const rows = db
    .prepare(
      `SELECT user_id FROM intern_profiles
       WHERE supervisor_id = ? OR (supervisor_id IS NULL AND lower(trim(supervisor_name)) = lower(trim(?)))`
    )
    .all(user.id, user.full_name) as { user_id: string }[];
  return rows.map((r) => r.user_id);
}

export function canAccessIntern(user: AuthUser, internId: string): boolean {
  if (user.role === 'ADMIN') return true;
  if (user.role === 'INTERN') return user.id === internId;
  const scoped = getScopedInternIds(user);
  return scoped ? scoped.includes(internId) : false;
}

export function writeAuditLog(params: {
  actorId: string | null;
  actorName: string;
  action: string;
  entityType: string;
  entityId: string;
  previousValues?: unknown;
  updatedValues?: unknown;
  reason?: string;
  requestId?: string;
}) {
  db.prepare(
    `INSERT INTO audit_logs (
      id, actor_id, actor_name, action, entity_type, entity_id,
      previous_values, updated_values, reason, request_id
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    `aud-${crypto.randomUUID().slice(0, 12)}`,
    params.actorId,
    params.actorName,
    params.action,
    params.entityType,
    params.entityId,
    params.previousValues !== undefined ? JSON.stringify(params.previousValues) : '',
    params.updatedValues !== undefined ? JSON.stringify(params.updatedValues) : '',
    params.reason || '',
    params.requestId || ''
  );
}

export function createNotification(params: {
  userId: string;
  title: string;
  message: string;
  category?: string;
  linkTab?: string;
  dedupeKey?: string;
}) {
  if (params.dedupeKey) {
    const existing = db
      .prepare('SELECT id FROM notifications WHERE user_id = ? AND dedupe_key = ?')
      .get(params.userId, params.dedupeKey);
    if (existing) return;
  }
  db.prepare(
    `INSERT INTO notifications (id, user_id, title, message, category, link_tab, dedupe_key)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  ).run(
    `not-${crypto.randomUUID().slice(0, 12)}`,
    params.userId,
    params.title,
    params.message,
    params.category || 'general',
    params.linkTab || 'dashboard',
    params.dedupeKey || null
  );
}

export function csvEscape(value: unknown): string {
  const str = value === null || value === undefined ? '' : String(value);
  if (str.includes(',') || str.includes('"') || str.includes('\n')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}
