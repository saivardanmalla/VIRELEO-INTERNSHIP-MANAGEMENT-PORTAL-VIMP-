import React, { useState, useEffect } from 'react';
import { ShieldCheck, ArrowRight, Lock, UserPlus, LogIn, Eye, EyeOff, FileCheck2 } from 'lucide-react';
import { toast } from 'sonner';
import { apiFetch, setAuthToken } from '../lib/api';
import { User } from '../types';
import { VireleoLogo } from '../components/Brand';

interface AuthPagesProps {
  onAuthenticated: (user: User) => void;
  onOpenVerify: () => void;
}

export function AuthPages({ onAuthenticated, onOpenVerify }: AuthPagesProps) {
  const [mode, setMode] = useState<'login' | 'setup' | 'register'>('login');
  const [needsSetup, setNeedsSetup] = useState(false);
  const [adminEmail, setAdminEmail] = useState('admin@vireleo.com');
  const [loadingStatus, setLoadingStatus] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [showPass, setShowPass] = useState(false);
  const [showPrivacy, setShowPrivacy] = useState(false);
  const [pendingSuccess, setPendingSuccess] = useState(false);

  // Login form
  const [email, setEmail] = useState('admin@vireleo.com');
  const [password, setPassword] = useState('');

  // Setup Admin form
  const [setupName, setSetupName] = useState('Tariq Mansoor');
  const [setupPassword, setSetupPassword] = useState('');
  const [setupConfirm, setSetupConfirm] = useState('');

  // Intern registration form
  const [regName, setRegName] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [regPassword, setRegPassword] = useState('');
  const [regPhone, setRegPhone] = useState('');
  const [regUni, setRegUni] = useState('');
  const [regGithub, setRegGithub] = useState('');
  const [regLinkedin, setRegLinkedin] = useState('');

  useEffect(() => {
    apiFetch<{ needsFirstRunSetup: boolean; adminEmail: string }>('/auth/status')
      .then((res) => {
        setNeedsSetup(res.needsFirstRunSetup);
        setAdminEmail(res.adminEmail);
        setEmail(res.adminEmail);
        if (res.needsFirstRunSetup) {
          setMode('setup');
        }
      })
      .catch(() => {})
      .finally(() => setLoadingStatus(false));
  }, []);

  const handleSetupAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (setupPassword.length < 8) {
      toast.error('Please choose a password of at least 8 characters.');
      return;
    }
    if (setupPassword !== setupConfirm) {
      toast.error('Passwords do not match.');
      return;
    }
    setSubmitting(true);
    try {
      const res = await apiFetch<{ token: string; user: User }>('/auth/setup-admin', {
        method: 'POST',
        body: JSON.stringify({ password: setupPassword, fullName: setupName }),
      });
      setAuthToken(res.token);
      toast.success('Administrator password configured securely.');
      onAuthenticated(res.user);
    } catch (err: any) {
      toast.error(err.message || 'Setup failed.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      const res = await apiFetch<{ token: string; user: User }>('/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email, password }),
      });
      setAuthToken(res.token);
      toast.success(`Welcome back, ${res.user.full_name}.`);
      onAuthenticated(res.user);
    } catch (err: any) {
      toast.error(err.message || 'Sign in failed.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      await apiFetch('/auth/register', {
        method: 'POST',
        body: JSON.stringify({
          full_name: regName,
          email: regEmail,
          password: regPassword,
          phone: regPhone,
          university: regUni,
          github_url: regGithub,
          linkedin_url: regLinkedin,
        }),
      });
      setPendingSuccess(true);
      toast.success('Registration submitted for administrator approval.');
    } catch (err: any) {
      toast.error(err.message || 'Registration failed.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen grid lg:grid-cols-12 bg-[#F6F8FC]">
      {/* Left Brand Architectural Column */}
      <div className="hidden lg:flex lg:col-span-5 xl:col-span-6 relative bg-[#0B1120] text-white flex-col justify-between p-10 xl:p-14 overflow-hidden">
        <img
          src="/src/assets/images/vireleo_hq_banner_1796027865315.jpg"
          alt="VIRELEO Technology Studio Headquarters"
          referrerPolicy="no-referrer"
          className="absolute inset-0 w-full h-full object-cover opacity-40"
        />
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-gradient-to-t from-[#080E1E] via-[#0B1120]/80 to-[#0B1120]/65"
        />

        <div className="relative z-10 flex items-center justify-between">
          <VireleoLogo dark />
          <button
            onClick={onOpenVerify}
            className="text-xs font-medium text-slate-300 hover:text-white inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
          >
            <FileCheck2 className="w-4 h-4" />
            Verify Certificate
          </button>
        </div>

        <div className="relative z-10 max-w-lg space-y-5">
          <h1 className="font-display text-3xl xl:text-4xl font-bold tracking-tight leading-tight text-balance">
            Structured mentorship, verified weekly craft, and clear growth from day one.
          </h1>
          <p className="text-sm xl:text-base text-slate-300 leading-relaxed">
            The VIRELEO Internship Management Portal coordinates onboarding, three-day trials, PKT
            attendance, versioned daily progress reports, Friday demonstrations, and QR-verified
            completion certificates in one accountable workspace.
          </p>

          <div className="pt-4 border-t border-white/10 grid grid-cols-3 gap-6 text-xs">
            <div>
              <div className="font-mono text-lg font-semibold text-white tabular-nums">UTC+05</div>
              <div className="text-slate-400 mt-0.5">Server-verified PKT clock</div>
            </div>
            <div>
              <div className="font-mono text-lg font-semibold text-white tabular-nums">8 Checks</div>
              <div className="text-slate-400 mt-0.5">Mandatory weekly criteria</div>
            </div>
            <div>
              <div className="font-mono text-lg font-semibold text-white tabular-nums">QR PDF</div>
              <div className="text-slate-400 mt-0.5">Public certificate registry</div>
            </div>
          </div>
        </div>

        <div className="relative z-10 flex items-center justify-between text-xs text-slate-400">
          <span>VIRELEO Internal Operations</span>
          <button onClick={() => setShowPrivacy(true)} className="hover:text-white transition-colors">
            Privacy & Data Retention Notice
          </button>
        </div>
      </div>

      {/* Right Authentication Panel */}
      <div className="lg:col-span-7 xl:col-span-6 flex flex-col justify-center px-5 py-10 sm:px-12">
        <div className="w-full max-w-md mx-auto">
          <div className="lg:hidden mb-8 flex items-center justify-between">
            <VireleoLogo dark={false} />
            <button
              onClick={onOpenVerify}
              className="text-xs font-medium text-[#2563EB] hover:text-[#1D4ED8] inline-flex items-center gap-1"
            >
              <FileCheck2 className="w-3.5 h-3.5" />
              Verify Certificate
            </button>
          </div>

          {/* Mode Tabs */}
          <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg mb-7">
            {needsSetup && (
              <button
                type="button"
                onClick={() => {
                  setPendingSuccess(false);
                  setMode('setup');
                }}
                className={`flex-1 py-2 px-3 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  mode === 'setup' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                First-Run Admin
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setPendingSuccess(false);
                setMode('login');
              }}
              className={`flex-1 py-2 px-3 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                mode === 'login' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Sign In
            </button>
            <button
              type="button"
              onClick={() => {
                setPendingSuccess(false);
                setMode('register');
              }}
              className={`flex-1 py-2 px-3 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                mode === 'register' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Intern Registration
            </button>
          </div>

          {loadingStatus ? (
            <div className="bg-white border border-slate-200 rounded-xl p-8 space-y-4 animate-pulse">
              <div className="h-5 bg-slate-200 rounded w-1/2" />
              <div className="h-10 bg-slate-100 rounded" />
              <div className="h-10 bg-slate-100 rounded" />
            </div>
          ) : pendingSuccess ? (
            <div className="bg-white border border-slate-200 rounded-xl p-8 space-y-4">
              <div className="w-10 h-10 rounded-lg bg-blue-50 text-[#2563EB] flex items-center justify-center">
                <ShieldCheck className="w-5 h-5" />
              </div>
              <h2 className="font-display text-xl font-bold text-slate-900">Registration Received</h2>
              <p className="text-sm text-slate-600 leading-relaxed">
                Your intern account is currently <strong>Pending Approval</strong>. Once a VIRELEO
                Administrator reviews your details and assigns your cohort and department, you will be
                able to sign in and begin your three-day trial.
              </p>
              <button
                type="button"
                onClick={() => {
                  setPendingSuccess(false);
                  setMode('login');
                }}
                className="w-full py-2.5 px-4 bg-[#0F172A] text-white text-sm font-medium rounded-lg hover:bg-slate-800 transition-colors"
              >
                Return to Sign In
              </button>
            </div>
          ) : mode === 'setup' && needsSetup ? (
            <form onSubmit={handleSetupAdmin} className="bg-white border border-slate-200 rounded-xl p-7 space-y-5">
              <div>
                <h2 className="font-display text-xl font-bold text-slate-900">Claim Administrator Access</h2>
                <p className="text-sm text-slate-500 mt-1 leading-relaxed">
                  Set your private password for <span className="font-mono text-slate-700">{adminEmail}</span>.
                  Once claimed, this one-time setup locks automatically and signs you into the live portal.
                </p>
              </div>

              <div className="space-y-3.5">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Administrator Name</label>
                  <input
                    type="text"
                    required
                    value={setupName}
                    onChange={(e) => setSetupName(e.target.value)}
                    className="w-full px-3.5 py-2.5 text-sm border border-slate-200 rounded-lg focus:border-[#2563EB] outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Choose Password (min 8 chars)</label>
                  <div className="relative">
                    <input
                      type={showPass ? 'text' : 'password'}
                      required
                      minLength={8}
                      value={setupPassword}
                      onChange={(e) => setSetupPassword(e.target.value)}
                      placeholder="Create a strong password"
                      className="w-full px-3.5 py-2.5 pr-10 text-sm border border-slate-200 rounded-lg focus:border-[#2563EB] outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPass((s) => !s)}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                      aria-label="Toggle password visibility"
                    >
                      {showPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Confirm Password</label>
                  <input
                    type={showPass ? 'text' : 'password'}
                    required
                    minLength={8}
                    value={setupConfirm}
                    onChange={(e) => setSetupConfirm(e.target.value)}
                    placeholder="Re-enter password"
                    className="w-full px-3.5 py-2.5 text-sm border border-slate-200 rounded-lg focus:border-[#2563EB] outline-none"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="w-full py-2.5 px-4 bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-sm font-medium rounded-lg transition-colors flex items-center justify-center gap-2 disabled:opacity-60"
              >
                <Lock className="w-4 h-4" />
                <span>{submitting ? 'Configuring...' : 'Configure Admin & Enter Portal'}</span>
              </button>

              <p className="text-xs text-slate-500 leading-relaxed">
                Tip: Inside the Admin Dashboard you can manage interns, approve registrations, and preview any intern&apos;s live workspace directly.
              </p>
            </form>
          ) : mode === 'login' ? (
            <form onSubmit={handleLogin} className="bg-white border border-slate-200 rounded-xl p-7 space-y-5">
              <div>
                <h2 className="font-display text-xl font-bold text-slate-900">Sign in to VIRELEO</h2>
                <p className="text-sm text-slate-500 mt-1">
                  Enter your organization email and password to access your workspace.
                </p>
              </div>

              <div className="space-y-3.5">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Email address</label>
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@vireleo.com"
                    className="w-full px-3.5 py-2.5 text-sm border border-slate-200 rounded-lg focus:border-[#2563EB] outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Password</label>
                  <div className="relative">
                    <input
                      type={showPass ? 'text' : 'password'}
                      required
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Enter your password"
                      className="w-full px-3.5 py-2.5 pr-10 text-sm border border-slate-200 rounded-lg focus:border-[#2563EB] outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPass((s) => !s)}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                      aria-label="Toggle password visibility"
                    >
                      {showPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="w-full py-2.5 px-4 bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-sm font-medium rounded-lg transition-colors flex items-center justify-center gap-2 disabled:opacity-60"
              >
                <LogIn className="w-4 h-4" />
                <span>{submitting ? 'Signing in...' : 'Sign In'}</span>
              </button>

              {needsSetup && (
                <div className="pt-2 border-t border-slate-100 text-xs text-slate-600 flex items-center justify-between">
                  <span>First time opening this portal?</span>
                  <button
                    type="button"
                    onClick={() => setMode('setup')}
                    className="text-[#2563EB] font-medium hover:underline inline-flex items-center gap-1"
                  >
                    Set Admin Password <ArrowRight className="w-3 h-3" />
                  </button>
                </div>
              )}
            </form>
          ) : (
            <form onSubmit={handleRegister} className="bg-white border border-slate-200 rounded-xl p-7 space-y-4">
              <div>
                <h2 className="font-display text-xl font-bold text-slate-900">Intern Registration</h2>
                <p className="text-sm text-slate-500 mt-1">
                  Submit your profile for VIRELEO Administrator review and cohort assignment.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-700 mb-1">Full Name</label>
                  <input
                    type="text"
                    required
                    value={regName}
                    onChange={(e) => setRegName(e.target.value)}
                    placeholder="e.g., Hamza Siddiqui"
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:border-[#2563EB] outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Email</label>
                  <input
                    type="email"
                    required
                    value={regEmail}
                    onChange={(e) => setRegEmail(e.target.value)}
                    placeholder="hamza@university.edu"
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:border-[#2563EB] outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Phone</label>
                  <input
                    type="tel"
                    required
                    value={regPhone}
                    onChange={(e) => setRegPhone(e.target.value)}
                    placeholder="+92 300 0000000"
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:border-[#2563EB] outline-none"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-700 mb-1">University or Institute</label>
                  <input
                    type="text"
                    required
                    value={regUni}
                    onChange={(e) => setRegUni(e.target.value)}
                    placeholder="FAST-NUCES, NUST, LUMS..."
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:border-[#2563EB] outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">GitHub URL (optional)</label>
                  <input
                    type="url"
                    value={regGithub}
                    onChange={(e) => setRegGithub(e.target.value)}
                    placeholder="https://github.com/..."
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:border-[#2563EB] outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">LinkedIn URL (optional)</label>
                  <input
                    type="url"
                    value={regLinkedin}
                    onChange={(e) => setRegLinkedin(e.target.value)}
                    placeholder="https://linkedin.com/in/..."
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:border-[#2563EB] outline-none"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-700 mb-1">Password (min 8 chars)</label>
                  <input
                    type="password"
                    required
                    minLength={8}
                    value={regPassword}
                    onChange={(e) => setRegPassword(e.target.value)}
                    placeholder="Create a secure password"
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:border-[#2563EB] outline-none"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="w-full py-2.5 px-4 bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-sm font-medium rounded-lg transition-colors flex items-center justify-center gap-2 disabled:opacity-60"
              >
                <UserPlus className="w-4 h-4" />
                <span>{submitting ? 'Submitting...' : 'Submit Registration'}</span>
              </button>
            </form>
          )}

          <div className="mt-6 flex items-center justify-between text-xs text-slate-500">
            <button onClick={onOpenVerify} className="hover:text-slate-800 underline underline-offset-2">
              Public Certificate Verification
            </button>
            <button onClick={() => setShowPrivacy(true)} className="hover:text-slate-800 underline underline-offset-2">
              Privacy Notice
            </button>
          </div>
        </div>
      </div>

      {/* Privacy Notice Modal */}
      {showPrivacy && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl max-w-lg w-full p-6 space-y-4 shadow-xl">
            <h3 className="font-display text-lg font-bold text-slate-900">Privacy & Data Governance Notice</h3>
            <div className="text-sm text-slate-600 space-y-2.5 leading-relaxed">
              <p>
                VIRELEO Internship Management Portal collects only essential internship operational data:
                identity details, PKT attendance timestamps, submitted daily reports, project links, and
                evaluation scorecards.
              </p>
              <p>
                We strictly prohibit facial recognition, keystroke monitoring, silent background screenshots,
                or undisclosed location tracking.
              </p>
              <p>
                Public certificate verification exposes only verification status (Valid, Revoked, or Invalid),
                holder name, internship role, and issue date — never email addresses, phone numbers, attendance
                logs, or performance scores.
              </p>
            </div>
            <div className="flex justify-end">
              <button
                onClick={() => setShowPrivacy(false)}
                className="px-4 py-2 bg-[#0F172A] text-white text-sm font-medium rounded-lg hover:bg-slate-800"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
