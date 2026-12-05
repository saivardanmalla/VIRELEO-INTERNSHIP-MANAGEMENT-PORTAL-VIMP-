import React, { useState, useEffect } from 'react';
import { LogIn, LogOut, Download, Plus, Trash2, CheckCircle2, XCircle, Clock } from 'lucide-react';
import { toast } from 'sonner';
import { apiFetch, downloadAuthorizedFile, formatMinutes, formatTimeInTz } from '../lib/api';
import { User } from '../types';
import { Avatar, EmptyState, PageHeader, StatusText } from '../components/Brand';

export function AttendanceLeavePage({ user }: { user: User }) {
  const isAdmin = user.role === 'ADMIN' || user.role === 'SUPERVISOR';
  const isStrictAdmin = user.role === 'ADMIN';
  const [tab, setTab] = useState<'attendance' | 'corrections' | 'leave' | 'holidays'>('attendance');
  const [timezone, setTimezone] = useState('Asia/Karachi');
  const [records, setRecords] = useState<any[]>([]);
  const [corrections, setCorrections] = useState<any[]>([]);
  const [leaves, setLeaves] = useState<any[]>([]);
  const [holidays, setHolidays] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [dateFilter, setDateFilter] = useState('');

  // Forms
  const [corrTarget, setCorrTarget] = useState<any>(null);
  const [corrForm, setCorrForm] = useState({ requested_clock_in: '', requested_clock_out: '', reason: '' });
  const [leaveForm, setLeaveForm] = useState({ leave_type: 'Sick Leave', start_date: '', end_date: '', reason: '' });
  const [holidayForm, setHolidayForm] = useState({ title: '', holiday_date: '', scope_type: 'All', description: '' });

  const loadAll = async () => {
    setLoading(true);
    try {
      const qs = dateFilter ? `?date=${encodeURIComponent(dateFilter)}` : '';
      const [attRes, corrRes, leaveRes, holRes] = await Promise.all([
        apiFetch<{ timezone: string; records: any[] }>(`/attendance${qs}`),
        apiFetch<any[]>('/attendance/corrections'),
        apiFetch<any[]>('/leave'),
        apiFetch<any[]>('/holidays'),
      ]);
      setTimezone(attRes.timezone || 'Asia/Karachi');
      setRecords(attRes.records || []);
      setCorrections(corrRes || []);
      setLeaves(leaveRes || []);
      setHolidays(holRes || []);
    } catch (err: any) {
      toast.error(err.message || 'Failed to load attendance data.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAll();
  }, [dateFilter, user.id]);

  const handleClockIn = async () => {
    try {
      await apiFetch('/attendance/clock-in', { method: 'POST' });
      toast.success('Clocked in using server UTC clock.');
      loadAll();
    } catch (err: any) {
      toast.error(err.message);
    }
  };

  const handleClockOut = async () => {
    try {
      await apiFetch('/attendance/clock-out', { method: 'POST' });
      toast.success('Clocked out and working hours saved.');
      loadAll();
    } catch (err: any) {
      toast.error(err.message);
    }
  };

  const submitCorrection = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!corrTarget) return;
    try {
      await apiFetch('/attendance/corrections', {
        method: 'POST',
        body: JSON.stringify({
          attendance_id: corrTarget.id,
          requested_clock_in: corrForm.requested_clock_in,
          requested_clock_out: corrForm.requested_clock_out || null,
          reason: corrForm.reason,
        }),
      });
      toast.success('Attendance correction submitted for Admin review.');
      setCorrTarget(null);
      setCorrForm({ requested_clock_in: '', requested_clock_out: '', reason: '' });
      loadAll();
    } catch (err: any) {
      toast.error(err.message);
    }
  };

  const decideCorrection = async (id: string, decision: 'Approved' | 'Rejected') => {
    const notes = decision === 'Approved' ? 'Verified against team standup record and approved.' : 'Could not verify adjusted timestamp; original server timestamp retained.';
    try {
      await apiFetch(`/attendance/corrections/${id}/decision`, {
        method: 'PATCH',
        body: JSON.stringify({ decision, reviewer_notes: notes }),
      });
      toast.success(`Correction ${decision.toLowerCase()} and logged in audit trail.`);
      loadAll();
    } catch (err: any) {
      toast.error(err.message);
    }
  };

  const submitLeave = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/leave', { method: 'POST', body: JSON.stringify(leaveForm) });
      toast.success('Leave application submitted.');
      setLeaveForm({ leave_type: 'Sick Leave', start_date: '', end_date: '', reason: '' });
      loadAll();
    } catch (err: any) {
      toast.error(err.message);
    }
  };

  const decideLeave = async (id: string, decision: 'Approved' | 'Rejected') => {
    const feedback =
      decision === 'Approved'
        ? 'Approved with explicit attendance and weekly report exemption.'
        : 'Unable to approve for requested dates; please coordinate with your supervisor.';
    try {
      await apiFetch(`/leave/${id}/decision`, {
        method: 'PATCH',
        body: JSON.stringify({ decision, reviewer_feedback: feedback }),
      });
      toast.success(`Leave request ${decision.toLowerCase()}.`);
      loadAll();
    } catch (err: any) {
      toast.error(err.message);
    }
  };

  const createHoliday = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/holidays', { method: 'POST', body: JSON.stringify(holidayForm) });
      toast.success('Holiday added to company calendar.');
      setHolidayForm({ title: '', holiday_date: '', scope_type: 'All', description: '' });
      loadAll();
    } catch (err: any) {
      toast.error(err.message);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Attendance, Leave & Holidays"
        subtitle={`Official timestamps recorded in UTC on the server and displayed in ${timezone}.`}
        actions={
          isAdmin ? (
            <div className="flex items-center gap-2">
              <button
                onClick={async () => {
                  try {
                    const res = await apiFetch<{ date: string; missedCount: number; interns: string[] }>(
                      '/notifications/check-missed-reports',
                      { method: 'POST', body: JSON.stringify({}) }
                    );
                    if (res.missedCount === 0) {
                      toast.success(`All active interns have submitted reports for ${res.date}.`);
                    } else {
                      toast.success(`Sent ${res.missedCount} missed-report alert(s) for ${res.date}.`);
                    }
                  } catch (e: any) {
                    toast.error(e.message || 'Failed to check missed reports.');
                  }
                }}
                className="px-3.5 py-2 text-xs font-medium text-amber-700 bg-amber-50 border border-amber-200 rounded-lg hover:bg-amber-100 inline-flex items-center gap-1.5"
              >
                Check Missed Reports
              </button>
              <button
                onClick={() =>
                  downloadAuthorizedFile('/exports/attendance', 'vireleo-attendance.csv')
                    .then(() => toast.success('Attendance CSV exported.'))
                    .catch((e) => toast.error(e.message))
                }
                className="px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 inline-flex items-center gap-1.5"
              >
                <Download className="w-3.5 h-3.5" /> Export Attendance CSV
              </button>
            </div>
          ) : (
            <div className="flex items-center gap-2">
              <button onClick={handleClockIn} className="px-3.5 py-2 text-xs font-medium text-white bg-[#2563EB] hover:bg-[#1D4ED8] rounded-lg inline-flex items-center gap-1.5">
                <LogIn className="w-3.5 h-3.5" /> Clock In
              </button>
              <button onClick={handleClockOut} className="px-3.5 py-2 text-xs font-medium text-slate-800 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg inline-flex items-center gap-1.5">
                <LogOut className="w-3.5 h-3.5" /> Clock Out
              </button>
            </div>
          )
        }
      />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg">
          {[
            { id: 'attendance', label: `Daily Logs (${records.length})` },
            { id: 'corrections', label: `Corrections (${corrections.filter((c) => c.status === 'Pending').length})` },
            { id: 'leave', label: `Leave Requests (${leaves.filter((l) => l.status === 'Pending').length})` },
            { id: 'holidays', label: `Holidays (${holidays.length})` },
          ].map((t) => (
            <button
              key={t.id}
              onClick={() => setTab(t.id as any)}
              className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${tab === t.id ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
                }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {tab === 'attendance' && (
          <div className="flex items-center gap-2">
            <input
              type="date"
              value={dateFilter}
              onChange={(e) => setDateFilter(e.target.value)}
              className="px-3 py-1.5 text-xs bg-white border border-slate-200 rounded-lg"
            />
            {dateFilter && (
              <button onClick={() => setDateFilter('')} className="text-xs text-[#2563EB] hover:underline">
                Clear
              </button>
            )}
          </div>
        )}
      </div>

      {tab === 'attendance' && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          {loading ? (
            <div className="p-8 animate-pulse space-y-3">
              {[1, 2, 3].map((i) => <div key={i} className="h-10 bg-slate-100 rounded" />)}
            </div>
          ) : records.length === 0 ? (
            <EmptyState title="No attendance records found" description="Attendance entries will appear once interns clock in or leave/holidays are recorded." />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="bg-slate-50 text-xs text-slate-500 border-b border-slate-200">
                  <tr>
                    <th className="py-3 px-5 font-medium">Date</th>
                    {isAdmin && <th className="py-3 px-4 font-medium">Intern</th>}
                    <th className="py-3 px-4 font-medium">Clock In ({timezone.split('/')[1]})</th>
                    <th className="py-3 px-4 font-medium">Clock Out</th>
                    <th className="py-3 px-4 font-medium text-right">Duration</th>
                    <th className="py-3 px-4 font-medium">Status</th>
                    <th className="py-3 px-5 font-medium text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {records.map((r) => (
                    <tr key={r.id} className="hover:bg-slate-50/60">
                      <td className="py-3 px-5 font-mono text-xs text-slate-800">{r.work_date}</td>
                      {isAdmin && (
                        <td className="py-3 px-4">
                          <div className="flex items-center gap-2">
                            <Avatar name={r.intern_name} src={r.avatar_url} size="sm" />
                            <div>
                              <div className="text-xs font-medium text-slate-900">{r.intern_name}</div>
                              <div className="text-[11px] text-slate-500">{r.department_name || '—'}</div>
                            </div>
                          </div>
                        </td>
                      )}
                      <td className="py-3 px-4 font-mono text-xs text-slate-700 tabular-nums">
                        {formatTimeInTz(r.clock_in_utc, timezone)}
                      </td>
                      <td className="py-3 px-4 font-mono text-xs text-slate-700 tabular-nums">
                        {formatTimeInTz(r.clock_out_utc, timezone)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono text-xs text-slate-800 tabular-nums">
                        {formatMinutes(r.worked_minutes)}
                      </td>
                      <td className="py-3 px-4">
                        <StatusText status={r.status} />
                      </td>
                      <td className="py-3 px-5 text-right">
                        {!isAdmin && r.status !== 'Leave' && r.status !== 'Holiday' && (
                          <button
                            onClick={() => {
                              setCorrTarget(r);
                              setCorrForm({
                                requested_clock_in: r.clock_in_utc || `${r.work_date}T04:00:00.000Z`,
                                requested_clock_out: r.clock_out_utc || `${r.work_date}T12:00:00.000Z`,
                                reason: '',
                              });
                            }}
                            className="text-xs font-medium text-[#2563EB] hover:underline"
                          >
                            Request Correction
                          </button>
                        )}
                        {isAdmin && <span className="text-xs text-slate-400">{r.notes || '—'}</span>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {tab === 'corrections' && (
        <div className="bg-white border border-slate-200 rounded-xl divide-y divide-slate-100">
          {corrections.length === 0 ? (
            <EmptyState title="No attendance corrections" description="Any requested timestamp adjustments will appear here with original and requested values preserved." />
          ) : (
            corrections.map((c) => (
              <div key={c.id} className="p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
                <div className="space-y-1">
                  <div className="flex items-center gap-2.5 text-sm">
                    <span className="font-semibold text-slate-900">{c.intern_name}</span>
                    <span className="font-mono text-xs text-slate-500">· {c.work_date}</span>
                    <StatusText status={c.status} />
                  </div>
                  <div className="text-xs text-slate-600 font-mono">
                    Original: {formatTimeInTz(c.original_clock_in, timezone)} → {formatTimeInTz(c.original_clock_out, timezone)}
                    {'  |  '}
                    Requested: {formatTimeInTz(c.requested_clock_in, timezone)} → {formatTimeInTz(c.requested_clock_out, timezone)}
                  </div>
                  <p className="text-xs text-slate-700 pt-1">Reason: {c.reason}</p>
                  {c.reviewer_notes && (
                    <p className="text-xs text-slate-500">Reviewer ({c.reviewer_name}): {c.reviewer_notes}</p>
                  )}
                </div>
                {isAdmin && c.status === 'Pending' && (
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      onClick={() => decideCorrection(c.id, 'Approved')}
                      className="px-3 py-1.5 text-xs font-medium bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg inline-flex items-center gap-1"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" /> Approve
                    </button>
                    <button
                      onClick={() => decideCorrection(c.id, 'Rejected')}
                      className="px-3 py-1.5 text-xs font-medium border border-slate-200 text-red-700 hover:bg-red-50 rounded-lg inline-flex items-center gap-1"
                    >
                      <XCircle className="w-3.5 h-3.5" /> Reject
                    </button>
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      )}

      {tab === 'leave' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className={`${isAdmin ? 'lg:col-span-12' : 'lg:col-span-7'} bg-white border border-slate-200 rounded-xl divide-y divide-slate-100`}>
            {leaves.length === 0 ? (
              <EmptyState title="No leave applications" description="Approved leaves grant explicit attendance and weekly report exemptions without penalizing performance." />
            ) : (
              leaves.map((l) => (
                <div key={l.id} className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2 text-sm">
                      <span className="font-semibold text-slate-900">{l.intern_name}</span>
                      <span className="text-xs text-slate-500">· {l.leave_type}</span>
                      <StatusText status={l.status} />
                    </div>
                    <div className="text-xs font-mono text-slate-600">
                      {l.start_date} to {l.end_date}
                    </div>
                    <p className="text-xs text-slate-700">{l.reason}</p>
                    {l.reviewer_feedback && <p className="text-xs text-slate-500">Admin note: {l.reviewer_feedback}</p>}
                  </div>
                  {isAdmin && l.status === 'Pending' && (
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        onClick={() => decideLeave(l.id, 'Approved')}
                        className="px-3 py-1.5 text-xs font-medium bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg"
                      >
                        Approve Leave
                      </button>
                      <button
                        onClick={() => decideLeave(l.id, 'Rejected')}
                        className="px-3 py-1.5 text-xs font-medium border border-slate-200 text-red-700 hover:bg-red-50 rounded-lg"
                      >
                        Reject
                      </button>
                    </div>
                  )}
                </div>
              ))
            )}
          </div>

          {!isAdmin && (
            <form onSubmit={submitLeave} className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6 space-y-4 h-fit">
              <h3 className="font-display font-semibold text-base text-slate-900">Apply for Leave</h3>
              <p className="text-xs text-slate-500">
                Approved leaves automatically exempt your attendance and daily report requirement for those dates.
              </p>
              <div className="space-y-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Leave Type</label>
                  <select value={leaveForm.leave_type} onChange={(e) => setLeaveForm({ ...leaveForm, leave_type: e.target.value })} className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg">
                    <option value="Sick Leave">Sick Leave</option>
                    <option value="Academic Exam">Academic Exam</option>
                    <option value="Personal Emergency">Personal Emergency</option>
                    <option value="Casual Leave">Casual Leave</option>
                  </select>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Start Date</label>
                    <input type="date" required value={leaveForm.start_date} onChange={(e) => setLeaveForm({ ...leaveForm, start_date: e.target.value })} className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg" />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">End Date</label>
                    <input type="date" required value={leaveForm.end_date} onChange={(e) => setLeaveForm({ ...leaveForm, end_date: e.target.value })} className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg" />
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Reason</label>
                  <textarea required minLength={6} rows={3} value={leaveForm.reason} onChange={(e) => setLeaveForm({ ...leaveForm, reason: e.target.value })} placeholder="Briefly explain your leave request..." className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg" />
                </div>
              </div>
              <button type="submit" className="w-full py-2.5 bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-medium rounded-lg">
                Submit Leave Application
              </button>
            </form>
          )}
        </div>
      )}

      {tab === 'holidays' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className={`${isAdmin ? 'lg:col-span-7' : 'lg:col-span-12'} bg-white border border-slate-200 rounded-xl divide-y divide-slate-100`}>
            {holidays.map((h) => (
              <div key={h.id} className="p-5 flex items-center justify-between gap-4">
                <div>
                  <div className="flex items-center gap-2 text-sm">
                    <Clock className="w-4 h-4 text-[#2563EB]" />
                    <span className="font-semibold text-slate-900">{h.title}</span>
                    <span className="font-mono text-xs text-slate-500">· {h.holiday_date}</span>
                    <span className="text-xs text-slate-500">· Scope: {h.scope_type}</span>
                  </div>
                  <p className="text-xs text-slate-600 mt-1">{h.description}</p>
                </div>
                {isStrictAdmin && (
                  <button
                    onClick={async () => {
                      await apiFetch(`/holidays/${h.id}`, { method: 'DELETE' });
                      toast.success('Holiday deleted.');
                      loadAll();
                    }}
                    className="p-1.5 text-slate-400 hover:text-red-600 rounded-md"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                )}
              </div>
            ))}
          </div>

          {isStrictAdmin && (
            <form onSubmit={createHoliday} className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6 space-y-4 h-fit">
              <h3 className="font-display font-semibold text-base text-slate-900">Add Official Holiday</h3>
              <div className="space-y-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Holiday Title</label>
                  <input required value={holidayForm.title} onChange={(e) => setHolidayForm({ ...holidayForm, title: e.target.value })} placeholder="e.g., Independence Day" className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg" />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Date</label>
                    <input type="date" required value={holidayForm.holiday_date} onChange={(e) => setHolidayForm({ ...holidayForm, holiday_date: e.target.value })} className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg" />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Scope</label>
                    <select value={holidayForm.scope_type} onChange={(e) => setHolidayForm({ ...holidayForm, scope_type: e.target.value })} className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg">
                      <option value="All">All Interns</option>
                      <option value="Department">Department</option>
                      <option value="Batch">Batch</option>
                    </select>
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Description</label>
                  <textarea rows={2} value={holidayForm.description} onChange={(e) => setHolidayForm({ ...holidayForm, description: e.target.value })} className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg" />
                </div>
              </div>
              <button type="submit" className="w-full py-2.5 bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-medium rounded-lg inline-flex items-center justify-center gap-1.5">
                <Plus className="w-4 h-4" /> Add Holiday
              </button>
            </form>
          )}
        </div>
      )}

      {/* Intern Attendance Correction Modal */}
      {corrTarget && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4">
          <form onSubmit={submitCorrection} className="bg-white border border-slate-200 rounded-xl max-w-md w-full p-6 space-y-4 shadow-xl">
            <h3 className="font-display text-lg font-bold text-slate-900">Request Attendance Correction</h3>
            <p className="text-xs text-slate-500">
              Original values for <span className="font-mono">{corrTarget.work_date}</span> remain preserved in the audit trail.
            </p>
            <div className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Requested Clock-In (ISO UTC)</label>
                <input required value={corrForm.requested_clock_in} onChange={(e) => setCorrForm({ ...corrForm, requested_clock_in: e.target.value })} className="w-full px-3 py-2 text-xs font-mono border border-slate-200 rounded-lg" />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Requested Clock-Out (ISO UTC)</label>
                <input value={corrForm.requested_clock_out} onChange={(e) => setCorrForm({ ...corrForm, requested_clock_out: e.target.value })} className="w-full px-3 py-2 text-xs font-mono border border-slate-200 rounded-lg" />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Reason for Correction</label>
                <textarea required minLength={8} rows={3} value={corrForm.reason} onChange={(e) => setCorrForm({ ...corrForm, reason: e.target.value })} placeholder="Explain why the recorded timestamp needs review..." className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg" />
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setCorrTarget(null)} className="px-4 py-2 text-xs font-medium border border-slate-200 rounded-lg">Cancel</button>
              <button type="submit" className="px-4 py-2 text-xs font-medium text-white bg-[#2563EB] rounded-lg">Submit Request</button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
