import express from 'express';
import crypto from 'crypto';
import path from 'path';
import fs from 'fs';
import multer from 'multer';
import { z } from 'zod';
import { db, UPLOADS_ROOT } from './db.ts';
import {
  AuthedRequest,
  attachRequestId,
  canAccessIntern,
  createNotification,
  createRateLimiter,
  csvEscape,
  generateSessionToken,
  getCompanyDateString,
  getCompanyMinutesOfDay,
  getCompanyTimezone,
  getScopedInternIds,
  getSetting,
  hashPassword,
  hashToken,
  isSafeHttpUrl,
  isStaffRole,
  requireAdmin,
  requireAuth,
  requireSupervisorOrAdmin,
  verifyPassword,
  writeAuditLog,
} from './security.ts';
import { approveInternWeekTransaction, evaluateInternWeek } from './weekEngine.ts';
import { streamCertificatePdf, streamOfferLetterPdf } from './pdf.ts';
import { draftPerformanceEvaluation, summarizeWeeklyReports } from './ai.ts';
import { dispatchExternalAlert, triggerExternalAlertAsync } from './alerts.ts';

export const apiRouter = express.Router();
apiRouter.use(attachRequestId);

const authLimiter = createRateLimiter(60_000, 30);
const verifyLimiter = createRateLimiter(60_000, 40);

// Multer secure upload configuration (strict MIME & size limit, safe random filenames)
const ALLOWED_MIMES = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'application/pdf',
  'video/mp4',
  'video/webm',
]);

const upload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, UPLOADS_ROOT),
    filename: (_req, file, cb) => {
      const ext = path.extname(file.originalname).toLowerCase().replace(/[^a-z0-9.]/g, '');
      cb(null, `${crypto.randomUUID()}${ext}`);
    },
  }),
  limits: { fileSize: 15 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (!ALLOWED_MIMES.has(file.mimetype)) {
      return cb(new Error('Unsupported file format. Allowed: PNG, JPG, WEBP, PDF, MP4, WEBM.'));
    }
    cb(null, true);
  },
});

function createSession(userId: string, impersonatorAdminId: string | null = null): string {
  const rawToken = generateSessionToken();
  const tokenHash = hashToken(rawToken);
  const expiresAt = new Date(Date.now() + 24 * 3600 * 1000).toISOString();
  db.prepare(
    'INSERT INTO sessions (id, user_id, token_hash, impersonator_admin_id, expires_at) VALUES (?, ?, ?, ?, ?)'
  ).run(`ses-${crypto.randomUUID().slice(0, 12)}`, userId, tokenHash, impersonatorAdminId, expiresAt);
  return rawToken;
}

function getEffectiveAdminPasswordStatus() {
  const envConfigured = Boolean(process.env.VIMP_ADMIN_PASSWORD && process.env.VIMP_ADMIN_PASSWORD.trim().length >= 8);
  const adminRow = db
    .prepare("SELECT id, email, password_hash FROM users WHERE role = 'ADMIN' LIMIT 1")
    .get() as { id: string; email: string; password_hash: string | null } | undefined;
  const claimed = Boolean(adminRow?.password_hash);
  return {
    envConfigured,
    needsFirstRunSetup: !envConfigured && !claimed,
    adminEmail: adminRow?.email || 'admin@vireleo.com',
  };
}

// ============================================================================
// HEALTH & SYSTEM STATUS
// ============================================================================
apiRouter.get('/health', (_req, res) => {
  res.json({ status: 'ok', timezone: getCompanyTimezone(), serverTimeUtc: new Date().toISOString() });
});

// ============================================================================
// AUTHENTICATION & REGISTRATION
// ============================================================================
apiRouter.get('/auth/status', (_req, res) => {
  const status = getEffectiveAdminPasswordStatus();
  res.json({
    needsFirstRunSetup: status.needsFirstRunSetup,
    adminEmail: status.adminEmail,
    timezone: getCompanyTimezone(),
  });
});

const setupAdminSchema = z.object({
  password: z.string().min(8, 'Password must be at least 8 characters.'),
  fullName: z.string().min(2).max(100).optional(),
});

apiRouter.post('/auth/setup-admin', authLimiter, (req: AuthedRequest, res) => {
  const parsed = setupAdminSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid input.' });
  }

  const status = getEffectiveAdminPasswordStatus();
  if (!status.needsFirstRunSetup) {
    return res.status(409).json({ error: 'Administrator account is already configured. Please sign in.' });
  }

  const admin = db.prepare("SELECT * FROM users WHERE role = 'ADMIN' LIMIT 1").get() as any;
  if (!admin) {
    return res.status(500).json({ error: 'Primary administrator record missing.' });
  }

  const hashed = hashPassword(parsed.data.password);
  const newName = parsed.data.fullName?.trim() || admin.full_name;

  const updated = db
    .prepare("UPDATE users SET password_hash = ?, full_name = ?, updated_at = datetime('now') WHERE id = ? AND password_hash IS NULL")
    .run(hashed, newName, admin.id);

  if (updated.changes === 0) {
    return res.status(409).json({ error: 'Administrator password was already claimed.' });
  }

  writeAuditLog({
    actorId: admin.id,
    actorName: newName,
    action: 'ADMIN_PASSWORD_CLAIMED',
    entityType: 'users',
    entityId: admin.id,
    reason: 'Initial administrator password configured during first-run setup.',
    requestId: req.requestId,
  });

  const token = createSession(admin.id);
  res.json({
    token,
    user: {
      id: admin.id,
      full_name: newName,
      email: admin.email,
      role: admin.role,
      account_status: admin.account_status,
      phone: admin.phone,
      avatar_url: admin.avatar_url,
    },
  });
});

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

apiRouter.post('/auth/login', authLimiter, (req: AuthedRequest, res) => {
  const parsed = loginSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'Please provide a valid email and password.' });
  }

  const email = parsed.data.email.trim().toLowerCase();
  const user = db.prepare('SELECT * FROM users WHERE lower(email) = ?').get(email) as any;
  if (!user) {
    return res.status(401).json({ error: 'Invalid email or password.' });
  }

  // If primary Admin and VIMP_ADMIN_PASSWORD env var is set, env var overrides claimed fallback
  let passwordOk = false;
  if (user.role === 'ADMIN' && process.env.VIMP_ADMIN_PASSWORD && process.env.VIMP_ADMIN_PASSWORD.trim().length >= 8) {
    const expected = Buffer.from(process.env.VIMP_ADMIN_PASSWORD.trim());
    const provided = Buffer.from(parsed.data.password);
    passwordOk = expected.length === provided.length && crypto.timingSafeEqual(expected, provided);
  } else {
    passwordOk = verifyPassword(parsed.data.password, user.password_hash);
  }

  if (!passwordOk) {
    return res.status(401).json({ error: 'Invalid email or password.' });
  }

  if (user.account_status === 'Pending Approval') {
    return res.status(403).json({
      error: 'Your intern account is currently Pending Approval by a VIRELEO Administrator.',
      account_status: 'Pending Approval',
    });
  }
  if (user.account_status !== 'Active') {
    return res.status(403).json({
      error: `Account access is currently ${user.account_status}. Please contact VIRELEO HR Operations.`,
      account_status: user.account_status,
    });
  }

  const token = createSession(user.id);
  res.json({
    token,
    user: {
      id: user.id,
      full_name: user.full_name,
      email: user.email,
      role: user.role,
      account_status: user.account_status,
      phone: user.phone,
      avatar_url: user.avatar_url,
    },
  });
});

const registerSchema = z.object({
  full_name: z.string().min(2).max(120),
  email: z.string().email(),
  password: z.string().min(8, 'Password must be at least 8 characters.'),
  phone: z.string().min(6).max(30),
  university: z.string().min(2).max(140),
  github_url: z.string().optional().default(''),
  linkedin_url: z.string().optional().default(''),
});

apiRouter.post('/auth/register', authLimiter, (req: AuthedRequest, res) => {
  const parsed = registerSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid registration fields.' });
  }
  const d = parsed.data;
  if (!isSafeHttpUrl(d.github_url) || !isSafeHttpUrl(d.linkedin_url)) {
    return res.status(400).json({ error: 'GitHub and LinkedIn URLs must be valid public http(s) links.' });
  }

  const email = d.email.trim().toLowerCase();
  const exists = db.prepare('SELECT id FROM users WHERE lower(email) = ?').get(email);
  if (exists) {
    return res.status(409).json({ error: 'An account with this email address is already registered.' });
  }

  const userId = `user-${crypto.randomUUID().slice(0, 10)}`;
  const empCode = `VRL-2026-${Math.floor(100 + Math.random() * 899)}`;
  const passHash = hashPassword(d.password);

  const tx = db.transaction(() => {
    db.prepare(
      `INSERT INTO users (id, full_name, email, password_hash, role, account_status, phone)
       VALUES (?, ?, ?, ?, 'INTERN', 'Pending Approval', ?)`
    ).run(userId, d.full_name.trim(), email, passHash, d.phone.trim());

    db.prepare(
      `INSERT INTO intern_profiles (user_id, employee_code, university, github_url, linkedin_url, trial_status, trial_day, lifecycle_status)
       VALUES (?, ?, ?, ?, ?, 'In Trial', 1, 'Active')`
    ).run(userId, empCode, d.university.trim(), d.github_url.trim(), d.linkedin_url.trim());

    const admins = db.prepare("SELECT id FROM users WHERE role = 'ADMIN'").all() as { id: string }[];
    for (const adm of admins) {
      createNotification({
        userId: adm.id,
        title: 'New Intern Registration Pending',
        message: `${d.full_name.trim()} (${d.university.trim()}) registered and awaits account approval.`,
        category: 'approval',
        linkTab: 'interns',
        dedupeKey: `reg-${userId}`,
      });
    }
  });
  tx();

  res.status(201).json({
    message: 'Registration received. Your account is Pending Approval by a VIRELEO Administrator.',
    account_status: 'Pending Approval',
  });
});

apiRouter.post('/auth/logout', requireAuth, (req: AuthedRequest, res) => {
  const raw = req.headers.authorization?.slice(7).trim() || '';
  if (raw) {
    db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(hashToken(raw));
  }
  res.json({ ok: true });
});

apiRouter.get('/auth/me', requireAuth, (req: AuthedRequest, res) => {
  const u = req.user!;
  const profile =
    u.role === 'INTERN'
      ? db
        .prepare(
          `SELECT ip.*, d.name as department_name, b.name as batch_name
             FROM intern_profiles ip
             LEFT JOIN departments d ON d.id = ip.department_id
             LEFT JOIN batches b ON b.id = ip.batch_id
             WHERE ip.user_id = ?`
        )
        .get(u.id)
      : null;

  res.json({
    user: u,
    profile,
    timezone: getCompanyTimezone(),
    serverTimeUtc: new Date().toISOString(),
  });
});

