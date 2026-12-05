import React, { useState, useEffect } from 'react';
import {
  LayoutDashboard,
  Users,
  CalendarClock,
  FileText,
  Layers,
  Award,
  BarChart3,
  FolderCheck,
  Megaphone,
  Shield,
  Settings,
  UserCircle,
  Bell,
  Menu,
  X,
  LogOut,
  ChevronLeft,
  ChevronRight,
  ArrowLeftRight,
  CheckCheck,
  Search,
} from 'lucide-react';
import { User, NavTab, NotificationItem } from '../types';
import { VireleoLogo, Avatar } from './Brand';
import { apiFetch, formatDateTimeInTz } from '../lib/api';

interface LayoutProps {
  user: User;
  activeTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
  onLogout: () => void;
  onReturnAdmin?: () => void;
  onOpenVerify: () => void;
  children: React.ReactNode;
}

interface NavItem {
  id: NavTab;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  section?: 'primary' | 'system';
}

const ADMIN_NAV: NavItem[] = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard, section: 'primary' },
  { id: 'interns', label: 'Interns & Cohorts', icon: Users, section: 'primary' },
  { id: 'attendance', label: 'Attendance & Leave', icon: CalendarClock, section: 'primary' },
  { id: 'reports', label: 'Daily Reports', icon: FileText, section: 'primary' },
  { id: 'weeks', label: 'Weekly Tasks & Counting', icon: Layers, section: 'primary' },
  { id: 'trials', label: 'Three-Day Trials', icon: Shield, section: 'primary' },
  { id: 'performance', label: 'Performance', icon: BarChart3, section: 'primary' },
  { id: 'documents', label: 'Offers & Certificates', icon: FolderCheck, section: 'primary' },
  { id: 'announcements', label: 'Announcements & Library', icon: Megaphone, section: 'primary' },
  { id: 'audit', label: 'Audit Logs', icon: Award, section: 'system' },
  { id: 'settings', label: 'System Settings', icon: Settings, section: 'system' },
];

const SUPERVISOR_NAV: NavItem[] = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard, section: 'primary' },
  { id: 'interns', label: 'Assigned Interns', icon: Users, section: 'primary' },
  { id: 'attendance', label: 'Attendance & Leave', icon: CalendarClock, section: 'primary' },
  { id: 'reports', label: 'Daily Reports', icon: FileText, section: 'primary' },
  { id: 'weeks', label: 'Weekly Tasks & Counting', icon: Layers, section: 'primary' },
  { id: 'trials', label: 'Three-Day Trials', icon: Shield, section: 'primary' },
  { id: 'performance', label: 'Performance', icon: BarChart3, section: 'primary' },
  { id: 'announcements', label: 'Announcements & Library', icon: Megaphone, section: 'primary' },
  { id: 'profile', label: 'My Profile & Security', icon: UserCircle, section: 'system' },
];

const INTERN_NAV: NavItem[] = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard, section: 'primary' },
  { id: 'attendance', label: 'My Attendance & Leave', icon: CalendarClock, section: 'primary' },
  { id: 'reports', label: 'Daily Reports', icon: FileText, section: 'primary' },
  { id: 'weeks', label: 'Weekly Tasks & Demo', icon: Layers, section: 'primary' },
  { id: 'performance', label: 'Performance & Trial', icon: BarChart3, section: 'primary' },
  { id: 'documents', label: 'My Documents', icon: FolderCheck, section: 'primary' },
  { id: 'announcements', label: 'Announcements & Library', icon: Megaphone, section: 'primary' },
  { id: 'profile', label: 'My Profile & Security', icon: UserCircle, section: 'system' },
];

