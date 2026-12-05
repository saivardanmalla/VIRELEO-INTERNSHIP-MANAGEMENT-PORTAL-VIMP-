import React, { useState, useEffect } from 'react';
import {
  CheckCircle2,
  AlertCircle,
  ExternalLink,
  History,
  Plus,
  Send,
  Video,
  Copy,
  Share2,
  ShieldCheck,
  Sparkles,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { apiFetch, formatDateTimeInTz } from '../lib/api';
import { User } from '../types';
import { Avatar, EmptyState, PageHeader, StatusText } from '../components/Brand';

export function ReportsWeeksPage({ user, mode }: { user: User; mode: 'reports' | 'weeks' }) {
  const isAdmin = user.role === 'ADMIN' || user.role === 'SUPERVISOR';
  const isStrictAdmin = user.role === 'ADMIN';
  const [reports, setReports] = useState<any[]>([]);
  const [weeklyTasks, setWeeklyTasks] = useState<any[]>([]);
  const [weekRecords, setWeekRecords] = useState<any[]>([]);
  const [demos, setDemos] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedWeekIds, setSelectedWeekIds] = useState<string[]>([]);
  const [bulkApproving, setBulkApproving] = useState(false);
  const [aiSummaryLoading, setAiSummaryLoading] = useState(false);
  const [aiSummaryModal, setAiSummaryModal] = useState<{
    internName: string;
    weekLabel: string;
    summary: string;
    highlights: string[];
    blockers: string[];
    recommendation: string;
  } | null>(null);

  // Report form (Intern)
  const [showReportModal, setShowReportModal] = useState(false);
  const [editingReportId, setEditingReportId] = useState<string | null>(null);
  const [reportForm, setReportForm] = useState({
    weekly_task_id: '',
    day_of_week: 'Tuesday',
    report_date: new Date().toISOString().slice(0, 10),
    assigned_task: '',
    work_completed: '',
    work_in_progress: '',
    skills_learned: '',
    blockers: '',
    next_day_plan: '',
    github_url: '',
    live_url: '',
    additional_notes: '',
  });

  // Report versions modal
  const [versionsModal, setVersionsModal] = useState<{ report: any; versions: any[] } | null>(null);

  // Review feedback state (Admin)
  const [reviewTarget, setReviewTarget] = useState<{ type: 'report' | 'demo'; item: any } | null>(null);
  const [reviewFeedback, setReviewFeedback] = useState('');
  const [accessibilityChecked, setAccessibilityChecked] = useState(false);

  // Weekly Task Builder (Admin)
  const [showTaskBuilder, setShowTaskBuilder] = useState(false);
  const [taskForm, setTaskForm] = useState({
    week_number: 8,
    title: '',
    project_description: '',
    instructions: '',
    expected_outcomes: '',
    start_date: '2026-12-07',
    end_date: '2026-12-11',
    weekly_deadline: '2026-12-11T18:00:00+05:00',
    grace_hours: 12,
    audience_type: 'All',
    rubric: 'Technical Quality (35%), Completeness (25%), Punctuality (20%), Demo Clarity (20%)',
    daily_tasks: [
      { day_of_week: 'Monday', title: 'Architecture & Planning', description: '', deliverable_hint: '' },
      { day_of_week: 'Tuesday', title: 'Core Backend Implementation', description: '', deliverable_hint: '' },
      { day_of_week: 'Wednesday', title: 'Frontend Workflow Integration', description: '', deliverable_hint: '' },
      { day_of_week: 'Thursday', title: 'Testing & Security Hardening', description: '', deliverable_hint: '' },
      { day_of_week: 'Friday', title: 'Production Deploy & Demo Video', description: '', deliverable_hint: '' },
    ],
  });

  // Friday Demo submission (Intern)
  const [demoModalWeekId, setDemoModalWeekId] = useState<string | null>(null);
  const [demoForm, setDemoForm] = useState({
    project_title: '',
    github_url: '',
    live_url: '',
    video_url: '',
    summary: '',
  });

  // LinkedIn Sharing Modal (Intern after approval)
  const [linkedinModalRec, setLinkedinModalRec] = useState<any>(null);
  const [linkedinCaption, setLinkedinCaption] = useState('');
  const [linkedinUrl, setLinkedinUrl] = useState('');

  const loadAll = async () => {
    setLoading(true);
    try {
      const [repRes, taskRes, weekRes, demoRes] = await Promise.all([
        apiFetch<any[]>('/daily-reports'),
        apiFetch<any[]>('/weekly-tasks'),
        apiFetch<any[]>('/weeks'),
        apiFetch<any[]>('/friday-demos'),
      ]);
      setReports(repRes || []);
      setWeeklyTasks(taskRes || []);
      setWeekRecords(weekRes || []);
      setDemos(demoRes || []);
      if (taskRes?.length && !reportForm.weekly_task_id) {
        setReportForm((f) => ({ ...f, weekly_task_id: taskRes[0].id }));
      }
    } catch (err: any) {
      toast.error(err.message || 'Failed to load workspace records.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAll();
  }, [user.id, mode]);

  const openVersions = async (report: any) => {
    try {
      const versions = await apiFetch<any[]>(`/daily-reports/${report.id}/versions`);
      setVersionsModal({ report, versions });
    } catch (err: any) {
      toast.error(err.message);
    }
  };

  const openEditReport = (r: any) => {
    setEditingReportId(r.id);
    setReportForm({
      weekly_task_id: r.weekly_task_id || weeklyTasks[0]?.id || '',
      day_of_week: r.day_of_week || 'Monday',
      report_date: r.report_date,
      assigned_task: r.assigned_task,
      work_completed: r.work_completed,
      work_in_progress: r.work_in_progress || '',
      skills_learned: r.skills_learned || '',
      blockers: r.blockers || '',
      next_day_plan: r.next_day_plan || '',
      github_url: r.github_url || '',
      live_url: r.live_url || '',
      additional_notes: r.additional_notes || '',
    });
    setShowReportModal(true);
  };

  const saveDailyReport = async (submit: boolean) => {
    try {
      await apiFetch('/daily-reports', {
        method: 'POST',
        body: JSON.stringify({
          ...(editingReportId ? { id: editingReportId } : {}),
          ...reportForm,
          submit,
        }),
      });
      toast.success(submit ? 'Daily report submitted and versioned.' : 'Draft saved (drafts do not satisfy weekly requirements).');
      setShowReportModal(false);
      setEditingReportId(null);
      loadAll();
    } catch (err: any) {
      toast.error(err.message);
    }
  };

  const handleReviewDecision = async (decision: 'Accepted' | 'Needs Revision' | 'Rejected') => {
    if (!reviewTarget) return;
    try {
      if (reviewTarget.type === 'report') {
        await apiFetch(`/daily-reports/${reviewTarget.item.id}/review`, {
          method: 'PATCH',
          body: JSON.stringify({ decision, feedback: reviewFeedback }),
        });
      } else {
        await apiFetch(`/friday-demos/${reviewTarget.item.id}/review`, {
          method: 'PATCH',
          body: JSON.stringify({
            decision,
            accessibility_confirmed: accessibilityChecked,
            feedback: reviewFeedback,
          }),
        });
      }
      toast.success(`Submission marked "${decision}" and intern notified.`);
      setReviewTarget(null);
      setReviewFeedback('');
      setAccessibilityChecked(false);
      loadAll();
    } catch (err: any) {
      toast.error(err.message);
    }
  };

  const handleCreateWeeklyTask = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/weekly-tasks', { method: 'POST', body: JSON.stringify(taskForm) });
      toast.success(`Week ${taskForm.week_number} task pack published and assigned.`);
      setShowTaskBuilder(false);
      loadAll();
    } catch (err: any) {
      toast.error(err.message);
    }
  };

  const handleApproveWeek = async (weekRecordId: string) => {
    try {
      const res = await apiFetch<any>(`/weeks/${weekRecordId}/approve`, {
        method: 'POST',
        body: JSON.stringify({ admin_notes: 'All 8 mandatory deliverables verified and approved.' }),
      });
      if (res.alreadyCounted) {
        toast.info('Idempotent check: this week was already counted previously.');
      } else {
        toast.success('Week approved and counted! Intern progress updated atomically.');
      }
      loadAll();
    } catch (err: any) {
      toast.error(err.message);
    }
  };

  const handleSubmitDemo = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!demoModalWeekId) return;
    try {
      await apiFetch('/friday-demos', {
        method: 'POST',
        body: JSON.stringify({ weekly_task_id: demoModalWeekId, ...demoForm }),
      });
      toast.success('Friday working demonstration submitted for Admin review.');
      setDemoModalWeekId(null);
      setDemoForm({ project_title: '', github_url: '', live_url: '', video_url: '', summary: '' });
      loadAll();
    } catch (err: any) {
      toast.error(err.message);
    }
  };

  const handleSubmitLinkedin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!linkedinModalRec) return;
    try {
      await apiFetch(`/weeks/${linkedinModalRec.id}/linkedin`, {
        method: 'POST',
        body: JSON.stringify({ post_url: linkedinUrl, caption_used: linkedinCaption }),
      });
      toast.success('LinkedIn milestone proof submitted.');
      setLinkedinModalRec(null);
      setLinkedinUrl('');
      loadAll();
    } catch (err: any) {
      toast.error(err.message);
    }
  };

  // ============================================================================
  // DAILY REPORTS VIEW
  // ============================================================================
  if (mode === 'reports') {
    return (
      <div className="space-y-6">
        <PageHeader
          title="Daily Progress Reports"
          subtitle={
            isAdmin
              ? 'Review daily intern submissions, inspect version history, and provide actionable feedback on revisions.'
              : 'Log daily progress, save drafts, or revise reports with full immutable version history.'
          }
          actions={
            !isAdmin && (
              <button
                onClick={() => {
                  setEditingReportId(null);
                  setShowReportModal(true);
                }}
                className="px-4 py-2 text-xs font-medium text-white bg-[#2563EB] hover:bg-[#1D4ED8] rounded-lg inline-flex items-center gap-1.5"
              >
                <Plus className="w-4 h-4" /> New Daily Report
              </button>
            )
          }
        />

        {loading ? (
          <div className="bg-white border border-slate-200 rounded-xl p-8 animate-pulse space-y-3">
            {[1, 2, 3].map((i) => <div key={i} className="h-16 bg-slate-100 rounded" />)}
          </div>
        ) : reports.length === 0 ? (
          <EmptyState
            title="No daily reports yet"
            description="Submitted daily progress reports appear here with version tracking and reviewer feedback."
          />
        ) : (
          <div className="space-y-3.5">
            {reports.map((r) => (
              <div key={r.id} className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                  <div className="flex items-start gap-3">
                    {isAdmin && <Avatar name={r.intern_name} src={r.avatar_url} size="sm" />}
                    <div>
                      <div className="flex flex-wrap items-center gap-2 text-sm">
                        <span className="font-display font-semibold text-slate-900">{r.assigned_task}</span>
                        <StatusText status={r.status} />
                      </div>
                      <div className="text-xs text-slate-500 mt-0.5">
                        {isAdmin && <><span className="font-medium text-slate-700">{r.intern_name}</span> · </>}
                        Week {r.week_number || '—'} · {r.day_of_week} (<span className="font-mono">{r.report_date}</span>) ·{' '}
                        <span className="font-mono">v{r.current_version}</span>
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      onClick={() => openVersions(r)}
                      className="px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-100 rounded-md inline-flex items-center gap-1"
                    >
                      <History className="w-3.5 h-3.5" /> Versions
                    </button>
                    {!isAdmin && r.status !== 'Accepted' && (
                      <button
                        onClick={() => openEditReport(r)}
                        className="px-3 py-1.5 text-xs font-medium text-white bg-[#2563EB] hover:bg-[#1D4ED8] rounded-md"
                      >
                        {r.status === 'Draft' ? 'Continue Draft' : 'Revise & Resubmit'}
                      </button>
                    )}
                    {isAdmin && (
                      <button
                        disabled={aiSummaryLoading}
                        onClick={async () => {
                          setAiSummaryLoading(true);
                          try {
                            const res = await apiFetch<any>('/ai/summarize-reports', {
                              method: 'POST',
                              body: JSON.stringify({ intern_id: r.intern_id, week_number: r.week_number || undefined }),
                            });
                            setAiSummaryModal({
                              internName: r.intern_name,
                              weekLabel: r.week_number ? `Week ${r.week_number}` : 'Recent Reports',
                              ...res,
                            });
                          } catch (err: any) {
                            toast.error(err.message || 'Failed to generate AI summary.');
                          } finally {
                            setAiSummaryLoading(false);
                          }
                        }}
                        className="px-2.5 py-1.5 text-xs font-medium text-indigo-700 bg-indigo-50 hover:bg-indigo-100 rounded-md inline-flex items-center gap-1 disabled:opacity-50"
                      >
                        <Sparkles className="w-3.5 h-3.5" /> AI Summary
                      </button>
                    )}
                    {isAdmin && r.status !== 'Accepted' && (
                      <button
                        onClick={() => {
                          setReviewTarget({ type: 'report', item: r });
                          setReviewFeedback(r.reviewer_feedback || '');
                        }}
                        className="px-3 py-1.5 text-xs font-medium text-white bg-[#0F172A] hover:bg-slate-800 rounded-md"
                      >
                        Review Report
                      </button>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2 border-t border-slate-100 text-xs">
                  <div>
                    <div className="text-slate-400 font-medium mb-1">Work Completed</div>
                    <p className="text-slate-700 leading-relaxed">{r.work_completed}</p>
                  </div>
                  <div className="space-y-1.5">
                    {r.skills_learned && (
                      <div>
                        <span className="text-slate-400">Skills Learned: </span>
                        <span className="text-slate-700">{r.skills_learned}</span>
                      </div>
                    )}
                    {r.blockers && (
                      <div>
                        <span className="text-slate-400">Blockers: </span>
                        <span className="text-slate-700">{r.blockers}</span>
                      </div>
                    )}
                    <div className="flex flex-wrap gap-3 pt-1">
                      {r.github_url && (
                        <a href={r.github_url} target="_blank" rel="noreferrer" className="text-[#2563EB] hover:underline inline-flex items-center gap-1">
                          GitHub Repo <ExternalLink className="w-3 h-3" />
                        </a>
                      )}
                      {r.live_url && (
                        <a href={r.live_url} target="_blank" rel="noreferrer" className="text-[#2563EB] hover:underline inline-flex items-center gap-1">
                          Live Deployment <ExternalLink className="w-3 h-3" />
                        </a>
                      )}
                    </div>
                  </div>
                </div>

                {r.reviewer_feedback && (
                  <div className="p-3 rounded-lg bg-slate-50 border border-slate-200/80 text-xs text-slate-700">
                    <span className="font-semibold text-slate-900">Reviewer Feedback: </span>
                    {r.reviewer_feedback}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}

        {/* Daily Report Modal */}
        {showReportModal && (
          <div className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4 overflow-y-auto">
            <div className="bg-white border border-slate-200 rounded-xl max-w-2xl w-full p-6 space-y-4 my-8 shadow-xl">
              <div className="flex items-center justify-between">
                <h3 className="font-display text-lg font-bold text-slate-900">
                  {editingReportId ? 'Revise & Resubmit Report (Creates New Version)' : 'Daily Progress Report'}
                </h3>
                <button onClick={() => setShowReportModal(false)} className="p-1 text-slate-400 hover:text-slate-700">
                  <X className="w-5 h-5" />
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Weekly Task</label>
                  <select value={reportForm.weekly_task_id} onChange={(e) => setReportForm({ ...reportForm, weekly_task_id: e.target.value })} className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg">
                    {weeklyTasks.map((wt) => (
                      <option key={wt.id} value={wt.id}>Week {wt.week_number}: {wt.title.slice(0, 26)}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Weekday</label>
                  <select value={reportForm.day_of_week} onChange={(e) => setReportForm({ ...reportForm, day_of_week: e.target.value })} className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg">
                    {['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'].map((d) => <option key={d} value={d}>{d}</option>)}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Report Date</label>
                  <input type="date" value={reportForm.report_date} onChange={(e) => setReportForm({ ...reportForm, report_date: e.target.value })} className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg" />
                </div>
                <div className="sm:col-span-3">
                  <label className="block text-xs font-medium text-slate-700 mb-1">Assigned Task Title *</label>
                  <input value={reportForm.assigned_task} onChange={(e) => setReportForm({ ...reportForm, assigned_task: e.target.value })} placeholder="e.g., Interactive Charts & Tabular Views" className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg" />
                </div>
                <div className="sm:col-span-3">
                  <label className="block text-xs font-medium text-slate-700 mb-1">Work Completed * (min 15 chars to submit)</label>
                  <textarea rows={3} value={reportForm.work_completed} onChange={(e) => setReportForm({ ...reportForm, work_completed: e.target.value })} placeholder="Describe concrete engineering or design outcomes delivered today..." className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg" />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Skills Learned</label>
                  <input value={reportForm.skills_learned} onChange={(e) => setReportForm({ ...reportForm, skills_learned: e.target.value })} className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg" />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Blockers</label>
                  <input value={reportForm.blockers} onChange={(e) => setReportForm({ ...reportForm, blockers: e.target.value })} placeholder="None" className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg" />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Next Day Plan</label>
                  <input value={reportForm.next_day_plan} onChange={(e) => setReportForm({ ...reportForm, next_day_plan: e.target.value })} className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg" />
                </div>
                <div className="sm:col-span-3 grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">GitHub URL</label>
                    <input type="url" value={reportForm.github_url} onChange={(e) => setReportForm({ ...reportForm, github_url: e.target.value })} placeholder="https://github.com/..." className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg" />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Live Deployment URL</label>
                    <input type="url" value={reportForm.live_url} onChange={(e) => setReportForm({ ...reportForm, live_url: e.target.value })} placeholder="https://..." className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg" />
                  </div>
                </div>
              </div>
              <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100">
                <button type="button" onClick={() => saveDailyReport(false)} className="px-4 py-2 text-xs font-medium border border-slate-200 rounded-lg hover:bg-slate-50">
                  Save as Draft
                </button>
                <button type="button" onClick={() => saveDailyReport(true)} className="px-4 py-2 text-xs font-medium text-white bg-[#2563EB] hover:bg-[#1D4ED8] rounded-lg inline-flex items-center gap-1.5">
                  <Send className="w-3.5 h-3.5" /> Submit Report
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Version History Modal */}
        {versionsModal && (
          <div className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4">
            <div className="bg-white border border-slate-200 rounded-xl max-w-lg w-full p-6 space-y-4 max-h-[80vh] overflow-y-auto shadow-xl">
              <div className="flex items-center justify-between">
                <h3 className="font-display text-base font-bold text-slate-900">
                  Immutable Version History — {versionsModal.report.day_of_week}
                </h3>
                <button onClick={() => setVersionsModal(null)} className="p-1 text-slate-400 hover:text-slate-700">
                  <X className="w-5 h-5" />
                </button>
              </div>
              <div className="space-y-3">
                {versionsModal.versions.map((v) => {
                  let snap: any = {};
                  try { snap = JSON.parse(v.snapshot_json); } catch { }
                  return (
                    <div key={v.id} className="p-3.5 rounded-lg bg-slate-50 border border-slate-200 text-xs space-y-1">
                      <div className="flex justify-between font-mono text-slate-500">
                        <span className="font-semibold text-slate-900">Version {v.version_number}</span>
                        <span>{formatDateTimeInTz(v.submitted_at)}</span>
                      </div>
                      <p className="text-slate-700 leading-relaxed">{snap.work_completed || snap.assigned_task}</p>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {/* Admin Review Modal */}
        {reviewTarget && (
          <div className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4">
            <div className="bg-white border border-slate-200 rounded-xl max-w-md w-full p-6 space-y-4 shadow-xl">
              <h3 className="font-display text-lg font-bold text-slate-900">Review Daily Report</h3>
              <p className="text-xs text-slate-500">
                {reviewTarget.item.intern_name} · {reviewTarget.item.day_of_week} ({reviewTarget.item.report_date})
              </p>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Actionable Reviewer Feedback</label>
                <textarea rows={3} value={reviewFeedback} onChange={(e) => setReviewFeedback(e.target.value)} placeholder="Mandatory when requesting revision or rejecting..." className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg" />
              </div>
              <div className="flex flex-wrap justify-end gap-2">
                <button onClick={() => setReviewTarget(null)} className="px-3 py-2 text-xs font-medium border border-slate-200 rounded-lg">Cancel</button>
                <button onClick={() => handleReviewDecision('Rejected')} className="px-3 py-2 text-xs font-medium text-red-700 border border-red-200 hover:bg-red-50 rounded-lg">Reject</button>
                <button onClick={() => handleReviewDecision('Needs Revision')} className="px-3 py-2 text-xs font-medium text-amber-800 border border-amber-200 hover:bg-amber-50 rounded-lg">Request Revision</button>
                <button onClick={() => handleReviewDecision('Accepted')} className="px-3.5 py-2 text-xs font-medium text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg">Accept Report</button>
              </div>
            </div>
          </div>
        )}

        {/* AI Weekly Summary Modal */}
        {aiSummaryModal && (
          <div className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4">
            <div className="bg-white border border-slate-200 rounded-xl max-w-lg w-full p-6 space-y-4 shadow-xl">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="inline-flex items-center gap-1.5 text-xs font-medium text-indigo-700 bg-indigo-50 px-2.5 py-1 rounded-full mb-1">
                    <Sparkles className="w-3.5 h-3.5" /> Gemini AI Summary
                  </div>
                  <h3 className="font-display text-lg font-bold text-slate-900">
                    {aiSummaryModal.internName} — {aiSummaryModal.weekLabel}
                  </h3>
                </div>
                <button onClick={() => setAiSummaryModal(null)} className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg">
                  <X className="w-4 h-4" />
                </button>
              </div>
              <p className="text-sm text-slate-700 leading-relaxed">{aiSummaryModal.summary}</p>
              {aiSummaryModal.highlights.length > 0 && (
                <div>
                  <div className="text-xs font-semibold text-slate-900 mb-1">Key Highlights</div>
                  <ul className="list-disc list-inside space-y-1 text-xs text-slate-700">
                    {aiSummaryModal.highlights.map((h, i) => <li key={i}>{h}</li>)}
                  </ul>
                </div>
              )}
              {aiSummaryModal.blockers.length > 0 && (
                <div>
                  <div className="text-xs font-semibold text-amber-800 mb-1">Blockers</div>
                  <ul className="list-disc list-inside space-y-1 text-xs text-amber-700">
                    {aiSummaryModal.blockers.map((b, i) => <li key={i}>{b}</li>)}
                  </ul>
                </div>
              )}
              {aiSummaryModal.recommendation && (
                <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-700">
                  <span className="font-semibold text-slate-900">Mentor Recommendation: </span>
                  {aiSummaryModal.recommendation}
                </div>
              )}
              <div className="flex justify-end">
                <button onClick={() => setAiSummaryModal(null)} className="px-4 py-2 text-xs font-medium text-white bg-[#0F172A] rounded-lg">
                  Close
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  // ============================================================================
  // WEEKLY TASKS, FRIDAY DEMONSTRATIONS & WEEK-COUNTING ENGINE VIEW
  // ============================================================================
  return (
    <div className="space-y-6">
      <PageHeader
        title="Weekly Tasks, Friday Demos & Week-Counting Engine"
        subtitle="A week counts only when all 5 Mon–Fri reports (or approved exemptions), GitHub URL, live URL, verified Friday demo video, and Admin approval are satisfied."
        actions={
          isStrictAdmin && (
            <button
              onClick={() => setShowTaskBuilder(true)}
              className="px-4 py-2 text-xs font-medium text-white bg-[#2563EB] hover:bg-[#1D4ED8] rounded-lg inline-flex items-center gap-1.5"
            >
              <Plus className="w-4 h-4" /> Build Weekly Task Pack
            </button>
          )
        }
      />

      {/* Week-Counting Records */}
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-display text-base font-semibold text-slate-900">
            {isAdmin ? 'Intern Weekly Progress & Approval Queue' : 'My Weekly Progress & Mandatory Checklist'}
          </h2>
          {isAdmin && selectedWeekIds.length > 0 && (
            <button
              disabled={bulkApproving}
              onClick={async () => {
                setBulkApproving(true);
                try {
                  const res = await apiFetch<{ approved: string[]; skipped: Array<{ id: string; reason: string }> }>(
                    '/weeks/bulk-approve',
                    {
                      method: 'POST',
                      body: JSON.stringify({ record_ids: selectedWeekIds }),
                    }
                  );
                  toast.success(`Batch approved ${res.approved.length} week(s)${res.skipped.length ? `, skipped ${res.skipped.length}` : ''}.`);
                  setSelectedWeekIds([]);
                  loadAll();
                } catch (err: any) {
                  toast.error(err.message || 'Batch approval failed.');
                } finally {
                  setBulkApproving(false);
                }
              }}
              className="px-4 py-2 text-xs font-medium text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg inline-flex items-center gap-1.5 disabled:opacity-50"
            >
              <ShieldCheck className="w-4 h-4" />
              {bulkApproving ? 'Approving...' : `Batch Approve Selected (${selectedWeekIds.length})`}
            </button>
          )}
        </div>
        {weekRecords.length === 0 ? (
          <EmptyState title="No weekly records assigned" description="Once a weekly task pack is published, each intern's 8-point mandatory checklist appears here." />
        ) : (
          <div className="grid grid-cols-1 gap-4">
            {weekRecords.map((rec) => {
              const ev = rec.evaluation;
              return (
                <div key={rec.id} className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
                  <div className="flex flex-col md:flex-row md:items-start justify-between gap-4">
                    <div className="flex items-start gap-3">
                      {isAdmin && !ev?.isCounted && ev?.canApproveForCounting && (
                        <input
                          type="checkbox"
                          checked={selectedWeekIds.includes(rec.id)}
                          onChange={(e) =>
                            setSelectedWeekIds((prev) =>
                              e.target.checked ? [...prev, rec.id] : prev.filter((id) => id !== rec.id)
                            )
                          }
                          className="mt-1.5 h-4 w-4 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
                        />
                      )}
                      {isAdmin && <Avatar name={rec.intern_name} src={rec.avatar_url} size="sm" />}
                      <div>
                        <div className="flex flex-wrap items-center gap-2.5">
                          <span className="font-display font-bold text-base text-slate-900">
                            Week {rec.week_number}: {rec.week_title}
                          </span>
                          <StatusText status={rec.status} />
                        </div>
                        <div className="text-xs text-slate-500 mt-0.5">
                          {isAdmin && <><span className="font-medium text-slate-700">{rec.intern_name}</span> · {rec.department_name} · </>}
                          <span className="font-mono">{rec.start_date} → {rec.end_date}</span>
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      {!isAdmin && !ev?.isCounted && (
                        <button
                          onClick={() => {
                            setDemoModalWeekId(rec.weekly_task_id);
                            setDemoForm((f) => ({ ...f, project_title: rec.week_title }));
                          }}
                          className="px-3.5 py-2 text-xs font-medium text-white bg-[#2563EB] hover:bg-[#1D4ED8] rounded-lg inline-flex items-center gap-1.5"
                        >
                          <Video className="w-3.5 h-3.5" /> Submit Friday Demo
                        </button>
                      )}
                      {!isAdmin && ev?.isCounted && (
                        <button
                          onClick={() => {
                            setLinkedinModalRec(rec);
                            setLinkedinCaption(
                              `Completed Week ${rec.week_number} of my internship at @VIRELEO — built "${rec.week_title}" with daily versioned logs and a Friday working demo. Grateful for the structured code reviews and mentorship.`
                            );
                          }}
                          className="px-3.5 py-2 text-xs font-medium text-[#2563EB] border border-blue-200 hover:bg-blue-50 rounded-lg inline-flex items-center gap-1.5"
                        >
                          <Share2 className="w-3.5 h-3.5" />
                          {rec.linkedin_post_url ? 'Update LinkedIn Proof' : 'Share Milestone on LinkedIn'}
                        </button>
                      )}
                      {isAdmin && !ev?.isCounted && (
                        <button
                          onClick={() => handleApproveWeek(rec.id)}
                          disabled={!ev?.canApproveForCounting}
                          title={!ev?.canApproveForCounting ? 'All mandatory items must be satisfied & accepted first' : 'Approve & atomically count week'}
                          className="px-4 py-2 text-xs font-medium text-white bg-emerald-600 hover:bg-emerald-700 disabled:bg-slate-200 disabled:text-slate-500 rounded-lg inline-flex items-center gap-1.5 transition-colors"
                        >
                          <ShieldCheck className="w-4 h-4" />
                          Approve & Count Week
                        </button>
                      )}
                    </div>
                  </div>

                  {/* 8-Point Mandatory Checklist Grid */}
                  {ev && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 pt-2 border-t border-slate-100">
                      {ev.checklist.map((item: any) => (
                        <div
                          key={item.key}
                          className={`p-3 rounded-lg border text-xs ${item.satisfied
                              ? 'bg-emerald-50/40 border-emerald-200/70'
                              : 'bg-amber-50/40 border-amber-200/70'
                            }`}
                        >
                          <div className="flex items-center gap-1.5 font-medium text-slate-900">
                            {item.satisfied ? (
                              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                            ) : (
                              <AlertCircle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                            )}
                            <span className="truncate">{item.label}</span>
                          </div>
                          <div className={`mt-1 text-[11px] ${item.satisfied ? 'text-emerald-700' : 'text-amber-800'}`}>
                            {item.statusText}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  {ev && ev.missingItems.length > 0 && !ev.isCounted && (
                    <div className="text-xs text-amber-800 bg-amber-50/60 border border-amber-200/70 rounded-lg p-3">
                      <strong className="font-semibold">Blocking week counting:</strong> {ev.missingItems.join(' · ')}
                    </div>
                  )}
                  {rec.linkedin_post_url && (
                    <div className="text-xs text-slate-600 flex items-center gap-2">
                      <span>LinkedIn Proof ({rec.linkedin_status}):</span>
                      <a href={rec.linkedin_post_url} target="_blank" rel="noreferrer" className="text-[#2563EB] hover:underline inline-flex items-center gap-1">
                        View Post <ExternalLink className="w-3 h-3" />
                      </a>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Friday Demonstrations Section */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between">
          <div>
            <h2 className="font-display text-base font-semibold text-slate-900">Friday Working Demonstrations</h2>
            <p className="text-xs text-slate-500 mt-0.5">GitHub repository, live deployment, and working video walkthroughs</p>
          </div>
        </div>
        <div className="divide-y divide-slate-100">
          {demos.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-500">No Friday demonstration submissions yet.</div>
          ) : (
            demos.map((d) => (
              <div key={d.id} className="p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2 text-sm">
                    <span className="font-semibold text-slate-900">{d.project_title}</span>
                    <span className="text-xs text-slate-500">· Week {d.week_number}</span>
                    {isAdmin && <span className="text-xs text-slate-600">· {d.intern_name}</span>}
                    <StatusText status={d.status} />
                  </div>
                  <p className="text-xs text-slate-600 max-w-2xl">{d.summary}</p>
                  <div className="flex flex-wrap gap-4 text-xs pt-0.5">
                    <a href={d.github_url} target="_blank" rel="noreferrer" className="text-[#2563EB] hover:underline inline-flex items-center gap-1">
                      GitHub Repo <ExternalLink className="w-3 h-3" />
                    </a>
                    <a href={d.live_url} target="_blank" rel="noreferrer" className="text-[#2563EB] hover:underline inline-flex items-center gap-1">
                      Live App <ExternalLink className="w-3 h-3" />
                    </a>
                    <a href={d.video_url} target="_blank" rel="noreferrer" className="text-[#7C3AED] hover:underline inline-flex items-center gap-1">
                      Watch Demo Video <ExternalLink className="w-3 h-3" />
                    </a>
                    <span className="text-slate-500">
                      Accessibility: {d.accessibility_confirmed ? 'Confirmed by reviewer' : 'Pending check'}
                    </span>
                  </div>
                </div>
                {isAdmin && (
                  <button
                    onClick={() => {
                      setReviewTarget({ type: 'demo', item: d });
                      setReviewFeedback(d.reviewer_feedback || '');
                      setAccessibilityChecked(Boolean(d.accessibility_confirmed));
                    }}
                    className="px-3.5 py-2 text-xs font-medium text-white bg-[#0F172A] hover:bg-slate-800 rounded-lg shrink-0"
                  >
                    Review Demo
                  </button>
                )}
              </div>
            ))
          )}
        </div>
      </div>

      {/* Published Weekly Task Packs */}
      <div className="space-y-3">
        <h2 className="font-display text-base font-semibold text-slate-900">Published Weekly Task Packs (Mon–Fri)</h2>
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {weeklyTasks.map((wt) => (
            <div key={wt.id} className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="text-xs font-mono text-[#2563EB] font-semibold">
                    Week {wt.week_number} · {wt.start_date} to {wt.end_date}
                  </div>
                  <h3 className="font-display font-bold text-base text-slate-900 mt-0.5">{wt.title}</h3>
                </div>
                <span className="text-xs text-slate-500">Audience: {wt.audience_type}</span>
              </div>
              <p className="text-xs text-slate-600 leading-relaxed">{wt.project_description}</p>
              <div className="divide-y divide-slate-100 border-t border-slate-100 pt-1">
                {(wt.daily_items || []).map((item: any) => (
                  <div key={item.id} className="py-2 flex items-start justify-between gap-3 text-xs">
                    <div>
                      <span className="font-semibold text-slate-800">{item.day_of_week}:</span>{' '}
                      <span className="text-slate-700">{item.title}</span>
                    </div>
                    <span className="text-slate-400 shrink-0">{item.deliverable_hint}</span>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Admin Weekly Task Builder Modal */}
      {showTaskBuilder && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4 overflow-y-auto">
          <form onSubmit={handleCreateWeeklyTask} className="bg-white border border-slate-200 rounded-xl max-w-2xl w-full p-6 space-y-4 my-8 shadow-xl">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-lg font-bold text-slate-900">Build Weekly Task Pack</h3>
              <button type="button" onClick={() => setShowTaskBuilder(false)} className="p-1 text-slate-400 hover:text-slate-700"><X className="w-5 h-5" /></button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Week Number</label>
                <input type="number" min={1} max={52} required value={taskForm.week_number} onChange={(e) => setTaskForm({ ...taskForm, week_number: Number(e.target.value) })} className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg" />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-700 mb-1">Week Title</label>
                <input required value={taskForm.title} onChange={(e) => setTaskForm({ ...taskForm, title: e.target.value })} placeholder="e.g., Production Release & Capstone Verification" className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg" />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Start Date</label>
                <input type="date" required value={taskForm.start_date} onChange={(e) => setTaskForm({ ...taskForm, start_date: e.target.value })} className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg" />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">End Date</label>
                <input type="date" required value={taskForm.end_date} onChange={(e) => setTaskForm({ ...taskForm, end_date: e.target.value })} className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg" />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Grace Period (hours)</label>
                <input type="number" min={0} max={72} value={taskForm.grace_hours} onChange={(e) => setTaskForm({ ...taskForm, grace_hours: Number(e.target.value) })} className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg" />
              </div>
              <div className="sm:col-span-3">
                <label className="block text-xs font-medium text-slate-700 mb-1">Project Brief</label>
                <textarea required rows={2} value={taskForm.project_description} onChange={(e) => setTaskForm({ ...taskForm, project_description: e.target.value })} className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg" />
              </div>
            </div>
            <div className="space-y-2">
              <div className="text-xs font-semibold text-slate-800">Monday – Friday Daily Breakdown</div>
              {taskForm.daily_tasks.map((dt, idx) => (
                <div key={dt.day_of_week} className="grid grid-cols-12 gap-2 items-center">
                  <span className="col-span-3 text-xs font-medium text-slate-600">{dt.day_of_week}</span>
                  <input
                    required
                    value={dt.title}
                    onChange={(e) => {
                      const next = [...taskForm.daily_tasks];
                      next[idx] = { ...next[idx], title: e.target.value };
                      setTaskForm({ ...taskForm, daily_tasks: next });
                    }}
                    className="col-span-9 px-3 py-1.5 text-xs border border-slate-200 rounded-lg"
                  />
                </div>
              ))}
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setShowTaskBuilder(false)} className="px-4 py-2 text-xs font-medium border border-slate-200 rounded-lg">Cancel</button>
              <button type="submit" className="px-4 py-2 text-xs font-medium text-white bg-[#2563EB] rounded-lg">Publish & Assign Pack</button>
            </div>
          </form>
        </div>
      )}

      {/* Intern Friday Demo Modal */}
      {demoModalWeekId && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4">
          <form onSubmit={handleSubmitDemo} className="bg-white border border-slate-200 rounded-xl max-w-lg w-full p-6 space-y-4 shadow-xl">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-lg font-bold text-slate-900">Submit Friday Working Demonstration</h3>
              <button type="button" onClick={() => setDemoModalWeekId(null)} className="p-1 text-slate-400 hover:text-slate-700"><X className="w-5 h-5" /></button>
            </div>
            <div className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Project Title *</label>
                <input required value={demoForm.project_title} onChange={(e) => setDemoForm({ ...demoForm, project_title: e.target.value })} className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg" />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Final GitHub Repository URL *</label>
                <input type="url" required value={demoForm.github_url} onChange={(e) => setDemoForm({ ...demoForm, github_url: e.target.value })} placeholder="https://github.com/..." className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg" />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Final Live Deployment URL *</label>
                <input type="url" required value={demoForm.live_url} onChange={(e) => setDemoForm({ ...demoForm, live_url: e.target.value })} placeholder="https://..." className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg" />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Working Demo Video URL (Loom / Drive / YouTube Unlisted) *</label>
                <input type="url" required value={demoForm.video_url} onChange={(e) => setDemoForm({ ...demoForm, video_url: e.target.value })} placeholder="https://loom.com/share/..." className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg" />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Walkthrough Summary *</label>
                <textarea required minLength={15} rows={3} value={demoForm.summary} onChange={(e) => setDemoForm({ ...demoForm, summary: e.target.value })} placeholder="Summarize core flows, role screens, and edge cases shown in the video..." className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg" />
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setDemoModalWeekId(null)} className="px-4 py-2 text-xs font-medium border border-slate-200 rounded-lg">Cancel</button>
              <button type="submit" className="px-4 py-2 text-xs font-medium text-white bg-[#2563EB] rounded-lg">Submit Demonstration</button>
            </div>
          </form>
        </div>
      )}

      {/* Admin Demo Review Modal */}
      {reviewTarget && reviewTarget.type === 'demo' && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl max-w-md w-full p-6 space-y-4 shadow-xl">
            <h3 className="font-display text-lg font-bold text-slate-900">Review Friday Demonstration</h3>
            <p className="text-xs text-slate-600">{reviewTarget.item.intern_name} — {reviewTarget.item.project_title}</p>
            <label className="flex items-start gap-2.5 text-xs text-slate-700 bg-slate-50 p-3 rounded-lg border border-slate-200 cursor-pointer">
              <input type="checkbox" checked={accessibilityChecked} onChange={(e) => setAccessibilityChecked(e.target.checked)} className="mt-0.5" />
              <span>I have verified that the GitHub repo, live deployment, and demonstration video are accessible and working.</span>
            </label>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Reviewer Feedback</label>
              <textarea rows={3} value={reviewFeedback} onChange={(e) => setReviewFeedback(e.target.value)} className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg" />
            </div>
            <div className="flex flex-wrap justify-end gap-2">
              <button onClick={() => setReviewTarget(null)} className="px-3 py-2 text-xs font-medium border border-slate-200 rounded-lg">Cancel</button>
              <button onClick={() => handleReviewDecision('Needs Revision')} className="px-3 py-2 text-xs font-medium text-amber-800 border border-amber-200 rounded-lg">Needs Revision</button>
              <button onClick={() => handleReviewDecision('Accepted')} className="px-3.5 py-2 text-xs font-medium text-white bg-emerald-600 rounded-lg">Accept Demo</button>
            </div>
          </div>
        </div>
      )}

      {/* LinkedIn Sharing Modal (Post-Approval, Never Auto-Publishes) */}
      {linkedinModalRec && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4">
          <form onSubmit={handleSubmitLinkedin} className="bg-white border border-slate-200 rounded-xl max-w-lg w-full p-6 space-y-4 shadow-xl">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-lg font-bold text-slate-900">Share Week {linkedinModalRec.week_number} Milestone on LinkedIn</h3>
              <button type="button" onClick={() => setLinkedinModalRec(null)} className="p-1 text-slate-400 hover:text-slate-700"><X className="w-5 h-5" /></button>
            </div>
            <p className="text-xs text-slate-600 leading-relaxed">
              VIRELEO never auto-publishes to LinkedIn. Edit the suggested caption below (avoid sharing confidential client data or private code), publish manually, and paste your post link.
            </p>
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="text-xs font-medium text-slate-700">Editable Suggested Caption</label>
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard.writeText(linkedinCaption);
                    toast.success('Caption copied to clipboard.');
                  }}
                  className="text-xs text-[#2563EB] hover:underline inline-flex items-center gap-1"
                >
                  <Copy className="w-3 h-3" /> Copy Caption
                </button>
              </div>
              <textarea rows={3} value={linkedinCaption} onChange={(e) => setLinkedinCaption(e.target.value)} className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg" />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Published LinkedIn Post URL</label>
              <input type="url" required value={linkedinUrl} onChange={(e) => setLinkedinUrl(e.target.value)} placeholder="https://www.linkedin.com/posts/..." className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg" />
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setLinkedinModalRec(null)} className="px-4 py-2 text-xs font-medium border border-slate-200 rounded-lg">Close</button>
              <button type="submit" className="px-4 py-2 text-xs font-medium text-white bg-[#2563EB] rounded-lg">Submit Proof URL</button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