apiRouter.post('/auth/change-password', requireAuth, (req: AuthedRequest, res) => {
  const schema = z.object({
    currentPassword: z.string().min(1),
    newPassword: z.string().min(8, 'New password must be at least 8 characters.'),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid input.' });
  }
  const userRow = db.prepare('SELECT password_hash FROM users WHERE id = ?').get(req.user!.id) as { password_hash: string | null };
  if (!verifyPassword(parsed.data.currentPassword, userRow?.password_hash)) {
    return res.status(401).json({ error: 'Current password is incorrect.' });
  }
  db.prepare("UPDATE users SET password_hash = ?, updated_at = datetime('now') WHERE id = ?").run(
    hashPassword(parsed.data.newPassword),
    req.user!.id
  );
  res.json({ message: 'Password updated successfully.' });
});

// Audited Admin-only Intern Workspace Preview (lets Admins test or inspect any Intern's exact portal view securely)
apiRouter.post('/auth/impersonate/:internId', requireAuth, requireAdmin, (req: AuthedRequest, res) => {
  const target = db
    .prepare("SELECT * FROM users WHERE id = ? AND role = 'INTERN'")
    .get(req.params.internId) as any;
  if (!target) {
    return res.status(404).json({ error: 'Intern account not found.' });
  }

  const token = createSession(target.id, req.user!.id);
  writeAuditLog({
    actorId: req.user!.id,
    actorName: req.user!.full_name,
    action: 'ADMIN_PREVIEW_INTERN',
    entityType: 'users',
    entityId: target.id,
    reason: `Admin opened live intern workspace preview for ${target.full_name}.`,
    requestId: req.requestId,
  });

  res.json({
    token,
    user: {
      id: target.id,
      full_name: target.full_name,
      email: target.email,
      role: target.role,
      account_status: target.account_status,
      phone: target.phone,
      avatar_url: target.avatar_url,
      impersonator_admin_id: req.user!.id,
    },
  });
});

apiRouter.post('/auth/return-admin', requireAuth, (req: AuthedRequest, res) => {
  const adminId = req.user!.impersonator_admin_id;
  if (!adminId) {
    return res.status(400).json({ error: 'Not currently in intern preview mode.' });
  }
  const admin = db.prepare("SELECT * FROM users WHERE id = ? AND role = 'ADMIN'").get(adminId) as any;
  if (!admin) {
    return res.status(404).json({ error: 'Administrator account not found.' });
  }
  // Remove preview session
  const raw = req.headers.authorization?.slice(7).trim() || '';
  if (raw) db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(hashToken(raw));

  const token = createSession(admin.id, null);
  res.json({
    token,
    user: {
      id: admin.id,
      full_name: admin.full_name,
      email: admin.email,
      role: admin.role,
      account_status: admin.account_status,
      phone: admin.phone,
      avatar_url: admin.avatar_url,
      impersonator_admin_id: null,
    },
  });
});

// ============================================================================
// DASHBOARD ANALYTICS (REAL DATABASE AGGREGATIONS)
// ============================================================================
apiRouter.get('/dashboard/admin', requireAuth, requireSupervisorOrAdmin, (req: AuthedRequest, res) => {
  const today = getCompanyDateString();
  const scopedIds = getScopedInternIds(req.user!);
  const scopeFilter = (col: string) => {
    if (scopedIds === null) return { sql: '', params: [] as any[] };
    if (scopedIds.length === 0) return { sql: ' AND 1=0', params: [] as any[] };
    return { sql: ` AND ${col} IN (${scopedIds.map(() => '?').join(',')})`, params: scopedIds };
  };
  const fUser = scopeFilter('id');
  const fIp = scopeFilter('user_id');
  const fIntern = scopeFilter('intern_id');

  const totalInterns = (db.prepare(`SELECT COUNT(*) as c FROM users WHERE role = 'INTERN'${fUser.sql}`).get(...fUser.params) as any).c;
  const activeInterns = (db.prepare(`SELECT COUNT(*) as c FROM users u JOIN intern_profiles ip ON ip.user_id = u.id WHERE u.role = 'INTERN' AND u.account_status = 'Active' AND ip.lifecycle_status = 'Active'${scopeFilter('u.id').sql}`).get(...scopeFilter('u.id').params) as any).c;
  const pendingApprovals = (db.prepare(`SELECT COUNT(*) as c FROM users WHERE role = 'INTERN' AND account_status = 'Pending Approval'${fUser.sql}`).get(...fUser.params) as any).c;
  const suspendedAccounts = (db.prepare(`SELECT COUNT(*) as c FROM users WHERE role = 'INTERN' AND account_status = 'Suspended'${fUser.sql}`).get(...fUser.params) as any).c;
  const internsOnTrial = (db.prepare(`SELECT COUNT(*) as c FROM intern_profiles WHERE trial_status IN ('In Trial', 'Awaiting Evaluation')${fIp.sql}`).get(...fIp.params) as any).c;
  const pendingTrials = (db.prepare(`SELECT COUNT(*) as c FROM intern_profiles WHERE trial_status = 'Awaiting Evaluation'${fIp.sql}`).get(...fIp.params) as any).c;
  const completedInternships = (db.prepare(`SELECT COUNT(*) as c FROM intern_profiles WHERE lifecycle_status = 'Completed'${fIp.sql}`).get(...fIp.params) as any).c;
  const extendedInternships = (db.prepare(`SELECT COUNT(*) as c FROM intern_profiles WHERE lifecycle_status = 'Extended'${fIp.sql}`).get(...fIp.params) as any).c;

  const clockedInToday = (db.prepare(`SELECT COUNT(*) as c FROM attendance WHERE work_date = ? AND status IN ('Clocked In', 'Present', 'Late')${fIntern.sql}`).get(today, ...fIntern.params) as any).c;
  const clockedOutToday = (db.prepare(`SELECT COUNT(*) as c FROM attendance WHERE work_date = ? AND clock_out_utc IS NOT NULL${fIntern.sql}`).get(today, ...fIntern.params) as any).c;
  const lateArrivals = (db.prepare(`SELECT COUNT(*) as c FROM attendance WHERE status = 'Late'${fIntern.sql}`).get(...fIntern.params) as any).c;

  const pendingCorrections = (db.prepare(`SELECT COUNT(*) as c FROM attendance_corrections WHERE status = 'Pending'${fIntern.sql}`).get(...fIntern.params) as any).c;
  const pendingLeaves = (db.prepare(`SELECT COUNT(*) as c FROM leave_requests WHERE status = 'Pending'${fIntern.sql}`).get(...fIntern.params) as any).c;
  const pendingReports = (db.prepare(`SELECT COUNT(*) as c FROM daily_reports WHERE status IN ('Submitted', 'In Review')${fIntern.sql}`).get(...fIntern.params) as any).c;
  const pendingWeeks = (db.prepare(`SELECT COUNT(*) as c FROM intern_week_records WHERE status = 'Pending Review'${fIntern.sql}`).get(...fIntern.params) as any).c;
  const incompleteWeeks = (db.prepare(`SELECT COUNT(*) as c FROM intern_week_records WHERE status IN ('Incomplete', 'Overdue')${fIntern.sql}`).get(...fIntern.params) as any).c;
  const countedWeeks = (db.prepare(`SELECT COALESCE(SUM(counted_weeks), 0) as c FROM intern_profiles WHERE 1=1${fIp.sql}`).get(...fIp.params) as any).c;
  const totalRequiredWeeks = (db.prepare(`SELECT COALESCE(SUM(required_weeks), 1) as c FROM intern_profiles WHERE 1=1${fIp.sql}`).get(...fIp.params) as any).c;

  const issuedOfferLetters = (db.prepare("SELECT COUNT(*) as c FROM offer_letters WHERE status = 'Issued'").get() as any).c;
  const issuedCertificates = (db.prepare("SELECT COUNT(*) as c FROM certificates WHERE status = 'Valid'").get() as any).c;
  const revokedDocuments =
    (db.prepare("SELECT COUNT(*) as c FROM offer_letters WHERE status = 'Revoked'").get() as any).c +
    (db.prepare("SELECT COUNT(*) as c FROM certificates WHERE status = 'Revoked'").get() as any).c;

  const perfStats = db
    .prepare(
      `SELECT
        ROUND(COALESCE(AVG(weighted_score), 0), 2) as avgScore,
        SUM(CASE WHEN weighted_score >= 4.5 THEN 1 ELSE 0 END) as excellent,
        SUM(CASE WHEN weighted_score >= 3.5 AND weighted_score < 4.5 THEN 1 ELSE 0 END) as good,
        SUM(CASE WHEN weighted_score >= 2.5 AND weighted_score < 3.5 THEN 1 ELSE 0 END) as average,
        SUM(CASE WHEN weighted_score < 2.5 THEN 1 ELSE 0 END) as needsImprovement,
        COUNT(*) as totalReviews
       FROM performance_reviews`
    )
    .get() as any;

  // Attendance trend by recent dates
  const attendanceTrend = db
    .prepare(
      `SELECT work_date as date,
              COUNT(*) as total,
              SUM(CASE WHEN status IN ('Present', 'Clocked In', 'Clocked Out', 'Late') THEN 1 ELSE 0 END) as presentCount
       FROM attendance
       GROUP BY work_date
       ORDER BY work_date DESC
       LIMIT 6`
    )
    .all()
    .reverse()
    .map((r: any) => ({
      date: r.date.slice(5),
      rate: r.total > 0 ? Math.round((r.presentCount / r.total) * 100) : 0,
      present: r.presentCount,
      total: r.total,
    }));

  // Department performance breakdown
  const departmentBreakdown = db
    .prepare(
      `SELECT d.name as department,
              COUNT(DISTINCT ip.user_id) as interns,
              ROUND(COALESCE(AVG(pr.weighted_score), 0), 2) as avgScore,
              COALESCE(SUM(ip.counted_weeks), 0) as countedWeeks
       FROM departments d
       LEFT JOIN intern_profiles ip ON ip.department_id = d.id
       LEFT JOIN performance_reviews pr ON pr.intern_id = ip.user_id
       GROUP BY d.id
       ORDER BY interns DESC`
    )
    .all();

  // Top performer
  const topPerformer = db
    .prepare(
      `SELECT u.full_name as name, ROUND(pr.weighted_score, 2) as score, ip.internship_role as role
       FROM performance_reviews pr
       JOIN users u ON u.id = pr.intern_id
       JOIN intern_profiles ip ON ip.user_id = u.id
       ORDER BY pr.weighted_score DESC
       LIMIT 1`
    )
    .get() as any;

  // Recent activity (reports + attendance + audit)
  const recentActivity = db
    .prepare(
      `SELECT dr.id, u.full_name as intern_name, u.avatar_url,
              'Daily Report: ' || dr.assigned_task as activity,
              dr.status, dr.updated_at as timestamp
       FROM daily_reports dr
       JOIN users u ON u.id = dr.intern_id
       ORDER BY dr.updated_at DESC
       LIMIT 6`
    )
    .all();

  const totalReports = (db.prepare("SELECT COUNT(*) as c FROM daily_reports WHERE status != 'Draft'").get() as any).c;
  const acceptedReports = (db.prepare("SELECT COUNT(*) as c FROM daily_reports WHERE status = 'Accepted'").get() as any).c;

  res.json({
    today,
    timezone: getCompanyTimezone(),
    kpis: {
      totalInterns,
      activeInterns,
      pendingApprovals,
      suspendedAccounts,
      internsOnTrial,
      pendingTrials,
      completedInternships,
      extendedInternships,
      clockedInToday,
      clockedOutToday,
      lateArrivals,
      pendingCorrections,
      pendingLeaves,
      pendingReports,
      pendingWeeks,
      incompleteWeeks,
      countedWeeks,
      totalRequiredWeeks,
      issuedOfferLetters,
      issuedCertificates,
      revokedDocuments,
      totalReports,
      acceptedReports,
      acceptanceRate: totalReports > 0 ? Math.round((acceptedReports / totalReports) * 100) : 0,
      avgPerformance: perfStats?.avgScore || 0,
    },
    performanceDistribution: perfStats,
    attendanceTrend,
    departmentBreakdown,
    topPerformer,
    recentActivity,
  });
});

apiRouter.get('/dashboard/intern', requireAuth, (req: AuthedRequest, res) => {
  const userId = req.user!.id;
  const today = getCompanyDateString();

  const profile = db
    .prepare(
      `SELECT ip.*, d.name as department_name, b.name as batch_name
       FROM intern_profiles ip
       LEFT JOIN departments d ON d.id = ip.department_id
       LEFT JOIN batches b ON b.id = ip.batch_id
       WHERE ip.user_id = ?`
    )
    .get(userId) as any;

  const todayAttendance = db
    .prepare('SELECT * FROM attendance WHERE intern_id = ? AND work_date = ?')
    .get(userId, today) as any;

  const attSummary = db
    .prepare(
      `SELECT COUNT(*) as totalDays,
              SUM(CASE WHEN status IN ('Present', 'Clocked In', 'Clocked Out', 'Late') THEN 1 ELSE 0 END) as presentDays,
              SUM(CASE WHEN status = 'Late' THEN 1 ELSE 0 END) as lateDays,
              SUM(CASE WHEN status = 'Leave' THEN 1 ELSE 0 END) as leaveDays,
              COALESCE(SUM(worked_minutes), 0) as totalMinutes
       FROM attendance WHERE intern_id = ?`
    )
    .get(userId) as any;

  const attendanceRate =
    attSummary && attSummary.totalDays > 0
      ? Math.round(((attSummary.presentDays + attSummary.leaveDays) / attSummary.totalDays) * 100)
      : 100;

  const weekRecords = db
    .prepare(
      `SELECT r.*, wt.title, wt.start_date, wt.end_date, wt.weekly_deadline
       FROM intern_week_records r
       JOIN weekly_tasks wt ON wt.id = r.weekly_task_id
       WHERE r.intern_id = ?
       ORDER BY r.week_number DESC`
    )
    .all(userId) as any[];

  const activeWeekRecord = weekRecords[0] || null;
  const activeWeekEval = activeWeekRecord ? evaluateInternWeek(activeWeekRecord.id) : null;
  const dailyItems = activeWeekRecord
    ? db
      .prepare('SELECT * FROM daily_task_items WHERE weekly_task_id = ? ORDER BY day_index ASC')
      .all(activeWeekRecord.weekly_task_id)
    : [];

  const recentReports = db
    .prepare('SELECT * FROM daily_reports WHERE intern_id = ? ORDER BY report_date DESC LIMIT 6')
    .all(userId);

  const latestPerf = db
    .prepare('SELECT * FROM performance_reviews WHERE intern_id = ? ORDER BY created_at DESC LIMIT 1')
    .get(userId) as any;

  const offerLetter = db
    .prepare("SELECT * FROM offer_letters WHERE intern_id = ? ORDER BY issued_at DESC LIMIT 1")
    .get(userId) as any;

  const certificate = db
    .prepare("SELECT * FROM certificates WHERE intern_id = ? AND status = 'Valid' ORDER BY issued_at DESC LIMIT 1")
    .get(userId) as any;

  const announcements = db
    .prepare(
      `SELECT * FROM announcements
       WHERE audience_type = 'All'
          OR (audience_type = 'Department' AND audience_id = ?)
          OR (audience_type = 'Batch' AND audience_id = ?)
       ORDER BY publish_date DESC LIMIT 4`
    )
    .all(profile?.department_id || '', profile?.batch_id || '');

  const reportsStats = db
    .prepare(
      `SELECT COUNT(*) as total,
              SUM(CASE WHEN status = 'Accepted' THEN 1 ELSE 0 END) as accepted,
              SUM(CASE WHEN status = 'Needs Revision' THEN 1 ELSE 0 END) as revisions
       FROM daily_reports WHERE intern_id = ? AND status != 'Draft'`
    )
    .get(userId) as any;

  res.json({
    today,
    timezone: getCompanyTimezone(),
    officeHours: {
      start: getSetting('office_start_time', '09:00'),
      end: getSetting('office_end_time', '17:00'),
    },
    profile,
    todayAttendance: todayAttendance || null,
    attendanceSummary: { ...attSummary, attendanceRate },
    reportsStats,
    activeWeekRecord,
    activeWeekEval,
    dailyItems,
    recentReports,
    latestPerf: latestPerf || null,
    offerLetter: offerLetter || null,
    certificate: certificate || null,
    announcements,
  });
});

// ============================================================================
// INTERNS, DEPARTMENTS & BATCHES
// ============================================================================
apiRouter.get('/departments', requireAuth, (_req, res) => {
  const rows = db
    .prepare(
      `SELECT d.*, COUNT(ip.user_id) as intern_count
       FROM departments d
       LEFT JOIN intern_profiles ip ON ip.department_id = d.id
       GROUP BY d.id ORDER BY d.name ASC`
    )
    .all();
  res.json(rows);
});

apiRouter.post('/departments', requireAuth, requireAdmin, (req: AuthedRequest, res) => {
  const schema = z.object({
    name: z.string().min(2).max(100),
    code: z.string().min(2).max(20),
    description: z.string().optional().default(''),
    lead_name: z.string().optional().default(''),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0]?.message });
  try {
    const id = `dept-${crypto.randomUUID().slice(0, 8)}`;
    db.prepare('INSERT INTO departments (id, name, code, description, lead_name) VALUES (?, ?, ?, ?, ?)').run(
      id,
      parsed.data.name.trim(),
      parsed.data.code.trim().toUpperCase(),
      parsed.data.description.trim(),
      parsed.data.lead_name.trim()
    );
    writeAuditLog({
      actorId: req.user!.id,
      actorName: req.user!.full_name,
      action: 'DEPARTMENT_CREATED',
      entityType: 'departments',
      entityId: id,
      updatedValues: parsed.data,
      requestId: req.requestId,
    });
    res.status(201).json({ id, ...parsed.data });
  } catch {
    res.status(409).json({ error: 'Department name or code already exists.' });
  }
});

apiRouter.delete('/departments/:id', requireAuth, requireAdmin, (req: AuthedRequest, res) => {
  db.prepare('DELETE FROM departments WHERE id = ?').run(req.params.id);
  res.json({ ok: true });
});

apiRouter.get('/batches', requireAuth, (_req, res) => {
  const rows = db
    .prepare(
      `SELECT b.*, COUNT(ip.user_id) as intern_count
       FROM batches b
       LEFT JOIN intern_profiles ip ON ip.batch_id = b.id
       GROUP BY b.id ORDER BY b.start_date DESC`
    )
    .all();
  res.json(rows);
});

apiRouter.post('/batches', requireAuth, requireAdmin, (req: AuthedRequest, res) => {
  const schema = z.object({
    name: z.string().min(2).max(100),
    start_date: z.string().min(8),
    end_date: z.string().min(8),
    required_weeks: z.coerce.number().int().min(1).max(52).default(8),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0]?.message });
  try {
    const id = `batch-${crypto.randomUUID().slice(0, 8)}`;
    db.prepare('INSERT INTO batches (id, name, start_date, end_date, required_weeks) VALUES (?, ?, ?, ?, ?)').run(
      id,
      parsed.data.name.trim(),
      parsed.data.start_date,
      parsed.data.end_date,
      parsed.data.required_weeks
    );
    res.status(201).json({ id, ...parsed.data });
  } catch {
    res.status(409).json({ error: 'Batch name already exists.' });
  }
});

apiRouter.get('/supervisors', requireAuth, requireAdmin, (_req, res) => {
  const rows = db
    .prepare(
      `SELECT u.id, u.full_name, u.email, u.account_status, u.phone, u.created_at,
              (SELECT COUNT(*) FROM intern_profiles ip WHERE ip.supervisor_id = u.id) as assigned_count
       FROM users u
       WHERE u.role = 'SUPERVISOR'
       ORDER BY u.full_name ASC`
    )
    .all();
  res.json(rows);
});

apiRouter.post('/supervisors', requireAuth, requireAdmin, (req: AuthedRequest, res) => {
  const schema = z.object({
    full_name: z.string().min(2).max(120),
    email: z.string().email(),
    password: z.string().min(8),
    phone: z.string().max(30).optional().default(''),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0]?.message });
  const d = parsed.data;
  const email = d.email.trim().toLowerCase();
  if (db.prepare('SELECT id FROM users WHERE lower(email) = ?').get(email)) {
    return res.status(409).json({ error: 'An account with this email already exists.' });
  }
  const id = `sup-${crypto.randomUUID().slice(0, 10)}`;
  db.prepare(
    `INSERT INTO users (id, full_name, email, password_hash, role, account_status, phone)
     VALUES (?, ?, ?, ?, 'SUPERVISOR', 'Active', ?)`
  ).run(id, d.full_name.trim(), email, hashPassword(d.password), d.phone.trim());
  writeAuditLog({
    actorId: req.user!.id,
    actorName: req.user!.full_name,
    action: 'SUPERVISOR_CREATED',
    entityType: 'users',
    entityId: id,
    updatedValues: { email, full_name: d.full_name.trim() },
    requestId: req.requestId,
  });
  res.status(201).json({ id, full_name: d.full_name.trim(), email });
});

apiRouter.get('/interns', requireAuth, requireSupervisorOrAdmin, (req: AuthedRequest, res) => {
  const { search = '', status = '', departmentId = '' } = req.query as Record<string, string>;
  const scopedIds = getScopedInternIds(req.user!);
  let query = `
    SELECT u.id, u.full_name, u.email, u.account_status, u.phone, u.avatar_url, u.created_at,
           ip.employee_code, ip.department_id, ip.batch_id, ip.internship_role, ip.supervisor_id, ip.supervisor_name,
           ip.university, ip.github_url, ip.linkedin_url, ip.start_date, ip.end_date,
           ip.required_weeks, ip.counted_weeks, ip.trial_status, ip.trial_day, ip.lifecycle_status,
           ip.lifecycle_notes, ip.previous_end_date,
           d.name as department_name, b.name as batch_name,
           (SELECT ROUND(weighted_score, 2) FROM performance_reviews pr WHERE pr.intern_id = u.id ORDER BY pr.created_at DESC LIMIT 1) as latest_score
    FROM users u
    JOIN intern_profiles ip ON ip.user_id = u.id
    LEFT JOIN departments d ON d.id = ip.department_id
    LEFT JOIN batches b ON b.id = ip.batch_id
    WHERE u.role = 'INTERN'
  `;
  const params: any[] = [];
  if (scopedIds !== null) {
    if (scopedIds.length === 0) return res.json([]);
    query += ` AND u.id IN (${scopedIds.map(() => '?').join(',')})`;
    params.push(...scopedIds);
  }
  if (search.trim()) {
    query += ` AND (lower(u.full_name) LIKE ? OR lower(u.email) LIKE ? OR lower(ip.university) LIKE ? OR lower(ip.employee_code) LIKE ?)`;
    const pat = `%${search.trim().toLowerCase()}%`;
    params.push(pat, pat, pat, pat);
  }
  if (status) {
    query += ` AND u.account_status = ?`;
    params.push(status);
  }
  if (departmentId) {
    query += ` AND ip.department_id = ?`;
    params.push(departmentId);
  }
  query += ` ORDER BY CASE WHEN u.account_status = 'Pending Approval' THEN 0 ELSE 1 END, u.full_name ASC`;

  res.json(db.prepare(query).all(...params));
});

