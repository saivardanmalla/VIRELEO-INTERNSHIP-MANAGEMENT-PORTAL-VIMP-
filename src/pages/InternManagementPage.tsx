import React, { useState, useEffect } from 'react';
import {
  Search,
  UserPlus,
  Eye,
  CheckCircle2,
  Ban,
  SlidersHorizontal,
  Building2,
  CalendarRange,
  Plus,
  Trash2,
  Download,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { apiFetch, downloadAuthorizedFile } from '../lib/api';
import { Batch, Department, InternListItem, User } from '../types';
import { Avatar, EmptyState, PageHeader, StatusText } from '../components/Brand';

interface InternManagementPageProps {
  user: User;
  onPreviewIntern: (internId: string) => void;
}

export function InternManagementPage({ user, onPreviewIntern }: InternManagementPageProps) {
  const isAdmin = user.role === 'ADMIN';
  const [subTab, setSubTab] = useState<'interns' | 'departments' | 'batches' | 'mentors'>('interns');
  const [interns, setInterns] = useState<InternListItem[]>([]);
  const [departments, setDepartments] = useState<Department[]>([]);
  const [batches, setBatches] = useState<Batch[]>([]);
  const [supervisors, setSupervisors] = useState<Array<{ id: string; full_name: string; email: string; phone: string; account_status: string; assigned_count: number }>>([]);
  const [newMentor, setNewMentor] = useState({ full_name: '', email: '', password: '', phone: '' });
  const [loading, setLoading] = useState(true);

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [deptFilter, setDeptFilter] = useState('');

  // Modals / drawers
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [selectedIntern, setSelectedIntern] = useState<InternListItem | null>(null);
  const [statusAction, setStatusAction] = useState<{ intern: InternListItem; nextStatus: 'Active' | 'Suspended' } | null>(null);
  const [statusReason, setStatusReason] = useState('');

  // Create intern form
  const [newIntern, setNewIntern] = useState({
    full_name: '',
    email: '',
    password: '',
    phone: '',
    university: '',
    department_id: '',
    batch_id: '',
    internship_role: 'Full-Stack Engineering Intern',
    required_weeks: 8,
  });

  // Department & Batch create forms
  const [newDept, setNewDept] = useState({ name: '', code: '', lead_name: '', description: '' });
  const [newBatch, setNewBatch] = useState({ name: '', start_date: '2026-12-01', end_date: '2027-01-29', required_weeks: 8 });

  // Selected intern edit state
  const [editProfile, setEditProfile] = useState<any>(null);
  const [lifecycleForm, setLifecycleForm] = useState({ lifecycle_status: 'Active', new_end_date: '', reason: '' });

  const loadAll = async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (search.trim()) qs.set('search', search.trim());
      if (statusFilter) qs.set('status', statusFilter);
      if (deptFilter) qs.set('departmentId', deptFilter);

      const [intRes, deptRes, batchRes, supRes] = await Promise.all([
        apiFetch<InternListItem[]>(`/interns?${qs.toString()}`),
        apiFetch<Department[]>('/departments'),
        apiFetch<Batch[]>('/batches'),
        isAdmin ? apiFetch<any[]>('/supervisors').catch(() => []) : Promise.resolve([]),
      ]);
      setInterns(intRes);
      setDepartments(deptRes);
      setBatches(batchRes);
      setSupervisors(supRes);
    } catch (err: any) {
      toast.error(err.message || 'Failed to load intern directory.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const t = setTimeout(loadAll, 180);
    return () => clearTimeout(t);
  }, [search, statusFilter, deptFilter]);

  const openManageDrawer = (intern: InternListItem) => {
    setSelectedIntern(intern);
    setEditProfile({
      internship_role: intern.internship_role || '',
      department_id: intern.department_id || '',
      batch_id: intern.batch_id || '',
      start_date: intern.start_date || '',
      end_date: intern.end_date || '',
      required_weeks: intern.required_weeks || 8,
      supervisor_id: intern.supervisor_id || '',
      supervisor_name: intern.supervisor_name || 'Tariq Mansoor',
    });
    setLifecycleForm({
      lifecycle_status: intern.lifecycle_status,
      new_end_date: intern.end_date || '',
      reason: '',
    });
  };

  const handleCreateIntern = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/interns', { method: 'POST', body: JSON.stringify(newIntern) });
      toast.success('Intern account created and Three-Day Trial initialized.');
      setShowCreateModal(false);
      setNewIntern({
        full_name: '',
        email: '',
        password: '',
        phone: '',
        university: '',
        department_id: '',
        batch_id: '',
        internship_role: 'Full-Stack Engineering Intern',
        required_weeks: 8,
      });
      loadAll();
    } catch (err: any) {
      toast.error(err.message);
    }
  };

  const handleStatusDecision = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!statusAction) return;
    try {
      await apiFetch(`/interns/${statusAction.intern.id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ account_status: statusAction.nextStatus, reason: statusReason }),
      });
      toast.success(`Account updated to ${statusAction.nextStatus}.`);
      setStatusAction(null);
      setStatusReason('');
      loadAll();
    } catch (err: any) {
      toast.error(err.message);
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedIntern) return;
    try {
      await apiFetch(`/interns/${selectedIntern.id}/profile`, {
        method: 'PATCH',
        body: JSON.stringify({
          ...editProfile,
          department_id: editProfile.department_id || null,
          batch_id: editProfile.batch_id || null,
        }),
      });
      toast.success('Intern assignment and dates updated.');
      loadAll();
    } catch (err: any) {
      toast.error(err.message);
    }
  };

  const handleSaveLifecycle = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedIntern) return;
    try {
      await apiFetch(`/interns/${selectedIntern.id}/lifecycle`, {
        method: 'PATCH',
        body: JSON.stringify(lifecycleForm),
      });
      toast.success(`Internship lifecycle updated to ${lifecycleForm.lifecycle_status}.`);
      setSelectedIntern(null);
      loadAll();
    } catch (err: any) {
      toast.error(err.message);
    }
  };

  const handleCreateDept = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/departments', { method: 'POST', body: JSON.stringify(newDept) });
      toast.success('Department created.');
      setNewDept({ name: '', code: '', lead_name: '', description: '' });
      loadAll();
    } catch (err: any) {
      toast.error(err.message);
    }
  };

  const handleCreateBatch = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/batches', { method: 'POST', body: JSON.stringify(newBatch) });
      toast.success('Cohort batch created.');
      setNewBatch({ name: '', start_date: '2026-12-01', end_date: '2027-01-29', required_weeks: 8 });
      loadAll();
    } catch (err: any) {
      toast.error(err.message);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Interns, Departments & Batches"
        subtitle="Approve registrations, assign cohorts, manage internship lifecycles, and inspect any intern's live workspace."
        actions={
          <>
            <button
              onClick={() =>
                downloadAuthorizedFile('/exports/interns', 'vireleo-interns.csv')
                  .then(() => toast.success('Intern roster exported.'))
                  .catch((e) => toast.error(e.message))
              }
              className="px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              Export CSV
            </button>
            {isAdmin && (
              <button
                onClick={() => setShowCreateModal(true)}
                className="px-4 py-2 text-xs font-medium text-white bg-[#2563EB] hover:bg-[#1D4ED8] rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap"
              >
                <UserPlus className="w-3.5 h-3.5" />
                Add Intern
              </button>
            )}
          </>
        }
      />

      {/* Segmented Sub-Navigation */}
      <div className="inline-flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg">
        {[
          { id: 'interns', label: `Intern Directory (${interns.length})` },
          ...(isAdmin
            ? [
              { id: 'mentors', label: `Mentors (${supervisors.length})` },
              { id: 'departments', label: `Departments (${departments.length})` },
              { id: 'batches', label: `Cohort Batches (${batches.length})` },
            ]
            : []),
        ].map((tab) => (
          <button
            key={tab.id}
            onClick={() => setSubTab(tab.id as any)}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${subTab === tab.id ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
              }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {subTab === 'interns' && (
        <div className="space-y-4">
          {/* Filter Toolbar */}
          <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col sm:flex-row gap-3 items-stretch sm:items-center justify-between">
            <div className="relative flex-1 max-w-md">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search by name, email, university, or code..."
                className="w-full pl-9 pr-3 py-2 text-sm border border-slate-200 rounded-lg focus:border-[#2563EB] outline-none"
              />
            </div>
            <div className="flex items-center gap-2.5 flex-wrap">
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                aria-label="Filter by account status"
                className="px-3 py-2 text-xs font-medium bg-white border border-slate-200 rounded-lg text-slate-700"
              >
                <option value="">All Statuses</option>
                <option value="Pending Approval">Pending Approval</option>
                <option value="Active">Active</option>
                <option value="Suspended">Suspended</option>
                <option value="Deactivated">Deactivated</option>
              </select>
              <select
                value={deptFilter}
                onChange={(e) => setDeptFilter(e.target.value)}
                aria-label="Filter by department"
                className="px-3 py-2 text-xs font-medium bg-white border border-slate-200 rounded-lg text-slate-700"
              >
                <option value="">All Departments</option>
                {departments.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {loading ? (
            <div className="bg-white border border-slate-200 rounded-xl p-8 animate-pulse space-y-3">
              {[1, 2, 3, 4].map((i) => (
                <div key={i} className="h-12 bg-slate-100 rounded" />
              ))}
            </div>
          ) : interns.length === 0 ? (
            <EmptyState
              title="No matching interns found"
              description="Adjust your search or status filters, or add a new intern to the cohort."
            />
          ) : (
            <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="bg-slate-50 text-xs text-slate-500 border-b border-slate-200">
                    <tr>
                      <th className="py-3 px-5 font-medium">Intern</th>
                      <th className="py-3 px-4 font-medium">Role & Department</th>
                      <th className="py-3 px-4 font-medium">Account</th>
                      <th className="py-3 px-4 font-medium">Trial / Lifecycle</th>
                      <th className="py-3 px-4 font-medium text-right">Weeks</th>
                      <th className="py-3 px-4 font-medium text-right">Score</th>
                      <th className="py-3 px-5 font-medium text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {interns.map((intern) => (
                      <tr key={intern.id} className="hover:bg-slate-50/70 transition-colors">
                        <td className="py-3.5 px-5">
                          <div className="flex items-center gap-3">
                            <Avatar name={intern.full_name} src={intern.avatar_url} size="sm" />
                            <div className="min-w-0">
                              <div className="font-medium text-slate-900 truncate">{intern.full_name}</div>
                              <div className="text-xs text-slate-500 truncate">
                                <span className="font-mono">{intern.employee_code}</span> · {intern.university || intern.email}
                              </div>
                            </div>
                          </div>
                        </td>
                        <td className="py-3.5 px-4">
                          <div className="text-xs font-medium text-slate-800">{intern.internship_role}</div>
                          <div className="text-xs text-slate-500">
                            {intern.department_name || 'Unassigned'} · {intern.batch_name || 'No batch'}
                          </div>
                        </td>
                        <td className="py-3.5 px-4">
                          <StatusText status={intern.account_status} />
                        </td>
                        <td className="py-3.5 px-4">
                          <div className="space-y-0.5">
                            <StatusText status={intern.trial_status} />
                            <div className="text-[11px] text-slate-500">{intern.lifecycle_status}</div>
                          </div>
                        </td>
                        <td className="py-3.5 px-4 text-right font-mono text-xs text-slate-800 tabular-nums">
                          {intern.counted_weeks} / {intern.required_weeks}
                        </td>
                        <td className="py-3.5 px-4 text-right font-mono text-xs font-semibold text-slate-900 tabular-nums">
                          {intern.latest_score ? `${intern.latest_score.toFixed(2)}` : '—'}
                        </td>
                        <td className="py-3.5 px-5 text-right">
                          <div className="inline-flex items-center gap-1.5">
                            {intern.account_status === 'Pending Approval' && (
                              <button
                                onClick={() => {
                                  setStatusAction({ intern, nextStatus: 'Active' });
                                  setStatusReason('Verified university credentials and approved for three-day trial.');
                                }}
                                className="px-2.5 py-1.5 text-xs font-medium bg-emerald-600 hover:bg-emerald-700 text-white rounded-md inline-flex items-center gap-1 whitespace-nowrap"
                              >
                                <CheckCircle2 className="w-3.5 h-3.5" />
                                Approve
                              </button>
                            )}
                            {intern.account_status === 'Active' && (
                              <button
                                onClick={() => onPreviewIntern(intern.id)}
                                title="Open live Intern Portal as this intern"
                                className="px-2.5 py-1.5 text-xs font-medium text-[#2563EB] hover:bg-blue-50 rounded-md inline-flex items-center gap-1 whitespace-nowrap"
                              >
                                <Eye className="w-3.5 h-3.5" />
                                Preview
                              </button>
                            )}
                            <button
                              onClick={() => openManageDrawer(intern)}
                              className="px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 rounded-md inline-flex items-center gap-1 whitespace-nowrap"
                            >
                              <SlidersHorizontal className="w-3.5 h-3.5" />
                              Manage
                            </button>
                            {intern.account_status === 'Active' && (
                              <button
                                onClick={() => {
                                  setStatusAction({ intern, nextStatus: 'Suspended' });
                                  setStatusReason('');
                                }}
                                title="Suspend account"
                                className="p-1.5 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded-md"
                              >
                                <Ban className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {subTab === 'departments' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl divide-y divide-slate-100">
            {departments.map((d) => (
              <div key={d.id} className="p-5 flex items-start justify-between gap-4">
                <div>
                  <div className="flex items-center gap-2">
                    <Building2 className="w-4 h-4 text-[#2563EB]" />
                    <h3 className="font-display font-semibold text-sm text-slate-900">{d.name}</h3>
                    <span className="text-xs font-mono text-slate-400">· {d.code}</span>
                  </div>
                  <p className="text-xs text-slate-600 mt-1">{d.description}</p>
                  <div className="text-xs text-slate-500 mt-2">
                    Lead: {d.lead_name || 'Unassigned'} · <span className="font-mono">{d.intern_count}</span> interns
                  </div>
                </div>
                <button
                  onClick={async () => {
                    await apiFetch(`/departments/${d.id}`, { method: 'DELETE' });
                    toast.success('Department removed.');
                    loadAll();
                  }}
                  className="p-1.5 text-slate-400 hover:text-red-600 rounded-md"
                  aria-label={`Delete ${d.name}`}
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            ))}
          </div>

          <form onSubmit={handleCreateDept} className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6 space-y-4 h-fit">
            <h3 className="font-display font-semibold text-base text-slate-900">Create Department</h3>
            <div className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Department Name</label>
                <input
                  required
                  value={newDept.name}
                  onChange={(e) => setNewDept({ ...newDept, name: e.target.value })}
                  placeholder="e.g., Data Engineering"
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Code</label>
                  <input
                    required
                    value={newDept.code}
                    onChange={(e) => setNewDept({ ...newDept, code: e.target.value })}
                    placeholder="DATA-ENG"
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Lead Name</label>
                  <input
                    value={newDept.lead_name}
                    onChange={(e) => setNewDept({ ...newDept, lead_name: e.target.value })}
                    placeholder="Department Lead"
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Description</label>
                <textarea
                  rows={3}
                  value={newDept.description}
                  onChange={(e) => setNewDept({ ...newDept, description: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                />
              </div>
            </div>
            <button type="submit" className="w-full py-2.5 bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-medium rounded-lg inline-flex items-center justify-center gap-1.5">
              <Plus className="w-4 h-4" /> Create Department
            </button>
          </form>
        </div>
      )}

      {subTab === 'batches' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl divide-y divide-slate-100">
            {batches.map((b) => (
              <div key={b.id} className="p-5 flex items-center justify-between gap-4">
                <div>
                  <div className="flex items-center gap-2">
                    <CalendarRange className="w-4 h-4 text-[#7C3AED]" />
                    <h3 className="font-display font-semibold text-sm text-slate-900">{b.name}</h3>
                    <StatusText status={b.status} />
                  </div>
                  <div className="text-xs text-slate-500 mt-1.5 font-mono">
                    {b.start_date} → {b.end_date} · {b.required_weeks} required weeks · {b.intern_count} interns
                  </div>
                </div>
              </div>
            ))}
          </div>

          <form onSubmit={handleCreateBatch} className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6 space-y-4 h-fit">
            <h3 className="font-display font-semibold text-base text-slate-900">Create Cohort Batch</h3>
            <div className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Batch Name</label>
                <input
                  required
                  value={newBatch.name}
                  onChange={(e) => setNewBatch({ ...newBatch, name: e.target.value })}
                  placeholder="e.g., Spring 2027 Cohort"
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Start Date</label>
                  <input
                    type="date"
                    required
                    value={newBatch.start_date}
                    onChange={(e) => setNewBatch({ ...newBatch, start_date: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">End Date</label>
                  <input
                    type="date"
                    required
                    value={newBatch.end_date}
                    onChange={(e) => setNewBatch({ ...newBatch, end_date: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Required Counted Weeks</label>
                <input
                  type="number"
                  min={1}
                  max={52}
                  value={newBatch.required_weeks}
                  onChange={(e) => setNewBatch({ ...newBatch, required_weeks: Number(e.target.value) })}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                />
              </div>
            </div>
            <button type="submit" className="w-full py-2.5 bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-medium rounded-lg">
              Create Batch
            </button>
          </form>
        </div>
      )}

      {/* Create Intern Modal */}
      {showCreateModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4">
          <form onSubmit={handleCreateIntern} className="bg-white border border-slate-200 rounded-xl max-w-lg w-full p-6 space-y-4 shadow-xl">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-lg font-bold text-slate-900">Add & Onboard Intern</h3>
              <button type="button" onClick={() => setShowCreateModal(false)} className="p-1 text-slate-400 hover:text-slate-700">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-700 mb-1">Full Name</label>
                <input required value={newIntern.full_name} onChange={(e) => setNewIntern({ ...newIntern, full_name: e.target.value })} className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg" />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Email</label>
                <input type="email" required value={newIntern.email} onChange={(e) => setNewIntern({ ...newIntern, email: e.target.value })} className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg" />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Initial Password (8+ chars)</label>
                <input type="password" required minLength={8} value={newIntern.password} onChange={(e) => setNewIntern({ ...newIntern, password: e.target.value })} className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg" />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Department</label>
                <select value={newIntern.department_id} onChange={(e) => setNewIntern({ ...newIntern, department_id: e.target.value })} className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg">
                  <option value="">Select department</option>
                  {departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Batch</label>
                <select value={newIntern.batch_id} onChange={(e) => setNewIntern({ ...newIntern, batch_id: e.target.value })} className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg">
                  <option value="">Select batch</option>
                  {batches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Internship Role</label>
                <input required value={newIntern.internship_role} onChange={(e) => setNewIntern({ ...newIntern, internship_role: e.target.value })} className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg" />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">University</label>
                <input value={newIntern.university} onChange={(e) => setNewIntern({ ...newIntern, university: e.target.value })} className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg" />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setShowCreateModal(false)} className="px-4 py-2 text-xs font-medium text-slate-700 border border-slate-200 rounded-lg">
                Cancel
              </button>
              <button type="submit" className="px-4 py-2 text-xs font-medium text-white bg-[#2563EB] hover:bg-[#1D4ED8] rounded-lg">
                Create Intern Account
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Account Status Confirmation Modal */}
      {statusAction && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4">
          <form onSubmit={handleStatusDecision} className="bg-white border border-slate-200 rounded-xl max-w-md w-full p-6 space-y-4 shadow-xl">
            <h3 className="font-display text-lg font-bold text-slate-900">
              {statusAction.nextStatus === 'Active' ? 'Approve Intern Account' : 'Suspend Intern Account'}
            </h3>
            <p className="text-sm text-slate-600">
              Confirm status change for <strong>{statusAction.intern.full_name}</strong> to <strong>{statusAction.nextStatus}</strong>. This decision is recorded in the audit log.
            </p>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Audit Reason (required)</label>
              <textarea
                required
                minLength={3}
                rows={3}
                value={statusReason}
                onChange={(e) => setStatusReason(e.target.value)}
                placeholder="State the basis for this account status change..."
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setStatusAction(null)} className="px-4 py-2 text-xs font-medium border border-slate-200 rounded-lg">
                Cancel
              </button>
              <button
                type="submit"
                className={`px-4 py-2 text-xs font-medium text-white rounded-lg ${statusAction.nextStatus === 'Active' ? 'bg-emerald-600 hover:bg-emerald-700' : 'bg-red-600 hover:bg-red-700'
                  }`}
              >
                Confirm {statusAction.nextStatus}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Intern Profile & Lifecycle Drawer */}
      {selectedIntern && editProfile && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 flex justify-end">
          <div className="bg-white w-full max-w-lg h-full overflow-y-auto p-6 space-y-6 shadow-2xl">
            <div className="flex items-start justify-between pb-4 border-b border-slate-200">
              <div className="flex items-center gap-3">
                <Avatar name={selectedIntern.full_name} src={selectedIntern.avatar_url} size="lg" />
                <div>
                  <h3 className="font-display text-lg font-bold text-slate-900">{selectedIntern.full_name}</h3>
                  <div className="text-xs text-slate-500">
                    {selectedIntern.email} · <span className="font-mono">{selectedIntern.employee_code}</span>
                  </div>
                </div>
              </div>
              <button onClick={() => setSelectedIntern(null)} className="p-1 text-slate-400 hover:text-slate-700">
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveProfile} className="space-y-4">
              <h4 className="font-display text-sm font-semibold text-slate-900">Assignment & Program Dates</h4>
              <div className="grid grid-cols-2 gap-3">
                <div className="col-span-2">
                  <label className="block text-xs font-medium text-slate-700 mb-1">Internship Role</label>
                  <input value={editProfile.internship_role} onChange={(e) => setEditProfile({ ...editProfile, internship_role: e.target.value })} className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg" />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Department</label>
                  <select value={editProfile.department_id} onChange={(e) => setEditProfile({ ...editProfile, department_id: e.target.value })} className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg">
                    <option value="">Unassigned</option>
                    {departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Batch</label>
                  <select value={editProfile.batch_id} onChange={(e) => setEditProfile({ ...editProfile, batch_id: e.target.value })} className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg">
                    <option value="">Unassigned</option>
                    {batches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Start Date</label>
                  <input type="date" value={editProfile.start_date} onChange={(e) => setEditProfile({ ...editProfile, start_date: e.target.value })} className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg" />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">End Date</label>
                  <input type="date" value={editProfile.end_date} onChange={(e) => setEditProfile({ ...editProfile, end_date: e.target.value })} className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg" />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Required Weeks</label>
                  <input type="number" min={1} max={52} value={editProfile.required_weeks} onChange={(e) => setEditProfile({ ...editProfile, required_weeks: Number(e.target.value) })} className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg" />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Assigned Mentor / Supervisor</label>
                  <select
                    value={editProfile.supervisor_id || ''}
                    onChange={(e) => {
                      const supId = e.target.value;
                      const found = supervisors.find((s) => s.id === supId);
                      setEditProfile({
                        ...editProfile,
                        supervisor_id: supId || null,
                        supervisor_name: found ? found.full_name : editProfile.supervisor_name,
                      });
                    }}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
                  >
                    <option value="">Unassigned / Custom Name</option>
                    {supervisors.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.full_name} ({s.assigned_count} interns)
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <button type="submit" className="w-full py-2 bg-[#0F172A] hover:bg-slate-800 text-white text-xs font-medium rounded-lg">
                Save Assignment Changes
              </button>
            </form>

            <form onSubmit={handleSaveLifecycle} className="pt-5 border-t border-slate-200 space-y-4">
              <div>
                <h4 className="font-display text-sm font-semibold text-slate-900">Internship Lifecycle Decision</h4>
                <p className="text-xs text-slate-500 mt-0.5">
                  Counted weeks: <span className="font-mono font-semibold text-slate-900">{selectedIntern.counted_weeks} / {selectedIntern.required_weeks}</span>. Reaching end date never auto-completes an internship.
                </p>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Lifecycle Status</label>
                  <select value={lifecycleForm.lifecycle_status} onChange={(e) => setLifecycleForm({ ...lifecycleForm, lifecycle_status: e.target.value })} className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg">
                    <option value="Active">Active</option>
                    <option value="Completed">Completed</option>
                    <option value="Extended">Extended</option>
                    <option value="Withdrawn">Withdrawn</option>
                    <option value="Terminated">Terminated</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Updated End Date (if extended)</label>
                  <input type="date" value={lifecycleForm.new_end_date} onChange={(e) => setLifecycleForm({ ...lifecycleForm, new_end_date: e.target.value })} className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg" />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Formal Decision Reason (required)</label>
                <textarea required minLength={4} rows={2} value={lifecycleForm.reason} onChange={(e) => setLifecycleForm({ ...lifecycleForm, reason: e.target.value })} placeholder="Document final completion, extension, or exit rationale..." className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg" />
              </div>
              <button type="submit" className="w-full py-2 bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-medium rounded-lg">
                Record Lifecycle Decision
              </button>
            </form>
          </div>
        </div>
      )}

      {subTab === 'mentors' && isAdmin && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              try {
                await apiFetch('/supervisors', { method: 'POST', body: JSON.stringify(newMentor) });
                toast.success('Mentor account created.');
                setNewMentor({ full_name: '', email: '', password: '', phone: '' });
                loadAll();
              } catch (err: any) {
                toast.error(err.message);
              }
            }}
            className="bg-white border border-slate-200 rounded-xl p-5 space-y-3 h-fit"
          >
            <h3 className="font-display text-sm font-semibold text-slate-900">Add Mentor / Supervisor</h3>
            <p className="text-xs text-slate-500">
              Mentors can review daily reports, attendance corrections, leave requests, weekly counts, trials, and performance for their assigned interns.
            </p>
            <input
              required
              placeholder="Full Name"
              value={newMentor.full_name}
              onChange={(e) => setNewMentor({ ...newMentor, full_name: e.target.value })}
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
            />
            <input
              required
              type="email"
              placeholder="mentor@vireleo.com"
              value={newMentor.email}
              onChange={(e) => setNewMentor({ ...newMentor, email: e.target.value })}
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
            />
            <input
              required
              type="password"
              minLength={8}
              placeholder="Temporary Password (8+ chars)"
              value={newMentor.password}
              onChange={(e) => setNewMentor({ ...newMentor, password: e.target.value })}
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
            />
            <input
              placeholder="Phone (optional)"
              value={newMentor.phone}
              onChange={(e) => setNewMentor({ ...newMentor, phone: e.target.value })}
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
            />
            <button type="submit" className="w-full py-2 bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-medium rounded-lg">
              Create Mentor Account
            </button>
          </form>

          <div className="lg:col-span-2 bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200">
              <h3 className="font-display text-sm font-semibold text-slate-900">Active Mentors & Supervisors</h3>
            </div>
            {supervisors.length === 0 ? (
              <EmptyState title="No mentors created yet" description="Create a Mentor account to delegate intern reviews." />
            ) : (
              <div className="divide-y divide-slate-100">
                {supervisors.map((s) => (
                  <div key={s.id} className="px-5 py-3.5 flex items-center justify-between gap-4">
                    <div>
                      <p className="text-sm font-medium text-slate-900">{s.full_name}</p>
                      <p className="text-xs text-slate-500">{s.email}{s.phone ? ` • ${s.phone}` : ''}</p>
                    </div>
                    <div className="flex items-center gap-3">
                      <span className="text-xs font-mono text-slate-600 bg-slate-100 px-2.5 py-1 rounded-md">
                        {s.assigned_count} assigned
                      </span>
                      <StatusText status={s.account_status} />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
