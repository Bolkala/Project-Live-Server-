import { useMemo, useState } from 'react';
import { Search, ShieldCheck, Users } from 'lucide-react';
import type { AppUser } from '../types';
import { formatExactTimestamp, formatRelativeTime } from '../lib/utils';
import { Avatar } from './Avatar';

interface HomeUsersViewProps {
  users: AppUser[];
  currentUserId: string;
  isAdmin: boolean;
  loading: boolean;
  onOpenAdminPanel: () => void;
}

export function HomeUsersView({
  users,
  currentUserId,
  isAdmin,
  loading,
  onOpenAdminPanel,
}: HomeUsersViewProps) {
  const [query, setQuery] = useState('');

  // Show ONLY currently logged-in (active) non-blocked members
  const activeUsers = useMemo(() => {
    return users
      .filter((u) => Boolean(u.is_online) && !u.is_blocked)
      .sort((a, b) => {
        if (a.id === currentUserId) return -1;
        if (b.id === currentUserId) return 1;
        const timeA = a.created_at ? new Date(a.created_at).getTime() || 0 : 0;
        const timeB = b.created_at ? new Date(b.created_at).getTime() || 0 : 0;
        return timeB - timeA;
      });
  }, [users, currentUserId]);

  const filteredUsers = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return activeUsers;
    return activeUsers.filter((u) => u.username.toLowerCase().includes(q));
  }, [activeUsers, query]);

  return (
    <div className="space-y-6 animate-fade-in">
      {/* Header summary + prominent Admin Panel button */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-xl sm:text-2xl font-semibold tracking-tight text-slate-50">
            Active Members
          </h1>
          <p className="text-sm text-slate-400 mt-1 tabular-nums">
            {activeUsers.length === 1
              ? '1 member currently logged in'
              : `${activeUsers.length} members currently logged in`}
          </p>
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center gap-3">
          <div className="relative w-full sm:w-64">
            <Search
              className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search active members..."
              className="w-full pl-9 pr-3 py-2 text-sm rounded-lg border border-slate-800 bg-[#11161f] text-slate-100 placeholder:text-slate-500 focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 outline-none"
            />
          </div>

          {isAdmin && (
            <button
              type="button"
              onClick={onOpenAdminPanel}
              className="inline-flex items-center justify-center gap-2 px-4 py-2 text-sm font-semibold rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white transition-colors whitespace-nowrap shrink-0 shadow-sm"
            >
              <ShieldCheck className="w-4 h-4" aria-hidden="true" />
              <span>Admin Panel</span>
            </button>
          )}
        </div>
      </div>

      {/* Live Active Users List */}
      {loading ? (
        <div className="rounded-xl border border-slate-800 bg-[#11161f] divide-y divide-slate-800/80">
          {[1, 2, 3].map((n) => (
            <div key={n} className="flex items-center gap-4 px-5 py-4 animate-pulse">
              <div className="w-10 h-10 rounded-full bg-slate-800 shrink-0" />
              <div className="flex-1 space-y-2">
                <div className="h-4 w-36 rounded bg-slate-800" />
                <div className="h-3 w-48 rounded bg-slate-800/60" />
              </div>
              <div className="h-3 w-16 rounded bg-slate-800/60" />
            </div>
          ))}
        </div>
      ) : filteredUsers.length === 0 ? (
        <div className="rounded-xl border border-slate-800 bg-[#11161f] px-6 py-16 text-center">
          <div className="w-12 h-12 rounded-full bg-slate-800/80 text-slate-400 flex items-center justify-center mx-auto mb-4">
            <Users className="w-6 h-6" aria-hidden="true" />
          </div>
          <h2 className="text-base font-semibold text-slate-100">
            {activeUsers.length === 0 ? 'No active members right now' : 'No matching active members'}
          </h2>
          <p className="text-sm text-slate-400 mt-1.5">
            {activeUsers.length === 0
              ? 'Only currently logged-in members appear on the Home page.'
              : 'Try another search query.'}
          </p>
        </div>
      ) : (
        <div className="rounded-xl border border-slate-800 bg-[#11161f] divide-y divide-slate-800/80 overflow-hidden">
          {filteredUsers.map((user) => {
            const isSelf = user.id === currentUserId;
            return (
              <div
                key={user.id}
                className="flex items-center justify-between gap-4 px-5 py-4 hover:bg-slate-800/35 transition-colors"
              >
                <div className="flex items-center gap-3.5 min-w-0">
                  <div className="relative shrink-0">
                    <Avatar name={user.username} src={user.avatar_url} size="md" />
                    <span
                      aria-hidden="true"
                      className="absolute bottom-0 right-0 w-3 h-3 rounded-full ring-2 ring-[#11161f] bg-emerald-500"
                    />
                  </div>

                  <div className="min-w-0">
                    <div className="flex items-center gap-2 min-w-0">
                      <p className="text-sm font-semibold text-slate-100 truncate">
                        {user.username}
                      </p>
                      {user.is_admin && (
                        <span className="text-xs font-medium text-emerald-400 shrink-0">
                          Admin
                        </span>
                      )}
                      {isSelf && (
                        <span className="text-xs text-slate-400 shrink-0">You</span>
                      )}
                    </div>
                    <p className="text-xs text-slate-400 mt-0.5 font-mono tabular-nums truncate">
                      {user.created_at
                        ? `Joined ${formatExactTimestamp(user.created_at)} · ${formatRelativeTime(user.created_at)}`
                        : 'Currently logged in'}
                    </p>
                  </div>
                </div>

                <div className="inline-flex items-center gap-2 px-2.5 py-1 rounded-full bg-emerald-500/10 border border-emerald-500/25 text-xs font-medium text-emerald-400 shrink-0 whitespace-nowrap">
                  <span aria-hidden="true" className="w-2 h-2 rounded-full bg-emerald-500" />
                  <span>Active</span>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