export function Layout({
  user,
  activeTab,
  onSelectTab,
  onLogout,
  onReturnAdmin,
  onOpenVerify,
  children,
}: LayoutProps) {
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [quickJump, setQuickJump] = useState('');

  const navItems =
    user.role === 'ADMIN'
      ? ADMIN_NAV
      : user.role === 'SUPERVISOR'
        ? SUPERVISOR_NAV
        : INTERN_NAV;
  const primaryItems = navItems.filter((n) => n.section === 'primary');
  const systemItems = navItems.filter((n) => n.section === 'system');
  const activeNav = navItems.find((n) => n.id === activeTab) || navItems[0];

  const loadNotifications = async () => {
    try {
      const data = await apiFetch<{ unreadCount: number; items: NotificationItem[] }>('/notifications');
      setNotifications(data.items || []);
      setUnreadCount(data.unreadCount || 0);
    } catch {
      // Ignore transient refresh failure
    }
  };

  useEffect(() => {
    loadNotifications();
    const timer = setInterval(loadNotifications, 45_000);
    return () => clearInterval(timer);
  }, [user.id]);

  const markRead = async (item: NotificationItem) => {
    if (!item.is_read) {
      await apiFetch(`/notifications/${item.id}/read`, { method: 'PATCH' }).catch(() => { });
      setNotifications((prev) => prev.map((n) => (n.id === item.id ? { ...n, is_read: 1 } : n)));
      setUnreadCount((c) => Math.max(0, c - 1));
    }
    setNotifOpen(false);
    const validTab = navItems.find((n) => n.id === item.link_tab);
    if (validTab) onSelectTab(validTab.id);
  };

  const markAllRead = async () => {
    await apiFetch('/notifications/read-all', { method: 'POST' }).catch(() => { });
    setNotifications((prev) => prev.map((n) => ({ ...n, is_read: 1 })));
    setUnreadCount(0);
  };

  const filteredJumpItems = quickJump.trim()
    ? navItems.filter((n) => n.label.toLowerCase().includes(quickJump.trim().toLowerCase()))
    : [];

  const renderSidebarContent = (isMobile = false) => (
    <div className="flex flex-col h-full bg-[#0B1120] text-slate-200 relative overflow-hidden">
      {/* Subtle architectural indigo glow at bottom of sidebar matching VIRELEO identity */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -bottom-24 -left-16 w-72 h-72 rounded-full bg-gradient-to-tr from-[#2563EB]/25 via-[#7C3AED]/20 to-transparent blur-3xl"
      />

      <div className="px-4 h-16 flex items-center justify-between border-b border-white/8 shrink-0">
        <VireleoLogo compact={!isMobile && collapsed} dark />
        {isMobile ? (
          <button
            onClick={() => setMobileOpen(false)}
            className="p-2 text-slate-400 hover:text-white rounded-lg"
            aria-label="Close navigation menu"
          >
            <X className="w-5 h-5" />
          </button>
        ) : (
          <button
            onClick={() => setCollapsed((c) => !c)}
            className="p-1.5 text-slate-400 hover:text-white rounded-md hover:bg-white/5 transition-colors"
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          >
            {collapsed ? <ChevronRight className="w-4 h-4" /> : <ChevronLeft className="w-4 h-4" />}
          </button>
        )}
      </div>

      <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-5 relative z-10" aria-label="Main navigation">
        <div>
          {(!collapsed || isMobile) && (
            <div className="px-3 mb-2 text-[11px] font-medium tracking-wider text-slate-400">
              {user.role === 'ADMIN' ? 'Admin workspace' : 'Intern workspace'}
            </div>
          )}
          <div className="space-y-1">
            {primaryItems.map((item) => {
              const Icon = item.icon;
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  onClick={() => {
                    onSelectTab(item.id);
                    if (isMobile) setMobileOpen(false);
                  }}
                  title={collapsed && !isMobile ? item.label : undefined}
                  className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors whitespace-nowrap ${isActive
                      ? 'bg-[#2563EB] text-white shadow-sm'
                      : 'text-slate-300 hover:bg-white/6 hover:text-white'
                    }`}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  {(!collapsed || isMobile) && <span className="truncate">{item.label}</span>}
                </button>
              );
            })}
          </div>
        </div>

        <div className="pt-3 border-t border-white/8">
          {(!collapsed || isMobile) && (
            <div className="px-3 mb-2 text-[11px] font-medium tracking-wider text-slate-400">
              System
            </div>
          )}
          <div className="space-y-1">
            {systemItems.map((item) => {
              const Icon = item.icon;
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  onClick={() => {
                    onSelectTab(item.id);
                    if (isMobile) setMobileOpen(false);
                  }}
                  title={collapsed && !isMobile ? item.label : undefined}
                  className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors whitespace-nowrap ${isActive
                      ? 'bg-[#2563EB] text-white shadow-sm'
                      : 'text-slate-300 hover:bg-white/6 hover:text-white'
                    }`}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  {(!collapsed || isMobile) && <span className="truncate">{item.label}</span>}
                </button>
              );
            })}
          </div>
        </div>
      </nav>

      <div className="p-3 border-t border-white/8 relative z-10 space-y-1">
        {(!collapsed || isMobile) && (
          <button
            onClick={onOpenVerify}
            className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-medium text-slate-400 hover:text-white hover:bg-white/5 transition-colors whitespace-nowrap"
          >
            <Award className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">Verify Certificate</span>
          </button>
        )}
        <button
          onClick={onLogout}
          className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-medium text-slate-300 hover:text-white hover:bg-white/8 transition-colors whitespace-nowrap"
        >
          <LogOut className="w-3.5 h-3.5 shrink-0" />
          {(!collapsed || isMobile) && <span>Sign Out</span>}
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex bg-[#F6F8FC] text-[#0F172A]">
      {/* Desktop Sidebar */}
      <aside
        className={`hidden lg:block shrink-0 sticky top-0 h-screen transition-all duration-200 ${collapsed ? 'w-[72px]' : 'w-[256px]'
          }`}
      >
        {renderSidebarContent(false)}
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="fixed inset-0 bg-slate-950/60" onClick={() => setMobileOpen(false)} />
          <div className="relative w-72 max-w-[85vw] h-full z-10 shadow-xl">
            {renderSidebarContent(true)}
          </div>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Admin Preview Banner if impersonating an intern */}
        {user.impersonator_admin_id && onReturnAdmin && (
          <div className="bg-[#0F172A] text-white px-4 sm:px-6 py-2.5 flex items-center justify-between gap-4 text-xs">
            <div className="flex items-center gap-2 min-w-0">
              <ArrowLeftRight className="w-3.5 h-3.5 text-blue-400 shrink-0" />
              <span className="truncate">
                Viewing live Intern Portal as <strong className="font-semibold">{user.full_name}</strong> ({user.email})
              </span>
            </div>
            <button
              onClick={onReturnAdmin}
              className="px-3 py-1 bg-white text-slate-900 font-medium rounded-md hover:bg-slate-100 transition-colors whitespace-nowrap shrink-0"
            >
              Return to Admin
            </button>
          </div>
        )}

        {/* Top Bar */}
        <header className="sticky top-0 z-30 h-16 bg-white border-b border-slate-200/90 px-4 sm:px-6 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              onClick={() => setMobileOpen(true)}
              className="lg:hidden p-2 -ml-2 text-slate-600 hover:text-slate-900 rounded-lg"
              aria-label="Open navigation"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 text-sm min-w-0">
              <span className="text-slate-400 hidden sm:inline">VIRELEO</span>
              <span className="text-slate-300 hidden sm:inline">/</span>
              <span className="font-display font-semibold text-slate-900 truncate">{activeNav.label}</span>
            </div>
          </div>

          {/* Global quick jump search */}
          <div className="relative hidden md:block w-72 lg:w-80">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={quickJump}
              onChange={(e) => setQuickJump(e.target.value)}
              placeholder="Jump to workspace section..."
              aria-label="Jump to workspace section"
              className="w-full pl-9 pr-3 py-1.5 text-sm bg-slate-50 border border-slate-200 rounded-lg focus:bg-white focus:border-[#2563EB] outline-none transition-colors"
            />
            {filteredJumpItems.length > 0 && (
              <div className="absolute left-0 right-0 mt-1.5 bg-white border border-slate-200 rounded-lg shadow-lg py-1 z-40">
                {filteredJumpItems.map((item) => (
                  <button
                    key={item.id}
                    onClick={() => {
                      onSelectTab(item.id);
                      setQuickJump('');
                    }}
                    className="w-full text-left px-3 py-2 text-sm text-slate-700 hover:bg-slate-50 flex items-center gap-2"
                  >
                    <item.icon className="w-4 h-4 text-slate-400" />
                    <span>{item.label}</span>
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="flex items-center gap-3 shrink-0">
            {/* Notification Centre */}
            <div className="relative">
              <button
                onClick={() => {
                  setNotifOpen((o) => !o);
                  if (!notifOpen) loadNotifications();
                }}
                className="relative p-2 text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition-colors"
                aria-label="Notifications"
              >
                <Bell className="w-5 h-5" />
                {unreadCount > 0 && (
                  <span className="absolute -top-0.5 -right-0.5 min-w-[18px] h-[18px] px-1 rounded-full bg-[#2563EB] text-white text-[10px] font-mono font-semibold flex items-center justify-center tabular-nums">
                    {unreadCount}
                  </span>
                )}
              </button>

              {notifOpen && (
                <>
                  <div className="fixed inset-0 z-30" onClick={() => setNotifOpen(false)} />
                  <div className="absolute right-0 mt-2 w-80 sm:w-96 bg-white border border-slate-200 rounded-xl shadow-xl z-40 overflow-hidden">
                    <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between">
                      <span className="font-display font-semibold text-sm text-slate-900">
                        Notifications ({unreadCount} unread)
                      </span>
                      {unreadCount > 0 && (
                        <button
                          onClick={markAllRead}
                          className="text-xs font-medium text-[#2563EB] hover:text-[#1D4ED8] inline-flex items-center gap-1"
                        >
                          <CheckCheck className="w-3.5 h-3.5" />
                          Mark all read
                        </button>
                      )}
                    </div>
                    <div className="max-h-80 overflow-y-auto divide-y divide-slate-100">
                      {notifications.length === 0 ? (
                        <div className="p-6 text-center text-sm text-slate-500">
                          You are all caught up.
                        </div>
                      ) : (
                        notifications.map((n) => (
                          <button
                            key={n.id}
                            onClick={() => markRead(n)}
                            className={`w-full text-left px-4 py-3 hover:bg-slate-50 transition-colors ${n.is_read ? 'opacity-70' : 'bg-blue-50/30'
                              }`}
                          >
                            <div className="flex items-start justify-between gap-2">
                              <span className="text-xs font-semibold text-slate-900">{n.title}</span>
                              <span className="text-[11px] font-mono text-slate-400 shrink-0">
                                {formatDateTimeInTz(n.created_at)}
                              </span>
                            </div>
                            <p className="text-xs text-slate-600 mt-1 leading-relaxed">{n.message}</p>
                          </button>
                        ))
                      )}
                    </div>
                  </div>
                </>
              )}
            </div>

            {/* Account Lockup */}
            <div className="flex items-center gap-2.5 pl-3 border-l border-slate-200">
              <Avatar name={user.full_name} src={user.avatar_url} size="sm" />
              <div className="hidden sm:block text-left min-w-0">
                <div className="text-xs font-semibold text-slate-900 leading-tight truncate max-w-[140px]">
                  {user.full_name}
                </div>
                <div className="text-[11px] text-slate-500 leading-tight">
                  {user.role === 'ADMIN' ? 'System Administrator' : 'Intern'}
                </div>
              </div>
            </div>
          </div>
        </header>

        {/* Page Viewport */}
        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-[1440px] w-full mx-auto">
          {children}
        </main>
      </div>
    </div>
  );
}
