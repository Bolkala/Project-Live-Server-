import { useMemo, useState } from 'react';
import { Search, Users } from 'lucide-react';
import type { AppUser } from '../types';
import { formatExactTimestamp, formatRelativeTime } from '../lib/utils';
import { Avatar } from './Avatar';

interface HomeUsersViewProps {
  users: AppUser[];
  onlineUserIds: Set<string>;
  currentUserId: string;
  loading: boolean;
}

type StatusFilter = 'all' | 'online' | 'offline';

export function HomeUsersView({
  users,
  onlineUserIds,
  currentUserId,
  loading,
}: HomeUsersViewProps) {
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<StatusFilter>('all');

  const enrichedUsers = useMemo(() => {
    return users
      .map((u) => ({
        ...u,
        active: Boolean(u.is_online) || onlineUserIds.has(u.id),
      }))
      .sort((a, b) => {
        if (a.active !== b.active) return a.active ? -1 : 1;
        const timeA = a.created_at ? new Date(a.created_at).getTime() || 0 : 0;
        const timeB = b.created_at ? new Date(b.created_at).getTime() || 0 : 0;
        return timeB - timeA;
      });
  }, [users, onlineUserIds]);

  const onlineCount = useMemo(
    () => enrichedUsers.filter((u) => u.active).length,
    [enrichedUsers]
  );

  const offlineCount = enrichedUsers.length - onlineCount;

  const filteredUsers = useMemo(() => {
    const q = query.trim().toLowerCase();
    return enrichedUsers.filter((u) => {
      if (filter === 'online' && !u.active) return false;
      if (filter === 'offline' && u.active) return false;
      if (!q) return true;
      return u.username.toLowerCase().includes(q);
    });
  }, [enrichedUsers, query, filter]);

  return (
    <div className="space-y-6 animate-fade-in">
      {/* Header summary */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-xl sm:text-2xl font-semibold tracking-tight text-slate-50">
            Team Directory
          </h1>
          <p className="text-sm text-slate-400 mt-1 tabular-nums">
            {enrichedUsers.length} registered · {onlineCount} online · {offlineCount} offline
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
              placeholder="Search members..."
              className="w-full pl-9 pr-3 py-2 text-sm rounded-lg border border-slate-800 bg-[#11161f] text-slate-100 placeholder:text-slate-500 focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 outline-none"
            />
          </div>

          <div
            role="tablist"
            aria-label="Filter member status"
            className="inline-flex items-center gap-1 p-1 rounded-lg bg-[#11161f] border border-slate-800 self-start"
          >
            {(
              [
                { id: 'all', label: 'All' },
                { id: 'online', label: 'Online' },
                { id: 'offline', label: 'Offline' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                role="tab"
                type="button"
                aria-selected={filter === tab.id}
                onClick={() => setFilter(tab.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  filter === tab.id
                    ? 'bg-slate-800 text-white'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Live Users List */}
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
            {users.length === 0 ? 'No registered users yet' : 'No matching members'}
          </h2>
          <p className="text-sm text-slate-400 mt-1.5">
            {users.length === 0
              ? 'New accounts registered in public.app_users will appear here live.'
              : 'Try another search query or status filter.'}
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
                      className={`absolute bottom-0 right-0 w-3 h-3 rounded-full ring-2 ring-[#11161f] ${
                        user.active ? 'bg-emerald-500' : 'bg-slate-500'
                      }`}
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
                      {user.is_blocked && (
                        <span className="text-xs font-medium text-red-400 shrink-0">
                          Blocked
                        </span>
                      )}
                      {isSelf && (
                        <span className="text-xs text-slate-400 shrink-0">You</span>
                      )}
                    </div>
                    <p className="text-xs text-slate-400 mt-0.5 font-mono tabular-nums truncate">
                      {user.created_at
                        ? `Joined ${formatExactTimestamp(user.created_at)} · ${formatRelativeTime(user.created_at)}`
                        : 'Joined date unavailable'}
                    </p>
                  </div>
                </div>

                <div className="inline-flex items-center gap-2 text-xs font-medium shrink-0">
                  <span
                    aria-hidden="true"
                    className={`w-2 h-2 rounded-full ${
                      user.active ? 'bg-emerald-500' : 'bg-slate-500'
                    }`}
                  />
                  <span className={user.active ? 'text-emerald-400' : 'text-slate-400'}>
                    {user.active ? 'Online' : 'Offline'}
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
