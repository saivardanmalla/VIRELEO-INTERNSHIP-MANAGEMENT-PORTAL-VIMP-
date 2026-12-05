import Database from 'better-sqlite3';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';

const DATA_DIR = path.resolve(process.cwd(), 'data');
const UPLOAD_DIR = path.resolve(DATA_DIR, 'uploads');

if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}
if (!fs.existsSync(UPLOAD_DIR)) {
  fs.mkdirSync(UPLOAD_DIR, { recursive: true });
}

export const DB_PATH = path.join(DATA_DIR, 'vimp.db');
export const UPLOADS_ROOT = UPLOAD_DIR;

export const db = new Database(DB_PATH);
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

export function initDatabase() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS departments (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL UNIQUE,
      code TEXT NOT NULL UNIQUE,
      description TEXT DEFAULT '',
      lead_name TEXT DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS batches (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL UNIQUE,
      start_date TEXT NOT NULL,
      end_date TEXT NOT NULL,
      required_weeks INTEGER NOT NULL DEFAULT 8,
      status TEXT NOT NULL DEFAULT 'Active',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      full_name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT,
      role TEXT NOT NULL CHECK (role IN ('ADMIN', 'INTERN', 'SUPERVISOR')),
      account_status TEXT NOT NULL DEFAULT 'Pending Approval'
        CHECK (account_status IN ('Pending Approval', 'Active', 'Suspended', 'Deactivated')),
      phone TEXT DEFAULT '',
      avatar_url TEXT DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS sessions (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      token_hash TEXT NOT NULL UNIQUE,
      impersonator_admin_id TEXT REFERENCES users(id) ON DELETE SET NULL,
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS intern_profiles (
      user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      employee_code TEXT UNIQUE,
      department_id TEXT REFERENCES departments(id) ON DELETE SET NULL,
      batch_id TEXT REFERENCES batches(id) ON DELETE SET NULL,
      internship_role TEXT DEFAULT 'Software Engineering Intern',
      supervisor_id TEXT REFERENCES users(id) ON DELETE SET NULL,
      supervisor_name TEXT DEFAULT 'Tariq Mansoor',
      university TEXT DEFAULT '',
      github_url TEXT DEFAULT '',
      linkedin_url TEXT DEFAULT '',
      start_date TEXT,
      end_date TEXT,
      required_weeks INTEGER NOT NULL DEFAULT 8,
      counted_weeks INTEGER NOT NULL DEFAULT 0,
      trial_status TEXT NOT NULL DEFAULT 'In Trial'
        CHECK (trial_status IN ('In Trial', 'Awaiting Evaluation', 'Approved', 'Not Approved')),
      trial_day INTEGER NOT NULL DEFAULT 1,
      lifecycle_status TEXT NOT NULL DEFAULT 'Active'
        CHECK (lifecycle_status IN ('Active', 'Completed', 'Extended', 'Withdrawn', 'Terminated')),
      lifecycle_notes TEXT DEFAULT '',
      previous_end_date TEXT,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS attendance (
      id TEXT PRIMARY KEY,
      intern_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      work_date TEXT NOT NULL,
      clock_in_utc TEXT,
      clock_out_utc TEXT,
      worked_minutes INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'Not Started'
        CHECK (status IN ('Not Started', 'Clocked In', 'Clocked Out', 'Present', 'Late', 'Absent', 'Leave', 'Holiday', 'Correction Pending')),
      notes TEXT DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(intern_id, work_date)
    );

    CREATE TABLE IF NOT EXISTS attendance_corrections (
      id TEXT PRIMARY KEY,
      attendance_id TEXT NOT NULL REFERENCES attendance(id) ON DELETE CASCADE,
      intern_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      work_date TEXT NOT NULL,
      original_clock_in TEXT,
      original_clock_out TEXT,
      requested_clock_in TEXT,
      requested_clock_out TEXT,
      reason TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'Pending' CHECK (status IN ('Pending', 'Approved', 'Rejected')),
      reviewer_id TEXT REFERENCES users(id) ON DELETE SET NULL,
      reviewer_notes TEXT DEFAULT '',
      reviewed_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS leave_requests (
      id TEXT PRIMARY KEY,
      intern_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      leave_type TEXT NOT NULL CHECK (leave_type IN ('Sick Leave', 'Academic Exam', 'Personal Emergency', 'Casual Leave')),
      start_date TEXT NOT NULL,
      end_date TEXT NOT NULL,
      reason TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'Pending' CHECK (status IN ('Pending', 'Approved', 'Rejected')),
      reviewer_id TEXT REFERENCES users(id) ON DELETE SET NULL,
      reviewer_feedback TEXT DEFAULT '',
      reviewed_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS holidays (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      holiday_date TEXT NOT NULL,
      scope_type TEXT NOT NULL DEFAULT 'All' CHECK (scope_type IN ('All', 'Department', 'Batch')),
      scope_id TEXT,
      description TEXT DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS weekly_tasks (
      id TEXT PRIMARY KEY,
      week_number INTEGER NOT NULL,
      title TEXT NOT NULL,
      project_description TEXT NOT NULL,
      instructions TEXT DEFAULT '',
      expected_outcomes TEXT DEFAULT '',
      start_date TEXT NOT NULL,
      end_date TEXT NOT NULL,
      weekly_deadline TEXT NOT NULL,
      grace_hours INTEGER NOT NULL DEFAULT 12,
      audience_type TEXT NOT NULL DEFAULT 'All' CHECK (audience_type IN ('All', 'Department', 'Batch', 'Individual')),
      audience_id TEXT,
      rubric TEXT DEFAULT '',
      created_by TEXT REFERENCES users(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS daily_task_items (
      id TEXT PRIMARY KEY,
      weekly_task_id TEXT NOT NULL REFERENCES weekly_tasks(id) ON DELETE CASCADE,
      day_of_week TEXT NOT NULL CHECK (day_of_week IN ('Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday')),
      day_index INTEGER NOT NULL CHECK (day_index BETWEEN 1 AND 5),
      title TEXT NOT NULL,
      description TEXT DEFAULT '',
      deliverable_hint TEXT DEFAULT '',
      UNIQUE(weekly_task_id, day_of_week)
    );

    CREATE TABLE IF NOT EXISTS intern_week_records (
      id TEXT PRIMARY KEY,
      intern_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      weekly_task_id TEXT NOT NULL REFERENCES weekly_tasks(id) ON DELETE CASCADE,
      week_number INTEGER NOT NULL,
      status TEXT NOT NULL DEFAULT 'Not Started'
        CHECK (status IN ('Not Started', 'In Progress', 'Incomplete', 'Overdue', 'Pending Review', 'Approved / Counted', 'Rejected')),
      is_counted INTEGER NOT NULL DEFAULT 0,
      counted_at TEXT,
      approved_by TEXT REFERENCES users(id) ON DELETE SET NULL,
      admin_notes TEXT DEFAULT '',
      grace_granted INTEGER NOT NULL DEFAULT 0,
      reopen_history TEXT DEFAULT '[]',
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(intern_id, weekly_task_id)
    );

    CREATE TABLE IF NOT EXISTS daily_reports (
      id TEXT PRIMARY KEY,
      intern_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      weekly_task_id TEXT REFERENCES weekly_tasks(id) ON DELETE SET NULL,
      day_of_week TEXT CHECK (day_of_week IN ('Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday')),
      report_date TEXT NOT NULL,
      assigned_task TEXT NOT NULL,
      work_completed TEXT NOT NULL,
      work_in_progress TEXT DEFAULT '',
      skills_learned TEXT DEFAULT '',
      blockers TEXT DEFAULT '',
      next_day_plan TEXT DEFAULT '',
      github_url TEXT DEFAULT '',
      live_url TEXT DEFAULT '',
      screenshot_url TEXT DEFAULT '',
      additional_notes TEXT DEFAULT '',
      status TEXT NOT NULL DEFAULT 'Draft'
        CHECK (status IN ('Draft', 'Submitted', 'In Review', 'Accepted', 'Needs Revision', 'Rejected')),
      current_version INTEGER NOT NULL DEFAULT 1,
      reviewer_id TEXT REFERENCES users(id) ON DELETE SET NULL,
      reviewer_feedback TEXT DEFAULT '',
      reviewed_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS daily_report_versions (
      id TEXT PRIMARY KEY,
      report_id TEXT NOT NULL REFERENCES daily_reports(id) ON DELETE CASCADE,
      version_number INTEGER NOT NULL,
      snapshot_json TEXT NOT NULL,
      submitted_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS friday_demos (
      id TEXT PRIMARY KEY,
      intern_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      weekly_task_id TEXT NOT NULL REFERENCES weekly_tasks(id) ON DELETE CASCADE,
      project_title TEXT NOT NULL,
      github_url TEXT NOT NULL,
      live_url TEXT NOT NULL,
      video_url TEXT NOT NULL,
      summary TEXT NOT NULL,
      screenshot_url TEXT DEFAULT '',
      accessibility_confirmed INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'Submitted'
        CHECK (status IN ('Submitted', 'In Review', 'Accepted', 'Needs Revision', 'Rejected')),
      reviewer_id TEXT REFERENCES users(id) ON DELETE SET NULL,
      reviewer_feedback TEXT DEFAULT '',
      reviewed_at TEXT,
      version INTEGER NOT NULL DEFAULT 1,
      submitted_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(intern_id, weekly_task_id)
    );

    CREATE TABLE IF NOT EXISTS linkedin_proofs (
      id TEXT PRIMARY KEY,
      intern_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      week_record_id TEXT NOT NULL REFERENCES intern_week_records(id) ON DELETE CASCADE,
      post_url TEXT NOT NULL,
      caption_used TEXT DEFAULT '',
      screenshot_url TEXT DEFAULT '',
      status TEXT NOT NULL DEFAULT 'Submitted' CHECK (status IN ('Submitted', 'Verified', 'Needs Update')),
      reviewer_notes TEXT DEFAULT '',
      submitted_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(intern_id, week_record_id)
    );

    CREATE TABLE IF NOT EXISTS trial_reviews (
      id TEXT PRIMARY KEY,
      intern_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      day1_orientation INTEGER NOT NULL DEFAULT 1,
      day2_consistency INTEGER NOT NULL DEFAULT 1,
      day3_quality INTEGER NOT NULL DEFAULT 0,
      punctuality_score REAL DEFAULT 0,
      technical_score REAL DEFAULT 0,
      communication_score REAL DEFAULT 0,
      learning_attitude_score REAL DEFAULT 0,
      decision TEXT NOT NULL DEFAULT 'Awaiting Evaluation'
        CHECK (decision IN ('In Trial', 'Awaiting Evaluation', 'Approved', 'Not Approved')),
      feedback TEXT DEFAULT '',
      reviewer_id TEXT REFERENCES users(id) ON DELETE SET NULL,
      evaluated_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(intern_id)
    );

    CREATE TABLE IF NOT EXISTS offer_letters (
      id TEXT PRIMARY KEY,
      reference_number TEXT NOT NULL UNIQUE,
      intern_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      role_title TEXT NOT NULL,
      department_name TEXT NOT NULL,
      internship_type TEXT NOT NULL DEFAULT 'Structured Engineering Internship',
      start_date TEXT NOT NULL,
      end_date TEXT NOT NULL,
      terms_text TEXT NOT NULL,
      signatory_name TEXT NOT NULL DEFAULT 'Tariq Mansoor',
      signatory_title TEXT NOT NULL DEFAULT 'Director of Engineering, VIRELEO',
      status TEXT NOT NULL DEFAULT 'Issued' CHECK (status IN ('Issued', 'Revoked')),
      revocation_reason TEXT DEFAULT '',
      issued_by TEXT REFERENCES users(id) ON DELETE SET NULL,
      issued_at TEXT NOT NULL DEFAULT (datetime('now')),
      revoked_at TEXT
    );

    CREATE TABLE IF NOT EXISTS certificates (
      id TEXT PRIMARY KEY,
      certificate_id TEXT NOT NULL UNIQUE,
      intern_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      holder_name TEXT NOT NULL,
      role_title TEXT NOT NULL,
      department_name TEXT NOT NULL,
      start_date TEXT NOT NULL,
      end_date TEXT NOT NULL,
      skills_summary TEXT NOT NULL,
      signatory_name TEXT NOT NULL DEFAULT 'Tariq Mansoor',
      signatory_title TEXT NOT NULL DEFAULT 'Director of Engineering, VIRELEO',
      status TEXT NOT NULL DEFAULT 'Valid' CHECK (status IN ('Valid', 'Revoked')),
      revocation_reason TEXT DEFAULT '',
      issued_by TEXT REFERENCES users(id) ON DELETE SET NULL,
      issued_at TEXT NOT NULL DEFAULT (datetime('now')),
      revoked_at TEXT
    );

    CREATE TABLE IF NOT EXISTS performance_reviews (
      id TEXT PRIMARY KEY,
      intern_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      period_label TEXT NOT NULL,
      punctuality REAL NOT NULL CHECK (punctuality BETWEEN 0 AND 5),
      task_completion REAL NOT NULL CHECK (task_completion BETWEEN 0 AND 5),
      submission_quality REAL NOT NULL CHECK (submission_quality BETWEEN 0 AND 5),
      technical_quality REAL NOT NULL CHECK (technical_quality BETWEEN 0 AND 5),
      communication REAL NOT NULL CHECK (communication BETWEEN 0 AND 5),
      consistency REAL NOT NULL CHECK (consistency BETWEEN 0 AND 5),
      weighted_score REAL NOT NULL,
      strengths TEXT DEFAULT '',
      improvement_areas TEXT DEFAULT '',
      reviewer_comments TEXT DEFAULT '',
      is_final INTEGER NOT NULL DEFAULT 0,
      reviewer_id TEXT REFERENCES users(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS notifications (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      message TEXT NOT NULL,
      category TEXT NOT NULL DEFAULT 'general',
      link_tab TEXT DEFAULT 'dashboard',
      is_read INTEGER NOT NULL DEFAULT 0,
      dedupe_key TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS announcements (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      content TEXT NOT NULL,
      audience_type TEXT NOT NULL DEFAULT 'All' CHECK (audience_type IN ('All', 'Department', 'Batch')),
      audience_id TEXT,
      publish_date TEXT NOT NULL,
      expiry_date TEXT,
      author_id TEXT REFERENCES users(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS resources (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      category TEXT NOT NULL,
      description TEXT NOT NULL,
      resource_url TEXT NOT NULL,
      audience_type TEXT NOT NULL DEFAULT 'All',
      audience_id TEXT,
      created_by TEXT REFERENCES users(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS file_assets (
      id TEXT PRIMARY KEY,
      owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      original_name TEXT NOT NULL,
      stored_name TEXT NOT NULL UNIQUE,
      mime_type TEXT NOT NULL,
      size_bytes INTEGER NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS audit_logs (
      id TEXT PRIMARY KEY,
      actor_id TEXT REFERENCES users(id) ON DELETE SET NULL,
      actor_name TEXT NOT NULL,
      action TEXT NOT NULL,
      entity_type TEXT NOT NULL,
      entity_id TEXT NOT NULL,
      previous_values TEXT DEFAULT '',
      updated_values TEXT DEFAULT '',
      reason TEXT DEFAULT '',
      request_id TEXT DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS system_settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_attendance_intern_date ON attendance(intern_id, work_date);
    CREATE INDEX IF NOT EXISTS idx_reports_intern_week ON daily_reports(intern_id, weekly_task_id);
    CREATE INDEX IF NOT EXISTS idx_notifications_user_read ON notifications(user_id, is_read);
    CREATE INDEX IF NOT EXISTS idx_audit_created ON audit_logs(created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_sessions_token ON sessions(token_hash);
  `);

  const profileCols = db.prepare('PRAGMA table_info(intern_profiles)').all() as { name: string }[];
  if (!profileCols.some((c) => c.name === 'supervisor_id')) {
    db.exec('ALTER TABLE intern_profiles ADD COLUMN supervisor_id TEXT REFERENCES users(id) ON DELETE SET NULL');
  }

  const insertSetting = db.prepare('INSERT OR IGNORE INTO system_settings (key, value) VALUES (?, ?)');
  const featureDefaults: Record<string, string> = {
    notify_slack_enabled: 'false',
    slack_webhook_url: '',
    notify_email_enabled: 'false',
    email_webhook_url: '',
    email_api_key: '',
    email_from: 'noreply@vireleo.com',
    alert_on_leave_decision: 'true',
    alert_on_trial_decision: 'true',
    alert_on_missed_report: 'true',
    alert_on_certificate_issued: 'true',
    gemini_api_key: '',
  };
  for (const [k, v] of Object.entries(featureDefaults)) {
    insertSetting.run(k, v);
  }

  seedInitialData();
}

function hashSeedPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

function seedInitialData() {
  const userCount = (db.prepare('SELECT COUNT(*) as cnt FROM users').get() as { cnt: number }).cnt;
  if (userCount > 0) return;

  const insertSetting = db.prepare('INSERT OR IGNORE INTO system_settings (key, value) VALUES (?, ?)');
  const defaultSettings: Record<string, string> = {
    company_timezone: process.env.VIMP_TIMEZONE || 'Asia/Karachi',
    office_start_time: '09:00',
    office_end_time: '17:00',
    late_threshold_minutes: '15',
    min_working_hours: '7',
    linkedin_policy: 'reminder_only',
    offer_terms_template:
      'This offer confirms your admission into the VIRELEO Structured Internship Program following successful completion of your three-day trial evaluation. Interns maintain daily PKT attendance (09:00–17:00), submit daily progress logs, and deliver Friday working project demonstrations. Weekly progress counts exclusively upon reviewer acceptance and Admin confirmation. Confidentiality of client systems and source code applies throughout the engagement.',
    eval_weights: JSON.stringify({
      punctuality: 0.15,
      task_completion: 0.25,
      submission_quality: 0.2,
      technical_quality: 0.2,
      communication: 0.1,
      consistency: 0.1,
    }),
  };
  for (const [k, v] of Object.entries(defaultSettings)) {
    insertSetting.run(k, v);
  }

  const depts = [
    {
      id: 'dept-eng',
      name: 'Full-Stack Engineering',
      code: 'ENG-FS',
      description: 'React, TypeScript, Express APIs, and relational database architecture.',
      lead_name: 'Tariq Mansoor',
    },
    {
      id: 'dept-design',
      name: 'Product Design (UI/UX)',
      code: 'DES-UX',
      description: 'Design systems, user research, interaction flows, and accessible interfaces.',
      lead_name: 'Sana Siddiqui',
    },
    {
      id: 'dept-backend',
      name: 'Backend & Cloud Systems',
      code: 'ENG-BE',
      description: 'Distributed REST APIs, database modeling, security hardening, and performance.',
      lead_name: 'Kamran Rizvi',
    },
    {
      id: 'dept-qa',
      name: 'QA & DevOps Automation',
      code: 'QA-OPS',
      description: 'Automated testing pipelines, CI/CD verification, and release reliability.',
      lead_name: 'Nadia Hussain',
    },
  ];
  const insertDept = db.prepare(
    'INSERT INTO departments (id, name, code, description, lead_name) VALUES (@id, @name, @code, @description, @lead_name)'
  );
  depts.forEach((d) => insertDept.run(d));

  const batches = [
    {
      id: 'batch-w26',
      name: 'Winter 2026 Cohort',
      start_date: '2026-09-21',
      end_date: '2026-12-18',
      required_weeks: 8,
      status: 'Active',
    },
    {
      id: 'batch-f26',
      name: 'Autumn 2026 Cohort',
      start_date: '2026-08-03',
      end_date: '2026-10-02',
      required_weeks: 8,
      status: 'Completed',
    },
  ];
  const insertBatch = db.prepare(
    'INSERT INTO batches (id, name, start_date, end_date, required_weeks, status) VALUES (@id, @name, @start_date, @end_date, @required_weeks, @status)'
  );
  batches.forEach((b) => insertBatch.run(b));

  const adminPassHash =
    process.env.VIMP_ADMIN_PASSWORD && process.env.VIMP_ADMIN_PASSWORD.trim().length >= 8
      ? hashSeedPassword(process.env.VIMP_ADMIN_PASSWORD.trim())
      : null;

  const insertUser = db.prepare(`
    INSERT INTO users (id, full_name, email, password_hash, role, account_status, phone, avatar_url)
    VALUES (@id, @full_name, @email, @password_hash, @role, @account_status, @phone, @avatar_url)
  `);

  insertUser.run({
    id: 'user-admin',
    full_name: 'Tariq Mansoor',
    email: 'admin@vireleo.com',
    password_hash: adminPassHash,
    role: 'ADMIN',
    account_status: 'Active',
    phone: '+92 300 4128901',
    avatar_url: '/src/assets/images/avatar_admin_lead_1796027865047.jpg',
  });

  const internsData = [
    {
      id: 'user-ayesha',
      full_name: 'Ayesha Khan',
      email: 'ayesha.khan@vireleo.intern',
      account_status: 'Active',
      phone: '+92 321 5589012',
      avatar_url: '/src/assets/images/avatar_intern_ayesha_1796027866406.jpg',
      employee_code: 'VRL-2026-014',
      department_id: 'dept-eng',
      batch_id: 'batch-w26',
      internship_role: 'Full-Stack Engineering Intern',
      university: 'FAST-NUCES Lahore',
      github_url: 'https://github.com/ayeshakhan-dev',
      linkedin_url: 'https://linkedin.com/in/ayesha-khan-eng',
      start_date: '2026-10-05',
      end_date: '2026-12-18',
      required_weeks: 8,
      counted_weeks: 6,
      trial_status: 'Approved',
      trial_day: 3,
      lifecycle_status: 'Active',
    },
    {
      id: 'user-maria',
      full_name: 'Maria Santos',
      email: 'maria.santos@vireleo.intern',
      account_status: 'Active',
      phone: '+92 333 7894120',
      avatar_url: '/src/assets/images/avatar_intern_maria_1796027864898.jpg',
      employee_code: 'VRL-2026-015',
      department_id: 'dept-design',
      batch_id: 'batch-w26',
      internship_role: 'Product Design Intern',
      university: 'NUST Islamabad',
      github_url: 'https://github.com/mariasantos-ux',
      linkedin_url: 'https://linkedin.com/in/maria-santos-design',
      start_date: '2026-10-05',
      end_date: '2026-12-18',
      required_weeks: 8,
      counted_weeks: 6,
      trial_status: 'Approved',
      trial_day: 3,
      lifecycle_status: 'Active',
    },
    {
      id: 'user-rohan',
      full_name: 'Rohan Mehta',
      email: 'rohan.mehta@vireleo.intern',
      account_status: 'Active',
      phone: '+92 301 6642310',
      avatar_url: '/src/assets/images/avatar_intern_rohan_1796027865852.jpg',
      employee_code: 'VRL-2026-018',
      department_id: 'dept-backend',
      batch_id: 'batch-w26',
      internship_role: 'Backend Systems Intern',
      university: 'LUMS Lahore',
      github_url: 'https://github.com/rohanmehta-sys',
      linkedin_url: 'https://linkedin.com/in/rohan-mehta-backend',
      start_date: '2026-10-19',
      end_date: '2026-12-28',
      required_weeks: 8,
      counted_weeks: 4,
      trial_status: 'Approved',
      trial_day: 3,
      lifecycle_status: 'Active',
    },
    {
      id: 'user-bilal',
      full_name: 'Bilal Ahmed',
      email: 'bilal.ahmed@vireleo.intern',
      account_status: 'Active',
      phone: '+92 345 9012344',
      avatar_url: '',
      employee_code: 'VRL-2026-022',
      department_id: 'dept-eng',
      batch_id: 'batch-w26',
      internship_role: 'Frontend Engineering Intern',
      university: 'COMSATS University',
      github_url: 'https://github.com/bilalahmed-fe',
      linkedin_url: 'https://linkedin.com/in/bilal-ahmed-dev',
      start_date: '2026-11-26',
      end_date: '2027-01-29',
      required_weeks: 8,
      counted_weeks: 0,
      trial_status: 'Awaiting Evaluation',
      trial_day: 3,
      lifecycle_status: 'Active',
    },
    {
      id: 'user-usman',
      full_name: 'Usman Tariq',
      email: 'usman.tariq@vireleo.intern',
      account_status: 'Active',
      phone: '+92 312 4401982',
      avatar_url: '',
      employee_code: 'VRL-2026-019',
      department_id: 'dept-qa',
      batch_id: 'batch-w26',
      internship_role: 'QA Automation Intern',
      university: 'UET Lahore',
      github_url: 'https://github.com/usmantariq-qa',
      linkedin_url: 'https://linkedin.com/in/usman-tariq-qa',
      start_date: '2026-10-19',
      end_date: '2026-12-28',
      required_weeks: 8,
      counted_weeks: 3,
      trial_status: 'Approved',
      trial_day: 3,
      lifecycle_status: 'Active',
    },
    {
      id: 'user-hina',
      full_name: 'Hina Qureshi',
      email: 'hina.qureshi@vireleo.intern',
      account_status: 'Active',
      phone: '+92 300 8821094',
      avatar_url: '',
      employee_code: 'VRL-2026-004',
      department_id: 'dept-eng',
      batch_id: 'batch-f26',
      internship_role: 'Full-Stack Engineering Intern',
      university: 'GIKI Topi',
      github_url: 'https://github.com/hinaqureshi',
      linkedin_url: 'https://linkedin.com/in/hina-qureshi-swe',
      start_date: '2026-08-03',
      end_date: '2026-10-02',
      required_weeks: 8,
      counted_weeks: 8,
      trial_status: 'Approved',
      trial_day: 3,
      lifecycle_status: 'Completed',
    },
    {
      id: 'user-zainab',
      full_name: 'Zainab Farooq',
      email: 'zainab.farooq@vireleo.intern',
      account_status: 'Pending Approval',
      phone: '+92 334 1192045',
      avatar_url: '',
      employee_code: 'VRL-2026-025',
      department_id: 'dept-design',
      batch_id: 'batch-w26',
      internship_role: 'UI/UX Design Intern',
      university: 'IBA Karachi',
      github_url: 'https://github.com/zainabfarooq-ux',
      linkedin_url: 'https://linkedin.com/in/zainab-farooq-ux',
      start_date: '2026-12-01',
      end_date: '2027-01-29',
      required_weeks: 8,
      counted_weeks: 0,
      trial_status: 'In Trial',
      trial_day: 1,
      lifecycle_status: 'Active',
    },
  ];

  const insertProfile = db.prepare(`
    INSERT INTO intern_profiles (
      user_id, employee_code, department_id, batch_id, internship_role, university,
      github_url, linkedin_url, start_date, end_date, required_weeks, counted_weeks,
      trial_status, trial_day, lifecycle_status
    ) VALUES (
      @id, @employee_code, @department_id, @batch_id, @internship_role, @university,
      @github_url, @linkedin_url, @start_date, @end_date, @required_weeks, @counted_weeks,
      @trial_status, @trial_day, @lifecycle_status
    )
  `);

  for (const item of internsData) {
    insertUser.run({
      id: item.id,
      full_name: item.full_name,
      email: item.email,
      password_hash: null,
      role: 'INTERN',
      account_status: item.account_status,
      phone: item.phone,
      avatar_url: item.avatar_url,
    });
    insertProfile.run(item);
  }

  const insertHoliday = db.prepare(`
    INSERT INTO holidays (id, title, holiday_date, scope_type, scope_id, description)
    VALUES (?, ?, ?, ?, ?, ?)
  `);
  insertHoliday.run('hol-1', 'Iqbal Day Observed', '2026-11-09', 'All', null, 'National public holiday across all VIRELEO departments.');
  insertHoliday.run('hol-2', 'Quaid-e-Azam Day', '2026-12-25', 'All', null, 'Company-wide public holiday; attendance & report exempted.');

  const workDates = ['2026-11-19', '2026-11-20', '2026-11-23', '2026-11-24', '2026-11-25', '2026-11-26', '2026-11-27'];
  const insertAtt = db.prepare(`
    INSERT INTO attendance (id, intern_id, work_date, clock_in_utc, clock_out_utc, worked_minutes, status, notes)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const activeForAtt = ['user-ayesha', 'user-maria', 'user-rohan', 'user-usman'];
  for (const uid of activeForAtt) {
    for (const d of workDates) {
      const isLate = uid === 'user-usman' && d === '2026-11-26';
      const isLeave = uid === 'user-maria' && d === '2026-11-25';
      const clockIn = isLeave ? null : `${d}T${isLate ? '04:28:00.000Z' : '04:02:00.000Z'}`;
      const clockOut = isLeave ? null : `${d}T12:12:00.000Z`;
      insertAtt.run(
        `att-${uid}-${d}`,
        uid,
        d,
        clockIn,
        clockOut,
        isLeave ? 0 : isLate ? 464 : 490,
        isLeave ? 'Leave' : isLate ? 'Late' : 'Present',
        isLeave ? 'Approved academic exam leave' : ''
      );
    }
  }
  insertAtt.run('att-bilal-1', 'user-bilal', '2026-11-26', '2026-11-26T03:58:00.000Z', '2026-11-26T12:05:00.000Z', 487, 'Present', 'Trial Day 1 Orientation');
  insertAtt.run('att-bilal-2', 'user-bilal', '2026-11-27', '2026-11-27T04:01:00.000Z', '2026-11-27T12:10:00.000Z', 489, 'Present', 'Trial Day 2 Deliverable');
  insertAtt.run('att-ayesha-today', 'user-ayesha', '2026-11-30', '2026-11-30T04:01:00.000Z', null, 0, 'Clocked In', '');
  insertAtt.run('att-rohan-today', 'user-rohan', '2026-11-30', '2026-11-30T04:05:00.000Z', null, 0, 'Clocked In', '');

  db.prepare(`
    INSERT INTO attendance_corrections (
      id, attendance_id, intern_id, work_date, original_clock_in, original_clock_out,
      requested_clock_in, requested_clock_out, reason, status
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    'corr-1',
    'att-user-usman-2026-11-26',
    'user-usman',
    '2026-11-26',
    '2026-11-26T04:28:00.000Z',
    '2026-11-26T12:12:00.000Z',
    '2026-11-26T04:05:00.000Z',
    '2026-11-26T12:12:00.000Z',
    'Joined the 09:00 AM standup call on time; VPN authentication delayed portal clock-in.',
    'Pending'
  );

  db.prepare(`
    INSERT INTO leave_requests (id, intern_id, leave_type, start_date, end_date, reason, status, reviewer_id, reviewer_feedback, reviewed_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    'leave-1',
    'user-maria',
    'Academic Exam',
    '2026-11-25',
    '2026-11-25',
    'Final Human-Computer Interaction semester presentation at NUST.',
    'Approved',
    'user-admin',
    'Approved with weekly report exemption for Wednesday. Good luck with the presentation.',
    '2026-11-23T09:15:00.000Z'
  );
  db.prepare(`
    INSERT INTO leave_requests (id, intern_id, leave_type, start_date, end_date, reason, status)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(
    'leave-2',
    'user-rohan',
    'Sick Leave',
    '2026-12-02',
    '2026-12-02',
    'Scheduled dental procedure; will make up Thursday API documentation early.',
    'Pending'
  );

  const insertWeekTask = db.prepare(`
    INSERT INTO weekly_tasks (
      id, week_number, title, project_description, instructions, expected_outcomes,
      start_date, end_date, weekly_deadline, grace_hours, audience_type, audience_id, rubric, created_by
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  insertWeekTask.run(
    'wt-week-5',
    5,
    'API Security, Role Guards & Integration Testing',
    'Harden the multi-role backend service with parameterized queries, rate limiting, and audit trails.',
    'Follow the VIRELEO security checklist. Each daily report must link to a clean commit or PR.',
    'Zero unauthenticated admin routes, documented API contract, and working Friday walkthrough video.',
    '2026-11-23',
    '2026-11-27',
    '2026-11-27T18:00:00+05:00',
    12,
    'All',
    null,
    'Technical Quality (35%), Security Hygiene (25%), Punctuality & Daily Logs (20%), Demo Clarity (20%)',
    'user-admin'
  );

  insertWeekTask.run(
    'wt-week-7',
    7,
    'Production Analytics Dashboard & PDF Document Engine',
    'Deliver interactive database-backed metrics, responsive tables, and verifiable PDF document downloads.',
    'Avoid static placeholder stats. Every KPI and chart must query live backend endpoints.',
    'Responsive desktop/mobile dashboard, live CSV export, and verified PDF download workflow.',
    '2026-11-30',
    '2026-12-04',
    '2026-12-04T18:00:00+05:00',
    12,
    'All',
    null,
    'UI Craftsmanship (30%), Data Accuracy (30%), Code Maintainability (20%), Demo Quality (20%)',
    'user-admin'
  );

  const insertDailyItem = db.prepare(`
    INSERT INTO daily_task_items (id, weekly_task_id, day_of_week, day_index, title, description, deliverable_hint)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `);

  const week5Days = [
    ['Monday', 1, 'Threat Model & Schema Constraints', 'Audit all endpoints for RBAC boundaries and foreign key constraints.', 'Schema diff + security notes'],
    ['Tuesday', 2, 'Session & Password Hardening', 'Implement scrypt password hashing and expiring session tokens.', 'Auth module commit'],
    ['Wednesday', 3, 'Audit Trail Middleware', 'Capture actor, before/after state, and mandatory reasons on sensitive mutations.', 'Audit log endpoint + tests'],
    ['Thursday', 4, 'Automated Edge-Case Verification', 'Verify duplicate prevention, expired tokens, and malformed payload rejection.', 'Test execution summary'],
    ['Friday', 5, 'Deployment & Live Demo Recording', 'Deploy staging build and record a 4-minute end-to-end walkthrough video.', 'GitHub URL + Live URL + Video'],
  ] as const;

  for (const [day, idx, title, desc, hint] of week5Days) {
    insertDailyItem.run(`dti-w5-${idx}`, 'wt-week-5', day, idx, title, desc, hint);
  }

  const week7Days = [
    ['Monday', 1, 'Analytics Aggregation Endpoints', 'Build SQL aggregation queries for attendance trends and cohort completion rates.', 'REST API commit'],
    ['Tuesday', 2, 'Interactive Charts & Tabular Views', 'Connect Recharts area/donut visualizations to live database endpoints.', 'Dashboard PR + screenshot'],
    ['Wednesday', 3, 'PDF Document & QR Verification', 'Generate Offer Letter and Certificate PDFs with scannable QR verification codes.', 'PDF sample + route test'],
    ['Thursday', 4, 'Accessibility & Mobile Responsive Pass', 'Ensure 1440px desktop precision, keyboard navigation, and mobile drawer usability.', 'Lighthouse/QA checklist'],
    ['Friday', 5, 'Final Staging Release & Demo Video', 'Deploy production bundle and record working demo covering Admin & Intern flows.', 'GitHub + Live URL + Video'],
  ] as const;

  for (const [day, idx, title, desc, hint] of week7Days) {
    insertDailyItem.run(`dti-w7-${idx}`, 'wt-week-7', day, idx, title, desc, hint);
  }

  const insertWeekRec = db.prepare(`
    INSERT INTO intern_week_records (id, intern_id, weekly_task_id, week_number, status, is_counted, counted_at, approved_by, admin_notes)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  insertWeekRec.run('iwr-rohan-w5', 'user-rohan', 'wt-week-5', 5, 'Pending Review', 0, null, null, '');
  insertWeekRec.run('iwr-ayesha-w5', 'user-ayesha', 'wt-week-5', 5, 'Approved / Counted', 1, '2026-11-28T10:00:00.000Z', 'user-admin', 'Clean architecture and thorough security walkthrough.');
  insertWeekRec.run('iwr-ayesha-w7', 'user-ayesha', 'wt-week-7', 7, 'In Progress', 0, null, null, '');
  insertWeekRec.run('iwr-maria-w5', 'user-maria', 'wt-week-5', 5, 'Approved / Counted', 1, '2026-11-28T10:15:00.000Z', 'user-admin', 'Excellent accessibility polish and clear UX demo.');
  insertWeekRec.run('iwr-maria-w7', 'user-maria', 'wt-week-7', 7, 'In Progress', 0, null, null, '');
  insertWeekRec.run('iwr-usman-w5', 'user-usman', 'wt-week-5', 5, 'Incomplete', 0, null, null, 'Missing Thursday report and Friday demo video.');

  const insertReport = db.prepare(`
    INSERT INTO daily_reports (
      id, intern_id, weekly_task_id, day_of_week, report_date, assigned_task,
      work_completed, work_in_progress, skills_learned, blockers, next_day_plan,
      github_url, live_url, status, current_version, reviewer_id, reviewer_feedback, reviewed_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const insertVersion = db.prepare(`
    INSERT INTO daily_report_versions (id, report_id, version_number, snapshot_json, submitted_at)
    VALUES (?, ?, ?, ?, ?)
  `);

  const rohanWeek5Dates = [
    ['Monday', '2026-11-23', 'Threat Model & Schema Constraints', 'Audited all 18 backend routes and added foreign key cascades with unique constraints on intern-week records.'],
    ['Tuesday', '2026-11-24', 'Session & Password Hardening', 'Implemented scrypt password hashing with 16-byte random salts and timing-safe digest comparison.'],
    ['Wednesday', '2026-11-25', 'Audit Trail Middleware', 'Built immutable audit log recorder capturing previous/updated JSON payloads and actor IDs.'],
    ['Thursday', '2026-11-26', 'Automated Edge-Case Verification', 'Verified concurrent clock-in protection and expired session rejection across all protected endpoints.'],
    ['Friday', '2026-11-27', 'Deployment & Live Demo Recording', 'Deployed build to staging, verified health endpoints, and recorded 4-minute end-to-end demo video.'],
  ] as const;

  for (const [day, date, task, completed] of rohanWeek5Dates) {
    const rid = `rep-rohan-w5-${day.toLowerCase()}`;
    insertReport.run(
      rid,
      'user-rohan',
      'wt-week-5',
      day,
      date,
      task,
      completed,
      'Preparing next sprint schema notes',
      'SQLite WAL concurrency, timing-safe comparisons',
      'None',
      'Continue to next daily milestone',
      'https://github.com/rohanmehta-sys/vireleo-api-week5',
      'https://vireleo-w5-rohan.example.app',
      'Accepted',
      1,
      'user-admin',
      'Solid engineering discipline and clear commit trace.',
      `${date}T13:30:00.000Z`
    );
    insertVersion.run(
      `ver-${rid}-1`,
      rid,
      1,
      JSON.stringify({ assigned_task: task, work_completed: completed, status: 'Submitted' }),
      `${date}T11:50:00.000Z`
    );
  }

  insertReport.run(
    'rep-ayesha-w7-mon',
    'user-ayesha',
    'wt-week-7',
    'Monday',
    '2026-11-30',
    'Analytics Aggregation Endpoints',
    'Built SQL aggregation endpoints for cohort attendance percentages, department performance averages, and weekly completion funnels.',
    'Adding date-range query filters for CSV exports.',
    'Window functions and indexed GROUP BY query plans.',
    'None',
    'Wire Recharts visualizations on the Admin and Intern dashboards.',
    'https://github.com/ayeshakhan-dev/vireleo-analytics-w7',
    'https://vireleo-w7-ayesha.example.app',
    'Submitted',
    1,
    null,
    '',
    null
  );
  insertVersion.run(
    'ver-ayesha-w7-mon-1',
    'rep-ayesha-w7-mon',
    1,
    JSON.stringify({
      assigned_task: 'Analytics Aggregation Endpoints',
      work_completed: 'Built SQL aggregation endpoints for cohort attendance percentages and department performance averages.',
    }),
    '2026-11-30T10:15:00.000Z'
  );

  insertReport.run(
    'rep-maria-w7-mon',
    'user-maria',
    'wt-week-7',
    'Monday',
    '2026-11-30',
    'Analytics Aggregation Endpoints',
    'Designed the responsive dashboard wireframe tokens and paired tabular numeric styles for KPI cards.',
    'Updating contrast ratio on secondary metadata labels.',
    'WCAG AA 4.5:1 contrast verification and tabular-nums alignment.',
    'Waiting on final department color swatch confirmation.',
    'Finalize mobile drawer spacing and chart tooltip states.',
    'https://github.com/mariasantos-ux/vireleo-ui-w7',
    'https://vireleo-w7-maria.example.app',
    'Needs Revision',
    1,
    'user-admin',
    'Please include the live responsive breakpoint screenshot URL and clarify how empty table states behave on mobile.',
    '2026-11-30T11:00:00.000Z'
  );
  insertVersion.run(
    'ver-maria-w7-mon-1',
    'rep-maria-w7-mon',
    1,
    JSON.stringify({
      assigned_task: 'Analytics Aggregation Endpoints',
      work_completed: 'Designed the responsive dashboard wireframe tokens and paired tabular numeric styles for KPI cards.',
    }),
    '2026-11-30T09:40:00.000Z'
  );

  for (const [day, date, task] of [
    ['Monday', '2026-11-23', 'Threat Model & Schema Constraints'],
    ['Tuesday', '2026-11-24', 'Session & Password Hardening'],
    ['Wednesday', '2026-11-25', 'Audit Trail Middleware'],
  ] as const) {
    const rid = `rep-usman-w5-${day.toLowerCase()}`;
    insertReport.run(
      rid,
      'user-usman',
      'wt-week-5',
      day,
      date,
      task,
      `Completed QA verification suite for ${task}.`,
      'Writing regression assertions',
      'Supertest HTTP contract checks',
      'Local test DB teardown timing',
      'Finish remaining regression specs',
      'https://github.com/usmantariq-qa/vireleo-qa-w5',
      '',
      'Accepted',
      1,
      'user-admin',
      'Good test coverage.',
      `${date}T13:00:00.000Z`
    );
    insertVersion.run(`ver-${rid}-1`, rid, 1, JSON.stringify({ assigned_task: task }), `${date}T11:00:00.000Z`);
  }

  db.prepare(`
    INSERT INTO friday_demos (
      id, intern_id, weekly_task_id, project_title, github_url, live_url, video_url,
      summary, accessibility_confirmed, status, reviewer_id, reviewer_feedback, reviewed_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    'demo-rohan-w5',
    'user-rohan',
    'wt-week-5',
    'VIRELEO Hardened RBAC & Audit Engine',
    'https://github.com/rohanmehta-sys/vireleo-api-week5',
    'https://vireleo-w5-rohan.example.app',
    'https://loom.com/share/vireleo-w5-rohan-demo',
    'Walks through Admin vs Intern route protection, scrypt authentication, concurrent clock-in guard, and immutable audit trail.',
    1,
    'Accepted',
    'user-admin',
    'Video audio and screen capture verified clear; all test flows pass.',
    '2026-11-28T08:40:00.000Z'
  );

  db.prepare(`
    INSERT INTO friday_demos (
      id, intern_id, weekly_task_id, project_title, github_url, live_url, video_url,
      summary, accessibility_confirmed, status, reviewer_id, reviewer_feedback, reviewed_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    'demo-ayesha-w5',
    'user-ayesha',
    'wt-week-5',
    'VIRELEO Full-Stack RBAC & Reporting Suite',
    'https://github.com/ayeshakhan-dev/vireleo-api-week5',
    'https://vireleo-w5-ayesha.example.app',
    'https://loom.com/share/vireleo-w5-ayesha-demo',
    'Demonstrates full report versioning, diff comparison, and role-gated review queue.',
    1,
    'Accepted',
    'user-admin',
    'Outstanding clarity and zero console errors.',
    '2026-11-28T09:10:00.000Z'
  );

  db.prepare(`
    INSERT INTO linkedin_proofs (id, intern_id, week_record_id, post_url, caption_used, status, reviewer_notes)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(
    'li-ayesha-w5',
    'user-ayesha',
    'iwr-ayesha-w5',
    'https://linkedin.com/posts/ayesha-khan-eng-week5-vireleo',
    'Wrapped up Week 5 at @VIRELEO building hardened RBAC middleware, immutable audit logs, and versioned progress reporting.',
    'Verified',
    'Great public summary with zero confidential details exposed.'
  );

  const insertTrial = db.prepare(`
    INSERT INTO trial_reviews (
      id, intern_id, day1_orientation, day2_consistency, day3_quality,
      punctuality_score, technical_score, communication_score, learning_attitude_score,
      decision, feedback, reviewer_id, evaluated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  insertTrial.run('tr-bilal', 'user-bilal', 1, 1, 1, 4.8, 4.5, 4.6, 4.9, 'Awaiting Evaluation', 'Completed all Day 1–3 onboarding milestones on schedule. Ready for final Admin trial sign-off.', null, null);
  insertTrial.run('tr-ayesha', 'user-ayesha', 1, 1, 1, 5.0, 4.9, 4.9, 5.0, 'Approved', 'Exceptional code clarity and communication during trial.', 'user-admin', '2026-10-08T12:00:00.000Z');
  insertTrial.run('tr-maria', 'user-maria', 1, 1, 1, 4.8, 4.7, 4.9, 4.8, 'Approved', 'Strong visual craft and rapid iteration.', 'user-admin', '2026-10-08T12:15:00.000Z');

  const insertOffer = db.prepare(`
    INSERT INTO offer_letters (
      id, reference_number, intern_id, role_title, department_name, internship_type,
      start_date, end_date, terms_text, status, issued_by, issued_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  insertOffer.run('ol-ayesha', 'VRL-OL-2026-014', 'user-ayesha', 'Full-Stack Engineering Intern', 'Full-Stack Engineering', 'Structured Engineering Internship (8 Weeks)', '2026-10-05', '2026-12-18', defaultSettings.offer_terms_template, 'Issued', 'user-admin', '2026-10-09T06:00:00.000Z');
  insertOffer.run('ol-maria', 'VRL-OL-2026-015', 'user-maria', 'Product Design Intern', 'Product Design (UI/UX)', 'Structured Design Internship (8 Weeks)', '2026-10-05', '2026-12-18', defaultSettings.offer_terms_template, 'Issued', 'user-admin', '2026-10-09T06:15:00.000Z');
  insertOffer.run('ol-rohan', 'VRL-OL-2026-018', 'user-rohan', 'Backend Systems Intern', 'Backend & Cloud Systems', 'Structured Engineering Internship (8 Weeks)', '2026-10-19', '2026-12-28', defaultSettings.offer_terms_template, 'Issued', 'user-admin', '2026-10-23T06:00:00.000Z');

  const insertCert = db.prepare(`
    INSERT INTO certificates (
      id, certificate_id, intern_id, holder_name, role_title, department_name,
      start_date, end_date, skills_summary, status, revocation_reason, issued_by, issued_at, revoked_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  insertCert.run(
    'cert-hina-1',
    'VRL-CERT-2026-HQ8419',
    'user-hina',
    'Hina Qureshi',
    'Full-Stack Engineering Intern',
    'Full-Stack Engineering',
    '2026-08-03',
    '2026-10-02',
    'TypeScript, React 19, Express REST APIs, Relational Database Design, Automated QA & Security Hardening',
    'Valid',
    '',
    'user-admin',
    '2026-10-05T09:00:00.000Z',
    null
  );
  insertCert.run(
    'cert-sample-revoked',
    'VRL-CERT-2025-REV001',
    'user-hina',
    'Hina Qureshi',
    'Full-Stack Engineering Intern (Draft Supersession)',
    'Full-Stack Engineering',
    '2026-08-03',
    '2026-10-02',
    'Superseded initial draft certificate',
    'Revoked',
    'Superseded by corrected final certificate VRL-CERT-2026-HQ8419 with updated project summary.',
    'user-admin',
    '2026-10-04T09:00:00.000Z',
    '2026-10-05T08:55:00.000Z'
  );

  const insertPerf = db.prepare(`
    INSERT INTO performance_reviews (
      id, intern_id, period_label, punctuality, task_completion, submission_quality,
      technical_quality, communication, consistency, weighted_score,
      strengths, improvement_areas, reviewer_comments, is_final, reviewer_id
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  insertPerf.run('perf-ayesha-1', 'user-ayesha', 'Mid-Program Review (Weeks 1–6)', 4.9, 4.9, 4.8, 5.0, 4.8, 4.9, 4.89, 'Consistently ships clean PRs ahead of deadlines with zero regression defects.', 'Continue documenting architectural trade-offs in ADRs.', 'Top performer in Winter 2026 Cohort.', 0, 'user-admin');
  insertPerf.run('perf-maria-1', 'user-maria', 'Mid-Program Review (Weeks 1–6)', 4.8, 4.7, 4.8, 4.5, 4.9, 4.6, 4.71, 'Strong typography, accessible hierarchy, and proactive design critique participation.', 'Double-check mobile empty states before final submission.', 'Reliable and collaborative product designer.', 0, 'user-admin');
  insertPerf.run('perf-rohan-1', 'user-rohan', 'Mid-Program Review (Weeks 1–4)', 4.6, 4.5, 4.6, 4.7, 4.4, 4.5, 4.56, 'Solid SQL modeling and disciplined security checks.', 'Provide brief summary bullets in Friday video descriptions.', 'Strong backend trajectory.', 0, 'user-admin');
  insertPerf.run('perf-usman-1', 'user-usman', 'Checkpoint Review (Weeks 1–4)', 3.8, 3.6, 3.9, 4.0, 3.9, 3.5, 3.79, 'Thorough QA edge-case thinking when reports are submitted.', 'Submit Thursday & Friday deliverables before grace period expiry.', 'Needs tighter daily submission rhythm.', 0, 'user-admin');
  insertPerf.run('perf-hina-1', 'user-hina', 'Final Completion Evaluation (Weeks 1–8)', 4.9, 4.8, 4.8, 4.8, 4.7, 4.9, 4.81, 'Delivered complete 8-week capstone with zero overdue weeks and stellar code reviews.', 'Ready for junior full-stack engineering placement.', 'Approved for full completion certificate.', 1, 'user-admin');

  const insertAnn = db.prepare(`
    INSERT INTO announcements (id, title, content, audience_type, audience_id, publish_date, expiry_date, author_id)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);
  insertAnn.run('ann-1', 'Week 7 Friday Demo Guidelines & PKT Cutoff', 'All Winter 2026 interns must submit their GitHub repository URL, live deployment link, and 3–5 minute working demonstration video by Friday 6:00 PM PKT. Remember that draft daily reports do not count toward weekly completion.', 'All', null, '2026-11-30', '2026-12-06', 'user-admin');
  insertAnn.run('ann-2', 'Engineering Code Review Office Hours', 'Senior engineers will host live architecture and database query review sessions every Wednesday at 3:00 PM PKT. Bring your active PR link and blockers.', 'Department', 'dept-eng', '2026-11-28', '2026-12-20', 'user-admin');

  const insertRes = db.prepare(`
    INSERT INTO resources (id, title, category, description, resource_url, audience_type, audience_id, created_by)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);
  insertRes.run('res-1', 'VIRELEO TypeScript & API Coding Standards', 'Coding Standards', 'Naming conventions, strict Zod validation patterns, error responses, and PR review expectations.', 'https://handbook.vireleo.example/typescript-standards', 'All', null, 'user-admin');
  insertRes.run('res-2', 'Friday Demonstration Recording Checklist', 'Project Guidelines', 'How to structure a concise 4-minute working walkthrough showing role flows, edge cases, and live data.', 'https://handbook.vireleo.example/friday-demo-guide', 'All', null, 'user-admin');
  insertRes.run('res-3', 'WCAG AA Accessibility & Enterprise UI Guide', 'Tutorials', 'Color contrast checks, keyboard focus rings, tabular numerals, and responsive data grid patterns.', 'https://handbook.vireleo.example/ui-accessibility', 'Department', 'dept-design', 'user-admin');
  insertRes.run('res-4', 'Relational Database Indexing & Transactions', 'Documentation', 'Designing normalized schemas, preventing race conditions with transactions, and avoiding N+1 queries.', 'https://handbook.vireleo.example/sql-transactions', 'All', null, 'user-admin');

  const insertNotif = db.prepare(`
    INSERT INTO notifications (id, user_id, title, message, category, link_tab, is_read, dedupe_key)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);
  insertNotif.run('not-adm-1', 'user-admin', 'New Intern Registration Pending', 'Zainab Farooq (IBA Karachi) registered for Product Design and awaits approval.', 'approval', 'interns', 0, 'reg-zainab');
  insertNotif.run('not-adm-2', 'user-admin', 'Three-Day Trial Ready for Evaluation', 'Bilal Ahmed has completed Trial Day 3 and requires Admin evaluation.', 'trial', 'trials', 0, 'trial-bilal');
  insertNotif.run('not-adm-3', 'user-admin', 'Week 5 Ready for Final Approval', 'Rohan Mehta satisfied all 8 mandatory Week 5 deliverables and awaits week counting.', 'week', 'weeks', 0, 'week-rohan-5');
  insertNotif.run('not-ayesha-1', 'user-ayesha', 'Week 5 Counted & Approved', 'Your Week 5 submission was approved by Tariq Mansoor (6 / 8 weeks counted).', 'week', 'weeks', 0, 'ayesha-w5-ok');
  insertNotif.run('not-maria-1', 'user-maria', 'Revision Requested on Monday Report', 'Tariq Mansoor requested a revision on your Week 7 Monday report with actionable feedback.', 'report', 'reports', 0, 'maria-w7-rev');

  const insertAudit = db.prepare(`
    INSERT INTO audit_logs (id, actor_id, actor_name, action, entity_type, entity_id, previous_values, updated_values, reason, request_id)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  insertAudit.run('aud-1', 'user-admin', 'Tariq Mansoor', 'WEEK_APPROVED', 'intern_week_records', 'iwr-ayesha-w5', '{"status":"Pending Review","counted_weeks":5}', '{"status":"Approved / Counted","counted_weeks":6}', 'All 8 mandatory Week 5 deliverables verified and accepted.', 'req-seed-001');
  insertAudit.run('aud-2', 'user-admin', 'Tariq Mansoor', 'LEAVE_APPROVED', 'leave_requests', 'leave-1', '{"status":"Pending"}', '{"status":"Approved"}', 'Approved academic exam leave with Wednesday report exemption.', 'req-seed-002');
  insertAudit.run('aud-3', 'user-admin', 'Tariq Mansoor', 'CERTIFICATE_ISSUED', 'certificates', 'cert-hina-1', '{}', '{"certificate_id":"VRL-CERT-2026-HQ8419","status":"Valid"}', 'Completed all 8 required weeks with 4.81 final performance score.', 'req-seed-003');
}
