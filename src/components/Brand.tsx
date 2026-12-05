import React, { useState } from 'react';
import {
  CheckCircle2,
  Clock,
  AlertTriangle,
  XCircle,
  MinusCircle,
  ShieldCheck,
} from 'lucide-react';

export function VireleoLogo({ compact = false, dark = true }: { compact?: boolean; dark?: boolean }) {
  return (
    <div className="flex items-center gap-2.5 select-none">
      <svg
        width="32"
        height="32"
        viewBox="0 0 36 36"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className="shrink-0"
        aria-hidden="true"
      >
        <defs>
          <linearGradient id="vrl-grad" x1="4" y1="4" x2="32" y2="32" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#38BDF8" />
            <stop offset="52%" stopColor="#2563EB" />
            <stop offset="100%" stopColor="#7C3AED" />
          </linearGradient>
        </defs>
        <path
          d="M5.5 7.5L15.4 28.5C16.3 30.4 19.7 30.4 20.6 28.5L30.5 7.5H24.6L18 22.1L11.4 7.5H5.5Z"
          fill="url(#vrl-grad)"
        />
        <path d="M18 14.5L21.5 7.5H14.5L18 14.5Z" fill="#93C5FD" fillOpacity="0.85" />
      </svg>
      {!compact && (
        <div className="min-w-0">
          <div
            className={`font-display font-bold tracking-tight text-lg leading-none ${
              dark ? 'text-white' : 'text-[#0F172A]'
            }`}
          >
            VIRELEO
          </div>
          <div
            className={`text-[11px] font-medium mt-0.5 truncate ${
              dark ? 'text-slate-400' : 'text-slate-500'
            }`}
          >
            Internship Portal
          </div>
        </div>
      )}
    </div>
  );
}

export function Avatar({
  name,
  src,
  size = 'md',
}: {
  name: string;
  src?: string | null;
  size?: 'sm' | 'md' | 'lg';
}) {
  const [failed, setFailed] = useState(false);
  const dims =
    size === 'sm' ? 'w-8 h-8 text-xs' : size === 'lg' ? 'w-12 h-12 text-base' : 'w-9 h-9 text-xs';
  const initials = name
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase())
    .join('');

  if (src && !failed) {
    return (
      <img
        src={src}
        alt={name}
        referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
        className={`${dims} rounded-full object-cover border border-slate-200 shrink-0 bg-slate-100`}
      />
    );
  }

  return (
    <div
      className={`${dims} rounded-full bg-[#0F172A] text-white font-display font-semibold flex items-center justify-center shrink-0`}
      aria-label={name}
    >
      {initials || 'V'}
    </div>
  );
}

/**
 * Unboxed semantic status indicator with icon + explicit text label (no hue-only signaling, no garish candy pills).
 */
export function StatusText({ status }: { status: string }) {
  const s = (status || '').toLowerCase();

  let color = 'text-slate-600';
  let Icon = MinusCircle;

  if (
    ['active', 'present', 'approved', 'accepted', 'approved / counted', 'valid', 'issued', 'verified', 'completed', 'clocked in'].includes(s)
  ) {
    color = 'text-emerald-700';
    Icon = s === 'valid' || s === 'verified' ? ShieldCheck : CheckCircle2;
  } else if (
    ['pending', 'pending approval', 'pending review', 'awaiting evaluation', 'in trial', 'in progress', 'submitted', 'in review', 'late', 'correction pending', 'extended', 'draft', 'leave'].includes(s)
  ) {
    color = s === 'late' || s === 'correction pending' || s === 'awaiting evaluation' || s === 'pending approval' ? 'text-amber-700' : 'text-blue-700';
    Icon = s === 'late' ? AlertTriangle : Clock;
  } else if (
    ['needs revision', 'incomplete', 'overdue'].includes(s)
  ) {
    color = 'text-amber-700';
    Icon = AlertTriangle;
  } else if (
    ['rejected', 'not approved', 'suspended', 'deactivated', 'revoked', 'absent', 'terminated', 'withdrawn', 'invalid'].includes(s)
  ) {
    color = 'text-red-700';
    Icon = XCircle;
  }

  return (
    <span className={`inline-flex items-center gap-1.5 text-xs font-medium whitespace-nowrap ${color}`}>
      <Icon className="w-3.5 h-3.5 shrink-0" />
      <span>{status}</span>
    </span>
  );
}

export function EmptyState({
  title,
  description,
  action,
}: {
  title: string;
  description: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="bg-white border border-slate-200 rounded-xl p-10 text-center">
      <h3 className="font-display text-base font-semibold text-slate-900">{title}</h3>
      <p className="text-sm text-slate-500 mt-1.5 max-w-md mx-auto leading-relaxed">{description}</p>
      {action && <div className="mt-5 flex justify-center">{action}</div>}
    </div>
  );
}

export function PageHeader({
  title,
  subtitle,
  actions,
}: {
  title: string;
  subtitle?: string;
  actions?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-5 border-b border-slate-200/80">
      <div>
        <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 text-balance">
          {title}
        </h1>
        {subtitle && <p className="text-sm text-slate-500 mt-1 max-w-2xl">{subtitle}</p>}
      </div>
      {actions && <div className="flex items-center gap-2.5 flex-wrap shrink-0">{actions}</div>}
    </div>
  );
}
