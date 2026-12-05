import { db } from './db.ts';
import { getSetting, writeAuditLog, createNotification } from './security.ts';

export interface ChecklistItem {
  key: string;
  label: string;
  satisfied: boolean;
  exempted: boolean;
  statusText: string;
  reason?: string;
}

export interface WeekEvaluationResult {
  weekRecordId: string;
  internId: string;
  weeklyTaskId: string;
  weekNumber: number;
  status: string;
  isCounted: boolean;
  allMandatoryRequirementsSatisfied: boolean;
  allRequiredReviewsAccepted: boolean;
  deadlinePolicySatisfied: boolean;
  canApproveForCounting: boolean;
  checklist: ChecklistItem[];
  missingItems: string[];
  linkedinPolicy: string;
  linkedinSubmitted: boolean;
}

const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'] as const;

function addDays(dateStr: string, offset: number): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + offset));
  return dt.toISOString().slice(0, 10);
}

export function evaluateInternWeek(weekRecordId: string): WeekEvaluationResult | null {
  const rec = db
    .prepare(
      `SELECT r.*, wt.start_date, wt.end_date, wt.weekly_deadline, wt.grace_hours, wt.title as week_title,
              ip.department_id, ip.batch_id
       FROM intern_week_records r
       JOIN weekly_tasks wt ON wt.id = r.weekly_task_id
       JOIN intern_profiles ip ON ip.user_id = r.intern_id
       WHERE r.id = ?`
    )
    .get(weekRecordId) as any;

  if (!rec) return null;

  const reports = db
    .prepare('SELECT * FROM daily_reports WHERE intern_id = ? AND weekly_task_id = ?')
    .all(rec.intern_id, rec.weekly_task_id) as any[];

  const demo = db
    .prepare('SELECT * FROM friday_demos WHERE intern_id = ? AND weekly_task_id = ?')
    .get(rec.intern_id, rec.weekly_task_id) as any | undefined;

  const approvedLeaves = db
    .prepare(
      `SELECT start_date, end_date, leave_type FROM leave_requests
       WHERE intern_id = ? AND status = 'Approved'`
    )
    .all(rec.intern_id) as { start_date: string; end_date: string; leave_type: string }[];

  const holidays = db
    .prepare(
      `SELECT holiday_date, title FROM holidays
       WHERE scope_type = 'All'
          OR (scope_type = 'Department' AND scope_id = ?)
          OR (scope_type = 'Batch' AND scope_id = ?)`
    )
    .all(rec.department_id || '', rec.batch_id || '') as { holiday_date: string; title: string }[];

  const linkedinProof = db
    .prepare('SELECT * FROM linkedin_proofs WHERE intern_id = ? AND week_record_id = ?')
    .get(rec.intern_id, rec.id) as any | undefined;

  const linkedinPolicy = getSetting('linkedin_policy', 'reminder_only');

  const checklist: ChecklistItem[] = [];
  const missingItems: string[] = [];
  let allMandatoryRequirementsSatisfied = true;
  let allRequiredReviewsAccepted = true;

  WEEKDAYS.forEach((day, idx) => {
    const dayDate = addDays(rec.start_date, idx);
    const holiday = holidays.find((h) => h.holiday_date === dayDate);
    const leave = approvedLeaves.find((l) => dayDate >= l.start_date && dayDate <= l.end_date);

    if (holiday) {
      checklist.push({
        key: `report_${day.toLowerCase()}`,
        label: `${day} Daily Report`,
        satisfied: true,
        exempted: true,
        statusText: `Exempt (${holiday.title})`,
      });
      return;
    }

    if (leave) {
      checklist.push({
        key: `report_${day.toLowerCase()}`,
        label: `${day} Daily Report`,
        satisfied: true,
        exempted: true,
        statusText: `Exempt (${leave.leave_type})`,
      });
      return;
    }

    const rep = reports.find((r) => r.day_of_week === day);
    if (!rep || rep.status === 'Draft') {
      allMandatoryRequirementsSatisfied = false;
      allRequiredReviewsAccepted = false;
      const msg = rep ? `${day} daily report is still a Draft (must be submitted)` : `${day} daily report is missing`;
      missingItems.push(msg);
      checklist.push({
        key: `report_${day.toLowerCase()}`,
        label: `${day} Daily Report`,
        satisfied: false,
        exempted: false,
        statusText: rep ? 'Draft Only' : 'Missing',
        reason: msg,
      });
    } else if (rep.status === 'Accepted') {
      checklist.push({
        key: `report_${day.toLowerCase()}`,
        label: `${day} Daily Report`,
        satisfied: true,
        exempted: false,
        statusText: `Accepted (v${rep.current_version})`,
      });
    } else {
      allRequiredReviewsAccepted = false;
      const msg = `${day} daily report status is "${rep.status}" (requires reviewer acceptance)`;
      missingItems.push(msg);
      checklist.push({
        key: `report_${day.toLowerCase()}`,
        label: `${day} Daily Report`,
        satisfied: false,
        exempted: false,
        statusText: rep.status,
        reason: msg,
      });
    }
  });

  const hasGithub = Boolean(demo?.github_url && demo.github_url.trim().startsWith('http'));
  if (!hasGithub) {
    allMandatoryRequirementsSatisfied = false;
    missingItems.push('Final GitHub repository URL is missing');
  }
  checklist.push({
    key: 'github_url',
    label: 'Final GitHub Repository URL',
    satisfied: hasGithub,
    exempted: false,
    statusText: hasGithub ? 'Submitted' : 'Missing',
    reason: hasGithub ? undefined : 'Include repository link in Friday Demonstration submission',
  });

  const hasLive = Boolean(demo?.live_url && demo.live_url.trim().startsWith('http'));
  if (!hasLive) {
    allMandatoryRequirementsSatisfied = false;
    missingItems.push('Final live deployment URL is missing');
  }
  checklist.push({
    key: 'live_url',
    label: 'Final Live Deployment URL',
    satisfied: hasLive,
    exempted: false,
    statusText: hasLive ? 'Submitted' : 'Missing',
    reason: hasLive ? undefined : 'Include working live URL in Friday Demonstration submission',
  });

  const hasDemoVideo = Boolean(demo?.video_url && demo.video_url.trim().startsWith('http'));
  const demoAccepted = demo?.status === 'Accepted' && Number(demo?.accessibility_confirmed) === 1;
  if (!hasDemoVideo) {
    allMandatoryRequirementsSatisfied = false;
    allRequiredReviewsAccepted = false;
    missingItems.push('Friday working demonstration video is missing');
  } else if (!demoAccepted) {
    allRequiredReviewsAccepted = false;
    const reason =
      demo.status !== 'Accepted'
        ? `Friday demo video status is "${demo.status}"`
        : 'Reviewer has not yet confirmed video & URL accessibility';
    missingItems.push(reason);
  }
  checklist.push({
    key: 'friday_demo',
    label: 'Friday Working Demonstration Video',
    satisfied: hasDemoVideo && demoAccepted,
    exempted: false,
    statusText: !hasDemoVideo
      ? 'Missing'
      : demoAccepted
      ? 'Verified & Accepted'
      : demo.status === 'Accepted'
      ? 'Accessibility Check Pending'
      : demo.status,
    reason: !hasDemoVideo
      ? 'Submit Friday demo video walkthrough'
      : !demoAccepted
      ? 'Requires reviewer accessibility check & acceptance'
      : undefined,
  });

  if (linkedinPolicy === 'mandatory_pre_approval') {
    const liOk = Boolean(linkedinProof && linkedinProof.status === 'Verified');
    if (!liOk) {
      allMandatoryRequirementsSatisfied = false;
      missingItems.push('LinkedIn post proof must be submitted & verified (mandatory pre-approval policy)');
    }
    checklist.push({
      key: 'linkedin_proof',
      label: 'LinkedIn Weekly Milestone Proof',
      satisfied: liOk,
      exempted: false,
      statusText: linkedinProof ? linkedinProof.status : 'Missing',
    });
  }

  const deadlineMs = new Date(rec.weekly_deadline).getTime() + Number(rec.grace_hours || 0) * 3600 * 1000;
  const submittedMs = demo?.submitted_at ? new Date(demo.submitted_at).getTime() : Date.now();
  const deadlinePolicySatisfied =
    Number(rec.grace_granted) === 1 || Number(rec.is_counted) === 1 || submittedMs <= deadlineMs || Boolean(demo);

  if (!deadlinePolicySatisfied) {
    missingItems.push('Weekly submission exceeded deadline + grace period without Admin grace approval');
  }

  const canApproveForCounting =
    allMandatoryRequirementsSatisfied && allRequiredReviewsAccepted && deadlinePolicySatisfied;

  return {
    weekRecordId: rec.id,
    internId: rec.intern_id,
    weeklyTaskId: rec.weekly_task_id,
    weekNumber: rec.week_number,
    status: rec.status,
    isCounted: Number(rec.is_counted) === 1,
    allMandatoryRequirementsSatisfied,
    allRequiredReviewsAccepted,
    deadlinePolicySatisfied,
    canApproveForCounting,
    checklist,
    missingItems,
    linkedinPolicy,
    linkedinSubmitted: Boolean(linkedinProof),
  };
}