apiRouter.post('/interns', requireAuth, requireAdmin, (req: AuthedRequest, res) => {
  const schema = z.object({
    full_name: z.string().min(2).max(120),
    email: z.string().email(),
    password: z.string().min(8, 'Temporary password must be at least 8 characters.'),
    phone: z.string().optional().default(''),
    university: z.string().optional().default(''),
    department_id: z.string().optional().nullable(),
    batch_id: z.string().optional().nullable(),
    internship_role: z.string().min(2).default('Software Engineering Intern'),
    start_date: z.string().optional().default(getCompanyDateString()),
    end_date: z.string().optional().default('2027-01-29'),
    required_weeks: z.coerce.number().int().min(1).max(52).default(8),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0]?.message });

  const d = parsed.data;
  const email = d.email.trim().toLowerCase();
  if (db.prepare('SELECT id FROM users WHERE lower(email) = ?').get(email)) {
    return res.status(409).json({ error: 'An account with this email already exists.' });
  }

  const id = `user-${crypto.randomUUID().slice(0, 10)}`;
  const code = `VRL-2026-${Math.floor(100 + Math.random() * 899)}`;
  const tx = db.transaction(() => {
    db.prepare(
      `INSERT INTO users (id, full_name, email, password_hash, role, account_status, phone)
       VALUES (?, ?, ?, ?, 'INTERN', 'Active', ?)`
    ).run(id, d.full_name.trim(), email, hashPassword(d.password), d.phone.trim());

    db.prepare(
      `INSERT INTO intern_profiles (
        user_id, employee_code, department_id, batch_id, internship_role, university,
        start_date, end_date, required_weeks, trial_status, trial_day, lifecycle_status
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'In Trial', 1, 'Active')`
    ).run(
      id,
      code,
      d.department_id || null,
      d.batch_id || null,
      d.internship_role.trim(),
      d.university.trim(),
      d.start_date,
      d.end_date,
      d.required_weeks
    );

    db.prepare(
      `INSERT OR IGNORE INTO trial_reviews (id, intern_id, day1_orientation, day2_consistency, day3_quality, decision)
       VALUES (?, ?, 1, 0, 0, 'In Trial')`
    ).run(`tr-${id}`, id);

    writeAuditLog({
      actorId: req.user!.id,
      actorName: req.user!.full_name,
      action: 'INTERN_CREATED',
      entityType: 'users',
      entityId: id,
      updatedValues: { email, role: d.internship_role },
      requestId: req.requestId,
    });
  });
  tx();

  res.status(201).json({ id, employee_code: code });
});

apiRouter.patch('/interns/:id/status', requireAuth, requireAdmin, (req: AuthedRequest, res) => {
  const schema = z.object({
    account_status: z.enum(['Pending Approval', 'Active', 'Suspended', 'Deactivated']),
    reason: z.string().min(3, 'Please provide a brief audit reason.'),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0]?.message });

  const prev = db.prepare("SELECT * FROM users WHERE id = ? AND role = 'INTERN'").get(req.params.id) as any;
  if (!prev) return res.status(404).json({ error: 'Intern not found.' });

  db.prepare("UPDATE users SET account_status = ?, updated_at = datetime('now') WHERE id = ?").run(
    parsed.data.account_status,
    prev.id
  );

  // Revoke active sessions immediately if suspended or deactivated
  if (parsed.data.account_status === 'Suspended' || parsed.data.account_status === 'Deactivated') {
    db.prepare('DELETE FROM sessions WHERE user_id = ?').run(prev.id);
  }

  // If newly approved from Pending Approval, initialize trial record
  if (prev.account_status === 'Pending Approval' && parsed.data.account_status === 'Active') {
    db.prepare(
      `INSERT OR IGNORE INTO trial_reviews (id, intern_id, day1_orientation, day2_consistency, day3_quality, decision)
       VALUES (?, ?, 1, 0, 0, 'In Trial')`
    ).run(`tr-${prev.id}`, prev.id);

    createNotification({
      userId: prev.id,
      title: 'Account Approved — Welcome to VIRELEO',
      message: 'Your intern account is now Active. Your Three-Day Trial begins today. Clock in via Attendance to start Day 1.',
      category: 'approval',
      linkTab: 'dashboard',
      dedupeKey: `approved-${prev.id}`,
    });
  }

  writeAuditLog({
    actorId: req.user!.id,
    actorName: req.user!.full_name,
    action: 'ACCOUNT_STATUS_CHANGED',
    entityType: 'users',
    entityId: prev.id,
    previousValues: { account_status: prev.account_status },
    updatedValues: { account_status: parsed.data.account_status },
    reason: parsed.data.reason,
    requestId: req.requestId,
  });

  res.json({ ok: true });
});

apiRouter.patch('/interns/:id/profile', requireAuth, (req: AuthedRequest, res) => {
  const isAdmin = req.user!.role === 'ADMIN';
  if (!isAdmin && req.user!.id !== req.params.id) {
    return res.status(403).json({ error: 'You may only update your own profile.' });
  }

  const schema = z.object({
    full_name: z.string().min(2).max(120).optional(),
    phone: z.string().max(30).optional(),
    university: z.string().max(140).optional(),
    github_url: z.string().max(300).optional(),
    linkedin_url: z.string().max(300).optional(),
    // Admin-controlled fields
    department_id: z.string().nullable().optional(),
    batch_id: z.string().nullable().optional(),
    internship_role: z.string().max(120).optional(),
    start_date: z.string().optional(),
    end_date: z.string().optional(),
    required_weeks: z.coerce.number().int().min(1).max(52).optional(),
    supervisor_id: z.string().nullable().optional(),
    supervisor_name: z.string().max(100).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0]?.message });

  const d = parsed.data;
  if ((d.github_url && !isSafeHttpUrl(d.github_url)) || (d.linkedin_url && !isSafeHttpUrl(d.linkedin_url))) {
    return res.status(400).json({ error: 'Profile links must be valid public http(s) URLs.' });
  }

  if (d.full_name || d.phone !== undefined) {
    db.prepare(
      `UPDATE users SET full_name = COALESCE(?, full_name), phone = COALESCE(?, phone), updated_at = datetime('now') WHERE id = ?`
    ).run(d.full_name ?? null, d.phone ?? null, req.params.id);
  }

  if (isAdmin) {
    let resolvedSupervisorName = d.supervisor_name ?? null;
    if (d.supervisor_id) {
      const sup = db
        .prepare("SELECT full_name FROM users WHERE id = ? AND role = 'SUPERVISOR'")
        .get(d.supervisor_id) as { full_name: string } | undefined;
      if (sup) resolvedSupervisorName = sup.full_name;
    }
    db.prepare(
      `UPDATE intern_profiles
       SET university = COALESCE(?, university),
           github_url = COALESCE(?, github_url),
           linkedin_url = COALESCE(?, linkedin_url),
           department_id = COALESCE(?, department_id),
           batch_id = COALESCE(?, batch_id),
           internship_role = COALESCE(?, internship_role),
           start_date = COALESCE(?, start_date),
           end_date = COALESCE(?, end_date),
           required_weeks = COALESCE(?, required_weeks),
           supervisor_id = CASE WHEN ? THEN ? ELSE supervisor_id END,
           supervisor_name = COALESCE(?, supervisor_name),
           updated_at = datetime('now')
       WHERE user_id = ?`
    ).run(
      d.university ?? null,
      d.github_url ?? null,
      d.linkedin_url ?? null,
      d.department_id ?? null,
      d.batch_id ?? null,
      d.internship_role ?? null,
      d.start_date ?? null,
      d.end_date ?? null,
      d.required_weeks ?? null,
      d.supervisor_id !== undefined ? 1 : 0,
      d.supervisor_id ?? null,
      resolvedSupervisorName,
      req.params.id
    );
  } else {
    db.prepare(
      `UPDATE intern_profiles
       SET university = COALESCE(?, university),
           github_url = COALESCE(?, github_url),
           linkedin_url = COALESCE(?, linkedin_url),
           updated_at = datetime('now')
       WHERE user_id = ?`
    ).run(d.university ?? null, d.github_url ?? null, d.linkedin_url ?? null, req.params.id);
  }

  res.json({ ok: true });
});

apiRouter.patch('/interns/:id/lifecycle', requireAuth, requireAdmin, (req: AuthedRequest, res) => {
  const schema = z.object({
    lifecycle_status: z.enum(['Active', 'Completed', 'Extended', 'Withdrawn', 'Terminated']),
    new_end_date: z.string().optional(),
    reason: z.string().min(4, 'A formal reason is required for internship lifecycle decisions.'),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0]?.message });

  const prev = db.prepare('SELECT * FROM intern_profiles WHERE user_id = ?').get(req.params.id) as any;
  if (!prev) return res.status(404).json({ error: 'Intern profile not found.' });

  if (parsed.data.lifecycle_status === 'Completed' && prev.counted_weeks < prev.required_weeks) {
    return res.status(400).json({
      error: `Cannot mark internship Completed yet: only ${prev.counted_weeks} of ${prev.required_weeks} required weeks have been counted.`,
    });
  }

  const prevEndDate = parsed.data.lifecycle_status === 'Extended' ? prev.end_date : prev.previous_end_date;
  const endDate = parsed.data.new_end_date || prev.end_date;

  db.prepare(
    `UPDATE intern_profiles
     SET lifecycle_status = ?, end_date = ?, previous_end_date = ?, lifecycle_notes = ?, updated_at = datetime('now')
     WHERE user_id = ?`
  ).run(parsed.data.lifecycle_status, endDate, prevEndDate, parsed.data.reason, req.params.id);

  writeAuditLog({
    actorId: req.user!.id,
    actorName: req.user!.full_name,
    action: 'LIFECYCLE_UPDATED',
    entityType: 'intern_profiles',
    entityId: req.params.id,
    previousValues: { lifecycle_status: prev.lifecycle_status, end_date: prev.end_date },
    updatedValues: { lifecycle_status: parsed.data.lifecycle_status, end_date: endDate },
    reason: parsed.data.reason,
    requestId: req.requestId,
  });

  res.json({ ok: true });
});

// ============================================================================
// ATTENDANCE & CORRECTIONS (SERVER UTC CLOCK -> PKT DISPLAY)
// ============================================================================
apiRouter.get('/attendance', requireAuth, (req: AuthedRequest, res) => {
  const isStaff = isStaffRole(req.user!.role);
  const { internId, date, departmentId } = req.query as Record<string, string>;

  let sql = `
    SELECT a.*, u.full_name as intern_name, u.avatar_url, ip.internship_role, d.name as department_name
    FROM attendance a
    JOIN users u ON u.id = a.intern_id
    LEFT JOIN intern_profiles ip ON ip.user_id = u.id
    LEFT JOIN departments d ON d.id = ip.department_id
    WHERE 1=1
  `;
  const params: any[] = [];
  if (!isStaff) {
    sql += ' AND a.intern_id = ?';
    params.push(req.user!.id);
  } else {
    const scopedIds = getScopedInternIds(req.user!);
    if (scopedIds !== null) {
      if (scopedIds.length === 0) return res.json({ timezone: getCompanyTimezone(), records: [] });
      sql += ` AND a.intern_id IN (${scopedIds.map(() => '?').join(',')})`;
      params.push(...scopedIds);
    }
    if (internId) {
      sql += ' AND a.intern_id = ?';
      params.push(internId);
    }
    if (departmentId) {
      sql += ' AND ip.department_id = ?';
      params.push(departmentId);
    }
  }
  if (date) {
    sql += ' AND a.work_date = ?';
    params.push(date);
  }
  sql += ' ORDER BY a.work_date DESC, u.full_name ASC LIMIT 200';
  res.json({ timezone: getCompanyTimezone(), records: db.prepare(sql).all(...params) });
});

apiRouter.post('/attendance/clock-in', requireAuth, (req: AuthedRequest, res) => {
  if (req.user!.role !== 'INTERN') {
    return res.status(403).json({ error: 'Only intern accounts can clock in.' });
  }
  const now = new Date();
  const workDate = getCompanyDateString(now);
  const clockInUtc = now.toISOString();

  // Compute late arrival strictly on server using company timezone
  const startStr = getSetting('office_start_time', '09:00');
  const [sh, sm] = startStr.split(':').map(Number);
  const threshold = Number(getSetting('late_threshold_minutes', '15'));
  const currentMins = getCompanyMinutesOfDay(now);
  const isLate = currentMins > sh * 60 + sm + threshold;

  const tx = db.transaction(() => {
    const existing = db
      .prepare('SELECT * FROM attendance WHERE intern_id = ? AND work_date = ?')
      .get(req.user!.id, workDate) as any;

    if (existing) {
      return { conflict: true, record: existing };
    }

    const id = `att-${crypto.randomUUID().slice(0, 10)}`;
    db.prepare(
      `INSERT INTO attendance (id, intern_id, work_date, clock_in_utc, worked_minutes, status, notes)
       VALUES (?, ?, ?, ?, 0, 'Clocked In', ?)`
    ).run(id, req.user!.id, workDate, clockInUtc, isLate ? 'Arrived after late threshold' : '');

    return { conflict: false, record: db.prepare('SELECT * FROM attendance WHERE id = ?').get(id) };
  });

  const result = tx();
  if (result.conflict) {
    return res.status(409).json({
      error: 'Duplicate clock-in prevented: an attendance session already exists for today.',
      record: result.record,
    });
  }
  res.status(201).json({ record: result.record, serverTimeUtc: clockInUtc, timezone: getCompanyTimezone() });
});

apiRouter.post('/attendance/clock-out', requireAuth, (req: AuthedRequest, res) => {
  if (req.user!.role !== 'INTERN') {
    return res.status(403).json({ error: 'Only intern accounts can clock out.' });
  }
  const now = new Date();
  const workDate = getCompanyDateString(now);
  const clockOutUtc = now.toISOString();

  const existing = db
    .prepare('SELECT * FROM attendance WHERE intern_id = ? AND work_date = ?')
    .get(req.user!.id, workDate) as any;

  if (!existing || !existing.clock_in_utc) {
    return res.status(400).json({ error: 'You must clock in before clocking out.' });
  }
  if (existing.clock_out_utc) {
    return res.status(409).json({ error: 'You have already clocked out for today.' });
  }

  const diffMs = Math.max(0, now.getTime() - new Date(existing.clock_in_utc).getTime());
  const workedMinutes = Math.round(diffMs / 60_000);
  const wasLate = (existing.notes || '').includes('late threshold');
  const finalStatus = wasLate ? 'Late' : 'Present';

  db.prepare(
    `UPDATE attendance SET clock_out_utc = ?, worked_minutes = ?, status = ?, updated_at = datetime('now') WHERE id = ?`
  ).run(clockOutUtc, workedMinutes, finalStatus, existing.id);

  res.json({ record: db.prepare('SELECT * FROM attendance WHERE id = ?').get(existing.id) });
});

apiRouter.get('/attendance/corrections', requireAuth, (req: AuthedRequest, res) => {
  const isStaff = isStaffRole(req.user!.role);
  const scopedIds = isStaff ? getScopedInternIds(req.user!) : [req.user!.id];
  if (scopedIds !== null && scopedIds.length === 0) return res.json([]);
  const whereClause =
    scopedIds === null ? '' : `WHERE ac.intern_id IN (${scopedIds.map(() => '?').join(',')})`;
  const sql = `
    SELECT ac.*, u.full_name as intern_name, r.full_name as reviewer_name
    FROM attendance_corrections ac
    JOIN users u ON u.id = ac.intern_id
    LEFT JOIN users r ON r.id = ac.reviewer_id
    ${whereClause}
    ORDER BY ac.created_at DESC
  `;
  const rows = scopedIds === null ? db.prepare(sql).all() : db.prepare(sql).all(...scopedIds);
  res.json(rows);
});

