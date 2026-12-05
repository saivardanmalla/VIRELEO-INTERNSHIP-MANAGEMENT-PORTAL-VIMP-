import React, { useState, useEffect } from 'react';
import {
  Users,
  CalendarCheck,
  CheckSquare,
  Award,
  ArrowRight,
  Download,
  FileText,
  Clock,
  AlertTriangle,
  ShieldCheck,
} from 'lucide-react';
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  PieChart,
  Pie,
  Cell,
} from 'recharts';
import { toast } from 'sonner';
import { apiFetch, downloadAuthorizedFile, formatDateTimeInTz } from '../lib/api';
import { NavTab, User } from '../types';
import { Avatar, PageHeader, StatusText } from '../components/Brand';

interface AdminDashboardProps {
  user: User;
  onNavigate: (tab: NavTab) => void;
}

const DONUT_COLORS = ['#7C3AED', '#2563EB', '#60A5FA', '#CBD5E1'];

export function AdminDashboard({ user, onNavigate }: AdminDashboardProps) {
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);

  const load = async () => {
    try {
      const res = await apiFetch('/dashboard/admin');
      setData(res);
    } catch (err: any) {
      toast.error(err.message || 'Failed to load dashboard metrics.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const handleExport = async (type: 'interns' | 'attendance' | 'performance') => {
    try {
      await downloadAuthorizedFile(`/exports/${type}`, `vireleo-${type}.csv`);
      toast.success(`Exported ${type} report to CSV.`);
    } catch (err: any) {
      toast.error(err.message || 'Export failed.');
    }
  };

  if (loading || !data) {
    return (
      <div className="space-y-6 animate-pulse">
        <div className="h-14 bg-slate-200/70 rounded-xl w-1/3" />
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-28 bg-white border border-slate-200 rounded-xl" />
          ))}
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-7 h-72 bg-white border border-slate-200 rounded-xl" />
          <div className="lg:col-span-5 h-72 bg-white border border-slate-200 rounded-xl" />
        </div>
      </div>
    );
  }

  const k = data.kpis;
  const dist = data.performanceDistribution || {};
  const totalDist = Math.max(1, Number(dist.totalReviews || 0));
  const donutData = [
    { name: 'Excellent (4.5 – 5.0)', value: Number(dist.excellent || 0), pct: Math.round(((dist.excellent || 0) / totalDist) * 100) },
    { name: 'Good (3.5 – 4.4)', value: Number(dist.good || 0), pct: Math.round(((dist.good || 0) / totalDist) * 100) },
    { name: 'Average (2.5 – 3.4)', value: Number(dist.average || 0), pct: Math.round(((dist.average || 0) / totalDist) * 100) },
    { name: 'Needs Improvement (< 2.5)', value: Number(dist.needsImprovement || 0), pct: Math.round(((dist.needsImprovement || 0) / totalDist) * 100) },
  ];

  const weeksPct = Math.min(100, Math.round((k.countedWeeks / Math.max(1, k.totalRequiredWeeks)) * 100));

  const actionQueue = [
    { label: 'Pending Account Approvals', count: k.pendingApprovals, tab: 'interns' as NavTab, icon: Users },
    { label: 'Three-Day Trials Awaiting Evaluation', count: k.pendingTrials, tab: 'trials' as NavTab, icon: ShieldCheck },
    { label: 'Weeks Ready for Final Counting', count: k.pendingWeeks, tab: 'weeks' as NavTab, icon: CheckSquare },
    { label: 'Daily Reports Pending Review', count: k.pendingReports, tab: 'reports' as NavTab, icon: FileText },
    { label: 'Pending Leave & Attendance Corrections', count: k.pendingLeaves + k.pendingCorrections, tab: 'attendance' as NavTab, icon: Clock },
    { label: 'Incomplete / Overdue Weeks', count: k.incompleteWeeks, tab: 'weeks' as NavTab, icon: AlertTriangle },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title={`Welcome back, ${user.full_name.split(' ')[0]}`}
        subtitle={`VIRELEO Operations Overview · ${data.today} (${data.timezone})`}
        actions={
          <>
            <button
              onClick={() => handleExport('attendance')}
              className="px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              Export Attendance CSV
            </button>
            <button
              onClick={() => onNavigate('weeks')}
              className="px-4 py-2 text-xs font-medium text-white bg-[#2563EB] hover:bg-[#1D4ED8] rounded-lg transition-colors inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              Review Weekly Submissions
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </>
        }
      />

      {/* Primary KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <button
          onClick={() => onNavigate('interns')}
          className="text-left bg-white border border-slate-200 rounded-xl p-5 hover:border-[#2563EB]/50 transition-colors"
        >
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Total Interns</span>
            <Users className="w-4 h-4 text-[#7C3AED]" />
          </div>
          <div className="mt-3 flex items-baseline justify-between gap-2">
            <span className="font-display text-3xl font-bold text-slate-900 tabular-nums">{k.totalInterns}</span>
            <span className="text-xs text-slate-500 tabular-nums">
              {k.activeInterns} active · {k.completedInternships} completed
            </span>
          </div>
        </button>

        <button
          onClick={() => onNavigate('attendance')}
          className="text-left bg-white border border-slate-200 rounded-xl p-5 hover:border-[#2563EB]/50 transition-colors"
        >
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Present Today ({data.timezone.split('/')[1]})</span>
            <CalendarCheck className="w-4 h-4 text-[#2563EB]" />
          </div>
          <div className="mt-3 flex items-baseline justify-between gap-2">
            <span className="font-display text-3xl font-bold text-slate-900 tabular-nums">{k.clockedInToday}</span>
            <span className="text-xs text-slate-500 tabular-nums">
              {k.clockedOutToday} clocked out · {k.lateArrivals} late total
            </span>
          </div>
        </button>

        <button
          onClick={() => onNavigate('reports')}
          className="text-left bg-white border border-slate-200 rounded-xl p-5 hover:border-[#2563EB]/50 transition-colors"
        >
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Accepted Reports</span>
            <CheckSquare className="w-4 h-4 text-emerald-600" />
          </div>
          <div className="mt-3 flex items-baseline justify-between gap-2">
            <span className="font-display text-3xl font-bold text-slate-900 tabular-nums">
              {k.acceptedReports}
              <span className="text-base font-normal text-slate-400"> / {k.totalReports}</span>
            </span>
            <span className="text-xs text-emerald-700 font-medium tabular-nums">{k.acceptanceRate}% accepted</span>
          </div>
        </button>

        <button
          onClick={() => onNavigate('performance')}
          className="text-left bg-white border border-slate-200 rounded-xl p-5 hover:border-[#2563EB]/50 transition-colors"
        >
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Avg. Performance</span>
            <Award className="w-4 h-4 text-[#7C3AED]" />
          </div>
          <div className="mt-3 flex items-baseline justify-between gap-2">
            <span className="font-display text-3xl font-bold text-slate-900 tabular-nums">
              {Number(k.avgPerformance).toFixed(2)}
              <span className="text-base font-normal text-slate-400"> / 5.0</span>
            </span>
            <span className="text-xs text-slate-500 truncate max-w-[140px]">
              {data.topPerformer ? `Top: ${data.topPerformer.name.split(' ')[0]}` : 'No scores yet'}
            </span>
          </div>
        </button>
      </div>

      {/* Attention Queue (Actionable Operations) */}
      <div className="bg-white border border-slate-200 rounded-xl p-5">
        <div className="flex items-center justify-between mb-4">
          <div>
            <h2 className="font-display text-sm font-semibold text-slate-900">Action Queue</h2>
            <p className="text-xs text-slate-500 mt-0.5">Items waiting for Administrator verification or sign-off</p>
          </div>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {actionQueue.map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.label}
                onClick={() => onNavigate(item.tab)}
                className="flex items-center justify-between gap-3 px-4 py-3 rounded-lg border border-slate-200/80 hover:border-[#2563EB] hover:bg-slate-50/70 transition-colors text-left"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <Icon className="w-4 h-4 text-slate-500 shrink-0" />
                  <span className="text-xs font-medium text-slate-700 truncate">{item.label}</span>
                </div>
                <span
                  className={`font-mono text-sm font-semibold tabular-nums shrink-0 ${
                    item.count > 0 ? 'text-[#2563EB]' : 'text-slate-400'
                  }`}
                >
                  {item.count}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Charts Row: Attendance Trend + Performance Distribution */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-6">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h2 className="font-display text-base font-semibold text-slate-900">Intern Attendance Trend</h2>
              <p className="text-xs text-slate-500 mt-0.5">Daily verified presence rate across active cohorts</p>
            </div>
            <button
              onClick={() => onNavigate('attendance')}
              className="text-xs font-medium text-[#2563EB] hover:underline"
            >
              View Attendance
            </button>
          </div>
          <div className="h-60">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={data.attendanceTrend} margin={{ top: 8, right: 12, left: -18, bottom: 0 }}>
                <defs>
                  <linearGradient id="attFill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#2563EB" stopOpacity={0.22} />
                    <stop offset="95%" stopColor="#7C3AED" stopOpacity={0.01} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                <XAxis dataKey="date" tick={{ fontSize: 12, fill: '#64748B' }} axisLine={false} tickLine={false} />
                <YAxis domain={[0, 100]} tickFormatter={(v) => `${v}%`} tick={{ fontSize: 12, fill: '#64748B' }} axisLine={false} tickLine={false} />
                <Tooltip
                  formatter={(value: any) => [`${value}%`, 'Attendance']}
                  contentStyle={{ borderRadius: 8, border: '1px solid #E2E8F0', fontSize: 12 }}
                />
                <Area
                  type="monotone"
                  dataKey="rate"
                  stroke="#4F46E5"
                  strokeWidth={2.5}
                  fill="url(#attFill)"
                  dot={{ r: 4, fill: '#FFFFFF', stroke: '#4F46E5', strokeWidth: 2 }}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6 flex flex-col justify-between">
          <div className="flex items-center justify-between mb-3">
            <div>
              <h2 className="font-display text-base font-semibold text-slate-900">Performance Overview</h2>
              <p className="text-xs text-slate-500 mt-0.5">Weighted evaluation scores across {dist.totalReviews || 0} scorecards</p>
            </div>
            <button onClick={() => onNavigate('performance')} className="text-xs font-medium text-[#2563EB] hover:underline">
              Details
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 items-center gap-4 my-auto">
            <div className="h-44 relative">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={donutData}
                    dataKey="value"
                    nameKey="name"
                    innerRadius={52}
                    outerRadius={74}
                    paddingAngle={2}
                  >
                    {donutData.map((_, idx) => (
                      <Cell key={idx} fill={DONUT_COLORS[idx % DONUT_COLORS.length]} />
                    ))}
                  </Pie>
                  <Tooltip contentStyle={{ borderRadius: 8, border: '1px solid #E2E8F0', fontSize: 12 }} />
                </PieChart>
              </ResponsiveContainer>
              <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
                <span className="font-display text-2xl font-bold text-slate-900 tabular-nums">
                  {Number(k.avgPerformance).toFixed(1)}
                </span>
                <span className="text-[11px] text-slate-500">out of 5.0</span>
              </div>
            </div>
            <div className="space-y-2.5 text-xs">
              {donutData.map((row, idx) => (
                <div key={row.name} className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className="w-2.5 h-2.5 rounded-full shrink-0"
                      style={{ backgroundColor: DONUT_COLORS[idx] }}
                    />
                    <span className="text-slate-600 truncate">{row.name}</span>
                  </div>
                  <span className="font-mono font-semibold text-slate-900 tabular-nums">{row.pct}%</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Program Progress + Document Issuance Summary */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-6 bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="font-display text-base font-semibold text-slate-900">Counted Internship Weeks</h2>
              <p className="text-xs text-slate-500 mt-0.5">Cumulative verified weeks across all registered interns</p>
            </div>
            <button onClick={() => onNavigate('weeks')} className="text-xs font-medium text-[#2563EB] hover:underline">
              Week Engine
            </button>
          </div>
          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs font-medium">
              <span className="text-slate-700 tabular-nums">
                {k.countedWeeks} of {k.totalRequiredWeeks} total cohort weeks counted
              </span>
              <span className="font-mono font-semibold text-slate-900 tabular-nums">{weeksPct}%</span>
            </div>
            <div className="h-2.5 bg-slate-100 rounded-full overflow-hidden">
              <div
                className="h-full bg-gradient-to-r from-[#2563EB] to-[#7C3AED] rounded-full transition-all"
                style={{ width: `${weeksPct}%` }}
              />
            </div>
          </div>
          <div className="pt-3 border-t border-slate-100 grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
            {(data.departmentBreakdown || []).map((dept: any) => (
              <div key={dept.department}>
                <div className="text-slate-500 truncate">{dept.department}</div>
                <div className="font-mono font-semibold text-slate-900 mt-0.5 tabular-nums">
                  {dept.interns} interns · {dept.avgScore || '—'}
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="lg:col-span-6 bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="font-display text-base font-semibold text-slate-900">Document Governance</h2>
              <p className="text-xs text-slate-500 mt-0.5">Official PDF Offer Letters and QR-verified Certificates</p>
            </div>
            <button onClick={() => onNavigate('documents')} className="text-xs font-medium text-[#2563EB] hover:underline">
              Manage Documents
            </button>
          </div>
          <div className="grid grid-cols-3 gap-4 pt-1">
            <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200/70">
              <div className="text-xs text-slate-500">Offer Letters</div>
              <div className="font-display text-2xl font-bold text-slate-900 mt-1 tabular-nums">{k.issuedOfferLetters}</div>
              <div className="text-[11px] text-emerald-700 mt-0.5">Active PDFs</div>
            </div>
            <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200/70">
              <div className="text-xs text-slate-500">Certificates</div>
              <div className="font-display text-2xl font-bold text-slate-900 mt-1 tabular-nums">{k.issuedCertificates}</div>
              <div className="text-[11px] text-[#2563EB] mt-0.5">QR Verified</div>
            </div>
            <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200/70">
              <div className="text-xs text-slate-500">Revoked</div>
              <div className="font-display text-2xl font-bold text-slate-900 mt-1 tabular-nums">{k.revokedDocuments}</div>
              <div className="text-[11px] text-slate-500 mt-0.5">Audited history</div>
            </div>
          </div>
          <div className="pt-2 flex items-center justify-between text-xs text-slate-500">
            <span>Top Performer: <strong className="text-slate-900">{data.topPerformer ? `${data.topPerformer.name} (${data.topPerformer.score} / 5)` : '—'}</strong></span>
            <button onClick={() => handleExport('interns')} className="text-[#2563EB] hover:underline font-medium">
              Download Intern Roster CSV
            </button>
          </div>
        </div>
      </div>

      {/* Recent Intern Activity Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between">
          <h2 className="font-display text-base font-semibold text-slate-900">Recent Submission Activity</h2>
          <button onClick={() => onNavigate('reports')} className="text-xs font-medium text-[#2563EB] hover:underline">
            View All Reports
          </button>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50/80 text-xs text-slate-500 border-b border-slate-200">
              <tr>
                <th className="py-3 px-6 font-medium">Intern</th>
                <th className="py-3 px-4 font-medium">Activity</th>
                <th className="py-3 px-4 font-medium">Status</th>
                <th className="py-3 px-6 font-medium text-right">Updated ({data.timezone.split('/')[1]})</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {(data.recentActivity || []).map((row: any) => (
                <tr key={row.id} className="hover:bg-slate-50/60 transition-colors">
                  <td className="py-3 px-6">
                    <div className="flex items-center gap-2.5">
                      <Avatar name={row.intern_name} src={row.avatar_url} size="sm" />
                      <span className="font-medium text-slate-900">{row.intern_name}</span>
                    </div>
                  </td>
                  <td className="py-3 px-4 text-slate-700">{row.activity}</td>
                  <td className="py-3 px-4">
                    <StatusText status={row.status} />
                  </td>
                  <td className="py-3 px-6 text-right font-mono text-xs text-slate-500 tabular-nums">
                    {formatDateTimeInTz(row.timestamp, data.timezone)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
