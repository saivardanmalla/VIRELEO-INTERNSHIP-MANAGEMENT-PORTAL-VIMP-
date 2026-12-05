export type UserRole = 'ADMIN' | 'INTERN' | 'SUPERVISOR';

export interface User {
  id: string;
  full_name: string;
  email: string;
  role: UserRole;
  account_status: 'Pending Approval' | 'Active' | 'Suspended' | 'Deactivated';
  phone: string;
  avatar_url: string;
  impersonator_admin_id?: string | null;
}

export interface InternProfile {
  user_id: string;
  employee_code: string;
  department_id: string | null;
  batch_id: string | null;
  department_name?: string;
  batch_name?: string;
  internship_role: string;
  supervisor_id?: string | null;
  supervisor_name: string;
  university: string;
  github_url: string;
  linkedin_url: string;
  start_date: string;
  end_date: string;
  required_weeks: number;
  counted_weeks: number;
  trial_status: 'In Trial' | 'Awaiting Evaluation' | 'Approved' | 'Not Approved';
  trial_day: number;
  lifecycle_status: 'Active' | 'Completed' | 'Extended' | 'Withdrawn' | 'Terminated';
  lifecycle_notes?: string;
  previous_end_date?: string | null;
}

export interface InternListItem extends InternProfile {
  id: string;
  full_name: string;
  email: string;
  account_status: User['account_status'];
  phone: string;
  avatar_url: string;
  created_at: string;
  latest_score: number | null;
}

export interface Department {
  id: string;
  name: string;
  code: string;
  description: string;
  lead_name: string;
  intern_count: number;
}

export interface Batch {
  id: string;
  name: string;
  start_date: string;
  end_date: string;
  required_weeks: number;
  status: string;
  intern_count: number;
}

export interface ChecklistItem {
  key: string;
  label: string;
  satisfied: boolean;
  exempted: boolean;
  statusText: string;
  reason?: string;
}

export interface WeekEvaluation {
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

export interface NotificationItem {
  id: string;
  title: string;
  message: string;
  category: string;
  link_tab: string;
  is_read: number;
  created_at: string;
}

export type NavTab =
  | 'dashboard'
  | 'interns'
  | 'attendance'
  | 'reports'
  | 'weeks'
  | 'trials'
  | 'performance'
  | 'documents'
  | 'announcements'
  | 'audit'
  | 'settings'
  | 'profile';