apiRouter.post('/attendance/corrections', requireAuth, (req: AuthedRequest, res) => {
  const schema = z.object({
    attendance_id: z.string().min(1),
    requested_clock_in: z.string().min(10),
    requested_clock_out: z.string().optional().nullable(),
    reason: z.string().min(8, 'Please explain the reason for this attendance correction.'),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0]?.message });

  const att = db.prepare('SELECT * FROM attendance WHERE id = ?').get(parsed.data.attendance_id) as any;
  if (!att) return res.status(404).json({ error: 'Attendance record not found.' });
  if (req.user!.role !== 'ADMIN' && att.intern_id !== req.user!.id) {
    return res.status(403).json({ error: 'Unauthorized to request correction for another intern.' });
  }

  const id = `corr-${crypto.randomUUID().slice(0, 10)}`;
  db.prepare(
    `INSERT INTO attendance_corrections (
      id, attendance_id, intern_id, work_date, original_clock_in, original_clock_out,
      requested_clock_in, requested_clock_out, reason, status
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'Pending')`
  ).run(
    id,
    att.id,
    att.intern_id,
    att.work_date,
    att.clock_in_utc,
    att.clock_out_utc,
    parsed.data.requested_clock_in,
    parsed.data.requested_clock_out || att.clock_out_utc,
    parsed.data.reason.trim()
  );

  db.prepare("UPDATE attendance SET status = 'Correction Pending' WHERE id = ?").run(att.id);
  res.status(201).json({ id });
});

apiRouter.patch('/attendance/corrections/:id/decision', requireAuth, requireSupervisorOrAdmin, (req: AuthedRequest, res) => {
  const schema = z.object({
    decision: z.enum(['Approved', 'Rejected']),
    reviewer_notes: z.string().min(3, 'Reviewer note is required.'),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0]?.message });

  const corr = db.prepare('SELECT * FROM attendance_corrections WHERE id = ?').get(req.params.id) as any;
  if (!corr) return res.status(404).json({ error: 'Correction request not found.' });
  if (!canAccessIntern(req.user!, corr.intern_id)) {
    return res.status(403).json({ error: 'You can only review correction requests for your assigned interns.' });
  }

  const nowIso = new Date().toISOString();
  const tx = db.transaction(() => {
    db.prepare(
      `UPDATE attendance_corrections SET status = ?, reviewer_id = ?, reviewer_notes = ?, reviewed_at = ? WHERE id = ?`
    ).run(parsed.data.decision, req.user!.id, parsed.data.reviewer_notes.trim(), nowIso, corr.id);

    if (parsed.data.decision === 'Approved') {
      const inMs = corr.requested_clock_in ? new Date(corr.requested_clock_in).getTime() : 0;
      const outMs = corr.requested_clock_out ? new Date(corr.requested_clock_out).getTime() : 0;
      const mins = inMs && outMs && outMs > inMs ? Math.round((outMs - inMs) / 60_000) : 480;
      db.prepare(
        `UPDATE attendance SET clock_in_utc = ?, clock_out_utc = ?, worked_minutes = ?, status = 'Present', updated_at = ? WHERE id = ?`
      ).run(corr.requested_clock_in, corr.requested_clock_out, mins, nowIso, corr.attendance_id);
    } else {
      db.prepare(`UPDATE attendance SET status = 'Present', updated_at = ? WHERE id = ?`).run(nowIso, corr.attendance_id);
    }

    writeAuditLog({
      actorId: req.user!.id,
      actorName: req.user!.full_name,
      action: `ATTENDANCE_CORRECTION_${parsed.data.decision.toUpperCase()}`,
      entityType: 'attendance_corrections',
      entityId: corr.id,
      previousValues: { clock_in: corr.original_clock_in, clock_out: corr.original_clock_out },
      updatedValues: { clock_in: corr.requested_clock_in, clock_out: corr.requested_clock_out, decision: parsed.data.decision },
      reason: parsed.data.reviewer_notes.trim(),
      requestId: req.requestId,
    });

    createNotification({
      userId: corr.intern_id,
      title: `Attendance Correction ${parsed.data.decision}`,
      message: `Your correction for ${corr.work_date} was ${parsed.data.decision.toLowerCase()}: ${parsed.data.reviewer_notes.trim()}`,
      category: 'attendance',
      linkTab: 'attendance',
    });
  });
  tx();

  res.json({ ok: true });
});

// ============================================================================
// LEAVE & HOLIDAY MANAGEMENT
// ============================================================================
apiRouter.get('/leave', requireAuth, (req: AuthedRequest, res) => {
  const isStaff = isStaffRole(req.user!.role);
  const scopedIds = isStaff ? getScopedInternIds(req.user!) : [req.user!.id];
  if (scopedIds !== null && scopedIds.length === 0) return res.json([]);
  const whereClause =
    scopedIds === null ? '' : `WHERE lr.intern_id IN (${scopedIds.map(() => '?').join(',')})`;
  const sql = `
    SELECT lr.*, u.full_name as intern_name, r.full_name as reviewer_name
    FROM leave_requests lr
    JOIN users u ON u.id = lr.intern_id
    LEFT JOIN users r ON r.id = lr.reviewer_id
    ${whereClause}
    ORDER BY lr.created_at DESC
  `;
  res.json(scopedIds === null ? db.prepare(sql).all() : db.prepare(sql).all(...scopedIds));
});

apiRouter.post('/leave', requireAuth, (req: AuthedRequest, res) => {
  const schema = z.object({
    leave_type: z.enum(['Sick Leave', 'Academic Exam', 'Personal Emergency', 'Casual Leave']),
    start_date: z.string().min(8),
    end_date: z.string().min(8),
    reason: z.string().min(6, 'Please state the reason for leave.'),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0]?.message });

  const id = `leave-${crypto.randomUUID().slice(0, 10)}`;
  db.prepare(
    `INSERT INTO leave_requests (id, intern_id, leave_type, start_date, end_date, reason, status)
     VALUES (?, ?, ?, ?, ?, ?, 'Pending')`
  ).run(id, req.user!.id, parsed.data.leave_type, parsed.data.start_date, parsed.data.end_date, parsed.data.reason.trim());

  const admins = db.prepare("SELECT id FROM users WHERE role = 'ADMIN'").all() as { id: string }[];
  for (const adm of admins) {
    createNotification({
      userId: adm.id,
      title: 'Leave Request Submitted',
      message: `${req.user!.full_name} requested ${parsed.data.leave_type} (${parsed.data.start_date} to ${parsed.data.end_date}).`,
      category: 'leave',
      linkTab: 'attendance',
    });
  }

  res.status(201).json({ id });
});

apiRouter.patch('/leave/:id/decision', requireAuth, requireSupervisorOrAdmin, (req: AuthedRequest, res) => {
  const schema = z.object({
    decision: z.enum(['Approved', 'Rejected']),
    reviewer_feedback: z.string().min(3, 'Feedback is required.'),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0]?.message });

  const leave = db.prepare('SELECT * FROM leave_requests WHERE id = ?').get(req.params.id) as any;
  if (!leave) return res.status(404).json({ error: 'Leave request not found.' });
  if (!canAccessIntern(req.user!, leave.intern_id)) {
    return res.status(403).json({ error: 'You can only review leave requests for your assigned interns.' });
  }

  const nowIso = new Date().toISOString();
  db.prepare(
    `UPDATE leave_requests SET status = ?, reviewer_id = ?, reviewer_feedback = ?, reviewed_at = ? WHERE id = ?`
  ).run(parsed.data.decision, req.user!.id, parsed.data.reviewer_feedback.trim(), nowIso, leave.id);

  // If approved, record Leave attendance entry so it never creates a false absence
  if (parsed.data.decision === 'Approved') {
    db.prepare(
      `INSERT INTO attendance (id, intern_id, work_date, status, notes)
       VALUES (?, ?, ?, 'Leave', ?)
       ON CONFLICT(intern_id, work_date) DO UPDATE SET status = 'Leave', notes = excluded.notes`
    ).run(`att-lv-${crypto.randomUUID().slice(0, 8)}`, leave.intern_id, leave.start_date, `Approved ${leave.leave_type}`);
  }

  writeAuditLog({
    actorId: req.user!.id,
    actorName: req.user!.full_name,
    action: `LEAVE_${parsed.data.decision.toUpperCase()}`,
    entityType: 'leave_requests',
    entityId: leave.id,
    previousValues: { status: leave.status },
    updatedValues: { status: parsed.data.decision },
    reason: parsed.data.reviewer_feedback.trim(),
    requestId: req.requestId,
  });

  createNotification({
    userId: leave.intern_id,
    title: `Leave Request ${parsed.data.decision}`,
    message: `Your ${leave.leave_type} (${leave.start_date}) was ${parsed.data.decision.toLowerCase()}. ${parsed.data.reviewer_feedback.trim()}`,
    category: 'leave',
    linkTab: 'attendance',
  });

  const internUser = db.prepare('SELECT full_name, email FROM users WHERE id = ?').get(leave.intern_id) as
    | { full_name: string; email: string }
    | undefined;
  triggerExternalAlertAsync({
    event: 'leave_decision',
    title: `Leave Request ${parsed.data.decision}: ${internUser?.full_name || leave.intern_id}`,
    message: `${leave.leave_type} (${leave.start_date} to ${leave.end_date}) was ${parsed.data.decision.toLowerCase()} by ${req.user!.full_name}. Feedback: ${parsed.data.reviewer_feedback.trim()}`,
    recipientEmail: internUser?.email,
    metadata: {
      Intern: internUser?.full_name || leave.intern_id,
      Type: leave.leave_type,
      Decision: parsed.data.decision,
    },
  });

  res.json({ ok: true });
});

apiRouter.get('/holidays', requireAuth, (_req, res) => {
  res.json(db.prepare('SELECT * FROM holidays ORDER BY holiday_date ASC').all());
});

apiRouter.post('/holidays', requireAuth, requireAdmin, (req: AuthedRequest, res) => {
  const schema = z.object({
    title: z.string().min(2).max(120),
    holiday_date: z.string().min(8),
    scope_type: z.enum(['All', 'Department', 'Batch']).default('All'),
    scope_id: z.string().nullable().optional(),
    description: z.string().optional().default(''),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0]?.message });

  const id = `hol-${crypto.randomUUID().slice(0, 8)}`;
  db.prepare(
    'INSERT INTO holidays (id, title, holiday_date, scope_type, scope_id, description) VALUES (?, ?, ?, ?, ?, ?)'
  ).run(id, parsed.data.title.trim(), parsed.data.holiday_date, parsed.data.scope_type, parsed.data.scope_id || null, parsed.data.description.trim());
  res.status(201).json({ id });
});

apiRouter.delete('/holidays/:id', requireAuth, requireAdmin, (req, res) => {
  db.prepare('DELETE FROM holidays WHERE id = ?').run(req.params.id);
  res.json({ ok: true });
});

// ============================================================================
// WEEKLY TASKS, DAILY REPORTS (WITH VERSIONING), FRIDAY DEMOS & WEEK ENGINE
// ============================================================================
apiRouter.get('/weekly-tasks', requireAuth, (_req, res) => {
  const tasks = db.prepare('SELECT * FROM weekly_tasks ORDER BY week_number DESC').all() as any[];
  const items = db.prepare('SELECT * FROM daily_task_items ORDER BY day_index ASC').all() as any[];
  res.json(
    tasks.map((t) => ({
      ...t,
      daily_items: items.filter((i) => i.weekly_task_id === t.id),
    }))
  );
});

apiRouter.post('/weekly-tasks', requireAuth, requireAdmin, (req: AuthedRequest, res) => {
  const schema = z.object({
    week_number: z.coerce.number().int().min(1).max(52),
    title: z.string().min(3).max(160),
    project_description: z.string().min(5),
    instructions: z.string().optional().default(''),
    expected_outcomes: z.string().optional().default(''),
    start_date: z.string().min(8),
    end_date: z.string().min(8),
    weekly_deadline: z.string().min(8),
    grace_hours: z.coerce.number().int().min(0).max(72).default(12),
    audience_type: z.enum(['All', 'Department', 'Batch', 'Individual']).default('All'),
    audience_id: z.string().nullable().optional(),
    rubric: z.string().optional().default(''),
    daily_tasks: z.array(
      z.object({
        day_of_week: z.enum(['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday']),
        title: z.string().min(2),
        description: z.string().optional().default(''),
        deliverable_hint: z.string().optional().default(''),
      })
    ),
  });

  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0]?.message });
  const d = parsed.data;

  const taskId = `wt-${crypto.randomUUID().slice(0, 10)}`;
  const dayOrder: Record<string, number> = { Monday: 1, Tuesday: 2, Wednesday: 3, Thursday: 4, Friday: 5 };

  const tx = db.transaction(() => {
    db.prepare(
      `INSERT INTO weekly_tasks (
        id, week_number, title, project_description, instructions, expected_outcomes,
        start_date, end_date, weekly_deadline, grace_hours, audience_type, audience_id, rubric, created_by
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      taskId,
      d.week_number,
      d.title.trim(),
      d.project_description.trim(),
      d.instructions.trim(),
      d.expected_outcomes.trim(),
      d.start_date,
      d.end_date,
      d.weekly_deadline,
      d.grace_hours,
      d.audience_type,
      d.audience_id || null,
      d.rubric.trim(),
      req.user!.id
    );

    const insItem = db.prepare(
      `INSERT INTO daily_task_items (id, weekly_task_id, day_of_week, day_index, title, description, deliverable_hint)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    );
    for (const item of d.daily_tasks) {
      insItem.run(
        `dti-${crypto.randomUUID().slice(0, 8)}`,
        taskId,
        item.day_of_week,
        dayOrder[item.day_of_week],
        item.title.trim(),
        item.description.trim(),
        item.deliverable_hint.trim()
      );
    }

    // Assign intern_week_records to matching active interns
    let targetInterns: { user_id: string }[] = [];
    if (d.audience_type === 'All') {
      targetInterns = db
        .prepare("SELECT ip.user_id FROM intern_profiles ip JOIN users u ON u.id = ip.user_id WHERE u.account_status = 'Active' AND ip.lifecycle_status = 'Active'")
        .all() as any[];
    } else if (d.audience_type === 'Department' && d.audience_id) {
      targetInterns = db
        .prepare("SELECT ip.user_id FROM intern_profiles ip JOIN users u ON u.id = ip.user_id WHERE u.account_status = 'Active' AND ip.department_id = ?")
        .all(d.audience_id) as any[];
    } else if (d.audience_type === 'Batch' && d.audience_id) {
      targetInterns = db
        .prepare("SELECT ip.user_id FROM intern_profiles ip JOIN users u ON u.id = ip.user_id WHERE u.account_status = 'Active' AND ip.batch_id = ?")
        .all(d.audience_id) as any[];
    } else if (d.audience_type === 'Individual' && d.audience_id) {
      targetInterns = [{ user_id: d.audience_id }];
    }

    const insRec = db.prepare(
      `INSERT OR IGNORE INTO intern_week_records (id, intern_id, weekly_task_id, week_number, status)
       VALUES (?, ?, ?, ?, 'In Progress')`
    );
    for (const t of targetInterns) {
      insRec.run(`iwr-${crypto.randomUUID().slice(0, 10)}`, t.user_id, taskId, d.week_number);
      createNotification({
        userId: t.user_id,
        title: `New Week ${d.week_number} Task Assigned`,
        message: `${d.title.trim()} (${d.start_date} – ${d.end_date}) is now live in your weekly workspace.`,
        category: 'task',
        linkTab: 'weeks',
        dedupeKey: `task-${taskId}-${t.user_id}`,
      });
    }

    writeAuditLog({
      actorId: req.user!.id,
      actorName: req.user!.full_name,
      action: 'WEEKLY_TASK_CREATED',
      entityType: 'weekly_tasks',
      entityId: taskId,
      updatedValues: { week_number: d.week_number, title: d.title, assigned_count: targetInterns.length },
      requestId: req.requestId,
    });
  });
  tx();

  res.status(201).json({ id: taskId });
});

apiRouter.get('/daily-reports', requireAuth, (req: AuthedRequest, res) => {
  const isStaff = isStaffRole(req.user!.role);
  const { status, internId } = req.query as Record<string, string>;
  let sql = `
    SELECT dr.*, u.full_name as intern_name, u.avatar_url, wt.week_number, wt.title as week_title,
           rv.full_name as reviewer_name
    FROM daily_reports dr
    JOIN users u ON u.id = dr.intern_id
    LEFT JOIN weekly_tasks wt ON wt.id = dr.weekly_task_id
    LEFT JOIN users rv ON rv.id = dr.reviewer_id
    WHERE 1=1
  `;
  const params: any[] = [];
  if (!isStaff) {
    sql += ' AND dr.intern_id = ?';
    params.push(req.user!.id);
  } else {
    sql += " AND dr.status != 'Draft'"; // Staff don't see intern private drafts
    const scopedIds = getScopedInternIds(req.user!);
    if (scopedIds !== null) {
      if (scopedIds.length === 0) return res.json([]);
      sql += ` AND dr.intern_id IN (${scopedIds.map(() => '?').join(',')})`;
      params.push(...scopedIds);
    }
    if (internId) {
      sql += ' AND dr.intern_id = ?';
      params.push(internId);
    }
  }
  if (status) {
    sql += ' AND dr.status = ?';
    params.push(status);
  }
  sql += ' ORDER BY dr.updated_at DESC';
  res.json(db.prepare(sql).all(...params));
});