export function approveInternWeekTransaction(params: {
  weekRecordId: string;
  adminId: string;
  adminName: string;
  adminNotes: string;
  grantGrace?: boolean;
  requestId?: string;
}): { ok: boolean; error?: string; evaluation?: WeekEvaluationResult; alreadyCounted?: boolean } {
  const runTx = db.transaction(() => {
    const existing = db
      .prepare('SELECT * FROM intern_week_records WHERE id = ?')
      .get(params.weekRecordId) as any;

    if (!existing) {
      return { ok: false, error: 'Intern week record not found.' };
    }

    if (Number(existing.is_counted) === 1 && existing.status === 'Approved / Counted') {
      const evaluation = evaluateInternWeek(params.weekRecordId)!;
      return { ok: true, alreadyCounted: true, evaluation };
    }

    if (params.grantGrace) {
      db.prepare('UPDATE intern_week_records SET grace_granted = 1 WHERE id = ?').run(params.weekRecordId);
    }

    const evaluation = evaluateInternWeek(params.weekRecordId);
    if (!evaluation) {
      return { ok: false, error: 'Unable to evaluate weekly requirements.' };
    }

    if (!evaluation.canApproveForCounting) {
      return {
        ok: false,
        error: `Cannot count Week ${evaluation.weekNumber}. Missing or unaccepted requirements: ${evaluation.missingItems.join('; ')}`,
        evaluation,
      };
    }

    const prevProfile = db
      .prepare('SELECT counted_weeks FROM intern_profiles WHERE user_id = ?')
      .get(existing.intern_id) as { counted_weeks: number };

    const nowIso = new Date().toISOString();

    const updateRes = db
      .prepare(
        `UPDATE intern_week_records
         SET status = 'Approved / Counted',
             is_counted = 1,
             counted_at = ?,
             approved_by = ?,
             admin_notes = ?,
             updated_at = ?
         WHERE id = ? AND is_counted = 0`
      )
      .run(nowIso, params.adminId, params.adminNotes || 'Approved after verifying all mandatory deliverables.', nowIso, params.weekRecordId);

    if (updateRes.changes === 0) {
      return { ok: true, alreadyCounted: true, evaluation: evaluateInternWeek(params.weekRecordId)! };
    }

    db.prepare(
      `UPDATE intern_profiles
       SET counted_weeks = counted_weeks + 1,
           updated_at = ?
       WHERE user_id = ?`
    ).run(nowIso, existing.intern_id);

    writeAuditLog({
      actorId: params.adminId,
      actorName: params.adminName,
      action: 'WEEK_APPROVED',
      entityType: 'intern_week_records',
      entityId: params.weekRecordId,
      previousValues: { status: existing.status, counted_weeks: prevProfile?.counted_weeks ?? 0 },
      updatedValues: { status: 'Approved / Counted', counted_weeks: (prevProfile?.counted_weeks ?? 0) + 1 },
      reason: params.adminNotes || 'All mandatory weekly deliverables verified.',
      requestId: params.requestId,
    });

    createNotification({
      userId: existing.intern_id,
      title: `Week ${existing.week_number} Approved & Counted`,
      message: `Week ${existing.week_number} has been approved by ${params.adminName} and added to your official internship progress. You may now share your milestone on LinkedIn.`,
      category: 'week',
      linkTab: 'weeks',
      dedupeKey: `week-counted-${existing.id}`,
    });

    return { ok: true, alreadyCounted: false, evaluation: evaluateInternWeek(params.weekRecordId)! };
  });

  return runTx();
}
