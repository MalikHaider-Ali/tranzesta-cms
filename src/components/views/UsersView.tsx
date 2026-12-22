'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { UserPlus, RotateCcw, AlertCircle, CheckCircle2 } from 'lucide-react';
import { apiRequest } from '@/lib/api';
import type { UserRecord, UserRole } from '@/types/cms';

export function UsersView({
  currentUser,
  initialUsers,
}: {
  currentUser: UserRecord;
  initialUsers: UserRecord[];
}) {
  const router = useRouter();
  const [users, setUsers] = useState<UserRecord[]>(initialUsers);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<UserRole>('Editor');
  const [inviteMessage, setInviteMessage] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setUsers(initialUsers);
  }, [initialUsers]);

  async function handleInvite(e: FormEvent) {
    e.preventDefault();
    setError('');
    setInviteMessage(null);
    setBusy(true);
    try {
      const res = await apiRequest<{ user: UserRecord; message: string }>('/api/users/invite', {
        method: 'POST',
        body: JSON.stringify({ name, email, role }),
      });
      setUsers((prev) => [...prev, res.user]);
      setInviteMessage(res.message);
      setName('');
      setEmail('');
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Invite failed.');
    } finally {
      setBusy(false);
    }
  }

  async function handleRoleChange(userId: string, nextRole: UserRole) {
    setError('');
    try {
      const res = await apiRequest<{ user: UserRecord }>(`/api/users/${userId}`, {
        method: 'PATCH',
        body: JSON.stringify({ role: nextRole }),
      });
      setUsers((prev) => prev.map((u) => (u.id === userId ? res.user : u)));
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Role update failed.');
    }
  }

  async function handleToggleDisabled(u: UserRecord) {
    setError('');
    try {
      const res = await apiRequest<{ user: UserRecord }>(`/api/users/${u.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ disabled: !u.disabled }),
      });
      setUsers((prev) => prev.map((row) => (row.id === u.id ? res.user : row)));
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Status update failed.');
    }
  }

  async function handleResetMfa(u: UserRecord) {
    setError('');
    try {
      const res = await apiRequest<{ user: UserRecord }>(`/api/users/${u.id}/reset-mfa`, {
        method: 'POST',
      });
      setUsers((prev) => prev.map((row) => (row.id === u.id ? res.user : row)));
      setInviteMessage(`Cleared Supabase TOTP factors for ${u.email}.`);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'MFA reset failed.');
    }
  }

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-semibold text-[#181311]">Users &amp; Access Control</h1>
        <p className="text-xs text-[#5c534c] mt-0.5">
          Admins invite team members via Supabase Auth, assign roles (Admin, Editor, Writer), disable accounts, and reset TOTP MFA factors.
        </p>
      </div>

      {/* Invite Form */}
      <form onSubmit={handleInvite} className="bg-white rounded-xl border border-[#e2dfdc] p-5 space-y-4">
        <div className="grid grid-cols-1 md:grid-cols-4 gap-4 items-end">
          <div>
            <label className="block text-xs font-medium text-[#3b332d] mb-1">Full name</label>
            <input
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Sarah Jenkins"
              className="w-full px-3 py-2 text-sm border border-[#d6d0ca] rounded-lg"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-[#3b332d] mb-1">Work email</label>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="sarah@tranzesta.com"
              className="w-full px-3 py-2 text-sm border border-[#d6d0ca] rounded-lg"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-[#3b332d] mb-1">Role</label>
            <select
              value={role}
              onChange={(e) => setRole(e.target.value as UserRole)}
              className="w-full px-3 py-2 text-sm border border-[#d6d0ca] rounded-lg bg-white"
            >
              <option value="Writer">Writer (drafts &amp; approval)</option>
              <option value="Editor">Editor (publish &amp; contacts)</option>
              <option value="Admin">Admin (full control)</option>
            </select>
          </div>
          <button
            type="submit"
            disabled={busy}
            className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-sm font-medium bg-[#8a5a22] hover:bg-[#73491a] text-white rounded-lg whitespace-nowrap disabled:opacity-60"
          >
            <UserPlus className="w-4 h-4" />
            {busy ? 'Sending invite...' : 'Invite via Supabase'}
          </button>
        </div>

        {inviteMessage && (
          <div className="bg-emerald-50 border border-emerald-200 rounded-lg p-3 flex items-center gap-2 text-xs text-emerald-900">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{inviteMessage}</span>
          </div>
        )}

        {error && (
          <div className="flex items-center gap-2 text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg p-2.5">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}
      </form>

      {/* Directory Table */}
      <div className="bg-white rounded-xl border border-[#e2dfdc] overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-[#faf8f6] border-b border-[#e5e0db] text-xs font-semibold text-[#5c534c]">
                <th className="py-3 px-4">User</th>
                <th className="py-3 px-4">Role</th>
                <th className="py-3 px-4">2FA Status</th>
                <th className="py-3 px-4">Account</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#efece8] text-sm">
              {users.map((u) => {
                const isSelf = u.id === currentUser.id;
                return (
                  <tr key={u.id} className="hover:bg-[#faf8f6]">
                    <td className="py-3 px-4">
                      <div className="font-medium text-[#181311]">
                        {u.name} {isSelf && <span className="text-xs text-[#6d625a]">(You)</span>}
                      </div>
                      <div className="text-xs text-[#6d625a]">{u.email}</div>
                    </td>
                    <td className="py-3 px-4">
                      <select
                        aria-label={`Role for ${u.name}`}
                        disabled={isSelf}
                        value={u.role}
                        onChange={(e) => handleRoleChange(u.id, e.target.value as UserRole)}
                        className="px-2 py-1 text-xs border border-[#d6d0ca] rounded bg-white disabled:opacity-60"
                      >
                        <option value="Admin">Admin</option>
                        <option value="Editor">Editor</option>
                        <option value="Writer">Writer</option>
                      </select>
                    </td>
                    <td className="py-3 px-4 text-xs">
                      {u.invite_pending ? (
                        <span className="text-[#6d625a]">Invite pending</span>
                      ) : u.mfa_reset_required || !u.mfa_enrolled ? (
                        <span className="px-2 py-0.5 rounded bg-amber-50 text-amber-900 border border-amber-200">
                          Enrolment required
                        </span>
                      ) : (
                        <span className="px-2 py-0.5 rounded bg-emerald-50 text-emerald-800 border border-emerald-200">
                          TOTP Active
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-4 text-xs">
                      {u.disabled ? (
                        <span className="text-red-700 font-medium">Disabled</span>
                      ) : (
                        <span className="text-emerald-800 font-medium">Active</span>
                      )}
                    </td>
                    <td className="py-3 px-4 text-right space-x-2 whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => handleResetMfa(u)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-[#3b332d] border border-[#dad5d0] rounded hover:bg-[#f1f1f1]"
                      >
                        <RotateCcw className="w-3 h-3" />
                        Reset MFA
                      </button>
                      {!isSelf && (
                        <button
                          type="button"
                          onClick={() => handleToggleDisabled(u)}
                          className={`px-2.5 py-1 text-xs font-medium rounded border ${
                            u.disabled
                              ? 'text-emerald-800 border-emerald-300 hover:bg-emerald-50'
                              : 'text-red-700 border-red-200 hover:bg-red-50'
                          }`}
                        >
                          {u.disabled ? 'Enable' : 'Disable'}
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