apiRouter.get('/daily-reports/:id/versions', requireAuth, (req: AuthedRequest, res) => {
  const rep = db.prepare('SELECT * FROM daily_reports WHERE id = ?').get(req.params.id) as any;
  if (!rep) return res.status(404).json({ error: 'Report not found.' });
  if (req.user!.role !== 'ADMIN' && rep.intern_id !== req.user!.id) {
    return res.status(403).json({ error: 'Unauthorized.' });
  }
  const versions = db
    .prepare('SELECT * FROM daily_report_versions WHERE report_id = ? ORDER BY version_number DESC')
    .all(rep.id);
  res.json(versions);
});

apiRouter.post('/daily-reports', requireAuth, (req: AuthedRequest, res) => {
  const schema = z.object({
    id: z.string().optional(),
    weekly_task_id: z.string().nullable().optional(),
    day_of_week: z.enum(['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday']),
    report_date: z.string().min(8),
    assigned_task: z.string().min(2),
    work_completed: z.string(),
    work_in_progress: z.string().optional().default(''),
    skills_learned: z.string().optional().default(''),
    blockers: z.string().optional().default(''),
    next_day_plan: z.string().optional().default(''),
    github_url: z.string().optional().default(''),
    live_url: z.string().optional().default(''),
    screenshot_url: z.string().optional().default(''),
    additional_notes: z.string().optional().default(''),
    submit: z.boolean().default(true),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0]?.message });
  const d = parsed.data;

  if (!isSafeHttpUrl(d.github_url) || !isSafeHttpUrl(d.live_url) || !isSafeHttpUrl(d.screenshot_url)) {
    return res.status(400).json({ error: 'All repository, deployment, and screenshot URLs must be valid http(s) URLs.' });
  }

  // Enforce mandatory fields when submitting (Drafts may be partial, Submissions must be complete)
  if (d.submit && d.work_completed.trim().length < 15) {
    return res.status(400).json({
      error: 'Mandatory field check: please describe at least 15 characters of completed work before submitting.',
    });
  }

  const nowIso = new Date().toISOString();
  const nextStatus = d.submit ? 'Submitted' : 'Draft';

  if (d.id) {
    const existing = db.prepare('SELECT * FROM daily_reports WHERE id = ?').get(d.id) as any;
    if (!existing) return res.status(404).json({ error: 'Report not found.' });
    if (existing.intern_id !== req.user!.id) return res.status(403).json({ error: 'Unauthorized.' });
    if (existing.status === 'Accepted') {
      return res.status(400).json({ error: 'Accepted reports are immutable and cannot be modified.' });
    }

    const newVersion = d.submit ? Number(existing.current_version) + (existing.status === 'Draft' ? 0 : 1) : existing.current_version;

    db.prepare(
      `UPDATE daily_reports
       SET assigned_task = ?, work_completed = ?, work_in_progress = ?, skills_learned = ?,
           blockers = ?, next_day_plan = ?, github_url = ?, live_url = ?, screenshot_url = ?,
           additional_notes = ?, status = ?, current_version = ?, updated_at = ?
       WHERE id = ?`
    ).run(
      d.assigned_task.trim(),
      d.work_completed.trim(),
      d.work_in_progress.trim(),
      d.skills_learned.trim(),
      d.blockers.trim(),
      d.next_day_plan.trim(),
      d.github_url.trim(),
      d.live_url.trim(),
      d.screenshot_url.trim(),
      d.additional_notes.trim(),
      nextStatus,
      newVersion,
      nowIso,
      existing.id
    );

    if (d.submit) {
      db.prepare(
        'INSERT INTO daily_report_versions (id, report_id, version_number, snapshot_json, submitted_at) VALUES (?, ?, ?, ?, ?)'
      ).run(
        `ver-${crypto.randomUUID().slice(0, 10)}`,
        existing.id,
        newVersion,
        JSON.stringify({
          assigned_task: d.assigned_task,
          work_completed: d.work_completed,
          skills_learned: d.skills_learned,
          github_url: d.github_url,
          live_url: d.live_url,
        }),
        nowIso
      );
    }
    return res.json({ id: existing.id, version: newVersion, status: nextStatus });
  }

  const id = `rep-${crypto.randomUUID().slice(0, 10)}`;
  db.prepare(
    `INSERT INTO daily_reports (
      id, intern_id, weekly_task_id, day_of_week, report_date, assigned_task,
      work_completed, work_in_progress, skills_learned, blockers, next_day_plan,
      github_url, live_url, screenshot_url, additional_notes, status, current_version, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)`
  ).run(
    id,
    req.user!.id,
    d.weekly_task_id || null,
    d.day_of_week,
    d.report_date,
    d.assigned_task.trim(),
    d.work_completed.trim(),
    d.work_in_progress.trim(),
    d.skills_learned.trim(),
    d.blockers.trim(),
    d.next_day_plan.trim(),
    d.github_url.trim(),
    d.live_url.trim(),
    d.screenshot_url.trim(),
    d.additional_notes.trim(),
    nextStatus,
    nowIso
  );

  if (d.submit) {
    db.prepare(
      'INSERT INTO daily_report_versions (id, report_id, version_number, snapshot_json, submitted_at) VALUES (?, ?, 1, ?, ?)'
    ).run(
      `ver-${crypto.randomUUID().slice(0, 10)}`,
      id,
      JSON.stringify({
        assigned_task: d.assigned_task,
        work_completed: d.work_completed,
        skills_learned: d.skills_learned,
        github_url: d.github_url,
        live_url: d.live_url,
      }),
      nowIso
    );
  }

  res.status(201).json({ id, version: 1, status: nextStatus });
});

apiRouter.patch('/daily-reports/:id/review', requireAuth, requireSupervisorOrAdmin, (req: AuthedRequest, res) => {
  const schema = z.object({
    decision: z.enum(['Accepted', 'Needs Revision', 'Rejected']),
    feedback: z.string(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0]?.message });

  if (parsed.data.decision !== 'Accepted' && parsed.data.feedback.trim().length < 6) {
    return res.status(400).json({
      error: 'Actionable feedback is mandatory when requesting a revision or rejecting a report.',
    });
  }

  const rep = db.prepare('SELECT * FROM daily_reports WHERE id = ?').get(req.params.id) as any;
  if (!rep) return res.status(404).json({ error: 'Report not found.' });
  if (!canAccessIntern(req.user!, rep.intern_id)) {
    return res.status(403).json({ error: 'You can only review reports for your assigned interns.' });
  }

  const nowIso = new Date().toISOString();
  db.prepare(
    `UPDATE daily_reports SET status = ?, reviewer_id = ?, reviewer_feedback = ?, reviewed_at = ?, updated_at = ? WHERE id = ?`
  ).run(parsed.data.decision, req.user!.id, parsed.data.feedback.trim(), nowIso, nowIso, rep.id);

  writeAuditLog({
    actorId: req.user!.id,
    actorName: req.user!.full_name,
    action: `REPORT_${parsed.data.decision.replace(' ', '_').toUpperCase()}`,
    entityType: 'daily_reports',
    entityId: rep.id,
    previousValues: { status: rep.status },
    updatedValues: { status: parsed.data.decision },
    reason: parsed.data.feedback.trim(),
    requestId: req.requestId,
  });

  createNotification({
    userId: rep.intern_id,
    title: `Daily Report ${parsed.data.decision}`,
    message: `Your ${rep.day_of_week} report (${rep.report_date}) was marked "${parsed.data.decision}". ${parsed.data.feedback.trim()}`,
    category: 'report',
    linkTab: 'reports',
  });

  res.json({ ok: true });
});

// Friday Demonstrations
apiRouter.get('/friday-demos', requireAuth, (req: AuthedRequest, res) => {
  const isStaff = isStaffRole(req.user!.role);
  const scopedIds = isStaff ? getScopedInternIds(req.user!) : [req.user!.id];
  if (scopedIds !== null && scopedIds.length === 0) return res.json([]);
  const whereClause =
    scopedIds === null ? '' : `WHERE fd.intern_id IN (${scopedIds.map(() => '?').join(',')})`;
  const sql = `
    SELECT fd.*, u.full_name as intern_name, wt.week_number, wt.title as week_title
    FROM friday_demos fd
    JOIN users u ON u.id = fd.intern_id
    JOIN weekly_tasks wt ON wt.id = fd.weekly_task_id
    ${whereClause}
    ORDER BY fd.updated_at DESC
  `;
  res.json(scopedIds === null ? db.prepare(sql).all() : db.prepare(sql).all(...scopedIds));
});

apiRouter.post('/friday-demos', requireAuth, (req: AuthedRequest, res) => {
  const schema = z.object({
    weekly_task_id: z.string().min(1),
    project_title: z.string().min(3).max(160),
    github_url: z.string().url('Valid GitHub repository URL is required.'),
    live_url: z.string().url('Valid live deployment URL is required.'),
    video_url: z.string().url('Valid Friday demonstration video URL is required.'),
    summary: z.string().min(15, 'Please provide a concise project summary (15+ characters).'),
    screenshot_url: z.string().optional().default(''),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0]?.message });
  const d = parsed.data;

  if (!isSafeHttpUrl(d.github_url) || !isSafeHttpUrl(d.live_url) || !isSafeHttpUrl(d.video_url) || !isSafeHttpUrl(d.screenshot_url)) {
    return res.status(400).json({ error: 'All links must be safe public http(s) URLs.' });
  }

  const nowIso = new Date().toISOString();
  const existing = db
    .prepare('SELECT * FROM friday_demos WHERE intern_id = ? AND weekly_task_id = ?')
    .get(req.user!.id, d.weekly_task_id) as any;

  if (existing) {
    db.prepare(
      `UPDATE friday_demos
       SET project_title = ?, github_url = ?, live_url = ?, video_url = ?, summary = ?,
           screenshot_url = ?, status = 'Submitted', accessibility_confirmed = 0,
           version = version + 1, updated_at = ?
       WHERE id = ?`
    ).run(d.project_title.trim(), d.github_url.trim(), d.live_url.trim(), d.video_url.trim(), d.summary.trim(), d.screenshot_url.trim(), nowIso, existing.id);
  } else {
    db.prepare(
      `INSERT INTO friday_demos (
        id, intern_id, weekly_task_id, project_title, github_url, live_url, video_url, summary, screenshot_url, status
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'Submitted')`
    ).run(
      `demo-${crypto.randomUUID().slice(0, 10)}`,
      req.user!.id,
      d.weekly_task_id,
      d.project_title.trim(),
      d.github_url.trim(),
      d.live_url.trim(),
      d.video_url.trim(),
      d.summary.trim(),
      d.screenshot_url.trim()
    );
  }

  // Move week record to Pending Review if it was In Progress/Incomplete
  db.prepare(
    `UPDATE intern_week_records SET status = 'Pending Review', updated_at = ?
     WHERE intern_id = ? AND weekly_task_id = ? AND is_counted = 0`
  ).run(nowIso, req.user!.id, d.weekly_task_id);

  res.status(201).json({ ok: true });
});

apiRouter.patch('/friday-demos/:id/review', requireAuth, requireSupervisorOrAdmin, (req: AuthedRequest, res) => {
  const schema = z.object({
    decision: z.enum(['Accepted', 'Needs Revision', 'Rejected']),
    accessibility_confirmed: z.boolean(),
    feedback: z.string(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0]?.message });

  if (parsed.data.decision === 'Accepted' && !parsed.data.accessibility_confirmed) {
    return res.status(400).json({
      error: 'Reviewer must confirm that the GitHub, live deployment, and video links are accessible before accepting.',
    });
  }
  if (parsed.data.decision !== 'Accepted' && parsed.data.feedback.trim().length < 6) {
    return res.status(400).json({ error: 'Actionable feedback is required when requesting revision or rejecting.' });
  }

  const demo = db.prepare('SELECT * FROM friday_demos WHERE id = ?').get(req.params.id) as any;
  if (!demo) return res.status(404).json({ error: 'Friday demonstration record not found.' });
  if (!canAccessIntern(req.user!, demo.intern_id)) {
    return res.status(403).json({ error: 'You can only review demos for your assigned interns.' });
  }

  const nowIso = new Date().toISOString();
  db.prepare(
    `UPDATE friday_demos
     SET status = ?, accessibility_confirmed = ?, reviewer_id = ?, reviewer_feedback = ?, reviewed_at = ?, updated_at = ?
     WHERE id = ?`
  ).run(
    parsed.data.decision,
    parsed.data.accessibility_confirmed ? 1 : 0,
    req.user!.id,
    parsed.data.feedback.trim(),
    nowIso,
    nowIso,
    demo.id
  );

  createNotification({
    userId: demo.intern_id,
    title: `Friday Demo ${parsed.data.decision}`,
    message: `Your project demo "${demo.project_title}" was marked ${parsed.data.decision}. ${parsed.data.feedback.trim()}`,
    category: 'demo',
    linkTab: 'weeks',
  });

  res.json({ ok: true });
});

// Intern Week Records & Week-Counting Engine
apiRouter.get('/weeks', requireAuth, (req: AuthedRequest, res) => {
  const isStaff = isStaffRole(req.user!.role);
  const scopedIds = isStaff ? getScopedInternIds(req.user!) : [req.user!.id];
  if (scopedIds !== null && scopedIds.length === 0) return res.json([]);
  const whereClause =
    scopedIds === null ? '' : `WHERE r.intern_id IN (${scopedIds.map(() => '?').join(',')})`;
  const sql = `
    SELECT r.*, u.full_name as intern_name, u.avatar_url, ip.internship_role, d.name as department_name,
           wt.title as week_title, wt.start_date, wt.end_date, wt.weekly_deadline, wt.project_description,
           lp.post_url as linkedin_post_url, lp.status as linkedin_status
    FROM intern_week_records r
    JOIN users u ON u.id = r.intern_id
    JOIN intern_profiles ip ON ip.user_id = r.intern_id
    LEFT JOIN departments d ON d.id = ip.department_id
    JOIN weekly_tasks wt ON wt.id = r.weekly_task_id
    LEFT JOIN linkedin_proofs lp ON lp.week_record_id = r.id
    ${whereClause}
    ORDER BY r.week_number DESC, u.full_name ASC
  `;
  const rows = (scopedIds === null ? db.prepare(sql).all() : db.prepare(sql).all(...scopedIds)) as any[];
  const enriched = rows.map((row) => ({
    ...row,
    evaluation: evaluateInternWeek(row.id),
  }));
  res.json(enriched);
});

apiRouter.post('/weeks/:id/approve', requireAuth, requireSupervisorOrAdmin, (req: AuthedRequest, res) => {
  const schema = z.object({
    admin_notes: z.string().optional().default(''),
    grant_grace: z.boolean().optional().default(false),
  });
  const parsed = schema.safeParse(req.body || {});
  if (!parsed.success) return res.status(400).json({ error: 'Invalid input.' });

  const rec = db.prepare('SELECT intern_id FROM intern_week_records WHERE id = ?').get(req.params.id) as any;
  if (!rec) return res.status(404).json({ error: 'Week record not found.' });
  if (!canAccessIntern(req.user!, rec.intern_id)) {
    return res.status(403).json({ error: 'You can only approve weeks for your assigned interns.' });
  }

  const result = approveInternWeekTransaction({
    weekRecordId: req.params.id,
    adminId: req.user!.id,
    adminName: req.user!.full_name,
    adminNotes: parsed.data.admin_notes,
    grantGrace: parsed.data.grant_grace,
    requestId: req.requestId,
  });

  if (!result.ok) {
    return res.status(400).json({ error: result.error, evaluation: result.evaluation });
  }
  res.json(result);
});

