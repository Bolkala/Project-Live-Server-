import { useMemo, useState, type FormEvent } from 'react';
import { UserPlus, Check, Loader2, Users } from 'lucide-react';
import type { AppItem, AppUser } from '../types';
import { Avatar } from './Avatar';

interface TeamViewProps {
  users: AppUser[];
  items: AppItem[];
  activeUser: AppUser;
  onSwitchUser: (user: AppUser) => void;
  onCreateUser: (username: string) => Promise<void>;
  onOpenProfileSettings: () => void;
}

export function TeamView({
  users,
  items,
  activeUser,
  onSwitchUser,
  onCreateUser,
  onOpenProfileSettings,
}: TeamViewProps) {
  const [showAddForm, setShowAddForm] = useState(false);
  const [newUsername, setNewUsername] = useState('');
  const [creating, setCreating] = useState(false);

  const itemCounts = useMemo(() => {
    const map = new Map<string, number>();
    for (const item of items) {
      const key = (item.created_by || '').toLowerCase();
      if (!key) continue;
      map.set(key, (map.get(key) || 0) + 1);
    }
    return map;
  }, [items]);

  const handleAdd = async (e: FormEvent) => {
    e.preventDefault();
    const trimmed = newUsername.trim();
    if (!trimmed) return;
    setCreating(true);
    try {
      await onCreateUser(trimmed);
      setNewUsername('');
      setShowAddForm(false);
    } finally {
      setCreating(false);
    }
  };

  return (
    <div className="space-y-6 animate-fade-in">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <p className="text-sm text-slate-600 dark:text-slate-400">
          Synced profiles from{' '}
          <span className="font-mono text-xs text-slate-900 dark:text-slate-200">
            public.app_users
          </span>{' '}
          · Switch active identity or add a new collaborator.
        </p>
        <button
          type="button"
          onClick={() => setShowAddForm((prev) => !prev)}
          className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 self-start sm:self-auto"
        >
          <UserPlus className="w-3.5 h-3.5" aria-hidden="true" />
          Add Profile
        </button>
      </div>

      {showAddForm && (
        <form
          onSubmit={handleAdd}
          className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 animate-fade-in"
        >
          <input
            type="text"
            required
            maxLength={60}
            value={newUsername}
            onChange={(e) => setNewUsername(e.target.value)}
            placeholder="Enter username (e.g., Alex Rivera)"
            className="flex-1 px-3.5 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15 outline-none"
          />
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setShowAddForm(false);
                setNewUsername('');
              }}
              className="px-3.5 py-2 text-xs font-medium rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={creating || !newUsername.trim()}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg bg-slate-900 text-white hover:bg-slate-800 dark:bg-emerald-600 dark:hover:bg-emerald-500 transition-colors whitespace-nowrap shrink-0 disabled:opacity-60"
            >
              {creating && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              Create & Switch
            </button>
          </div>
        </form>
      )}

      {users.length === 0 ? (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-6 py-16 text-center">
          <div className="w-12 h-12 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 flex items-center justify-center mx-auto mb-4">
            <Users className="w-6 h-6" aria-hidden="true" />
          </div>
          <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            No synced profiles yet
          </h3>
          <p className="text-sm text-slate-500 dark:text-slate-400 max-w-sm mx-auto mt-1.5 leading-relaxed">
            Save your profile in Settings or click Add Profile to sync users with Supabase.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {users.map((user) => {
            const isActive = user.id === activeUser.id;
            const authored = itemCounts.get(user.username.toLowerCase()) || 0;

            return (
              <div
                key={user.id}
                className={`p-5 rounded-xl border bg-white dark:bg-slate-900 flex flex-col gap-4 transition-colors ${
                  isActive
                    ? 'border-emerald-500/60 dark:border-emerald-500/50'
                    : 'border-slate-200 dark:border-slate-800'
                }`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <Avatar name={user.username} src={user.avatar_url} size="md" />
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                        {user.username}
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
                        {authored} {authored === 1 ? 'item' : 'items'} · Theme:{' '}
                        {user.theme_preference === 'dark' ? 'Dark' : 'Light'}
                      </p>
                    </div>
                  </div>
                </div>

                <div className="flex items-center justify-between pt-3 border-t border-slate-100 dark:border-slate-800">
                  <span className="font-mono text-[11px] text-slate-400 dark:text-slate-500 truncate max-w-[140px]">
                    {user.id.slice(0, 8)}
                  </span>
                  {isActive ? (
                    <div className="flex items-center gap-2">
                      <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700 dark:text-emerald-400">
                        <Check className="w-3.5 h-3.5" aria-hidden="true" />
                        Active
                      </span>
                      <button
                        type="button"
                        onClick={onOpenProfileSettings}
                        className="px-2.5 py-1 text-xs font-medium rounded-md text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
                      >
                        Edit
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => onSwitchUser(user)}
                      className="px-3 py-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
                    >
                      Use Profile
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
