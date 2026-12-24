import React, { useCallback, useEffect, useState } from 'react';
import { Lock, Mail, Plus, RefreshCw, ShieldAlert, ShieldCheck, Trash2, UserCheck, UserX } from 'lucide-react';
import type { UserPublic, UserRole, VpnStatus } from '../types/taskman.ts';
import { ConfirmDeleteDialog } from './ConfirmDeleteDialog.tsx';

interface AdminOverview {
  version: string;
  dbMode: 'mysql' | 'local-fallback';
  mysqlConfigured: boolean;
  smtp: {
    configured: boolean;
    host: string;
    port: number;
    secure: boolean;
    from: string;
  };
  vpn: VpnStatus;
  stats: {
    users: number;
    lists: number;
    todos: number;
    completedTodos: number;
  };
  users: UserPublic[];
}

interface AdminConsoleProps {
  currentUser: UserPublic;
  apiFetch: (path: string, init?: RequestInit) => Promise<Response>;
  isOnline: boolean;
}

export const AdminConsole: React.FC<AdminConsoleProps> = ({ currentUser, apiFetch, isOnline }) => {
  const [overview, setOverview] = useState<AdminOverview | null>(null);
  const [vpnBlocked, setVpnBlocked] = useState<{ message: string; vpn?: VpnStatus } | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [newName, setNewName] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [newRole, setNewRole] = useState<UserRole>('user');
  const [creating, setCreating] = useState(false);

  const [testEmailTo, setTestEmailTo] = useState(currentUser.email);
  const [mailStatus, setMailStatus] = useState<string | null>(null);
  const [sendingTest, setSendingTest] = useState(false);

  const [deleteTarget, setDeleteTarget] = useState<UserPublic | null>(null);
  const [deleting, setDeleting] = useState(false);

  const loadOverview = useCallback(async () => {
    if (!isOnline) {
      setLoading(false);
      setError('Administration requires an active connection to the server.');
      return;
    }
    setLoading(true);
    setError(null);
    setVpnBlocked(null);
    try {
      const res = await apiFetch('/api/admin/overview');
      const data = await res.json();
      if (res.status === 403 && data.code === 'VPN_REQUIRED') {
        setVpnBlocked({ message: data.error, vpn: data.vpn });
        setOverview(null);
        return;
      }
      if (!res.ok) {
        throw new Error(data.error || 'Failed to load admin overview.');
      }
      setOverview(data as AdminOverview);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load admin console.');
    } finally {
      setLoading(false);
    }
  }, [apiFetch, isOnline]);

  useEffect(() => {
    loadOverview();
  }, [loadOverview]);

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setCreating(true);
    try {
      const res = await apiFetch('/api/admin/users', {
        method: 'POST',
        body: JSON.stringify({ name: newName, email: newEmail, password: newPassword, role: newRole }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to create user.');
      setNewName('');
      setNewEmail('');
      setNewPassword('');
      setNewRole('user');
      await loadOverview();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create user.');
    } finally {
      setCreating(false);
    }
  };

  const handleToggleRole = async (u: UserPublic) => {
    setError(null);
    const nextRole: UserRole = u.role === 'admin' ? 'user' : 'admin';
    const res = await apiFetch(`/api/admin/users/${u.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ role: nextRole }),
    });
    const data = await res.json();
    if (!res.ok) {
      setError(data.error || 'Failed to update user role.');
      return;
    }
    await loadOverview();
  };

  const handleToggleActive = async (u: UserPublic) => {
    setError(null);
    const res = await apiFetch(`/api/admin/users/${u.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ isActive: !u.isActive }),
    });
    const data = await res.json();
    if (!res.ok) {
      setError(data.error || 'Failed to update user status.');
      return;
    }
    await loadOverview();
  };

  const handleConfirmDeleteUser = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    setError(null);
    try {
      const res = await apiFetch(`/api/admin/users/${deleteTarget.id}`, { method: 'DELETE' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to delete user.');
      setDeleteTarget(null);
      await loadOverview();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Delete failed.');
    } finally {
      setDeleting(false);
    }
  };

  const handleSendTestEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    setSendingTest(true);
    setMailStatus(null);
    setError(null);
    try {
      const res = await apiFetch('/api/admin/test-email', {
        method: 'POST',
        body: JSON.stringify({ to: testEmailTo }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'SMTP verification failed.');
      setMailStatus(`Test email delivered to ${data.to}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to send test email.');
    } finally {
      setSendingTest(false);
    }
  };

  if (loading) {
    return (
      <div className="space-y-4">
        <div className="h-24 rounded-2xl border border-slate-200 bg-white animate-pulse" />
        <div className="h-64 rounded-2xl border border-slate-200 bg-white animate-pulse" />
      </div>
    );
  }

  if (vpnBlocked) {
    return (
      <div className="max-w-xl mx-auto rounded-2xl border border-red-200 bg-white p-8 text-center">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-red-50 text-red-600">
          <Lock className="h-6 w-6" />
        </div>
        <h2 className="mt-4 text-xl font-bold text-slate-900">VPN Access Required</h2>
        <p className="mt-2 text-sm text-slate-600">{vpnBlocked.message}</p>
        {vpnBlocked.vpn && (
          <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50 p-4 text-left text-xs font-mono text-slate-700 space-y-1">
            <p>Detected IP: {vpnBlocked.vpn.clientIp}</p>
            <p>Policy: {vpnBlocked.vpn.reason}</p>
          </div>
        )}
      </div>
    );
  }

  if (!overview) {
    return (
      <div className="rounded-2xl border border-red-200 bg-red-50 p-6 text-sm text-red-700">
        {error || 'Unable to load administration data.'}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-900">Administration &amp; Security</h2>
          <p className="text-sm text-slate-500">
            Manage multi-user accounts, verify VPN perimeter rules, and test SMTP password recovery.
          </p>
        </div>
        <button
          type="button"
          onClick={loadOverview}
          className="min-h-[40px] inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
        >
          <RefreshCw className="h-4 w-4" />
          <span>Refresh</span>
        </button>
      </div>

      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs font-medium text-red-700">
          {error}
        </div>
      )}
      {mailStatus && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-medium text-emerald-800">
          {mailStatus}
        </div>
      )}

      {/* 4-column summary strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-2xl border border-slate-200 bg-white p-4">
          <p className="text-xs font-medium text-slate-500">Registered Users</p>
          <p className="mt-1 font-mono text-2xl font-bold text-slate-900 tabular-nums">{overview.stats.users}</p>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4">
          <p className="text-xs font-medium text-slate-500">Task Lists</p>
          <p className="mt-1 font-mono text-2xl font-bold text-slate-900 tabular-nums">{overview.stats.lists}</p>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4">
          <p className="text-xs font-medium text-slate-500">Completed / Total Tasks</p>
          <p className="mt-1 font-mono text-2xl font-bold text-slate-900 tabular-nums">
            {overview.stats.completedTodos}/{overview.stats.todos}
          </p>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4">
          <p className="text-xs font-medium text-slate-500">Build &amp; Storage</p>
          <p className="mt-1 font-mono text-lg font-bold text-slate-900 tabular-nums">
            v{overview.version} · {overview.dbMode === 'mysql' ? 'MySQL' : 'Local Store'}
          </p>
        </div>
      </div>

      {/* VPN & SMTP Configuration Diagnostics */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="rounded-2xl border border-slate-200 bg-white p-5">
          <div className="flex items-center gap-2.5">
            {overview.vpn.enforced ? (
              <ShieldCheck className="h-5 w-5 text-emerald-600" />
            ) : (
              <ShieldAlert className="h-5 w-5 text-amber-600" />
            )}
            <h3 className="text-sm font-bold text-slate-900">VPN Perimeter Guard</h3>
          </div>
          <dl className="mt-3 space-y-2 text-xs">
            <div className="flex justify-between gap-4">
              <dt className="text-slate-500">Enforcement (.env)</dt>
              <dd className="font-mono font-semibold text-slate-900">
                {overview.vpn.enforced ? 'Enforced (ADMIN_VPN_ENFORCE=true)' : 'Preview Mode (Unenforced)'}
              </dd>
            </div>
            <div className="flex justify-between gap-4">
              <dt className="text-slate-500">Your Client IP</dt>
              <dd className="font-mono text-slate-900">{overview.vpn.clientIp}</dd>
            </div>
            {overview.vpn.trustedProxy && (
              <div className="flex justify-between gap-4">
                <dt className="text-slate-500">Trusted Proxy</dt>
                <dd className="font-mono text-right text-slate-900 break-all">{overview.vpn.trustedProxy}</dd>
              </div>
            )}
            <div>
              <dt className="text-slate-500">Allowed VPN CIDRs</dt>
              <dd className="mt-1 font-mono text-[11px] text-slate-700 break-all">
                {overview.vpn.configuredCidrs.join(', ')}
              </dd>
            </div>
          </dl>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5">
          <div className="flex items-center gap-2.5">
            <Mail className="h-5 w-5 text-blue-600" />
            <h3 className="text-sm font-bold text-slate-900">SMTP Mail Server</h3>
          </div>
          <p className="mt-2 text-xs text-slate-600">
            {overview.smtp.configured
              ? `Configured: ${overview.smtp.host}:${overview.smtp.port} (from ${overview.smtp.from})`
              : 'SMTP_HOST is not configured in .env yet. Configure SMTP_* variables to deliver password recovery emails.'}
          </p>
          <form onSubmit={handleSendTestEmail} className="mt-3 flex flex-col sm:flex-row gap-2">
            <input
              type="email"
              required
              value={testEmailTo}
              onChange={(e) => setTestEmailTo(e.target.value)}
              placeholder="admin@example.com"
              className="flex-1 min-h-[40px] rounded-xl border border-slate-200 bg-white px-3 text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
            />
            <button
              type="submit"
              disabled={!overview.smtp.configured || sendingTest}
              className="min-h-[40px] rounded-xl bg-slate-900 px-3.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-40 whitespace-nowrap"
            >
              {sendingTest ? 'Sending...' : 'Send Test Email'}
            </button>
          </form>
        </div>
      </div>

      {/* Add User Form */}
      <form onSubmit={handleCreateUser} className="rounded-2xl border border-slate-200 bg-white p-5">
        <h3 className="text-sm font-bold text-slate-900">Create User Account</h3>
        <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          <input
            type="text"
            required
            placeholder="Full Name"
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            className="min-h-[42px] rounded-xl border border-slate-200 px-3 text-sm focus:border-blue-600 focus:outline-none"
          />
          <input
            type="email"
            required
            placeholder="Email Address"
            value={newEmail}
            onChange={(e) => setNewEmail(e.target.value)}
            className="min-h-[42px] rounded-xl border border-slate-200 px-3 text-sm focus:border-blue-600 focus:outline-none"
          />
          <input
            type="password"
            required
            minLength={8}
            placeholder="Password (8+ chars)"
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            className="min-h-[42px] rounded-xl border border-slate-200 px-3 text-sm focus:border-blue-600 focus:outline-none"
          />
          <select
            aria-label="New user role"
            value={newRole}
            onChange={(e) => setNewRole(e.target.value as UserRole)}
            className="min-h-[42px] rounded-xl border border-slate-200 px-3 text-sm focus:border-blue-600 focus:outline-none"
          >
            <option value="user">Regular User</option>
            <option value="admin">Administrator</option>
          </select>
          <button
            type="submit"
            disabled={creating}
            className="min-h-[42px] inline-flex items-center justify-center gap-1.5 rounded-xl bg-blue-600 px-4 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
          >
            <Plus className="h-4 w-4" />
            <span>{creating ? 'Adding...' : 'Add User'}</span>
          </button>
        </div>
      </form>

      {/* Users Table */}
      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
              <tr>
                <th className="px-4 py-3">User</th>
                <th className="px-4 py-3">Role</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Last Login</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {overview.users.map((u) => {
                const isSelf = u.id === currentUser.id;
                return (
                  <tr key={u.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3">
                      <p className="font-semibold text-slate-900">
                        {u.name} {isSelf && <span className="text-xs font-normal text-slate-500">(you)</span>}
                      </p>
                      <p className="text-xs text-slate-500">{u.email}</p>
                    </td>
                    <td className="px-4 py-3 text-xs font-medium text-slate-700">
                      {u.role === 'admin' ? 'Administrator' : 'Regular User'}
                    </td>
                    <td className="px-4 py-3 text-xs">
                      <span className={u.isActive ? 'text-emerald-700 font-medium' : 'text-red-600 font-medium'}>
                        {u.isActive ? 'Active' : 'Disabled'}
                      </span>
                    </td>
                    <td className="px-4 py-3 font-mono text-xs text-slate-500 tabular-nums">
                      {u.lastLoginAt ? new Date(u.lastLoginAt).toLocaleDateString() : 'Never'}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() => handleToggleRole(u)}
                          className="min-h-[36px] rounded-lg border border-slate-200 px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-100 whitespace-nowrap"
                        >
                          {u.role === 'admin' ? 'Make User' : 'Make Admin'}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleToggleActive(u)}
                          title={u.isActive ? 'Disable account' : 'Activate account'}
                          aria-label={u.isActive ? `Disable ${u.name}` : `Activate ${u.name}`}
                          className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-100"
                        >
                          {u.isActive ? <UserX className="h-4 w-4" /> : <UserCheck className="h-4 w-4" />}
                        </button>
                        {!isSelf && (
                          <button
                            type="button"
                            onClick={() => setDeleteTarget(u)}
                            title="Delete user"
                            aria-label={`Delete ${u.name}`}
                            className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg border border-red-200 text-red-600 hover:bg-red-50"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      <ConfirmDeleteDialog
        open={Boolean(deleteTarget)}
        title="Delete User Account"
        description={
          deleteTarget
            ? `Permanently delete ${deleteTarget.name} (${deleteTarget.email})? All task lists owned by this user and their tasks will be deleted from the database.`
            : ''
        }
        confirmLabel="Delete User"
        busy={deleting}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={handleConfirmDeleteUser}
      />
    </div>
  );
};