apiRouter.post('/weeks/bulk-approve', requireAuth, requireSupervisorOrAdmin, (req: AuthedRequest, res) => {
  const schema = z.object({
    record_ids: z.array(z.string().min(1)).min(1),
    admin_notes: z.string().optional().default('Batch approved'),
    grant_grace: z.boolean().optional().default(false),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid input.' });

  const approved: string[] = [];
  const skipped: Array<{ id: string; reason: string }> = [];

  for (const id of parsed.data.record_ids) {
    const rec = db.prepare('SELECT intern_id FROM intern_week_records WHERE id = ?').get(id) as any;
    if (!rec) {
      skipped.push({ id, reason: 'Week record not found.' });
      continue;
    }
    if (!canAccessIntern(req.user!, rec.intern_id)) {
      skipped.push({ id, reason: 'Not authorized for this intern.' });
      continue;
    }
    const result = approveInternWeekTransaction({
      weekRecordId: id,
      adminId: req.user!.id,
      adminName: req.user!.full_name,
      adminNotes: parsed.data.admin_notes,
      grantGrace: parsed.data.grant_grace,
      requestId: req.requestId,
    });
    if (result.ok) {
      approved.push(id);
    } else {
      skipped.push({ id, reason: result.error || 'Requirements not satisfied.' });
    }
  }

  res.json({ approved, skipped });
});

apiRouter.post('/weeks/:id/reject', requireAuth, requireSupervisorOrAdmin, (req: AuthedRequest, res) => {
  const schema = z.object({ reason: z.string().min(5, 'Reason is required when rejecting a week.') });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0]?.message });

  const rec = db.prepare('SELECT * FROM intern_week_records WHERE id = ?').get(req.params.id) as any;
  if (!rec) return res.status(404).json({ error: 'Week record not found.' });
  if (!canAccessIntern(req.user!, rec.intern_id)) {
    return res.status(403).json({ error: 'You can only reject weeks for your assigned interns.' });
  }
  if (Number(rec.is_counted) === 1) {
    return res.status(400).json({ error: 'Week is already counted. Use Reopen with an audit reason if reversal is needed.' });
  }

  db.prepare(`UPDATE intern_week_records SET status = 'Incomplete', admin_notes = ?, updated_at = datetime('now') WHERE id = ?`).run(
    parsed.data.reason.trim(),
    rec.id
  );

  writeAuditLog({
    actorId: req.user!.id,
    actorName: req.user!.full_name,
    action: 'WEEK_MARKED_INCOMPLETE',
    entityType: 'intern_week_records',
    entityId: rec.id,
    reason: parsed.data.reason.trim(),
    requestId: req.requestId,
  });

  createNotification({
    userId: rec.intern_id,
    title: `Week ${rec.week_number} Marked Incomplete`,
    message: `Reviewer note: ${parsed.data.reason.trim()}`,
    category: 'week',
    linkTab: 'weeks',
  });

  res.json({ ok: true });
});

apiRouter.post('/weeks/:id/linkedin', requireAuth, (req: AuthedRequest, res) => {
  const schema = z.object({
    post_url: z.string().url('Please enter a valid LinkedIn post URL.'),
    caption_used: z.string().optional().default(''),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0]?.message });
  if (!isSafeHttpUrl(parsed.data.post_url)) return res.status(400).json({ error: 'Invalid post URL.' });

  const rec = db.prepare('SELECT * FROM intern_week_records WHERE id = ?').get(req.params.id) as any;
  if (!rec) return res.status(404).json({ error: 'Week record not found.' });
  if (req.user!.role !== 'ADMIN' && rec.intern_id !== req.user!.id) {
    return res.status(403).json({ error: 'Unauthorized.' });
  }

  db.prepare(
    `INSERT INTO linkedin_proofs (id, intern_id, week_record_id, post_url, caption_used, status)
     VALUES (?, ?, ?, ?, ?, 'Submitted')
     ON CONFLICT(intern_id, week_record_id) DO UPDATE SET post_url = excluded.post_url, caption_used = excluded.caption_used, status = 'Submitted'`
  ).run(`li-${crypto.randomUUID().slice(0, 10)}`, rec.intern_id, rec.id, parsed.data.post_url.trim(), parsed.data.caption_used.trim());

  res.status(201).json({ ok: true });
});

// ============================================================================
// THREE-DAY TRIAL EVALUATION
// ============================================================================
apiRouter.get('/trials', requireAuth, (req: AuthedRequest, res) => {
  const isStaff = isStaffRole(req.user!.role);
  const scopedIds = isStaff ? getScopedInternIds(req.user!) : [req.user!.id];
  if (scopedIds !== null && scopedIds.length === 0) return res.json([]);
  const scopeSql =
    scopedIds === null ? '' : `AND u.id IN (${scopedIds.map(() => '?').join(',')})`;
  const sql = `
    SELECT u.id as intern_id, u.full_name as intern_name, u.email, u.avatar_url,
           ip.internship_role, ip.start_date, ip.trial_status, ip.trial_day, d.name as department_name,
           tr.day1_orientation, tr.day2_consistency, tr.day3_quality,
           tr.punctuality_score, tr.technical_score, tr.communication_score, tr.learning_attitude_score,
           tr.decision, tr.feedback, tr.evaluated_at,
           (SELECT COUNT(*) FROM attendance a WHERE a.intern_id = u.id AND a.status IN ('Present', 'Clocked In', 'Late')) as trial_attendance_days,
           (SELECT COUNT(*) FROM offer_letters ol WHERE ol.intern_id = u.id AND ol.status = 'Issued') as has_offer_letter
    FROM users u
    JOIN intern_profiles ip ON ip.user_id = u.id
    LEFT JOIN departments d ON d.id = ip.department_id
    LEFT JOIN trial_reviews tr ON tr.intern_id = u.id
    WHERE u.role = 'INTERN' ${scopeSql}
    ORDER BY CASE WHEN ip.trial_status = 'Awaiting Evaluation' THEN 0 WHEN ip.trial_status = 'In Trial' THEN 1 ELSE 2 END, u.full_name ASC
  `;
  res.json(scopedIds === null ? db.prepare(sql).all() : db.prepare(sql).all(...scopedIds));
});

apiRouter.post('/trials/:internId/evaluate', requireAuth, requireSupervisorOrAdmin, (req: AuthedRequest, res) => {
  const schema = z.object({
    punctuality_score: z.coerce.number().min(0).max(5),
    technical_score: z.coerce.number().min(0).max(5),
    communication_score: z.coerce.number().min(0).max(5),
    learning_attitude_score: z.coerce.number().min(0).max(5),
    decision: z.enum(['Approved', 'Not Approved']),
    feedback: z.string().min(8, 'Evaluation feedback is required.'),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0]?.message });
  const d = parsed.data;

  const intern = db.prepare('SELECT * FROM intern_profiles WHERE user_id = ?').get(req.params.internId) as any;
  if (!intern) return res.status(404).json({ error: 'Intern not found.' });
  if (!canAccessIntern(req.user!, intern.user_id)) {
    return res.status(403).json({ error: 'You can only evaluate trials for your assigned interns.' });
  }

  const nowIso = new Date().toISOString();
  const tx = db.transaction(() => {
    db.prepare(
      `INSERT INTO trial_reviews (
        id, intern_id, day1_orientation, day2_consistency, day3_quality,
        punctuality_score, technical_score, communication_score, learning_attitude_score,
        decision, feedback, reviewer_id, evaluated_at
      ) VALUES (?, ?, 1, 1, 1, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(intern_id) DO UPDATE SET
        day3_quality = 1,
        punctuality_score = excluded.punctuality_score,
        technical_score = excluded.technical_score,
        communication_score = excluded.communication_score,
        learning_attitude_score = excluded.learning_attitude_score,
        decision = excluded.decision,
        feedback = excluded.feedback,
        reviewer_id = excluded.reviewer_id,
        evaluated_at = excluded.evaluated_at`
    ).run(
      `tr-${crypto.randomUUID().slice(0, 8)}`,
      intern.user_id,
      d.punctuality_score,
      d.technical_score,
      d.communication_score,
      d.learning_attitude_score,
      d.decision,
      d.feedback.trim(),
      req.user!.id,
      nowIso
    );

    db.prepare("UPDATE intern_profiles SET trial_status = ?, trial_day = 3, updated_at = ? WHERE user_id = ?").run(
      d.decision,
      nowIso,
      intern.user_id
    );

    writeAuditLog({
      actorId: req.user!.id,
      actorName: req.user!.full_name,
      action: `TRIAL_${d.decision.replace(' ', '_').toUpperCase()}`,
      entityType: 'trial_reviews',
      entityId: intern.user_id,
      previousValues: { trial_status: intern.trial_status },
      updatedValues: { trial_status: d.decision },
      reason: d.feedback.trim(),
      requestId: req.requestId,
    });

    createNotification({
      userId: intern.user_id,
      title: `Three-Day Trial Evaluation: ${d.decision}`,
      message: `${d.feedback.trim()}${d.decision === 'Approved' ? ' You are now eligible for Offer Letter issuance.' : ''}`,
      category: 'trial',
      linkTab: 'documents',
    });
  });
  tx();

  const internUser = db.prepare('SELECT full_name, email FROM users WHERE id = ?').get(intern.user_id) as
    | { full_name: string; email: string }
    | undefined;
  triggerExternalAlertAsync({
    event: 'trial_decision',
    title: `Three-Day Trial ${d.decision}: ${internUser?.full_name || intern.user_id}`,
    message: `Evaluated by ${req.user!.full_name}. Feedback: ${d.feedback.trim()}`,
    recipientEmail: internUser?.email,
    metadata: {
      Intern: internUser?.full_name || intern.user_id,
      Decision: d.decision,
    },
  });

  res.json({ ok: true });
});

// ============================================================================
// PERFORMANCE EVALUATIONS (CONFIGURABLE WEIGHTS)
// ============================================================================
apiRouter.get('/performance', requireAuth, (req: AuthedRequest, res) => {
  const isStaff = isStaffRole(req.user!.role);
  const scopedIds = isStaff ? getScopedInternIds(req.user!) : [req.user!.id];
  const weights = JSON.parse(getSetting('eval_weights', '{}'));
  if (scopedIds !== null && scopedIds.length === 0) {
    return res.json({ weights, reviews: [] });
  }
  const whereClause =
    scopedIds === null ? '' : `WHERE pr.intern_id IN (${scopedIds.map(() => '?').join(',')})`;
  const sql = `
    SELECT pr.*, u.full_name as intern_name, u.avatar_url, ip.internship_role, d.name as department_name,
           rv.full_name as reviewer_name
    FROM performance_reviews pr
    JOIN users u ON u.id = pr.intern_id
    LEFT JOIN intern_profiles ip ON ip.user_id = u.id
    LEFT JOIN departments d ON d.id = ip.department_id
    LEFT JOIN users rv ON rv.id = pr.reviewer_id
    ${whereClause}
    ORDER BY pr.created_at DESC
  `;
  res.json({
    weights,
    reviews: scopedIds === null ? db.prepare(sql).all() : db.prepare(sql).all(...scopedIds),
  });
});

