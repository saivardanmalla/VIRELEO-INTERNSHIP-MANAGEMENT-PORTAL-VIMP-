import React, { useState, useEffect } from 'react';
import {
  LogIn,
  LogOut,
  CheckCircle2,
  AlertCircle,
  Download,
  ArrowRight,
  Clock,
  FileText,
  Award,
  Megaphone,
} from 'lucide-react';
import { toast } from 'sonner';
import { apiFetch, downloadAuthorizedFile, formatMinutes, formatTimeInTz } from '../lib/api';
import { NavTab, User } from '../types';
import { StatusText } from '../components/Brand';

interface InternDashboardProps {
  user: User;
  onNavigate: (tab: NavTab) => void;
}

export function InternDashboard({ user, onNavigate }: InternDashboardProps) {
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [clockBusy, setClockBusy] = useState(false);
  const [liveTime, setLiveTime] = useState('');

  const load = async () => {
    try {
      const res = await apiFetch('/dashboard/intern');
      setData(res);
    } catch (err: any) {
      toast.error(err.message || 'Failed to load intern dashboard.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, [user.id]);

  // Display live company timezone clock (note: official timestamps are always computed on server)
  useEffect(() => {
    const tz = data?.timezone || 'Asia/Karachi';
    const updateClock = () => {
      setLiveTime(
        new Intl.DateTimeFormat('en-US', {
          timeZone: tz,
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
          hour12: true,
        }).format(new Date())
      );
    };
    updateClock();
    const id = setInterval(updateClock, 1000);
    return () => clearInterval(id);
  }, [data?.timezone]);

  const handleClockIn = async () => {
    setClockBusy(true);
    try {
      await apiFetch('/attendance/clock-in', { method: 'POST' });
      toast.success('Clocked in successfully using official server time.');
      await load();
    } catch (err: any) {
      toast.error(err.message || 'Clock-in failed.');
    } finally {
      setClockBusy(false);
    }
  };

  const handleClockOut = async () => {
    setClockBusy(true);
    try {
      await apiFetch('/attendance/clock-out', { method: 'POST' });
      toast.success('Clocked out successfully. Working duration recorded.');
      await load();
    } catch (err: any) {
      toast.error(err.message || 'Clock-out failed.');
    } finally {
      setClockBusy(false);
    }
  };

  if (loading || !data) {
    return (
      <div className="space-y-6 animate-pulse">
        <div className="h-40 bg-slate-200 rounded-xl" />
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-24 bg-white border border-slate-200 rounded-xl" />
          ))}
        </div>
      </div>
    );
  }

  const p = data.profile || {};
  const att = data.todayAttendance;
  const evalData = data.activeWeekEval;
  const perf = data.latestPerf;
  const weeksPct = Math.min(100, Math.round(((p.counted_weeks || 0) / Math.max(1, p.required_weeks || 8)) * 100));

  return (
    <div className="space-y-6">
      {/* Architectural Welcome Hero Banner with Measured Scrim */}
      <section className="relative rounded-xl overflow-hidden bg-[#0B1120] text-white min-h-[164px] flex items-center">
        <img
          src="/src/assets/images/vireleo_hq_banner_1796027865315.jpg"
          alt="VIRELEO Headquarters"
          referrerPolicy="no-referrer"
          className="absolute inset-0 w-full h-full object-cover object-center opacity-55"
        />
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-gradient-to-r from-[#080E1E]/95 via-[#0F172A]/85 to-[#1E3A8A]/55"
        />
        <div className="relative z-10 p-6 sm:p-8 flex flex-col md:flex-row md:items-center justify-between gap-6 w-full">
          <div className="space-y-2 max-w-2xl">
            <div className="text-xs text-blue-200 font-medium">
              {p.department_name || 'VIRELEO Program'} · {p.batch_name || 'Active Cohort'} · {data.today}
            </div>
            <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-balance">
              Welcome back, {user.full_name.split(' ')[0]}
            </h1>
            <p className="text-sm text-slate-200/90 leading-relaxed">
              {p.trial_status === 'In Trial' || p.trial_status === 'Awaiting Evaluation'
                ? `You are in your Three-Day Trial (Day ${p.trial_day} of 3 · ${p.trial_status}). Focus on punctual attendance and clear daily evidence.`
                : data.reportsStats?.revisions > 0
                ? `You have ${data.reportsStats.revisions} daily report awaiting revision with reviewer feedback.`
                : `Track your PKT attendance, daily progress logs, and Week ${evalData?.weekNumber || p.counted_weeks + 1} mandatory deliverables in one place.`}
            </p>
          </div>
          <div className="flex items-center gap-2.5 shrink-0">
            <button
              onClick={() => onNavigate('reports')}
              className="px-4 py-2.5 bg-white text-[#0F172A] hover:bg-slate-100 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap"
            >
              Submit Daily Report
            </button>
            <button
              onClick={() => onNavigate('weeks')}
              className="px-4 py-2.5 bg-white/12 hover:bg-white/20 text-white border border-white/20 text-xs font-medium rounded-lg transition-colors whitespace-nowrap"
            >
              Weekly Checklist
            </button>
          </div>
        </div>
      </section>

      {/* 4 KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="text-xs font-medium text-slate-500">Attendance Rate</div>
          <div className="mt-2 flex items-baseline justify-between">
            <span className="font-display text-3xl font-bold text-slate-900 tabular-nums">
              {data.attendanceSummary?.attendanceRate ?? 100}%
            </span>
            <span className="text-xs text-slate-500 font-mono tabular-nums">
              {formatMinutes(data.attendanceSummary?.totalMinutes || 0)} logged
            </span>
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="text-xs font-medium text-slate-500">Accepted Daily Reports</div>
          <div className="mt-2 flex items-baseline justify-between">
            <span className="font-display text-3xl font-bold text-slate-900 tabular-nums">
              {data.reportsStats?.accepted ?? 0}
              <span className="text-base font-normal text-slate-400"> / {data.reportsStats?.total ?? 0}</span>
            </span>
            <span className="text-xs text-amber-700 font-medium tabular-nums">
              {data.reportsStats?.revisions ? `${data.reportsStats.revisions} revision due` : 'All clear'}
            </span>
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="text-xs font-medium text-slate-500">Performance Score</div>
          <div className="mt-2 flex items-baseline justify-between">
            <span className="font-display text-3xl font-bold text-slate-900 tabular-nums">
              {perf ? Number(perf.weighted_score).toFixed(2) : '—'}
              <span className="text-base font-normal text-slate-400"> / 5.0</span>
            </span>
            <span className="text-xs text-slate-500 truncate max-w-[120px]">
              {perf ? perf.period_label.split(' ')[0] : 'Pending review'}
            </span>
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Counted Weeks</span>
            <span className="font-mono text-slate-900 tabular-nums">{weeksPct}%</span>
          </div>
          <div className="mt-2 font-display text-3xl font-bold text-slate-900 tabular-nums">
            {p.counted_weeks ?? 0}
            <span className="text-base font-normal text-slate-400"> / {p.required_weeks ?? 8} Weeks</span>
          </div>
          <div className="mt-2.5 h-1.5 bg-slate-100 rounded-full overflow-hidden">
            <div className="h-full bg-[#2563EB] rounded-full" style={{ width: `${weeksPct}%` }} />
          </div>
        </div>
      </div>

      {/* Main 3-Column Operational Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Live Server-Clock Attendance Console */}
        <div className="lg:col-span-4 bg-white border border-slate-200 rounded-xl p-6 flex flex-col justify-between space-y-5">
          <div>
            <div className="flex items-center justify-between">
              <h2 className="font-display text-base font-semibold text-slate-900">Today&apos;s Attendance</h2>
              <span className="text-xs font-mono text-slate-500">{data.timezone}</span>
            </div>
            <div className="mt-4 py-4 px-4 rounded-lg bg-slate-50 border border-slate-200/80 text-center">
              <div className="text-xs text-slate-500">{data.today}</div>
              <div className="font-mono text-3xl font-bold text-slate-900 mt-1 tabular-nums">{liveTime}</div>
              <div className="mt-2 flex justify-center">
                <StatusText status={att ? att.status : 'Not Started'} />
              </div>
              {att?.clock_in_utc && (
                <div className="mt-2 text-xs text-slate-500 font-mono tabular-nums">
                  In: {formatTimeInTz(att.clock_in_utc, data.timezone)}
                  {att.clock_out_utc ? ` · Out: ${formatTimeInTz(att.clock_out_utc, data.timezone)}` : ''}
                </div>
              )}
            </div>
          </div>

          <div className="space-y-2.5">
            <button
              onClick={handleClockIn}
              disabled={clockBusy || Boolean(att?.clock_in_utc)}
              className="w-full py-2.5 px-4 bg-[#2563EB] hover:bg-[#1D4ED8] disabled:bg-slate-200 disabled:text-slate-500 text-white text-sm font-medium rounded-lg transition-colors flex items-center justify-center gap-2"
            >
              <LogIn className="w-4 h-4" />
              {att?.clock_in_utc ? 'Clocked In Today' : 'Clock In Now'}
            </button>
            <button
              onClick={handleClockOut}
              disabled={clockBusy || !att?.clock_in_utc || Boolean(att?.clock_out_utc)}
              className="w-full py-2.5 px-4 bg-white border border-slate-200 hover:bg-slate-50 disabled:opacity-50 text-slate-800 text-sm font-medium rounded-lg transition-colors flex items-center justify-center gap-2"
            >
              <LogOut className="w-4 h-4" />
              {att?.clock_out_utc ? 'Shift Completed' : 'Clock Out'}
            </button>
            <div className="pt-2 border-t border-slate-100 flex items-center justify-between text-xs text-slate-500">
              <span>Office Hours ({data.officeHours.start} – {data.officeHours.end} PKT)</span>
              <button onClick={() => onNavigate('attendance')} className="text-[#2563EB] hover:underline font-medium">
                History
              </button>
            </div>
          </div>
        </div>

        {/* Current Week Mandatory Checklist */}
        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between mb-1">
              <h2 className="font-display text-base font-semibold text-slate-900">
                {evalData ? `Week ${evalData.weekNumber} Mandatory Checklist` : 'Weekly Deliverables'}
              </h2>
              <button onClick={() => onNavigate('weeks')} className="text-xs font-medium text-[#2563EB] hover:underline">
                Open Workspace
              </button>
            </div>
            <p className="text-xs text-slate-500 mb-4">
              {data.activeWeekRecord
                ? `${data.activeWeekRecord.title} · Status: ${data.activeWeekRecord.status}`
                : 'No active weekly task pack assigned yet.'}
            </p>

            {evalData ? (
              <div className="divide-y divide-slate-100">
                {evalData.checklist.map((item: any) => (
                  <div key={item.key} className="py-2.5 flex items-center justify-between gap-3 text-xs">
                    <div className="flex items-center gap-2 min-w-0">
                      {item.satisfied ? (
                        <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                      ) : (
                        <AlertCircle className="w-4 h-4 text-amber-600 shrink-0" />
                      )}
                      <span className={`truncate ${item.satisfied ? 'text-slate-700' : 'text-slate-900 font-medium'}`}>
                        {item.label}
                      </span>
                    </div>
                    <span className={`shrink-0 font-medium ${item.satisfied ? 'text-emerald-700' : 'text-amber-700'}`}>
                      {item.statusText}
                    </span>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-sm text-slate-500 py-8 text-center">
                Your weekly deliverables will appear here once assigned.
              </p>
            )}
          </div>

          {evalData && evalData.missingItems.length > 0 && (
            <div className="mt-4 pt-3 border-t border-slate-100 text-xs text-slate-600">
              <span className="font-semibold text-slate-800">{evalData.missingItems.length} remaining requirement(s)</span> before Week {evalData.weekNumber} can be counted.
            </div>
          )}
        </div>

        {/* Performance Breakdown + Documents */}
        <div className="lg:col-span-3 space-y-6">
          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3.5">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-sm font-semibold text-slate-900">Performance Dimensions</h2>
              <button onClick={() => onNavigate('performance')} className="text-xs text-[#2563EB] hover:underline">
                View
              </button>
            </div>
            {perf ? (
              <div className="space-y-2.5 text-xs">
                {[
                  ['Task Completion', perf.task_completion],
                  ['Punctuality', perf.punctuality],
                  ['Technical Quality', perf.technical_quality],
                  ['Communication', perf.communication],
                ].map(([label, score]: any) => (
                  <div key={label} className="space-y-1">
                    <div className="flex justify-between">
                      <span className="text-slate-600">{label}</span>
                      <span className="font-mono font-semibold text-slate-900 tabular-nums">{Number(score).toFixed(1)}</span>
                    </div>
                    <div className="h-1.5 bg-slate-100 rounded-full overflow-hidden">
                      <div className="h-full bg-[#2563EB] rounded-full" style={{ width: `${(Number(score) / 5) * 100}%` }} />
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-xs text-slate-500">Your first performance scorecard will appear after Admin evaluation.</p>
            )}
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-sm font-semibold text-slate-900">Official Documents</h2>
              <button onClick={() => onNavigate('documents')} className="text-xs text-[#2563EB] hover:underline">
                All
              </button>
            </div>
            <div className="space-y-2 text-xs">
              {data.offerLetter ? (
                <button
                  onClick={() =>
                    downloadAuthorizedFile(`/offer-letters/${data.offerLetter.id}/pdf`, `VIRELEO-Offer-${data.offerLetter.reference_number}.pdf`)
                      .then(() => toast.success('Offer letter downloaded.'))
                      .catch((e) => toast.error(e.message))
                  }
                  className="w-full flex items-center justify-between p-2.5 rounded-lg border border-slate-200 hover:bg-slate-50 transition-colors text-left"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <FileText className="w-4 h-4 text-[#2563EB] shrink-0" />
                    <div className="min-w-0">
                      <div className="font-medium text-slate-900 truncate">Offer Letter PDF</div>
                      <div className="text-[11px] font-mono text-slate-500">{data.offerLetter.reference_number}</div>
                    </div>
                  </div>
                  <Download className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                </button>
              ) : (
                <div className="text-slate-500 py-1">Offer Letter available after trial approval.</div>
              )}

              {data.certificate && (
                <button
                  onClick={() =>
                    downloadAuthorizedFile(`/certificates/${data.certificate.id}/pdf`, `VIRELEO-Certificate-${data.certificate.certificate_id}.pdf`)
                      .then(() => toast.success('Certificate PDF downloaded.'))
                      .catch((e) => toast.error(e.message))
                  }
                  className="w-full flex items-center justify-between p-2.5 rounded-lg border border-slate-200 hover:bg-slate-50 transition-colors text-left"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <Award className="w-4 h-4 text-[#7C3AED] shrink-0" />
                    <div className="min-w-0">
                      <div className="font-medium text-slate-900 truncate">Completion Certificate</div>
                      <div className="text-[11px] font-mono text-slate-500">{data.certificate.certificate_id}</div>
                    </div>
                  </div>
                  <Download className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                </button>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Announcements Strip */}
      {(data.announcements || []).length > 0 && (
        <div className="bg-white border border-slate-200 rounded-xl p-6">
          <div className="flex items-center justify-between mb-4">
            <div className="flex items-center gap-2">
              <Megaphone className="w-4 h-4 text-[#2563EB]" />
              <h2 className="font-display text-base font-semibold text-slate-900">Latest Announcements</h2>
            </div>
            <button onClick={() => onNavigate('announcements')} className="text-xs font-medium text-[#2563EB] hover:underline inline-flex items-center gap-1">
              Announcements & Library <ArrowRight className="w-3 h-3" />
            </button>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {data.announcements.slice(0, 2).map((a: any) => (
              <div key={a.id} className="p-4 rounded-lg bg-slate-50 border border-slate-200/70">
                <div className="flex items-center justify-between gap-2 text-xs text-slate-500">
                  <span>{a.audience_type} Announcement</span>
                  <span className="font-mono">{a.publish_date}</span>
                </div>
                <h3 className="font-display font-semibold text-sm text-slate-900 mt-1">{a.title}</h3>
                <p className="text-xs text-slate-600 mt-1.5 leading-relaxed">{a.content}</p>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
