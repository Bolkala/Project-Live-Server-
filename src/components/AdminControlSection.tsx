import { useState, type FormEvent } from 'react';
import {
  ShieldCheck,
  UserPlus,
  Trash2,
  Ban,
  CheckCircle2,
  Loader2,
  AlertTriangle,
  X,
} from 'lucide-react';
import type { AppAlert, AppUser, SystemSettings } from '../types';
import {
  adminCreateUserApi,
  adminDeleteUserApi,
  adminSetUserBlockedApi,
  adminSetUserRoleApi,
  adminUpdateSettingsApi,
  interpretApiError,
} from '../lib/api';
import { formatExactTimestamp, formatRelativeTime } from '../lib/utils';
import { Avatar } from './Avatar';

interface AdminControlSectionProps {
  currentUser: AppUser;
  users: AppUser[];
  settings: SystemSettings;
  onUsersChange: (users: AppUser[]) => void;
  onSettingsChange: (settings: SystemSettings) => void;
  onAlert: (alert: AppAlert) => void;
  onToast: (type: 'success' | 'info' | 'error', message: string) => void;
}

export function AdminControlSection({
  currentUser,
  users,
  settings,
  onUsersChange,
  onSettingsChange,
  onAlert,
  onToast,
}: AdminControlSectionProps) {
  // Add member form
  const [newName, setNewName] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [newIsAdmin, setNewIsAdmin] = useState(true);
  const [adding, setAdding] = useState(false);

  // Per-row action states
  const [busyUserId, setBusyUserId] = useState<string | null>(null);
  const [settingsBusy, setSettingsBusy] = useState<'allow_login' | 'allow_register' | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<AppUser | null>(null);
  const [deleting, setDeleting] = useState(false);

  const handleToggleSetting = async (field: 'allow_login' | 'allow_register') => {
    setSettingsBusy(field);
    const nextValue = !settings[field];
    try {
      const updated = await adminUpdateSettingsApi({ [field]: nextValue });
      onSettingsChange(updated);
      onToast(
        'success',
        field === 'allow_login'
          ? nextValue
            ? 'Member logins enabled.'
            : 'Non-admin logins paused.'
          : nextValue
            ? 'Registration opened.'
            : 'Registration closed.'
      );
    } catch (err) {
      onAlert(interpretApiError(err, 'Updating access settings'));
    } finally {
      setSettingsBusy(null);
    }
  };

  const handleAddMember = async (e: FormEvent) => {
    e.preventDefault();
    const cleanName = newName.trim();
    if (!cleanName || newPassword.length === 0) return;

    setAdding(true);
    try {
      const created = await adminCreateUserApi({
        username: cleanName,
        password: newPassword,
        is_admin: newIsAdmin,
      });
      onUsersChange([created, ...users.filter((u) => u.id !== created.id)]);
      setNewName('');
      setNewPassword('');
      setNewIsAdmin(true);
      onToast('success', `Added member "${created.username}".`);
    } catch (err) {
      onAlert(interpretApiError(err, 'Adding member'));
    } finally {
      setAdding(false);
    }
  };

  const handleToggleBlocked = async (user: AppUser) => {
    setBusyUserId(user.id);
    try {
      const updated = await adminSetUserBlockedApi(user.id, !user.is_blocked);
      onUsersChange(users.map((u) => (u.id === updated.id ? updated : u)));
      onToast(
        'success',
        updated.is_blocked
          ? `Blocked "${updated.username}".`
          : `Unblocked "${updated.username}".`
      );
    } catch (err) {
      onAlert(interpretApiError(err, 'Updating block status'));
    } finally {
      setBusyUserId(null);
    }
  };

  const handleToggleRole = async (user: AppUser) => {
    setBusyUserId(user.id);
    try {
      const updated = await adminSetUserRoleApi(user.id, !user.is_admin);
      onUsersChange(users.map((u) => (u.id === updated.id ? updated : u)));
      onToast(
        'success',
        updated.is_admin
          ? `Promoted "${updated.username}" to Admin.`
          : `Removed Admin role from "${updated.username}".`
      );
    } catch (err) {
      onAlert(interpretApiError(err, 'Updating member role'));
    } finally {
      setBusyUserId(null);
    }
  };

  const handleConfirmRemove = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await adminDeleteUserApi(deleteTarget.id);
      onUsersChange(users.filter((u) => u.id !== deleteTarget.id));
      onToast('success', `Removed member "${deleteTarget.username}".`);
      setDeleteTarget(null);
    } catch (err) {
      onAlert(interpretApiError(err, 'Removing member'));
    } finally {
      setDeleting(false);
    }
  };

  return (
    <section
      id="admin-control"
      className="rounded-xl border border-slate-800 bg-[#11161f] overflow-hidden"
    >
      <div className="flex items-center justify-between gap-3 px-6 py-4 border-b border-slate-800">
        <div className="flex items-start gap-3">
          <div className="w-9 h-9 rounded-lg bg-emerald-600/15 border border-emerald-500/25 text-emerald-400 flex items-center justify-center shrink-0">
            <ShieldCheck className="w-4 h-4" aria-hidden="true" />
          </div>
          <div>
            <h2 className="text-base font-semibold text-slate-100">Admin Panel</h2>
            <p className="text-xs text-slate-400 mt-0.5">
              All registered members, live status, access toggles, and immediate removal or blocking
            </p>
          </div>
        </div>
      </div>

      <div className="p-6 space-y-8">
        {/* Global Access Switches */}
        <div className="space-y-3">
          <h3 className="text-xs font-semibold text-slate-300 tracking-wide">
            Global Access Switches
          </h3>
          <div className="divide-y divide-slate-800/80 rounded-lg border border-slate-800 bg-[#0d121a]">
            <div className="flex items-center justify-between gap-4 px-4 py-3.5">
              <div>
                <p className="text-sm font-medium text-slate-100">Allow Member Logins</p>
                <p className="text-xs text-slate-400 mt-0.5">
                  When turned off, only Admin accounts can sign in.
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={settings.allow_login}
                disabled={settingsBusy === 'allow_login'}
                onClick={() => void handleToggleSetting('allow_login')}
                className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full transition-colors disabled:opacity-60 ${
                  settings.allow_login ? 'bg-emerald-600' : 'bg-slate-700'
                }`}
              >
                <span
                  className={`inline-block h-4 w-4 rounded-full bg-white transition-transform ${
                    settings.allow_login ? 'translate-x-6' : 'translate-x-1'
                  }`}
                />
              </button>
            </div>

            <div className="flex items-center justify-between gap-4 px-4 py-3.5">
              <div>
                <p className="text-sm font-medium text-slate-100">Allow New Registrations</p>
                <p className="text-xs text-slate-400 mt-0.5">
                  When turned off, the Register tab is closed to visitors.
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={settings.allow_register}
                disabled={settingsBusy === 'allow_register'}
                onClick={() => void handleToggleSetting('allow_register')}
                className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full transition-colors disabled:opacity-60 ${
                  settings.allow_register ? 'bg-emerald-600' : 'bg-slate-700'
                }`}
              >
                <span
                  className={`inline-block h-4 w-4 rounded-full bg-white transition-transform ${
                    settings.allow_register ? 'translate-x-6' : 'translate-x-1'
                  }`}
                />
              </button>
            </div>
          </div>
        </div>

        {/* Add Member Immediately */}
        <div className="space-y-3">
          <h3 className="text-xs font-semibold text-slate-300 tracking-wide">
            Add Member Immediately
          </h3>
          <form
            onSubmit={handleAddMember}
            className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-center p-4 rounded-lg border border-slate-800 bg-[#0d121a]"
          >
            <input
              type="text"
              required
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="Member name"
              className="sm:col-span-4 px-3 py-2 text-sm rounded-lg border border-slate-700 bg-[#090c10] text-slate-100 placeholder:text-slate-500 focus:border-emerald-500 outline-none"
            />
            <input
              type="password"
              required
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="Password"
              className="sm:col-span-4 px-3 py-2 text-sm rounded-lg border border-slate-700 bg-[#090c10] text-slate-100 placeholder:text-slate-500 focus:border-emerald-500 outline-none"
            />
            <label className="sm:col-span-2 inline-flex items-center gap-2 text-xs text-slate-300 cursor-pointer select-none whitespace-nowrap">
              <input
                type="checkbox"
                checked={newIsAdmin}
                onChange={(e) => setNewIsAdmin(e.target.checked)}
                className="rounded border-slate-600 accent-emerald-600"
              />
              Admin
            </label>
            <button
              type="submit"
              disabled={adding}
              className="sm:col-span-2 inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white transition-colors whitespace-nowrap disabled:opacity-60"
            >
              {adding ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <UserPlus className="w-3.5 h-3.5" aria-hidden="true" />
              )}
              Add
            </button>
          </form>
        </div>

        {/* All Registered Members Table */}
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-semibold text-slate-300 tracking-wide">
              All Registered Members ({users.length})
            </h3>
          </div>

          <div className="rounded-lg border border-slate-800 bg-[#0d121a] overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-800 text-xs font-medium text-slate-400">
                    <th className="py-2.5 pl-4 pr-3">Member</th>
                    <th className="py-2.5 px-3 whitespace-nowrap">Live Status</th>
                    <th className="py-2.5 px-3 hidden md:table-cell whitespace-nowrap">Joined</th>
                    <th className="py-2.5 pl-3 pr-4 text-right whitespace-nowrap">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70 text-sm">
                  {users.length === 0 ? (
                    <tr>
                      <td colSpan={4} className="py-10 text-center text-sm text-slate-400">
                        No registered members yet.
                      </td>
                    </tr>
                  ) : (
                    users.map((user) => {
                      const isSelf = user.id === currentUser.id;
                      const isBusy = busyUserId === user.id;

                      return (
                        <tr key={user.id} className="hover:bg-slate-800/30 transition-colors">
                          <td className="py-3 pl-4 pr-3">
                            <div className="flex items-center gap-2.5 min-w-0">
                              <Avatar name={user.username} src={user.avatar_url} size="sm" />
                              <div className="min-w-0">
                                <p className="text-sm font-medium text-slate-100 truncate">
                                  {user.username}
                                  {isSelf && (
                                    <span className="ml-1.5 text-xs font-normal text-slate-400">
                                      (You)
                                    </span>
                                  )}
                                </p>
                                <p className="text-[11px] text-slate-400">
                                  {user.is_admin ? 'Admin' : 'Member'}
                                  {user.created_at && (
                                    <span className="md:hidden">
                                      {' '}· {formatExactTimestamp(user.created_at)}
                                    </span>
                                  )}
                                </p>
                              </div>
                            </div>
                          </td>
                          <td className="py-3 px-3 text-xs whitespace-nowrap">
                            <div className="flex items-center gap-1.5">
                              {user.is_online && !user.is_blocked ? (
                                <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-500/30 text-emerald-400 font-medium">
                                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
                                  Active
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-slate-700/40 border border-slate-600/40 text-slate-300 font-medium">
                                  <span className="w-1.5 h-1.5 rounded-full bg-slate-400" />
                                  Inactive
                                </span>
                              )}
                              {user.is_blocked && (
                                <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-red-950/60 border border-red-800/50 text-red-300 font-medium">
                                  Blocked
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="py-3 px-3 hidden md:table-cell text-xs font-mono tabular-nums text-slate-400 whitespace-nowrap">
                            {user.created_at ? (
                              <div>
                                <p className="text-slate-300">{formatExactTimestamp(user.created_at)}</p>
                                <p className="text-[11px] text-slate-500 mt-0.5">
                                  {formatRelativeTime(user.created_at)}
                                </p>
                              </div>
                            ) : (
                              '—'
                            )}
                          </td>
                          <td className="py-3 pl-3 pr-4 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1.5">
                              {!isSelf && (
                                <>
                                  <button
                                    type="button"
                                    disabled={isBusy}
                                    onClick={() => void handleToggleRole(user)}
                                    className="px-2.5 py-1 text-xs font-medium rounded-md text-slate-300 hover:bg-slate-800 transition-colors disabled:opacity-50"
                                  >
                                    {user.is_admin ? 'Demote' : 'Make Admin'}
                                  </button>
                                  <button
                                    type="button"
                                    disabled={isBusy}
                                    onClick={() => void handleToggleBlocked(user)}
                                    className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md border transition-colors disabled:opacity-50 ${
                                      user.is_blocked
                                        ? 'border-emerald-700/50 text-emerald-400 hover:bg-emerald-950/40'
                                        : 'border-amber-700/40 text-amber-400 hover:bg-amber-950/40'
                                    }`}
                                  >
                                    {user.is_blocked ? (
                                      <>
                                        <CheckCircle2 className="w-3 h-3" />
                                        Unblock
                                      </>
                                    ) : (
                                      <>
                                        <Ban className="w-3 h-3" />
                                        Block
                                      </>
                                    )}
                                  </button>
                                  <button
                                    type="button"
                                    disabled={isBusy}
                                    onClick={() => setDeleteTarget(user)}
                                    className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md border border-red-800/50 text-red-400 hover:bg-red-950/40 transition-colors disabled:opacity-50"
                                  >
                                    <Trash2 className="w-3 h-3" />
                                    Remove Member
                                  </button>
                                </>
                              )}
                              {isSelf && (
                                <span className="text-[11px] text-slate-500 px-2">Current Admin</span>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </div>

      {/* Confirm Member Removal Modal */}
      {deleteTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-[2px]"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget && !deleting) setDeleteTarget(null);
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            className="w-full max-w-md rounded-xl border border-slate-800 bg-[#11161f] shadow-2xl animate-modal-enter overflow-hidden"
          >
            <div className="flex items-start justify-between px-6 pt-5 pb-3">
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-full bg-red-950/70 text-red-400 flex items-center justify-center shrink-0">
                  <AlertTriangle className="w-4 h-4" aria-hidden="true" />
                </div>
                <h3 className="text-base font-semibold text-slate-100">Remove Member?</h3>
              </div>
              <button
                type="button"
                disabled={deleting}
                onClick={() => setDeleteTarget(null)}
                aria-label="Close confirmation"
                className="p-1.5 rounded-md text-slate-400 hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="px-6 pb-5 text-sm text-slate-300 leading-relaxed">
              Permanently remove{' '}
              <span className="font-semibold text-white">"{deleteTarget.username}"</span> from
              the workspace? They will be logged out immediately.
            </p>
            <div className="flex items-center justify-end gap-2 px-6 py-4 bg-[#0d121a] border-t border-slate-800">
              <button
                type="button"
                disabled={deleting}
                onClick={() => setDeleteTarget(null)}
                className="px-4 py-2 text-xs font-medium rounded-lg text-slate-300 hover:bg-slate-800"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={() => void handleConfirmRemove()}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-red-600 hover:bg-red-700 text-white disabled:opacity-60"
              >
                {deleting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                Remove Member
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