apiRouter.post('/performance/evaluate', requireAuth, requireSupervisorOrAdmin, (req: AuthedRequest, res) => {
  const schema = z.object({
    intern_id: z.string().min(1),
    period_label: z.string().min(3).max(120),
    punctuality: z.coerce.number().min(0).max(5),
    task_completion: z.coerce.number().min(0).max(5),
    submission_quality: z.coerce.number().min(0).max(5),
    technical_quality: z.coerce.number().min(0).max(5),
    communication: z.coerce.number().min(0).max(5),
    consistency: z.coerce.number().min(0).max(5),
    strengths: z.string().optional().default(''),
    improvement_areas: z.string().optional().default(''),
    reviewer_comments: z.string().optional().default(''),
    is_final: z.boolean().optional().default(false),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0]?.message });
  const d = parsed.data;
  if (!canAccessIntern(req.user!, d.intern_id)) {
    return res.status(403).json({ error: 'You can only evaluate performance for your assigned interns.' });
  }

  const w = JSON.parse(
    getSetting(
      'eval_weights',
      JSON.stringify({
        punctuality: 0.15,
        task_completion: 0.25,
        submission_quality: 0.2,
        technical_quality: 0.2,
        communication: 0.1,
        consistency: 0.1,
      })
    )
  );
  const weightSum =
    (w.punctuality || 0) +
    (w.task_completion || 0) +
    (w.submission_quality || 0) +
    (w.technical_quality || 0) +
    (w.communication || 0) +
    (w.consistency || 0) || 1;

  const weighted = Number(
    (
      (d.punctuality * w.punctuality +
        d.task_completion * w.task_completion +
        d.submission_quality * w.submission_quality +
        d.technical_quality * w.technical_quality +
        d.communication * w.communication +
        d.consistency * w.consistency) /
      weightSum
    ).toFixed(2)
  );

  const id = `perf-${crypto.randomUUID().slice(0, 10)}`;
  db.prepare(
    `INSERT INTO performance_reviews (
      id, intern_id, period_label, punctuality, task_completion, submission_quality,
      technical_quality, communication, consistency, weighted_score,
      strengths, improvement_areas, reviewer_comments, is_final, reviewer_id
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    id,
    d.intern_id,
    d.period_label.trim(),
    d.punctuality,
    d.task_completion,
    d.submission_quality,
    d.technical_quality,
    d.communication,
    d.consistency,
    weighted,
    d.strengths.trim(),
    d.improvement_areas.trim(),
    d.reviewer_comments.trim(),
    d.is_final ? 1 : 0,
    req.user!.id
  );

  writeAuditLog({
    actorId: req.user!.id,
    actorName: req.user!.full_name,
    action: 'PERFORMANCE_EVALUATED',
    entityType: 'performance_reviews',
    entityId: id,
    updatedValues: { intern_id: d.intern_id, weighted_score: weighted, is_final: d.is_final },
    requestId: req.requestId,
  });

  createNotification({
    userId: d.intern_id,
    title: 'New Performance Scorecard Published',
    message: `Your ${d.period_label.trim()} evaluation is now available (Weighted Score: ${weighted} / 5.0).`,
    category: 'performance',
    linkTab: 'performance',
  });

  res.status(201).json({ id, weighted_score: weighted });
});

// ============================================================================
// OFFER LETTERS & CERTIFICATES (PDFKIT + QR PUBLIC VERIFICATION)
// ============================================================================
apiRouter.get('/offer-letters', requireAuth, (req: AuthedRequest, res) => {
  const isAdmin = req.user!.role === 'ADMIN';
  const sql = `
    SELECT ol.*, u.full_name as intern_name, u.email as intern_email
    FROM offer_letters ol
    JOIN users u ON u.id = ol.intern_id
    ${isAdmin ? '' : 'WHERE ol.intern_id = ?'}
    ORDER BY ol.issued_at DESC
  `;
  res.json(isAdmin ? db.prepare(sql).all() : db.prepare(sql).all(req.user!.id));
});

apiRouter.post('/offer-letters/issue', requireAuth, requireAdmin, (req: AuthedRequest, res) => {
  const schema = z.object({
    intern_id: z.string().min(1),
    internship_type: z.string().min(3).default('Structured Engineering Internship (8 Weeks)'),
    terms_text: z.string().optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0]?.message });

  const intern = db
    .prepare(
      `SELECT u.id, u.full_name, ip.internship_role, ip.start_date, ip.end_date, ip.trial_status, d.name as department_name
       FROM users u
       JOIN intern_profiles ip ON ip.user_id = u.id
       LEFT JOIN departments d ON d.id = ip.department_id
       WHERE u.id = ?`
    )
    .get(parsed.data.intern_id) as any;

  if (!intern) return res.status(404).json({ error: 'Intern not found.' });
  if (intern.trial_status !== 'Approved') {
    return res.status(400).json({
      error: 'Offer letter cannot be issued until the intern passes Admin Three-Day Trial Evaluation.',
    });
  }

  const id = `ol-${crypto.randomUUID().slice(0, 10)}`;
  const ref = `VRL-OL-${new Date().getFullYear()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
  const terms = parsed.data.terms_text?.trim() || getSetting('offer_terms_template', 'Standard VIRELEO Internship Terms apply.');

  db.prepare(
    `INSERT INTO offer_letters (
      id, reference_number, intern_id, role_title, department_name, internship_type,
      start_date, end_date, terms_text, status, issued_by
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'Issued', ?)`
  ).run(
    id,
    ref,
    intern.id,
    intern.internship_role || 'Engineering Intern',
    intern.department_name || 'Engineering',
    parsed.data.internship_type.trim(),
    intern.start_date || getCompanyDateString(),
    intern.end_date || '2027-01-31',
    terms,
    req.user!.id
  );

  writeAuditLog({
    actorId: req.user!.id,
    actorName: req.user!.full_name,
    action: 'OFFER_LETTER_ISSUED',
    entityType: 'offer_letters',
    entityId: id,
    updatedValues: { reference_number: ref, intern_id: intern.id },
    requestId: req.requestId,
  });

  createNotification({
    userId: intern.id,
    title: 'Official Offer Letter Issued',
    message: `Your VIRELEO Offer Letter (${ref}) is ready for download in My Documents.`,
    category: 'document',
    linkTab: 'documents',
  });

  res.status(201).json({ id, reference_number: ref });
});

apiRouter.post('/offer-letters/bulk-issue', requireAuth, requireAdmin, (req: AuthedRequest, res) => {
  const schema = z.object({
    intern_ids: z.array(z.string().min(1)).min(1),
    internship_type: z.string().min(3).default('Structured Engineering Internship (8 Weeks)'),
    terms_text: z.string().optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid input.' });

  const issued: Array<{ intern_id: string; reference_number: string }> = [];
  const skipped: Array<{ intern_id: string; reason: string }> = [];
  const terms =
    parsed.data.terms_text?.trim() || getSetting('offer_terms_template', 'Standard VIRELEO Internship Terms apply.');

  for (const internId of parsed.data.intern_ids) {
    const intern = db
      .prepare(
        `SELECT u.id, u.full_name, ip.internship_role, ip.start_date, ip.end_date, ip.trial_status, d.name as department_name
         FROM users u
         JOIN intern_profiles ip ON ip.user_id = u.id
         LEFT JOIN departments d ON d.id = ip.department_id
         WHERE u.id = ?`
      )
      .get(internId) as any;

    if (!intern) {
      skipped.push({ intern_id: internId, reason: 'Intern not found.' });
      continue;
    }
    if (intern.trial_status !== 'Approved') {
      skipped.push({ intern_id: internId, reason: `${intern.full_name}: Trial not approved yet.` });
      continue;
    }
    const existing = db
      .prepare("SELECT id FROM offer_letters WHERE intern_id = ? AND status = 'Issued'")
      .get(internId);
    if (existing) {
      skipped.push({ intern_id: internId, reason: `${intern.full_name}: Already has an active offer letter.` });
      continue;
    }

    const id = `ol-${crypto.randomUUID().slice(0, 10)}`;
    const ref = `VRL-OL-${new Date().getFullYear()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
    db.prepare(
      `INSERT INTO offer_letters (
        id, reference_number, intern_id, role_title, department_name, internship_type,
        start_date, end_date, terms_text, status, issued_by
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'Issued', ?)`
    ).run(
      id,
      ref,
      intern.id,
      intern.internship_role || 'Engineering Intern',
      intern.department_name || 'Engineering',
      parsed.data.internship_type.trim(),
      intern.start_date || getCompanyDateString(),
      intern.end_date || '2027-01-31',
      terms,
      req.user!.id
    );
    createNotification({
      userId: intern.id,
      title: 'Official Offer Letter Issued',
      message: `Your VIRELEO Offer Letter (${ref}) is ready for download in My Documents.`,
      category: 'document',
      linkTab: 'documents',
    });
    issued.push({ intern_id: intern.id, reference_number: ref });
  }

  writeAuditLog({
    actorId: req.user!.id,
    actorName: req.user!.full_name,
    action: 'OFFER_LETTERS_BULK_ISSUED',
    entityType: 'offer_letters',
    entityId: 'bulk',
    updatedValues: { issued_count: issued.length, skipped_count: skipped.length },
    requestId: req.requestId,
  });

  res.status(201).json({ issued, skipped });
});

apiRouter.post('/offer-letters/:id/revoke', requireAuth, requireAdmin, (req: AuthedRequest, res) => {
  const schema = z.object({ reason: z.string().min(6, 'A revocation reason is mandatory.') });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0]?.message });

  const ol = db.prepare('SELECT * FROM offer_letters WHERE id = ?').get(req.params.id) as any;
  if (!ol) return res.status(404).json({ error: 'Offer letter not found.' });

  db.prepare(`UPDATE offer_letters SET status = 'Revoked', revocation_reason = ?, revoked_at = datetime('now') WHERE id = ?`).run(
    parsed.data.reason.trim(),
    ol.id
  );

  writeAuditLog({
    actorId: req.user!.id,
    actorName: req.user!.full_name,
    action: 'OFFER_LETTER_REVOKED',
    entityType: 'offer_letters',
    entityId: ol.id,
    previousValues: { status: ol.status },
    updatedValues: { status: 'Revoked' },
    reason: parsed.data.reason.trim(),
    requestId: req.requestId,
  });

  res.json({ ok: true });
});

apiRouter.get('/offer-letters/:id/pdf', requireAuth, (req: AuthedRequest, res) => {
  const ol = db
    .prepare(
      `SELECT ol.*, u.full_name as intern_name
       FROM offer_letters ol JOIN users u ON u.id = ol.intern_id
       WHERE ol.id = ?`
    )
    .get(req.params.id) as any;

  if (!ol) return res.status(404).json({ error: 'Offer letter not found.' });
  if (req.user!.role !== 'ADMIN' && ol.intern_id !== req.user!.id) {
    return res.status(403).json({ error: 'Unauthorized to download another intern document.' });
  }
  if (ol.status === 'Revoked') {
    return res.status(400).json({ error: 'Revoked offer letters cannot be downloaded.' });
  }

  streamOfferLetterPdf(res, ol);
});

apiRouter.get('/certificates', requireAuth, (req: AuthedRequest, res) => {
  const isAdmin = req.user!.role === 'ADMIN';
  const sql = `
    SELECT c.*, u.email as intern_email
    FROM certificates c
    JOIN users u ON u.id = c.intern_id
    ${isAdmin ? '' : 'WHERE c.intern_id = ?'}
    ORDER BY c.issued_at DESC
  `;
  res.json(isAdmin ? db.prepare(sql).all() : db.prepare(sql).all(req.user!.id));
});

apiRouter.post('/certificates/issue', requireAuth, requireAdmin, (req: AuthedRequest, res) => {
  const schema = z.object({
    intern_id: z.string().min(1),
    skills_summary: z.string().min(10, 'Please enter approved skills or project summary.'),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0]?.message });

  const intern = db
    .prepare(
      `SELECT u.id, u.full_name, ip.internship_role, ip.start_date, ip.end_date,
              ip.counted_weeks, ip.required_weeks, ip.lifecycle_status, d.name as department_name
       FROM users u
       JOIN intern_profiles ip ON ip.user_id = u.id
       LEFT JOIN departments d ON d.id = ip.department_id
       WHERE u.id = ?`
    )
    .get(parsed.data.intern_id) as any;

  if (!intern) return res.status(404).json({ error: 'Intern not found.' });
  if (intern.lifecycle_status !== 'Completed' || intern.counted_weeks < intern.required_weeks) {
    return res.status(400).json({
      error: `Certificate issuance blocked: intern must complete all required weeks (${intern.counted_weeks}/${intern.required_weeks}) and hold Admin-approved "Completed" status.`,
    });
  }

  const id = `cert-${crypto.randomUUID().slice(0, 10)}`;
  const certId = `VRL-CERT-${new Date().getFullYear()}-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;

  db.prepare(
    `INSERT INTO certificates (
      id, certificate_id, intern_id, holder_name, role_title, department_name,
      start_date, end_date, skills_summary, status, issued_by
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'Valid', ?)`
  ).run(
    id,
    certId,
    intern.id,
    intern.full_name,
    intern.internship_role,
    intern.department_name || 'Engineering',
    intern.start_date || getCompanyDateString(),
    intern.end_date || getCompanyDateString(),
    parsed.data.skills_summary.trim(),
    req.user!.id
  );

  writeAuditLog({
    actorId: req.user!.id,
    actorName: req.user!.full_name,
    action: 'CERTIFICATE_ISSUED',
    entityType: 'certificates',
    entityId: id,
    updatedValues: { certificate_id: certId, intern_id: intern.id },
    requestId: req.requestId,
  });

  createNotification({
    userId: intern.id,
    title: 'Completion Certificate Issued',
    message: `Your verified VIRELEO Certificate (${certId}) with QR verification is ready in My Documents.`,
    category: 'document',
    linkTab: 'documents',
  });

  const internEmailRow = db.prepare('SELECT email FROM users WHERE id = ?').get(intern.id) as { email: string } | undefined;
  triggerExternalAlertAsync({
    event: 'certificate_issued',
    title: `Certificate Issued: ${intern.full_name}`,
    message: `Completion certificate ${certId} issued by ${req.user!.full_name} for ${intern.internship_role}.`,
    recipientEmail: internEmailRow?.email,
    metadata: {
      Intern: intern.full_name,
      Certificate: certId,
      Department: intern.department_name || 'Engineering',
    },
  });

  res.status(201).json({ id, certificate_id: certId });
});

apiRouter.post('/certificates/bulk-issue', requireAuth, requireAdmin, (req: AuthedRequest, res) => {
  const schema = z.object({
    intern_ids: z.array(z.string().min(1)).min(1),
    skills_summary: z.string().min(10, 'Please enter approved skills or project summary.'),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid input.' });

  const issued: Array<{ intern_id: string; certificate_id: string }> = [];
  const skipped: Array<{ intern_id: string; reason: string }> = [];

  for (const internId of parsed.data.intern_ids) {
    const intern = db
      .prepare(
        `SELECT u.id, u.full_name, u.email, ip.internship_role, ip.start_date, ip.end_date,
                ip.counted_weeks, ip.required_weeks, ip.lifecycle_status, d.name as department_name
         FROM users u
         JOIN intern_profiles ip ON ip.user_id = u.id
         LEFT JOIN departments d ON d.id = ip.department_id
         WHERE u.id = ?`
      )
      .get(internId) as any;

    if (!intern) {
      skipped.push({ intern_id: internId, reason: 'Intern not found.' });
      continue;
    }
    if (intern.lifecycle_status !== 'Completed' || intern.counted_weeks < intern.required_weeks) {
      skipped.push({
        intern_id: internId,
        reason: `${intern.full_name}: Requires Completed status (${intern.counted_weeks}/${intern.required_weeks} weeks).`,
      });
      continue;
    }
    const existing = db
      .prepare("SELECT id FROM certificates WHERE intern_id = ? AND status = 'Valid'")
      .get(internId);
    if (existing) {
      skipped.push({ intern_id: internId, reason: `${intern.full_name}: Already has a valid certificate.` });
      continue;
    }

    const id = `cert-${crypto.randomUUID().slice(0, 10)}`;
    const certId = `VRL-CERT-${new Date().getFullYear()}-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
    db.prepare(
      `INSERT INTO certificates (
        id, certificate_id, intern_id, holder_name, role_title, department_name,
        start_date, end_date, skills_summary, status, issued_by
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'Valid', ?)`
    ).run(
      id,
      certId,
      intern.id,
      intern.full_name,
      intern.internship_role,
      intern.department_name || 'Engineering',
      intern.start_date || getCompanyDateString(),
      intern.end_date || getCompanyDateString(),
      parsed.data.skills_summary.trim(),
      req.user!.id
    );
    createNotification({
      userId: intern.id,
      title: 'Completion Certificate Issued',
      message: `Your verified VIRELEO Certificate (${certId}) with QR verification is ready in My Documents.`,
      category: 'document',
      linkTab: 'documents',
    });
    triggerExternalAlertAsync({
      event: 'certificate_issued',
      title: `Certificate Issued: ${intern.full_name}`,
      message: `Completion certificate ${certId} issued by ${req.user!.full_name}.`,
      recipientEmail: intern.email,
      metadata: { Intern: intern.full_name, Certificate: certId },
    });
    issued.push({ intern_id: intern.id, certificate_id: certId });
  }

  writeAuditLog({
    actorId: req.user!.id,
    actorName: req.user!.full_name,
    action: 'CERTIFICATES_BULK_ISSUED',
    entityType: 'certificates',
    entityId: 'bulk',
    updatedValues: { issued_count: issued.length, skipped_count: skipped.length },
    requestId: req.requestId,
  });

  res.status(201).json({ issued, skipped });
});

apiRouter.post('/certificates/:id/revoke', requireAuth, requireAdmin, (req: AuthedRequest, res) => {
  const schema = z.object({ reason: z.string().min(6, 'A revocation reason is mandatory.') });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0]?.message });

  const cert = db.prepare('SELECT * FROM certificates WHERE id = ?').get(req.params.id) as any;
  if (!cert) return res.status(404).json({ error: 'Certificate not found.' });

  db.prepare(`UPDATE certificates SET status = 'Revoked', revocation_reason = ?, revoked_at = datetime('now') WHERE id = ?`).run(
    parsed.data.reason.trim(),
    cert.id
  );

  writeAuditLog({
    actorId: req.user!.id,
    actorName: req.user!.full_name,
    action: 'CERTIFICATE_REVOKED',
    entityType: 'certificates',
    entityId: cert.id,
    previousValues: { status: cert.status, certificate_id: cert.certificate_id },
    updatedValues: { status: 'Revoked' },
    reason: parsed.data.reason.trim(),
    requestId: req.requestId,
  });

  res.json({ ok: true });
});

apiRouter.get('/certificates/:id/pdf', requireAuth, async (req: AuthedRequest, res) => {
  const cert = db.prepare('SELECT * FROM certificates WHERE id = ?').get(req.params.id) as any;
  if (!cert) return res.status(404).json({ error: 'Certificate not found.' });
  if (req.user!.role !== 'ADMIN' && cert.intern_id !== req.user!.id) {
    return res.status(403).json({ error: 'Unauthorized to download another intern certificate.' });
  }
  if (cert.status === 'Revoked') {
    return res.status(400).json({ error: 'Revoked certificates cannot be downloaded.' });
  }

  const baseUrl = process.env.APP_URL || `${req.protocol}://${req.get('host')}`;
  const verifyUrl = `${baseUrl.replace(/\/$/, '')}/verify-certificate/${cert.certificate_id}`;
  await streamCertificatePdf(res, { ...cert, verifyUrl });
});

// PUBLIC CERTIFICATE VERIFICATION — STRICTLY MINIMAL DATA EXPOSURE + RATE LIMITED
apiRouter.get('/public/certificates/:certificateId', verifyLimiter, (req, res) => {
  const code = String(req.params.certificateId || '').trim().toUpperCase();
  if (!code || code.length > 64) {
    return res.json({ status: 'Invalid' });
  }

  const cert = db
    .prepare(
      `SELECT certificate_id, holder_name, role_title, department_name, issued_at, status
       FROM certificates WHERE upper(certificate_id) = ?`
    )
    .get(code) as any;

  if (!cert) {
    return res.json({ status: 'Invalid' });
  }

  // Strictly expose ONLY verification status, holder name, role, and issue date (NEVER email, phone, scores, attendance)
  res.json({
    status: cert.status, // 'Valid' | 'Revoked'
    certificateId: cert.certificate_id,
    holderName: cert.holder_name,
    internshipRole: cert.role_title,
    department: cert.department_name,
    issueDate: cert.issued_at.slice(0, 10),
  });
});

// ============================================================================
// NOTIFICATIONS, ANNOUNCEMENTS, LEARNING RESOURCES, UPLOADS, EXPORTS, AUDIT, SETTINGS
// ============================================================================
apiRouter.get('/notifications', requireAuth, (req: AuthedRequest, res) => {
  const items = db
    .prepare('SELECT * FROM notifications WHERE user_id = ? ORDER BY created_at DESC LIMIT 40')
    .all(req.user!.id);
  const unreadCount = (
    db.prepare('SELECT COUNT(*) as c FROM notifications WHERE user_id = ? AND is_read = 0').get(req.user!.id) as any
  ).c;
  res.json({ unreadCount, items });
});

apiRouter.patch('/notifications/:id/read', requireAuth, (req: AuthedRequest, res) => {
  db.prepare('UPDATE notifications SET is_read = 1 WHERE id = ? AND user_id = ?').run(req.params.id, req.user!.id);
  res.json({ ok: true });
});

apiRouter.post('/notifications/read-all', requireAuth, (req: AuthedRequest, res) => {
  db.prepare('UPDATE notifications SET is_read = 1 WHERE user_id = ?').run(req.user!.id);
  res.json({ ok: true });
});

apiRouter.get('/announcements', requireAuth, (req: AuthedRequest, res) => {
  if (req.user!.role === 'ADMIN') {
    return res.json(
      db
        .prepare(
          `SELECT a.*, u.full_name as author_name
           FROM announcements a LEFT JOIN users u ON u.id = a.author_id
           ORDER BY a.publish_date DESC`
        )
        .all()
    );
  }
  const prof = db.prepare('SELECT department_id, batch_id FROM intern_profiles WHERE user_id = ?').get(req.user!.id) as any;
  res.json(
    db
      .prepare(
        `SELECT a.*, u.full_name as author_name
         FROM announcements a LEFT JOIN users u ON u.id = a.author_id
         WHERE a.audience_type = 'All'
            OR (a.audience_type = 'Department' AND a.audience_id = ?)
            OR (a.audience_type = 'Batch' AND a.audience_id = ?)
         ORDER BY a.publish_date DESC`
      )
      .all(prof?.department_id || '', prof?.batch_id || '')
  );
});

apiRouter.post('/announcements', requireAuth, requireAdmin, (req: AuthedRequest, res) => {
  const schema = z.object({
    title: z.string().min(3).max(160),
    content: z.string().min(8),
    audience_type: z.enum(['All', 'Department', 'Batch']).default('All'),
    audience_id: z.string().nullable().optional(),
    expiry_date: z.string().nullable().optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0]?.message });
  const d = parsed.data;

  const id = `ann-${crypto.randomUUID().slice(0, 8)}`;
  db.prepare(
    `INSERT INTO announcements (id, title, content, audience_type, audience_id, publish_date, expiry_date, author_id)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(id, d.title.trim(), d.content.trim(), d.audience_type, d.audience_id || null, getCompanyDateString(), d.expiry_date || null, req.user!.id);

  res.status(201).json({ id });
});

apiRouter.delete('/announcements/:id', requireAuth, requireAdmin, (req, res) => {
  db.prepare('DELETE FROM announcements WHERE id = ?').run(req.params.id);
  res.json({ ok: true });
});

apiRouter.get('/resources', requireAuth, (req: AuthedRequest, res) => {
  if (req.user!.role === 'ADMIN') {
    return res.json(db.prepare('SELECT * FROM resources ORDER BY created_at DESC').all());
  }
  const prof = db.prepare('SELECT department_id FROM intern_profiles WHERE user_id = ?').get(req.user!.id) as any;
  res.json(
    db
      .prepare(
        `SELECT * FROM resources
         WHERE audience_type = 'All' OR (audience_type = 'Department' AND audience_id = ?)
         ORDER BY created_at DESC`
      )
      .all(prof?.department_id || '')
  );
});

apiRouter.post('/resources', requireAuth, requireAdmin, (req: AuthedRequest, res) => {
  const schema = z.object({
    title: z.string().min(3).max(160),
    category: z.string().min(2).max(60),
    description: z.string().min(6),
    resource_url: z.string().url('Valid http(s) link required.'),
    audience_type: z.enum(['All', 'Department']).default('All'),
    audience_id: z.string().nullable().optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0]?.message });
  if (!isSafeHttpUrl(parsed.data.resource_url)) return res.status(400).json({ error: 'Unsafe resource URL.' });

  const id = `res-${crypto.randomUUID().slice(0, 8)}`;
  db.prepare(
    `INSERT INTO resources (id, title, category, description, resource_url, audience_type, audience_id, created_by)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    id,
    parsed.data.title.trim(),
    parsed.data.category.trim(),
    parsed.data.description.trim(),
    parsed.data.resource_url.trim(),
    parsed.data.audience_type,
    parsed.data.audience_id || null,
    req.user!.id
  );
  res.status(201).json({ id });
});

apiRouter.delete('/resources/:id', requireAuth, requireAdmin, (req, res) => {
  db.prepare('DELETE FROM resources WHERE id = ?').run(req.params.id);
  res.json({ ok: true });
});

// Protected file upload & download with path-traversal confinement
apiRouter.post('/uploads', requireAuth, upload.single('file'), (req: AuthedRequest, res) => {
  if (!req.file) return res.status(400).json({ error: 'No file provided.' });
  const id = `file-${crypto.randomUUID().slice(0, 10)}`;
  db.prepare(
    'INSERT INTO file_assets (id, owner_id, original_name, stored_name, mime_type, size_bytes) VALUES (?, ?, ?, ?, ?, ?)'
  ).run(id, req.user!.id, req.file.originalname, req.file.filename, req.file.mimetype, req.file.size);

  res.status(201).json({
    id,
    url: `/api/v1/files/${id}`,
    original_name: req.file.originalname,
    mime_type: req.file.mimetype,
    size_bytes: req.file.size,
  });
});

apiRouter.get('/files/:id', requireAuth, (req: AuthedRequest, res) => {
  const asset = db.prepare('SELECT * FROM file_assets WHERE id = ?').get(req.params.id) as any;
  if (!asset) return res.status(404).json({ error: 'File not found.' });
  if (req.user!.role !== 'ADMIN' && asset.owner_id !== req.user!.id) {
    return res.status(403).json({ error: 'Unauthorized file access.' });
  }
  const resolved = path.resolve(UPLOADS_ROOT, asset.stored_name);
  if (!resolved.startsWith(UPLOADS_ROOT + path.sep) || !fs.existsSync(resolved)) {
    return res.status(404).json({ error: 'Stored file missing.' });
  }
  res.setHeader('Content-Type', asset.mime_type);
  res.setHeader('Content-Disposition', `inline; filename="${path.basename(asset.original_name).replace(/"/g, '')}"`);
  fs.createReadStream(resolved).pipe(res);
});

// Real CSV Exports
apiRouter.get('/exports/:type', requireAuth, requireSupervisorOrAdmin, (req: AuthedRequest, res) => {
  const type = req.params.type;
  const scopedIds = getScopedInternIds(req.user!);
  const scopeFilter = (col: string) => {
    if (scopedIds === null) return { sql: '', params: [] as any[] };
    if (scopedIds.length === 0) return { sql: ' AND 1=0', params: [] as any[] };
    return { sql: ` AND ${col} IN (${scopedIds.map(() => '?').join(',')})`, params: scopedIds };
  };
  let headers: string[] = [];
  let rows: any[][] = [];

  if (type === 'interns') {
    const f = scopeFilter('u.id');
    headers = ['Employee Code', 'Full Name', 'Email', 'Department', 'Role', 'Account Status', 'Trial Status', 'Counted Weeks', 'Required Weeks', 'Lifecycle'];
    const data = db
      .prepare(
        `SELECT ip.employee_code, u.full_name, u.email, d.name as dept, ip.internship_role,
                u.account_status, ip.trial_status, ip.counted_weeks, ip.required_weeks, ip.lifecycle_status
         FROM users u JOIN intern_profiles ip ON ip.user_id = u.id LEFT JOIN departments d ON d.id = ip.department_id
         WHERE u.role = 'INTERN'${f.sql} ORDER BY u.full_name`
      )
      .all(...f.params) as any[];
    rows = data.map((r) => [r.employee_code, r.full_name, r.email, r.dept, r.internship_role, r.account_status, r.trial_status, r.counted_weeks, r.required_weeks, r.lifecycle_status]);
  } else if (type === 'attendance') {
    const f = scopeFilter('a.intern_id');
    headers = ['Work Date', 'Intern', 'Clock In (UTC)', 'Clock Out (UTC)', 'Worked Minutes', 'Status', 'Notes'];
    const data = db
      .prepare(
        `SELECT a.work_date, u.full_name, a.clock_in_utc, a.clock_out_utc, a.worked_minutes, a.status, a.notes
         FROM attendance a JOIN users u ON u.id = a.intern_id WHERE 1=1${f.sql} ORDER BY a.work_date DESC, u.full_name ASC`
      )
      .all(...f.params) as any[];
    rows = data.map((r) => [r.work_date, r.full_name, r.clock_in_utc, r.clock_out_utc, r.worked_minutes, r.status, r.notes]);
  } else if (type === 'performance') {
    const f = scopeFilter('pr.intern_id');
    headers = ['Intern', 'Period', 'Punctuality', 'Task Completion', 'Submission Quality', 'Technical Quality', 'Communication', 'Consistency', 'Weighted Score'];
    const data = db
      .prepare(
        `SELECT u.full_name, pr.period_label, pr.punctuality, pr.task_completion, pr.submission_quality,
                pr.technical_quality, pr.communication, pr.consistency, pr.weighted_score
         FROM performance_reviews pr JOIN users u ON u.id = pr.intern_id WHERE 1=1${f.sql} ORDER BY pr.created_at DESC`
      )
      .all(...f.params) as any[];
    rows = data.map((r) => [r.full_name, r.period_label, r.punctuality, r.task_completion, r.submission_quality, r.technical_quality, r.communication, r.consistency, r.weighted_score]);
  } else {
    return res.status(400).json({ error: 'Unknown export type.' });
  }

  const csv = [headers.map(csvEscape).join(','), ...rows.map((r) => r.map(csvEscape).join(','))].join('\n');
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="vireleo-${type}-${getCompanyDateString()}.csv"`);
  res.send(csv);
});

apiRouter.get('/audit-logs', requireAuth, requireAdmin, (_req, res) => {
  res.json(db.prepare('SELECT * FROM audit_logs ORDER BY created_at DESC LIMIT 150').all());
});

apiRouter.get('/settings', requireAuth, requireAdmin, (_req, res) => {
  const rows = db.prepare('SELECT key, value FROM system_settings').all() as { key: string; value: string }[];
  const obj: Record<string, string> = {};
  for (const r of rows) obj[r.key] = r.value;
  res.json(obj);
});

apiRouter.patch('/settings', requireAuth, requireAdmin, (req: AuthedRequest, res) => {
  const allowedKeys = new Set([
    'company_timezone',
    'office_start_time',
    'office_end_time',
    'late_threshold_minutes',
    'min_working_hours',
    'linkedin_policy',
    'offer_terms_template',
    'eval_weights',
    'notify_slack_enabled',
    'slack_webhook_url',
    'notify_email_enabled',
    'email_webhook_url',
    'email_api_key',
    'email_from',
    'alert_on_leave_decision',
    'alert_on_trial_decision',
    'alert_on_missed_report',
    'alert_on_certificate_issued',
    'gemini_api_key',
  ]);
  const updates = req.body as Record<string, unknown>;
  const upsert = db.prepare(
    `INSERT INTO system_settings (key, value, updated_at) VALUES (?, ?, datetime('now'))
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = datetime('now')`
  );
  const changed: Record<string, string> = {};
  for (const [k, v] of Object.entries(updates || {})) {
    if (allowedKeys.has(k) && v !== undefined && v !== null) {
      const val = typeof v === 'string' ? v : JSON.stringify(v);
      upsert.run(k, val);
      changed[k] = val;
    }
  }
  writeAuditLog({
    actorId: req.user!.id,
    actorName: req.user!.full_name,
    action: 'SETTINGS_UPDATED',
    entityType: 'system_settings',
    entityId: 'global',
    updatedValues: changed,
    requestId: req.requestId,
  });
  res.json({ ok: true });
});

// Test External Alert (Slack / Email Webhook)
apiRouter.post('/settings/test-alert', requireAuth, requireAdmin, async (req: AuthedRequest, res) => {
  const result = await dispatchExternalAlert({
    event: 'test',
    title: 'VIRELEO Portal Test Alert',
    message: `Test notification triggered by ${req.user!.full_name} at ${new Date().toISOString()}.`,
    recipientEmail: req.user!.email,
    metadata: { TriggeredBy: req.user!.full_name },
  });
  res.json(result);
});

// Check Missed Daily Reports & Dispatch Alerts
apiRouter.post('/notifications/check-missed-reports', requireAuth, requireSupervisorOrAdmin, async (req: AuthedRequest, res) => {
  const targetDate = String((req.body && req.body.date) || getCompanyDateString());
  const scopedIds = getScopedInternIds(req.user!);
  let sql = `
    SELECT u.id, u.full_name, u.email
    FROM users u
    JOIN intern_profiles ip ON ip.user_id = u.id
    WHERE u.role = 'INTERN'
      AND u.account_status = 'Active'
      AND ip.lifecycle_status = 'Active'
      AND NOT EXISTS (
        SELECT 1 FROM daily_reports dr
        WHERE dr.intern_id = u.id AND dr.report_date = ? AND dr.status != 'Draft'
      )
      AND NOT EXISTS (
        SELECT 1 FROM leave_requests lr
        WHERE lr.intern_id = u.id AND lr.status = 'Approved' AND ? BETWEEN lr.start_date AND lr.end_date
      )
  `;
  const params: any[] = [targetDate, targetDate];
  if (scopedIds !== null) {
    if (scopedIds.length === 0) return res.json({ date: targetDate, missedCount: 0, interns: [] });
    sql += ` AND u.id IN (${scopedIds.map(() => '?').join(',')})`;
    params.push(...scopedIds);
  }
  const missing = db.prepare(sql).all(...params) as Array<{ id: string; full_name: string; email: string }>;

  for (const intern of missing) {
    createNotification({
      userId: intern.id,
      title: 'Daily Report Reminder',
      message: `No daily report was submitted for ${targetDate}. Please submit your progress log.`,
      category: 'report',
      linkTab: 'reports',
      dedupeKey: `missed-report:${intern.id}:${targetDate}`,
    });
    triggerExternalAlertAsync({
      event: 'missed_report',
      title: `Missed Daily Report (${targetDate}): ${intern.full_name}`,
      message: `${intern.full_name} has not submitted a daily report for ${targetDate}.`,
      recipientEmail: intern.email,
      metadata: { Intern: intern.full_name, Date: targetDate },
    });
  }

  res.json({ date: targetDate, missedCount: missing.length, interns: missing.map((m) => m.full_name) });
});

// AI Report Summarizer & Performance Evaluation Drafts (@google/genai)
apiRouter.post('/ai/summarize-reports', requireAuth, requireSupervisorOrAdmin, async (req: AuthedRequest, res) => {
  const schema = z.object({
    intern_id: z.string().min(1),
    week_number: z.coerce.number().int().min(1).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid input.' });

  const { intern_id, week_number } = parsed.data;
  if (!canAccessIntern(req.user!, intern_id)) {
    return res.status(403).json({ error: 'You can only summarize reports for your assigned interns.' });
  }

  const intern = db
    .prepare(
      `SELECT u.full_name, ip.internship_role
       FROM users u JOIN intern_profiles ip ON ip.user_id = u.id WHERE u.id = ?`
    )
    .get(intern_id) as { full_name: string; internship_role: string } | undefined;
  if (!intern) return res.status(404).json({ error: 'Intern not found.' });

  let sql = `
    SELECT dr.report_date, dr.tasks_completed, dr.blockers, dr.hours_spent, dr.learning_notes, dr.status as review_status,
           wt.week_number
    FROM daily_reports dr
    LEFT JOIN weekly_tasks wt ON wt.id = dr.weekly_task_id
    WHERE dr.intern_id = ? AND dr.status != 'Draft'
  `;
  const params: any[] = [intern_id];
  if (week_number) {
    sql += ' AND wt.week_number = ?';
    params.push(week_number);
  }
  sql += ' ORDER BY dr.report_date DESC LIMIT 14';
  const reports = db.prepare(sql).all(...params) as any[];
  if (reports.length === 0) {
    return res.status(400).json({ error: 'No submitted daily reports found for this intern/week.' });
  }

  try {
    const result = await summarizeWeeklyReports({
      internName: intern.full_name,
      internshipRole: intern.internship_role,
      weekLabel: week_number ? `Week ${week_number}` : 'Recent Reports',
      reports: reports.reverse(),
    });
    res.json(result);
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'AI summarization failed.' });
  }
});

apiRouter.post('/ai/draft-evaluation', requireAuth, requireSupervisorOrAdmin, async (req: AuthedRequest, res) => {
  const schema = z.object({
    intern_id: z.string().min(1),
    period_label: z.string().optional().default('Mid-Program Review'),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid input.' });

  const { intern_id, period_label } = parsed.data;
  if (!canAccessIntern(req.user!, intern_id)) {
    return res.status(403).json({ error: 'You can only draft evaluations for your assigned interns.' });
  }

  const intern = db
    .prepare(
      `SELECT u.full_name, ip.internship_role, ip.trial_status, ip.counted_weeks, ip.required_weeks
       FROM users u JOIN intern_profiles ip ON ip.user_id = u.id WHERE u.id = ?`
    )
    .get(intern_id) as any;
  if (!intern) return res.status(404).json({ error: 'Intern not found.' });

  const att = db
    .prepare(
      `SELECT
         SUM(CASE WHEN status IN ('Present', 'Clocked In', 'Clocked Out') THEN 1 ELSE 0 END) as presentDays,
         SUM(CASE WHEN status = 'Late' THEN 1 ELSE 0 END) as lateDays,
         SUM(CASE WHEN status = 'Absent' THEN 1 ELSE 0 END) as absentDays,
         COALESCE(AVG(worked_minutes), 0) as avgMinutes
       FROM attendance WHERE intern_id = ?`
    )
    .get(intern_id) as any;

  const recentReports = db
    .prepare(
      `SELECT report_date, tasks_completed, blockers, hours_spent, status as review_status
       FROM daily_reports WHERE intern_id = ? AND status != 'Draft'
       ORDER BY report_date DESC LIMIT 10`
    )
    .all(intern_id) as any[];

  try {
    const draft = await draftPerformanceEvaluation({
      internName: intern.full_name,
      internshipRole: intern.internship_role,
      periodLabel: period_label,
      trialStatus: intern.trial_status,
      countedWeeks: intern.counted_weeks,
      requiredWeeks: intern.required_weeks,
      attendanceSummary: {
        presentDays: Number(att?.presentDays || 0),
        lateDays: Number(att?.lateDays || 0),
        absentDays: Number(att?.absentDays || 0),
        avgHours: Number(att?.avgMinutes || 0) / 60,
      },
      recentReports: recentReports.reverse(),
    });
    res.json(draft);
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'AI evaluation draft failed.' });
  }
});

// Centralized API error handler (including Multer upload rejections)
apiRouter.use((err: any, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  if (err && err.code === 'LIMIT_FILE_SIZE') {
    return res.status(413).json({ error: 'Uploaded file exceeds the 15 MB maximum limit.' });
  }
  if (err) {
    return res.status(400).json({ error: err.message || 'Request failed.' });
  }
  res.status(500).json({ error: 'Internal server error.' });
});
