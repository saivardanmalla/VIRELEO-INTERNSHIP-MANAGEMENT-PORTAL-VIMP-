import React, { useState, useEffect } from 'react';
import { Toaster, toast } from 'sonner';
import { NavTab, User } from './types';
import { apiFetch, setAuthToken } from './lib/api';
import { Layout } from './components/Layout';
import { AuthPages } from './pages/AuthPages';
import { PublicVerifyPage } from './pages/PublicVerifyPage';
import { AdminDashboard } from './pages/AdminDashboard';
import { InternDashboard } from './pages/InternDashboard';
import { InternManagementPage } from './pages/InternManagementPage';
import { AttendanceLeavePage } from './pages/AttendanceLeavePage';
import { ReportsWeeksPage } from './pages/ReportsWeeksPage';
import { SecondaryWorkspace } from './pages/TrialsDocsWorkspace';

function parseVerifyPath(): { isVerify: boolean; certId?: string } {
  const path = window.location.pathname;
  const match = path.match(/^\/verify-certificate\/?([^/]*)/i);
  if (match) {
    return { isVerify: true, certId: decodeURIComponent(match[1] || '') || undefined };
  }
  return { isVerify: false };
}

export default function App() {
  const initialVerify = parseVerifyPath();
  const [user, setUser] = useState<User | null>(null);
  const [activeTab, setActiveTab] = useState<NavTab>('dashboard');
  const [verifyView, setVerifyView] = useState<{ open: boolean; certId?: string }>({
    open: initialVerify.isVerify,
    certId: initialVerify.certId,
  });

  useEffect(() => {
    const onPop = () => {
      const parsed = parseVerifyPath();
      setVerifyView({ open: parsed.isVerify, certId: parsed.certId });
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  const openVerifyPage = (certId?: string) => {
    const targetUrl = certId ? `/verify-certificate/${encodeURIComponent(certId)}` : '/verify-certificate';
    window.history.pushState({}, '', targetUrl);
    setVerifyView({ open: true, certId });
  };

  const closeVerifyPage = () => {
    window.history.pushState({}, '', '/');
    setVerifyView({ open: false, certId: undefined });
  };

  const handleLogout = async () => {
    await apiFetch('/auth/logout', { method: 'POST' }).catch(() => { });
    setAuthToken(null);
    setUser(null);
    setActiveTab('dashboard');
    toast.success('Signed out safely.');
  };

  const handlePreviewIntern = async (internId: string) => {
    try {
      const res = await apiFetch<{ token: string; user: User }>(`/auth/impersonate/${internId}`, {
        method: 'POST',
      });
      setAuthToken(res.token);
      setUser(res.user);
      setActiveTab('dashboard');
      toast.success(`Switched to live Intern Portal for ${res.user.full_name}.`);
    } catch (err: any) {
      toast.error(err.message || 'Unable to open intern preview.');
    }
  };

  const handleReturnAdmin = async () => {
    try {
      const res = await apiFetch<{ token: string; user: User }>('/auth/return-admin', {
        method: 'POST',
      });
      setAuthToken(res.token);
      setUser(res.user);
      setActiveTab('interns');
      toast.success('Returned to Administrator workspace.');
    } catch (err: any) {
      toast.error(err.message || 'Unable to return to Admin.');
    }
  };

  if (verifyView.open) {
    return (
      <>
        <Toaster position="top-right" richColors />
        <PublicVerifyPage initialCertId={verifyView.certId} onBack={closeVerifyPage} />
      </>
    );
  }

  if (!user) {
    return (
      <>
        <Toaster position="top-right" richColors />
        <AuthPages
          onAuthenticated={(u) => {
            setUser(u);
            setActiveTab('dashboard');
          }}
          onOpenVerify={() => openVerifyPage()}
        />
      </>
    );
  }

  const renderPage = () => {
    if (activeTab === 'dashboard') {
      return user.role === 'ADMIN' || user.role === 'SUPERVISOR' ? (
        <AdminDashboard user={user} onNavigate={setActiveTab} />
      ) : (
        <InternDashboard user={user} onNavigate={setActiveTab} />
      );
    }
    if (activeTab === 'interns' && (user.role === 'ADMIN' || user.role === 'SUPERVISOR')) {
      return <InternManagementPage user={user} onPreviewIntern={handlePreviewIntern} />;
    }
    if (activeTab === 'attendance') {
      return <AttendanceLeavePage user={user} />;
    }
    if (activeTab === 'reports' || activeTab === 'weeks') {
      return <ReportsWeeksPage user={user} mode={activeTab} />;
    }
    return <SecondaryWorkspace user={user} tab={activeTab} onOpenVerifyWithId={(id) => openVerifyPage(id)} />;
  };

  return (
    <>
      <Toaster position="top-right" richColors />
      <Layout
        user={user}
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        onLogout={handleLogout}
        onReturnAdmin={user.impersonator_admin_id ? handleReturnAdmin : undefined}
        onOpenVerify={() => openVerifyPage()}
      >
        {renderPage()}
      </Layout>
    </>
  );
}
