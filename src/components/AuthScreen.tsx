import React, { useState } from 'react';
import { ArrowRight, KeyRound, Mail, ShieldCheck, WifiOff } from 'lucide-react';
import { BUILD_VERSION } from '../buildInfo.ts';
import type { UserPublic } from '../types/taskman.ts';
import type { OfflineWorkspaceSnapshot } from '../utils/offlineSync.ts';
import { PWAInstallButton } from './PWAInstallButton.tsx';
import { TaskmanLogo } from './TaskmanLogo.tsx';

type AuthMode = 'login' | 'register' | 'forgot' | 'reset';

interface AuthScreenProps {
  needsBootstrap: boolean;
  initialResetToken: string | null;
  isOnline: boolean;
  offlineSnapshot: OfflineWorkspaceSnapshot | null;
  onAuthenticated: (token: string, user: UserPublic) => void;
  onContinueOffline: () => void;
  onBootstrapComplete: () => void;
}

export const AuthScreen: React.FC<AuthScreenProps> = ({
  needsBootstrap,
  initialResetToken,
  isOnline,
  offlineSnapshot,
  onAuthenticated,
  onContinueOffline,
  onBootstrapComplete,
}) => {
  const [mode, setMode] = useState<AuthMode>(initialResetToken ? 'reset' : 'login');
  const [email, setEmail] = useState('');
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const [resetToken, setResetToken] = useState(initialResetToken || '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setBusy(true);

    try {
      if (needsBootstrap) {
        const res = await fetch('/api/auth/bootstrap-admin', {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'taskman' },
          body: JSON.stringify({ email, name, password }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Failed to initialize administrator account.');
        onBootstrapComplete();
        onAuthenticated(data.token, data.user);
        return;
      }

      if (mode === 'login') {
        const res = await fetch('/api/auth/login', {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'taskman' },
          body: JSON.stringify({ email, password }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Sign in failed.');
        onAuthenticated(data.token, data.user);
        return;
      }

      if (mode === 'register') {
        const res = await fetch('/api/auth/register', {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'taskman' },
          body: JSON.stringify({ email, name, password }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Registration failed.');
        onAuthenticated(data.token, data.user);
        return;
      }

      if (mode === 'forgot') {
        const res = await fetch('/api/auth/forgot-password', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Request failed.');
        setNotice(data.message || 'Check your email for password recovery instructions.');
        return;
      }

      if (mode === 'reset') {
        const res = await fetch('/api/auth/reset-password', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ token: resetToken, password }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Password reset failed.');
        setNotice('Password updated. You can now sign in with your new password.');
        setPassword('');
        setMode('login');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900">
      <header className="flex items-center justify-between gap-8 px-6 py-4 border-b border-slate-200 bg-white">
        <TaskmanLogo size={32} />
        <div className="flex items-center gap-3 shrink-0">
          <PWAInstallButton />
          <span className="font-mono text-xs text-slate-500 tabular-nums">v{BUILD_VERSION}</span>
        </div>
      </header>

      <main className="flex-1 flex items-center justify-center p-4 sm:p-8">
        <div className="w-full max-w-5xl grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch">
          <section className="lg:col-span-6 flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-8">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-blue-600">
                Workspace &amp; Schedule Engine
              </p>
              <h1 className="mt-3 text-3xl sm:text-4xl font-bold tracking-tight text-slate-900 [text-wrap:balance]">
                Structured task trees with live duration rollups.
              </h1>
              <p className="mt-4 text-sm sm:text-base leading-relaxed text-slate-600">
                Organize multi-level sub-tasks, track percent completion weighted by hours or days, collaborate across shared lists, and subscribe any calendar via personal iCal feeds.
              </p>
            </div>

            <div className="mt-8 grid grid-cols-1 sm:grid-cols-2 gap-4 pt-6 border-t border-slate-100">
              <div>
                <p className="text-sm font-semibold text-slate-900">Offline-capable PWA</p>
                <p className="mt-1 text-xs leading-relaxed text-slate-500">
                  Installable on mobile and desktop with automatic queued sync when connectivity returns.
                </p>
              </div>
              <div>
                <p className="text-sm font-semibold text-slate-900">MySQL &amp; VPN Admin</p>
                <p className="mt-1 text-xs leading-relaxed text-slate-500">
                  Local MySQL persistence with SMTP password recovery and private-network admin guards.
                </p>
              </div>
            </div>
          </section>

          <section className="lg:col-span-6 rounded-2xl border border-slate-200 bg-white p-8 flex flex-col justify-center">
            {!isOnline && offlineSnapshot && (
              <div className="mb-6 rounded-xl border border-amber-200 bg-amber-50 p-4">
                <div className="flex items-start gap-3">
                  <WifiOff className="h-5 w-5 text-amber-600 shrink-0 mt-0.5" />
                  <div className="flex-1">
                    <p className="text-sm font-semibold text-amber-900">You are currently offline</p>
                    <p className="mt-1 text-xs text-amber-800">
                      Open cached workspace for <strong>{offlineSnapshot.user.name}</strong> ({offlineSnapshot.todos.length} tasks).
                    </p>
                    <button
                      type="button"
                      onClick={onContinueOffline}
                      className="mt-3 inline-flex min-h-[40px] items-center gap-2 rounded-lg bg-amber-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-amber-700 transition-colors"
                    >
                      Continue Offline
                      <ArrowRight className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            )}

            {needsBootstrap ? (
              <div>
                <div className="inline-flex items-center gap-2 text-xs font-semibold text-blue-600">
                  <ShieldCheck className="h-4 w-4" />
                  <span>First-Run Administrator Setup</span>
                </div>
                <h2 className="mt-2 text-2xl font-bold text-slate-900">Create the primary admin</h2>
                <p className="mt-1 text-sm text-slate-600">
                  This one-time setup initializes your administrator account and starter workspace, then locks itself permanently.
                </p>
              </div>
            ) : (
              <div>
                <div className="flex items-center gap-1 rounded-xl bg-slate-100 p-1">
                  <button
                    type="button"
                    onClick={() => {
                      setMode('login');
                      setError(null);
                    }}
                    className={`flex-1 min-h-[40px] rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                      mode === 'login' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Sign In
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMode('register');
                      setError(null);
                    }}
                    className={`flex-1 min-h-[40px] rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                      mode === 'register' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Create Account
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMode('forgot');
                      setError(null);
                    }}
                    className={`flex-1 min-h-[40px] rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                      mode === 'forgot' || mode === 'reset'
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Recover
                  </button>
                </div>

                <h2 className="mt-5 text-xl font-bold text-slate-900">
                  {mode === 'login' && 'Sign in to taskman'}
                  {mode === 'register' && 'Create a user account'}
                  {mode === 'forgot' && 'Password recovery'}
                  {mode === 'reset' && 'Set a new password'}
                </h2>
              </div>
            )}

            {error && (
              <div className="mt-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs font-medium text-red-700">
                {error}
              </div>
            )}
            {notice && (
              <div className="mt-4 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-medium text-emerald-800">
                {notice}
              </div>
            )}

            <form onSubmit={handleSubmit} className="mt-5 space-y-4">
              {(needsBootstrap || mode === 'register') && (
                <div>
                  <label htmlFor="auth-name" className="block text-xs font-semibold text-slate-700">
                    Full Name
                  </label>
                  <input
                    id="auth-name"
                    type="text"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Alex Rivera"
                    className="mt-1.5 w-full min-h-[44px] rounded-xl border border-slate-200 bg-white px-3.5 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
                  />
                </div>
              )}

              {mode !== 'reset' && (
                <div>
                  <label htmlFor="auth-email" className="block text-xs font-semibold text-slate-700">
                    Email Address
                  </label>
                  <input
                    id="auth-email"
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@company.com"
                    className="mt-1.5 w-full min-h-[44px] rounded-xl border border-slate-200 bg-white px-3.5 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
                  />
                </div>
              )}

              {mode === 'reset' && !needsBootstrap && (
                <div>
                  <label htmlFor="auth-token" className="block text-xs font-semibold text-slate-700">
                    Reset Token
                  </label>
                  <input
                    id="auth-token"
                    type="text"
                    required
                    value={resetToken}
                    onChange={(e) => setResetToken(e.target.value)}
                    className="mt-1.5 w-full min-h-[44px] rounded-xl border border-slate-200 bg-white px-3.5 font-mono text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                  />
                </div>
              )}

              {(needsBootstrap || mode === 'login' || mode === 'register' || mode === 'reset') && (
                <div>
                  <label htmlFor="auth-password" className="block text-xs font-semibold text-slate-700">
                    {mode === 'reset' ? 'New Password (8+ characters)' : 'Password'}
                  </label>
                  <input
                    id="auth-password"
                    type="password"
                    required
                    minLength={needsBootstrap || mode === 'register' || mode === 'reset' ? 8 : 1}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••"
                    className="mt-1.5 w-full min-h-[44px] rounded-xl border border-slate-200 bg-white px-3.5 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
                  />
                </div>
              )}

              <button
                type="submit"
                disabled={busy || !isOnline}
                className="w-full min-h-[46px] inline-flex items-center justify-center gap-2 rounded-xl bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50 transition-colors"
              >
                {mode === 'forgot' ? <Mail className="h-4 w-4" /> : <KeyRound className="h-4 w-4" />}
                <span>
                  {busy
                    ? 'Please wait...'
                    : needsBootstrap
                      ? 'Initialize Administrator'
                      : mode === 'login'
                        ? 'Sign In'
                        : mode === 'register'
                          ? 'Create Account'
                          : mode === 'forgot'
                            ? 'Send Recovery Email'
                            : 'Reset Password'}
                </span>
              </button>
            </form>
          </section>
        </div>
      </main>
    </div>
  );
};
