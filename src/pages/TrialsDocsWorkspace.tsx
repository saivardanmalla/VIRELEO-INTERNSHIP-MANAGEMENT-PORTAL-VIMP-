import React, { useState, useEffect } from 'react';
import {
  Download,
  Award,
  FileText,
  ExternalLink,
  ShieldCheck,
  Plus,
  Trash2,
  Ban,
  BookOpen,
  Megaphone,
  Save,
  Lock,
  Sparkles,
} from 'lucide-react';
import { toast } from 'sonner';
import { apiFetch, downloadAuthorizedFile, formatDateTimeInTz } from '../lib/api';
import { InternListItem, NavTab, User } from '../types';
import { Avatar, EmptyState, PageHeader, StatusText } from '../components/Brand';

export function SecondaryWorkspace({
  user,
  tab,
  onOpenVerifyWithId,
}: {
  user: User;
  tab: NavTab;
  onOpenVerifyWithId: (certId: string) => void;
}) {
  const isStrictAdmin = user.role === 'ADMIN';
  const isAdmin = user.role === 'ADMIN' || user.role === 'SUPERVISOR';
  const [aiDraftLoading, setAiDraftLoading] = useState(false);
  const [bulkIssuing, setBulkIssuing] = useState<'offer' | 'cert' | null>(null);
  const [testingAlert, setTestingAlert] = useState(false);
  const [loading, setLoading] = useState(true);
  const [trials, setTrials] = useState<any[]>([]);
  const [perfData, setPerfData] = useState<{ weights: any; reviews: any[] }>({ weights: {}, reviews: [] });
  const [offers, setOffers] = useState<any[]>([]);
  const [certs, setCerts] = useState<any[]>([]);
  const [interns, setInterns] = useState<InternListItem[]>([]);
  const [announcements, setAnnouncements] = useState<any[]>([]);
  const [resources, setResources] = useState<any[]>([]);
  const [auditLogs, setAuditLogs] = useState<any[]>([]);
  const [settings, setSettings] = useState<Record<string, string>>({});
  const [myProfile, setMyProfile] = useState<any>(null);

  // Forms
  const [trialTarget, setTrialTarget] = useState<any>(null);
  const [trialEval, setTrialEval] = useState({ punctuality_score: 4.5, technical_score: 4.5, communication_score: 4.5, learning_attitude_score: 4.5, decision: 'Approved', feedback: '' });

  const [perfForm, setPerfForm] = useState({
    intern_id: '',
    period_label: 'Week 7 Checkpoint',
    punctuality: 4.5,
    task_completion: 4.5,
    submission_quality: 4.5,
    technical_quality: 4.5,
    communication: 4.5,
    consistency: 4.5,
    strengths: '',
    improvement_areas: '',
    reviewer_comments: '',
    is_final: false,
  });

  const [issueOfferInternId, setIssueOfferInternId] = useState('');
  const [issueCertForm, setIssueCertForm] = useState({ intern_id: '', skills_summary: '' });
  const [revokeTarget, setRevokeTarget] = useState<{ type: 'offer' | 'cert'; id: string; label: string } | null>(null);
  const [revokeReason, setRevokeReason] = useState('');

  const [annForm, setAnnForm] = useState({ title: '', content: '', audience_type: 'All' });
  const [resForm, setResForm] = useState({ title: '', category: 'Coding Standards', description: '', resource_url: '' });
  const [passForm, setPassForm] = useState({ currentPassword: '', newPassword: '' });

  const load = async () => {
    setLoading(true);
    try {
      if (tab === 'trials') {
        setTrials(await apiFetch('/trials'));
      } else if (tab === 'performance') {
        const [p, t, ints] = await Promise.all([
          apiFetch<any>('/performance'),
          !isAdmin ? apiFetch<any[]>('/trials') : Promise.resolve([]),
          isAdmin ? apiFetch<InternListItem[]>('/interns') : Promise.resolve([]),
        ]);
        setPerfData(p);
        setTrials(t);
        setInterns(ints);
        if (ints.length && !perfForm.intern_id) setPerfForm((f) => ({ ...f, intern_id: ints[0].id }));
      } else if (tab === 'documents') {
        const [ol, ce, ints] = await Promise.all([
          apiFetch<any[]>('/offer-letters'),
          apiFetch<any[]>('/certificates'),
          isStrictAdmin ? apiFetch<InternListItem[]>('/interns') : Promise.resolve([]),
        ]);
        setOffers(ol);
        setCerts(ce);
        setInterns(ints);
      } else if (tab === 'announcements') {
        const [a, r] = await Promise.all([apiFetch<any[]>('/announcements'), apiFetch<any[]>('/resources')]);
        setAnnouncements(a);
        setResources(r);
      } else if (tab === 'audit') {
        setAuditLogs(await apiFetch('/audit-logs'));
      } else if (tab === 'settings') {
        setSettings(await apiFetch('/settings'));
      } else if (tab === 'profile') {
        const me = await apiFetch<any>('/auth/me');
        setMyProfile({
          full_name: me.user.full_name,
          phone: me.user.phone || '',
          university: me.profile?.university || '',
          github_url: me.profile?.github_url || '',
          linkedin_url: me.profile?.linkedin_url || '',
        });
      }
    } catch (err: any) {
      toast.error(err.message || 'Failed to load view.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, [tab, user.id]);

  // ---------------- TRIALS ----------------
  if (tab === 'trials') {
    return (
      <div className="space-y-6">
        <PageHeader
          title="Three-Day Trial Evaluation"
          subtitle="Every intern completes Day 1 orientation, Day 2 consistency, and Day 3 technical quality checks. Offer letters unlock only after explicit Admin approval."
        />
        <div className="bg-white border border-slate-200 rounded-xl divide-y divide-slate-100">
          {trials.map((t) => (
            <div key={t.intern_id} className="p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
              <div className="flex items-start gap-3">
                <Avatar name={t.intern_name} src={t.avatar_url} size="sm" />
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2 text-sm">
                    <span className="font-semibold text-slate-900">{t.intern_name}</span>
                    <span className="text-xs text-slate-500">· {t.internship_role}</span>
                    <StatusText status={t.trial_status} />
                  </div>
                  <div className="text-xs text-slate-500">
                    Day {t.trial_day} / 3 · Trial Attendance: <span className="font-mono">{t.trial_attendance_days}</span> days · Offer Letter: {t.has_offer_letter ? 'Issued' : 'Not issued'}
                  </div>
                  {t.feedback && <p className="text-xs text-slate-700 pt-0.5">{t.feedback}</p>}
                </div>
              </div>
              {isAdmin && (
                <button
                  onClick={() => {
                    setTrialTarget(t);
                    setTrialEval({
                      punctuality_score: t.punctuality_score || 4.5,
                      technical_score: t.technical_score || 4.5,
                      communication_score: t.communication_score || 4.5,
                      learning_attitude_score: t.learning_attitude_score || 4.5,
                      decision: t.trial_status === 'Not Approved' ? 'Not Approved' : 'Approved',
                      feedback: t.feedback || '',
                    });
                  }}
                  className="px-3.5 py-2 text-xs font-medium text-white bg-[#2563EB] hover:bg-[#1D4ED8] rounded-lg shrink-0"
                >
                  {t.trial_status === 'Awaiting Evaluation' ? 'Evaluate Trial' : 'Update Evaluation'}
                </button>
              )}
            </div>
          ))}
        </div>

        {trialTarget && (
          <div className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4">
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                try {
                  await apiFetch(`/trials/${trialTarget.intern_id}/evaluate`, {
                    method: 'POST',
                    body: JSON.stringify(trialEval),
                  });
                  toast.success(`Trial evaluation saved: ${trialEval.decision}.`);
                  setTrialTarget(null);
                  load();
                } catch (err: any) {
                  toast.error(err.message);
                }
              }}
              className="bg-white border border-slate-200 rounded-xl max-w-md w-full p-6 space-y-4 shadow-xl"
            >
              <h3 className="font-display text-lg font-bold text-slate-900">Evaluate Trial — {trialTarget.intern_name}</h3>
              <div className="grid grid-cols-2 gap-3 text-xs">
                {[
                  ['punctuality_score', 'Punctuality (0–5)'],
                  ['technical_score', 'Technical Quality (0–5)'],
                  ['communication_score', 'Communication (0–5)'],
                  ['learning_attitude_score', 'Learning Attitude (0–5)'],
                ].map(([key, label]) => (
                  <div key={key}>
                    <label className="block font-medium text-slate-700 mb-1">{label}</label>
                    <input
                      type="number"
                      step="0.1"
                      min="0"
                      max="5"
                      value={(trialEval as any)[key]}
                      onChange={(e) => setTrialEval({ ...trialEval, [key]: Number(e.target.value) })}
                      className="w-full px-3 py-1.5 text-sm border border-slate-200 rounded-lg"
                    />
                  </div>
                ))}
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Final Trial Decision</label>
                <select value={trialEval.decision} onChange={(e) => setTrialEval({ ...trialEval, decision: e.target.value })} className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg">
                  <option value="Approved">Approved (Eligible for Offer Letter)</option>
                  <option value="Not Approved">Not Approved</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Evaluation Feedback *</label>
                <textarea required minLength={8} rows={3} value={trialEval.feedback} onChange={(e) => setTrialEval({ ...trialEval, feedback: e.target.value })} className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg" />
              </div>
              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => setTrialTarget(null)} className="px-4 py-2 text-xs font-medium border border-slate-200 rounded-lg">Cancel</button>
                <button type="submit" className="px-4 py-2 text-xs font-medium text-white bg-[#2563EB] rounded-lg">Save Evaluation</button>
              </div>
            </form>
          </div>
        )}
      </div>
    );
  }

  // ---------------- PERFORMANCE ----------------
  if (tab === 'performance') {
    return (
      <div className="space-y-6">
        <PageHeader
          title={isAdmin ? 'Performance Evaluations' : 'My Performance & Trial Status'}
          subtitle="Weighted scorecards computed on the server using configurable VIRELEO evaluation rubric weights."
          actions={
            isAdmin && (
              <button
                onClick={() =>
                  downloadAuthorizedFile('/exports/performance', 'vireleo-performance.csv')
                    .then(() => toast.success('Performance CSV exported.'))
                    .catch((e) => toast.error(e.message))
                }
                className="px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg inline-flex items-center gap-1.5"
              >
                <Download className="w-3.5 h-3.5" /> Export CSV
              </button>
            )
          }
        />

        {!isAdmin && trials[0] && (
          <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <div className="text-xs text-slate-500">Three-Day Trial Status</div>
              <div className="flex items-center gap-2 mt-1">
                <span className="font-display font-bold text-base text-slate-900">Day {trials[0].trial_day} of 3</span>
                <StatusText status={trials[0].trial_status} />
              </div>
              {trials[0].feedback && <p className="text-xs text-slate-600 mt-1">{trials[0].feedback}</p>}
            </div>
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className={`${isAdmin ? 'lg:col-span-7' : 'lg:col-span-12'} space-y-4`}>
            {perfData.reviews.length === 0 ? (
              <EmptyState title="No performance scorecards yet" description="Evaluations will appear here once published by an Administrator." />
            ) : (
              perfData.reviews.map((r) => (
                <div key={r.id} className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
                  <div className="flex items-start justify-between gap-4">
                    <div>
                      <div className="font-display font-bold text-base text-slate-900">
                        {isAdmin ? `${r.intern_name} — ` : ''}{r.period_label}
                      </div>
                      <div className="text-xs text-slate-500">
                        Reviewed by {r.reviewer_name || 'Admin'} {r.is_final ? '· Final Evaluation' : ''}
                      </div>
                    </div>
                    <div className="text-right">
                      <div className="font-mono text-2xl font-bold text-[#2563EB] tabular-nums">
                        {Number(r.weighted_score).toFixed(2)}
                      </div>
                      <div className="text-[11px] text-slate-500">Weighted / 5.0</div>
                    </div>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 pt-2 border-t border-slate-100 text-xs font-mono">
                    <div>Punctuality: <strong>{r.punctuality}</strong></div>
                    <div>Tasks: <strong>{r.task_completion}</strong></div>
                    <div>Submissions: <strong>{r.submission_quality}</strong></div>
                    <div>Technical: <strong>{r.technical_quality}</strong></div>
                    <div>Communication: <strong>{r.communication}</strong></div>
                    <div>Consistency: <strong>{r.consistency}</strong></div>
                  </div>
                  {(r.strengths || r.improvement_areas) && (
                    <div className="text-xs text-slate-600 space-y-1 pt-2 border-t border-slate-100">
                      {r.strengths && <p><strong className="text-slate-800">Strengths:</strong> {r.strengths}</p>}
                      {r.improvement_areas && <p><strong className="text-slate-800">Growth Areas:</strong> {r.improvement_areas}</p>}
                    </div>
                  )}
                </div>
              ))
            )}
          </div>

          {isAdmin && (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                try {
                  await apiFetch('/performance/evaluate', { method: 'POST', body: JSON.stringify(perfForm) });
                  toast.success('Weighted scorecard published and intern notified.');
                  setPerfForm((f) => ({ ...f, strengths: '', improvement_areas: '', reviewer_comments: '' }));
                  load();
                } catch (err: any) {
                  toast.error(err.message);
                }
              }}
              className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6 space-y-4 h-fit"
            >
              <div className="flex items-center justify-between gap-2">
                <h3 className="font-display font-semibold text-base text-slate-900">Publish Performance Scorecard</h3>
                <button
                  type="button"
                  disabled={!perfForm.intern_id || aiDraftLoading}
                  onClick={async () => {
                    if (!perfForm.intern_id) return;
                    setAiDraftLoading(true);
                    try {
                      const draft = await apiFetch<any>('/ai/draft-evaluation', {
                        method: 'POST',
                        body: JSON.stringify({
                          intern_id: perfForm.intern_id,
                          period_label: perfForm.period_label || 'Mid-Program Review',
                        }),
                      });
                      setPerfForm((f) => ({
                        ...f,
                        punctuality: draft.punctuality ?? f.punctuality,
                        task_completion: draft.task_completion ?? f.task_completion,
                        submission_quality: draft.submission_quality ?? f.submission_quality,
                        technical_quality: draft.technical_quality ?? f.technical_quality,
                        communication: draft.communication ?? f.communication,
                        consistency: draft.consistency ?? f.consistency,
                        strengths: draft.strengths ?? f.strengths,
                        improvement_areas: draft.improvement_areas ?? f.improvement_areas,
                        reviewer_comments: draft.reviewer_comments ?? f.reviewer_comments,
                      }));
                      toast.success('AI evaluation draft populated. Review scores and publish.');
                    } catch (err: any) {
                      toast.error(err.message || 'AI draft failed.');
                    } finally {
                      setAiDraftLoading(false);
                    }
                  }}
                  className="px-2.5 py-1.5 text-xs font-medium text-indigo-700 bg-indigo-50 hover:bg-indigo-100 rounded-lg inline-flex items-center gap-1 disabled:opacity-50"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  {aiDraftLoading ? 'Drafting...' : 'AI Draft'}
                </button>
              </div>
              <div className="space-y-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Intern</label>
                  <select value={perfForm.intern_id} onChange={(e) => setPerfForm({ ...perfForm, intern_id: e.target.value })} className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg">
                    {interns.map((i) => <option key={i.id} value={i.id}>{i.full_name} ({i.internship_role})</option>)}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Evaluation Period</label>
                  <input required value={perfForm.period_label} onChange={(e) => setPerfForm({ ...perfForm, period_label: e.target.value })} className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg" />
                </div>
                <div className="grid grid-cols-2 gap-2.5 text-xs">
                  {[
                    ['punctuality', 'Punctuality'],
                    ['task_completion', 'Task Completion'],
                    ['submission_quality', 'Submission Quality'],
                    ['technical_quality', 'Technical Quality'],
                    ['communication', 'Communication'],
                    ['consistency', 'Consistency'],
                  ].map(([k, lbl]) => (
                    <div key={k}>
                      <label className="block font-medium text-slate-700 mb-1">{lbl} (0–5)</label>
                      <input type="number" step="0.1" min="0" max="5" value={(perfForm as any)[k]} onChange={(e) => setPerfForm({ ...perfForm, [k]: Number(e.target.value) })} className="w-full px-2.5 py-1.5 border border-slate-200 rounded-lg" />
                    </div>
                  ))}
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Strengths</label>
                  <input value={perfForm.strengths} onChange={(e) => setPerfForm({ ...perfForm, strengths: e.target.value })} className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg" />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Improvement Areas</label>
                  <input value={perfForm.improvement_areas} onChange={(e) => setPerfForm({ ...perfForm, improvement_areas: e.target.value })} className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg" />
                </div>
                <label className="flex items-center gap-2 text-xs text-slate-700">
                  <input type="checkbox" checked={perfForm.is_final} onChange={(e) => setPerfForm({ ...perfForm, is_final: e.target.checked })} />
                  Mark as Final Internship Evaluation
                </label>
              </div>
              <button type="submit" className="w-full py-2.5 bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-medium rounded-lg">
                Calculate & Publish Scorecard
              </button>
            </form>
          )}
        </div>
      </div>
    );
  }

  // ---------------- DOCUMENTS (OFFER LETTERS & QR CERTIFICATES) ----------------
  if (tab === 'documents') {
    const eligibleForOffer = interns.filter((i) => i.trial_status === 'Approved');
    const eligibleForCert = interns.filter((i) => i.lifecycle_status === 'Completed' && i.counted_weeks >= i.required_weeks);

    return (
      <div className="space-y-6">
        <PageHeader
          title={isAdmin ? 'Offer Letters & Verified Certificates' : 'My Official Documents'}
          subtitle="PDF documents generated dynamically via PDFKit with embedded QR codes pointing to the public VIRELEO verification registry."
        />

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Offer Letters */}
          <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <FileText className="w-4 h-4 text-[#2563EB]" />
                <h2 className="font-display text-base font-semibold text-slate-900">Offer Letters</h2>
              </div>
            </div>

            {isStrictAdmin && (
              <div className="space-y-2 pb-3 border-b border-slate-100">
                <div className="flex gap-2">
                  <select value={issueOfferInternId} onChange={(e) => setIssueOfferInternId(e.target.value)} className="flex-1 px-3 py-2 text-xs border border-slate-200 rounded-lg">
                    <option value="">Select trial-approved intern...</option>
                    {eligibleForOffer.map((i) => <option key={i.id} value={i.id}>{i.full_name} ({i.internship_role})</option>)}
                  </select>
                  <button
                    disabled={!issueOfferInternId}
                    onClick={async () => {
                      try {
                        await apiFetch('/offer-letters/issue', { method: 'POST', body: JSON.stringify({ intern_id: issueOfferInternId }) });
                        toast.success('Official Offer Letter issued.');
                        setIssueOfferInternId('');
                        load();
                      } catch (err: any) { toast.error(err.message); }
                    }}
                    className="px-3.5 py-2 text-xs font-medium text-white bg-[#2563EB] disabled:bg-slate-200 disabled:text-slate-500 rounded-lg whitespace-nowrap"
                  >
                    Issue PDF
                  </button>
                </div>
                {eligibleForOffer.length > 1 && (
                  <button
                    type="button"
                    disabled={bulkIssuing === 'offer'}
                    onClick={async () => {
                      setBulkIssuing('offer');
                      try {
                        const res = await apiFetch<{ issued: any[]; skipped: any[] }>('/offer-letters/bulk-issue', {
                          method: 'POST',
                          body: JSON.stringify({ intern_ids: eligibleForOffer.map((i) => i.id) }),
                        });
                        toast.success(`Bulk issued ${res.issued.length} offer letter(s)${res.skipped.length ? `, skipped ${res.skipped.length}` : ''}.`);
                        load();
                      } catch (err: any) { toast.error(err.message); } finally { setBulkIssuing(null); }
                    }}
                    className="w-full py-1.5 text-xs font-medium text-[#2563EB] bg-blue-50 hover:bg-blue-100 rounded-lg disabled:opacity-50"
                  >
                    {bulkIssuing === 'offer' ? 'Issuing...' : `Bulk Issue Offer Letters (${eligibleForOffer.length} eligible)`}
                  </button>
                )}
              </div>
            )}

            <div className="divide-y divide-slate-100">
              {offers.length === 0 ? (
                <p className="text-xs text-slate-500 py-4">No offer letters issued yet.</p>
              ) : (
                offers.map((ol) => (
                  <div key={ol.id} className="py-3 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 text-sm">
                        <span className="font-semibold text-slate-900 truncate">{ol.intern_name}</span>
                        <StatusText status={ol.status} />
                      </div>
                      <div className="text-xs text-slate-500 font-mono">
                        {ol.reference_number} · {ol.start_date} → {ol.end_date}
                      </div>
                      {ol.revocation_reason && <div className="text-xs text-red-700 mt-0.5">Revoked: {ol.revocation_reason}</div>}
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {ol.status === 'Issued' && (
                        <button
                          onClick={() =>
                            downloadAuthorizedFile(`/offer-letters/${ol.id}/pdf`, `VIRELEO-Offer-${ol.reference_number}.pdf`)
                              .then(() => toast.success('Offer Letter PDF downloaded.'))
                              .catch((e) => toast.error(e.message))
                          }
                          className="px-2.5 py-1.5 text-xs font-medium text-[#2563EB] hover:bg-blue-50 rounded-md inline-flex items-center gap-1"
                        >
                          <Download className="w-3.5 h-3.5" /> PDF
                        </button>
                      )}
                      {isAdmin && ol.status === 'Issued' && (
                        <button
                          onClick={() => setRevokeTarget({ type: 'offer', id: ol.id, label: ol.reference_number })}
                          className="p-1.5 text-slate-400 hover:text-red-600 rounded-md"
                          title="Revoke Offer Letter"
                        >
                          <Ban className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>

          {/* Certificates */}
          <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
            <div className="flex items-center gap-2">
              <Award className="w-4 h-4 text-[#7C3AED]" />
              <h2 className="font-display text-base font-semibold text-slate-900">Completion Certificates (QR Verified)</h2>
            </div>

            {isStrictAdmin && (
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  try {
                    await apiFetch('/certificates/issue', { method: 'POST', body: JSON.stringify(issueCertForm) });
                    toast.success('Completion Certificate issued with unique QR verification ID.');
                    setIssueCertForm({ intern_id: '', skills_summary: '' });
                    load();
                  } catch (err: any) { toast.error(err.message); }
                }}
                className="space-y-2.5 pb-3 border-b border-slate-100"
              >
                <select required value={issueCertForm.intern_id} onChange={(e) => setIssueCertForm({ ...issueCertForm, intern_id: e.target.value })} className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg">
                  <option value="">Select completed intern (8/8 weeks)...</option>
                  {eligibleForCert.map((i) => <option key={i.id} value={i.id}>{i.full_name} ({i.counted_weeks}/{i.required_weeks} weeks)</option>)}
                </select>
                <div className="flex gap-2">
                  <input required minLength={10} value={issueCertForm.skills_summary} onChange={(e) => setIssueCertForm({ ...issueCertForm, skills_summary: e.target.value })} placeholder="Approved skills / project summary..." className="flex-1 px-3 py-2 text-xs border border-slate-200 rounded-lg" />
                  <button type="submit" className="px-3.5 py-2 text-xs font-medium text-white bg-[#7C3AED] hover:bg-violet-700 rounded-lg whitespace-nowrap">
                    Issue Certificate
                  </button>
                </div>
                {eligibleForCert.length > 1 && (
                  <button
                    type="button"
                    disabled={bulkIssuing === 'cert'}
                    onClick={async () => {
                      setBulkIssuing('cert');
                      try {
                        const res = await apiFetch<{ issued: any[]; skipped: any[] }>('/certificates/bulk-issue', {
                          method: 'POST',
                          body: JSON.stringify({
                            intern_ids: eligibleForCert.map((i) => i.id),
                            skills_summary: issueCertForm.skills_summary.trim() || 'Completed full structured internship deliverables, daily reports, and Friday project demos.',
                          }),
                        });
                        toast.success(`Bulk issued ${res.issued.length} certificate(s)${res.skipped.length ? `, skipped ${res.skipped.length}` : ''}.`);
                        load();
                      } catch (err: any) { toast.error(err.message); } finally { setBulkIssuing(null); }
                    }}
                    className="w-full py-1.5 text-xs font-medium text-[#7C3AED] bg-violet-50 hover:bg-violet-100 rounded-lg disabled:opacity-50"
                  >
                    {bulkIssuing === 'cert' ? 'Issuing...' : `Bulk Issue Certificates (${eligibleForCert.length} eligible)`}
                  </button>
                )}
              </form>
            )}

            <div className="divide-y divide-slate-100">
              {certs.length === 0 ? (
                <p className="text-xs text-slate-500 py-4">No completion certificates issued yet.</p>
              ) : (
                certs.map((c) => (
                  <div key={c.id} className="py-3 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 text-sm">
                        <span className="font-semibold text-slate-900 truncate">{c.holder_name}</span>
                        <StatusText status={c.status} />
                      </div>
                      <div className="text-xs text-slate-500 font-mono">{c.certificate_id} · {c.role_title}</div>
                      {c.revocation_reason && <div className="text-xs text-red-700 mt-0.5">Revoked: {c.revocation_reason}</div>}
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        onClick={() => onOpenVerifyWithId(c.certificate_id)}
                        className="px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 rounded-md inline-flex items-center gap-1"
                      >
                        <ShieldCheck className="w-3.5 h-3.5" /> Verify
                      </button>
                      {c.status === 'Valid' && (
                        <button
                          onClick={() =>
                            downloadAuthorizedFile(`/certificates/${c.id}/pdf`, `VIRELEO-Certificate-${c.certificate_id}.pdf`)
                              .then(() => toast.success('Certificate PDF with QR code downloaded.'))
                              .catch((e) => toast.error(e.message))
                          }
                          className="px-2.5 py-1.5 text-xs font-medium text-[#2563EB] hover:bg-blue-50 rounded-md inline-flex items-center gap-1"
                        >
                          <Download className="w-3.5 h-3.5" /> PDF
                        </button>
                      )}
                      {isAdmin && c.status === 'Valid' && (
                        <button
                          onClick={() => setRevokeTarget({ type: 'cert', id: c.id, label: c.certificate_id })}
                          className="p-1.5 text-slate-400 hover:text-red-600 rounded-md"
                          title="Revoke Certificate"
                        >
                          <Ban className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>

        {revokeTarget && (
          <div className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4">
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                try {
                  const ep = revokeTarget.type === 'offer' ? `/offer-letters/${revokeTarget.id}/revoke` : `/certificates/${revokeTarget.id}/revoke`;
                  await apiFetch(ep, { method: 'POST', body: JSON.stringify({ reason: revokeReason }) });
                  toast.success('Document revoked and recorded in audit log.');
                  setRevokeTarget(null);
                  setRevokeReason('');
                  load();
                } catch (err: any) { toast.error(err.message); }
              }}
              className="bg-white border border-slate-200 rounded-xl max-w-md w-full p-6 space-y-4 shadow-xl"
            >
              <h3 className="font-display text-lg font-bold text-slate-900">Revoke Document ({revokeTarget.label})</h3>
              <p className="text-xs text-slate-600">Revoked certificates immediately show &quot;Revoked&quot; on public QR verification.</p>
              <textarea required minLength={6} rows={3} value={revokeReason} onChange={(e) => setRevokeReason(e.target.value)} placeholder="Mandatory revocation reason..." className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg" />
              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => setRevokeTarget(null)} className="px-4 py-2 text-xs font-medium border border-slate-200 rounded-lg">Cancel</button>
                <button type="submit" className="px-4 py-2 text-xs font-medium text-white bg-red-600 rounded-lg">Confirm Revocation</button>
              </div>
            </form>
          </div>
        )}
      </div>
    );
  }

  // ---------------- ANNOUNCEMENTS & LEARNING RESOURCES ----------------
  if (tab === 'announcements') {
    return (
      <div className="space-y-6">
        <PageHeader
          title="Announcements & Learning Resources"
          subtitle="Company updates, cohort guidelines, coding standards, and project checklists."
        />
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Announcements */}
          <div className="space-y-4">
            <h2 className="font-display text-base font-semibold text-slate-900 flex items-center gap-2">
              <Megaphone className="w-4 h-4 text-[#2563EB]" /> Announcements
            </h2>
            {isAdmin && (
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  await apiFetch('/announcements', { method: 'POST', body: JSON.stringify(annForm) });
                  toast.success('Announcement published.');
                  setAnnForm({ title: '', content: '', audience_type: 'All' });
                  load();
                }}
                className="bg-white border border-slate-200 rounded-xl p-5 space-y-3"
              >
                <input required value={annForm.title} onChange={(e) => setAnnForm({ ...annForm, title: e.target.value })} placeholder="Announcement title..." className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg" />
                <textarea required minLength={8} rows={2} value={annForm.content} onChange={(e) => setAnnForm({ ...annForm, content: e.target.value })} placeholder="Message body..." className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg" />
                <div className="flex justify-end">
                  <button type="submit" className="px-3.5 py-2 text-xs font-medium text-white bg-[#2563EB] rounded-lg inline-flex items-center gap-1">
                    <Plus className="w-3.5 h-3.5" /> Publish
                  </button>
                </div>
              </form>
            )}
            <div className="space-y-3">
              {announcements.map((a) => (
                <div key={a.id} className="bg-white border border-slate-200 rounded-xl p-5 space-y-1.5">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="text-xs text-slate-500 font-mono">{a.publish_date} · {a.audience_type}</div>
                      <h3 className="font-display font-semibold text-sm text-slate-900 mt-0.5">{a.title}</h3>
                    </div>
                    {isAdmin && (
                      <button onClick={async () => { await apiFetch(`/announcements/${a.id}`, { method: 'DELETE' }); load(); }} className="text-slate-400 hover:text-red-600">
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                  <p className="text-xs text-slate-600 leading-relaxed">{a.content}</p>
                </div>
              ))}
            </div>
          </div>

          {/* Learning Resources */}
          <div className="space-y-4">
            <h2 className="font-display text-base font-semibold text-slate-900 flex items-center gap-2">
              <BookOpen className="w-4 h-4 text-[#7C3AED]" /> Learning Resources
            </h2>
            {isAdmin && (
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  try {
                    await apiFetch('/resources', { method: 'POST', body: JSON.stringify(resForm) });
                    toast.success('Learning resource added.');
                    setResForm({ title: '', category: 'Coding Standards', description: '', resource_url: '' });
                    load();
                  } catch (err: any) { toast.error(err.message); }
                }}
                className="bg-white border border-slate-200 rounded-xl p-5 space-y-3"
              >
                <div className="grid grid-cols-2 gap-2">
                  <input required value={resForm.title} onChange={(e) => setResForm({ ...resForm, title: e.target.value })} placeholder="Resource title..." className="px-3 py-2 text-sm border border-slate-200 rounded-lg" />
                  <select value={resForm.category} onChange={(e) => setResForm({ ...resForm, category: e.target.value })} className="px-3 py-2 text-sm border border-slate-200 rounded-lg">
                    <option value="Coding Standards">Coding Standards</option>
                    <option value="Project Guidelines">Project Guidelines</option>
                    <option value="Tutorials">Tutorials</option>
                    <option value="Documentation">Documentation</option>
                  </select>
                </div>
                <input type="url" required value={resForm.resource_url} onChange={(e) => setResForm({ ...resForm, resource_url: e.target.value })} placeholder="https://..." className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg" />
                <input required value={resForm.description} onChange={(e) => setResForm({ ...resForm, description: e.target.value })} placeholder="Short description..." className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg" />
                <div className="flex justify-end">
                  <button type="submit" className="px-3.5 py-2 text-xs font-medium text-white bg-[#0F172A] rounded-lg inline-flex items-center gap-1">
                    <Plus className="w-3.5 h-3.5" /> Add Resource
                  </button>
                </div>
              </form>
            )}
            <div className="space-y-3">
              {resources.map((r) => (
                <div key={r.id} className="bg-white border border-slate-200 rounded-xl p-5 flex items-start justify-between gap-3">
                  <div>
                    <div className="text-xs text-slate-500">{r.category} · {r.audience_type}</div>
                    <h3 className="font-display font-semibold text-sm text-slate-900 mt-0.5">{r.title}</h3>
                    <p className="text-xs text-slate-600 mt-1">{r.description}</p>
                    <a href={r.resource_url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-xs font-medium text-[#2563EB] hover:underline mt-2">
                      Open Resource <ExternalLink className="w-3 h-3" />
                    </a>
                  </div>
                  {isAdmin && (
                    <button onClick={async () => { await apiFetch(`/resources/${r.id}`, { method: 'DELETE' }); load(); }} className="text-slate-400 hover:text-red-600">
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    );
  }

  // ---------------- AUDIT LOGS ----------------
  if (tab === 'audit') {
    return (
      <div className="space-y-6">
        <PageHeader
          title="Immutable Audit Logs"
          subtitle="Tamper-evident record of approvals, suspensions, attendance corrections, week counting, trials, and document revocations."
        />
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-slate-500 border-b border-slate-200">
                <tr>
                  <th className="py-3 px-5 font-medium">Timestamp</th>
                  <th className="py-3 px-4 font-medium">Actor</th>
                  <th className="py-3 px-4 font-medium">Action</th>
                  <th className="py-3 px-4 font-medium">Target</th>
                  <th className="py-3 px-5 font-medium">Reason / Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {auditLogs.map((log) => (
                  <tr key={log.id} className="hover:bg-slate-50/60">
                    <td className="py-3 px-5 font-mono text-slate-500 whitespace-nowrap">{formatDateTimeInTz(log.created_at)}</td>
                    <td className="py-3 px-4 font-medium text-slate-900 whitespace-nowrap">{log.actor_name}</td>
                    <td className="py-3 px-4 font-mono text-[#2563EB] whitespace-nowrap">{log.action}</td>
                    <td className="py-3 px-4 font-mono text-slate-600 whitespace-nowrap">{log.entity_type}:{log.entity_id}</td>
                    <td className="py-3 px-5 text-slate-700">{log.reason || log.updated_values || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    );
  }

  // ---------------- SYSTEM SETTINGS (ADMIN) ----------------
  if (tab === 'settings') {
    return (
      <div className="space-y-6">
        <PageHeader
          title="System Policies & Settings"
          subtitle="Configure company timezone, attendance rules, LinkedIn proof workflow, and official Offer Letter template wording."
        />
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            try {
              await apiFetch('/settings', { method: 'PATCH', body: JSON.stringify(settings) });
              toast.success('System policies updated and audited.');
            } catch (err: any) { toast.error(err.message); }
          }}
          className="bg-white border border-slate-200 rounded-xl p-6 max-w-2xl space-y-5"
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Company Timezone</label>
              <input value={settings.company_timezone || 'Asia/Karachi'} onChange={(e) => setSettings({ ...settings, company_timezone: e.target.value })} className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg" />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">LinkedIn Sharing Policy</label>
              <select value={settings.linkedin_policy || 'reminder_only'} onChange={(e) => setSettings({ ...settings, linkedin_policy: e.target.value })} className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg">
                <option value="reminder_only">Post-Approval Reminder Only (Recommended)</option>
                <option value="mandatory_pre_approval">Mandatory Pre-Approval Proof Stage</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Office Start Time (24h)</label>
              <input value={settings.office_start_time || '09:00'} onChange={(e) => setSettings({ ...settings, office_start_time: e.target.value })} className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg" />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Late Arrival Threshold (mins)</label>
              <input type="number" value={settings.late_threshold_minutes || '15'} onChange={(e) => setSettings({ ...settings, late_threshold_minutes: e.target.value })} className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg" />
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Approved Offer Letter Terms Template</label>
            <textarea rows={4} value={settings.offer_terms_template || ''} onChange={(e) => setSettings({ ...settings, offer_terms_template: e.target.value })} className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg" />
          </div>

          <div className="pt-4 border-t border-slate-200 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-sm font-semibold text-slate-900">Slack & Email Notification Alerts</h3>
              <button
                type="button"
                disabled={testingAlert}
                onClick={async () => {
                  setTestingAlert(true);
                  try {
                    const res = await apiFetch<{ slackSent: boolean; emailSent: boolean; errors: string[] }>('/settings/test-alert', { method: 'POST' });
                    if (res.errors.length > 0) {
                      toast.error(res.errors.join(' | '));
                    } else if (!res.slackSent && !res.emailSent) {
                      toast.info('Save and enable Slack or Email webhook first to send a test alert.');
                    } else {
                      toast.success(`Test alert sent (Slack: ${res.slackSent ? 'Yes' : 'No'}, Email: ${res.emailSent ? 'Yes' : 'No'}).`);
                    }
                  } catch (err: any) { toast.error(err.message); } finally { setTestingAlert(false); }
                }}
                className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg"
              >
                {testingAlert ? 'Testing...' : 'Send Test Alert'}
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <label className="flex items-center gap-2 text-xs font-medium text-slate-700">
                <input type="checkbox" checked={settings.notify_slack_enabled === 'true'} onChange={(e) => setSettings({ ...settings, notify_slack_enabled: e.target.checked ? 'true' : 'false' })} />
                Enable Slack Webhook Alerts
              </label>
              <label className="flex items-center gap-2 text-xs font-medium text-slate-700">
                <input type="checkbox" checked={settings.notify_email_enabled === 'true'} onChange={(e) => setSettings({ ...settings, notify_email_enabled: e.target.checked ? 'true' : 'false' })} />
                Enable Email Webhook Alerts
              </label>
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-700 mb-1">Slack Incoming Webhook URL</label>
                <input placeholder="https://hooks.slack.com/services/..." value={settings.slack_webhook_url || ''} onChange={(e) => setSettings({ ...settings, slack_webhook_url: e.target.value })} className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg" />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Email Webhook / Relay URL (e.g. Resend)</label>
                <input placeholder="https://api.resend.com/emails" value={settings.email_webhook_url || ''} onChange={(e) => setSettings({ ...settings, email_webhook_url: e.target.value })} className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg" />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Email Sender (From)</label>
                <input placeholder="noreply@vireleo.com" value={settings.email_from || ''} onChange={(e) => setSettings({ ...settings, email_from: e.target.value })} className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg" />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-700 mb-1">Email API Key (Bearer Token, optional)</label>
                <input type="password" placeholder="re_..." value={settings.email_api_key || ''} onChange={(e) => setSettings({ ...settings, email_api_key: e.target.value })} className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg" />
              </div>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs text-slate-700">
              <label className="flex items-center gap-1.5">
                <input type="checkbox" checked={settings.alert_on_leave_decision !== 'false'} onChange={(e) => setSettings({ ...settings, alert_on_leave_decision: e.target.checked ? 'true' : 'false' })} />
                Leave Decisions
              </label>
              <label className="flex items-center gap-1.5">
                <input type="checkbox" checked={settings.alert_on_trial_decision !== 'false'} onChange={(e) => setSettings({ ...settings, alert_on_trial_decision: e.target.checked ? 'true' : 'false' })} />
                Trial Results
              </label>
              <label className="flex items-center gap-1.5">
                <input type="checkbox" checked={settings.alert_on_missed_report !== 'false'} onChange={(e) => setSettings({ ...settings, alert_on_missed_report: e.target.checked ? 'true' : 'false' })} />
                Missed Reports
              </label>
              <label className="flex items-center gap-1.5">
                <input type="checkbox" checked={settings.alert_on_certificate_issued !== 'false'} onChange={(e) => setSettings({ ...settings, alert_on_certificate_issued: e.target.checked ? 'true' : 'false' })} />
                Certificates
              </label>
            </div>
          </div>

          <div className="pt-4 border-t border-slate-200 space-y-2">
            <h3 className="font-display text-sm font-semibold text-slate-900">Groq AI Assistant</h3>
            <p className="text-xs text-slate-500">Powers AI Weekly Report Summaries and AI Performance Evaluation Drafts (falls back to GROQ_API_KEY env var if left blank).</p>
            <input type="password" placeholder="gsk_..." value={settings.gemini_api_key || ''} onChange={(e) => setSettings({ ...settings, gemini_api_key: e.target.value })} className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg" />
          </div>

          <button type="submit" className="px-4 py-2.5 bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-medium rounded-lg inline-flex items-center gap-1.5">
            <Save className="w-4 h-4" /> Save Policies
          </button>
        </form>
      </div>
    );
  }

  // ---------------- INTERN PROFILE & SECURITY ----------------
  return (
    <div className="space-y-6">
      <PageHeader title="My Profile & Account Security" subtitle="Manage your permitted profile links and account password." />
      {myProfile && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              try {
                await apiFetch(`/interns/${user.id}/profile`, { method: 'PATCH', body: JSON.stringify(myProfile) });
                toast.success('Profile updated.');
              } catch (err: any) { toast.error(err.message); }
            }}
            className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-6 space-y-4"
          >
            <h3 className="font-display font-semibold text-base text-slate-900">Personal & Portfolio Details</h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Full Name</label>
                <input value={myProfile.full_name} onChange={(e) => setMyProfile({ ...myProfile, full_name: e.target.value })} className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg" />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Phone</label>
                <input value={myProfile.phone} onChange={(e) => setMyProfile({ ...myProfile, phone: e.target.value })} className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg" />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-700 mb-1">University</label>
                <input value={myProfile.university} onChange={(e) => setMyProfile({ ...myProfile, university: e.target.value })} className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg" />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">GitHub URL</label>
                <input type="url" value={myProfile.github_url} onChange={(e) => setMyProfile({ ...myProfile, github_url: e.target.value })} className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg" />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">LinkedIn URL</label>
                <input type="url" value={myProfile.linkedin_url} onChange={(e) => setMyProfile({ ...myProfile, linkedin_url: e.target.value })} className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg" />
              </div>
            </div>
            <button type="submit" className="px-4 py-2.5 bg-[#2563EB] text-white text-xs font-medium rounded-lg">Save Profile</button>
          </form>

          <form
            onSubmit={async (e) => {
              e.preventDefault();
              try {
                await apiFetch('/auth/change-password', { method: 'POST', body: JSON.stringify(passForm) });
                toast.success('Password changed successfully.');
                setPassForm({ currentPassword: '', newPassword: '' });
              } catch (err: any) { toast.error(err.message); }
            }}
            className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6 space-y-4 h-fit"
          >
            <h3 className="font-display font-semibold text-base text-slate-900 flex items-center gap-2">
              <Lock className="w-4 h-4 text-slate-500" /> Change Password
            </h3>
            <div className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Current Password</label>
                <input type="password" required value={passForm.currentPassword} onChange={(e) => setPassForm({ ...passForm, currentPassword: e.target.value })} className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg" />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">New Password (min 8 chars)</label>
                <input type="password" required minLength={8} value={passForm.newPassword} onChange={(e) => setPassForm({ ...passForm, newPassword: e.target.value })} className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg" />
              </div>
            </div>
            <button type="submit" className="w-full py-2.5 bg-[#0F172A] text-white text-xs font-medium rounded-lg">Update Password</button>
          </form>
        </div>
      )}
    </div>
  );
}
