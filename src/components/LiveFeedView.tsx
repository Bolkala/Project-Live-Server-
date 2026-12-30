import { useMemo, useState } from 'react';
import {
  Search,
  LayoutGrid,
  List,
  Plus,
  Paperclip,
  Pencil,
  Trash2,
  ExternalLink,
  Inbox,
  FileText,
} from 'lucide-react';
import type { AppItem, AppUser, LiveEventMeta } from '../types';
import { isSafeHttpUrl } from '../lib/supabase';
import { formatRelativeTime, truncateMiddle } from '../lib/utils';
import { Avatar } from './Avatar';
import { FilePreview } from './FilePreview';

type FilterMode = 'all' | 'files' | 'notes';
type SortMode = 'newest' | 'oldest' | 'title';
type ViewMode = 'grid' | 'list';

interface LiveFeedViewProps {
  items: AppItem[];
  users: AppUser[];
  loading: boolean;
  flashedIds: Set<string>;
  lastLiveEvent: LiveEventMeta | null;
  onNewItem: () => void;
  onSelectItem: (item: AppItem) => void;
  onEditItem: (item: AppItem) => void;
  onDeleteItem: (item: AppItem) => void;
}

export function LiveFeedView({
  items,
  users,
  loading,
  flashedIds,
  lastLiveEvent,
  onNewItem,
  onSelectItem,
  onEditItem,
  onDeleteItem,
}: LiveFeedViewProps) {
  const [query, setQuery] = useState('');
  const [filterMode, setFilterMode] = useState<FilterMode>('all');
  const [sortMode, setSortMode] = useState<SortMode>('newest');
  const [viewMode, setViewMode] = useState<ViewMode>('list');

  const userByName = useMemo(() => {
    const map = new Map<string, AppUser>();
    for (const u of users) {
      map.set(u.username.toLowerCase(), u);
    }
    return map;
  }, [users]);

  const filesCount = useMemo(
    () => items.filter((item) => Boolean(item.file_url)).length,
    [items]
  );

  const filteredItems = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = items.filter((item) => {
      if (filterMode === 'files' && !item.file_url) return false;
      if (filterMode === 'notes' && item.file_url) return false;
      if (!q) return true;
      return (
        item.title.toLowerCase().includes(q) ||
        (item.description || '').toLowerCase().includes(q) ||
        (item.file_name || '').toLowerCase().includes(q) ||
        (item.created_by || '').toLowerCase().includes(q)
      );
    });

    return [...list].sort((a, b) => {
      if (sortMode === 'title') {
        return a.title.localeCompare(b.title);
      }
      const timeA = new Date(a.created_at).getTime() || 0;
      const timeB = new Date(b.created_at).getTime() || 0;
      return sortMode === 'oldest' ? timeA - timeB : timeB - timeA;
    });
  }, [items, query, filterMode, sortMode]);

  return (
    <div className="space-y-6 animate-fade-in">
      {/* Compact single-elevation summary strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-px bg-slate-200 dark:bg-slate-800 rounded-xl overflow-hidden border border-slate-200 dark:border-slate-800">
        <div className="bg-white dark:bg-slate-900 px-5 py-4">
          <p className="text-xs text-slate-500 dark:text-slate-400">Live Items</p>
          <p className="text-2xl font-display font-semibold text-slate-900 dark:text-slate-100 tabular-nums mt-1">
            {loading ? '—' : items.length}
          </p>
        </div>
        <div className="bg-white dark:bg-slate-900 px-5 py-4">
          <p className="text-xs text-slate-500 dark:text-slate-400">Attached Files</p>
          <p className="text-2xl font-display font-semibold text-slate-900 dark:text-slate-100 tabular-nums mt-1">
            {loading ? '—' : filesCount}
          </p>
        </div>
        <div className="bg-white dark:bg-slate-900 px-5 py-4">
          <p className="text-xs text-slate-500 dark:text-slate-400">Team Profiles</p>
          <p className="text-2xl font-display font-semibold text-slate-900 dark:text-slate-100 tabular-nums mt-1">
            {users.length}
          </p>
        </div>
        <div className="bg-white dark:bg-slate-900 px-5 py-4">
          <p className="text-xs text-slate-500 dark:text-slate-400">Latest Live Event</p>
          <p className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate mt-2">
            {lastLiveEvent
              ? `${lastLiveEvent.type} · ${lastLiveEvent.title}`
              : 'Listening for changes'}
          </p>
        </div>
      </div>

      {/* Filter & Search Toolbar */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex flex-col sm:flex-row sm:items-center gap-3 flex-1 min-w-0">
          <div className="relative flex-1 max-w-md">
            <Search
              className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search titles, descriptions, files, or authors..."
              className="w-full pl-9 pr-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:border-emerald-600 dark:focus:border-emerald-500 focus:ring-2 focus:ring-emerald-600/15 outline-none transition-colors"
            />
          </div>

          <div
            role="tablist"
            aria-label="Filter items"
            className="inline-flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800/80 self-start"
          >
            {(
              [
                { id: 'all', label: 'All' },
                { id: 'files', label: 'With Files' },
                { id: 'notes', label: 'Text Only' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                role="tab"
                type="button"
                aria-selected={filterMode === tab.id}
                onClick={() => setFilterMode(tab.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  filterMode === tab.id
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <label className="sr-only" htmlFor="sort-select">
            Sort items
          </label>
          <select
            id="sort-select"
            value={sortMode}
            onChange={(e) => setSortMode(e.target.value as SortMode)}
            className="px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 outline-none focus:border-emerald-600 dark:focus:border-emerald-500"
          >
            <option value="newest">Newest first</option>
            <option value="oldest">Oldest first</option>
            <option value="title">Title (A–Z)</option>
          </select>

          <div className="inline-flex items-center p-1 rounded-lg bg-slate-100 dark:bg-slate-800/80">
            <button
              type="button"
              onClick={() => setViewMode('list')}
              aria-label="List view"
              aria-pressed={viewMode === 'list'}
              className={`p-1.5 rounded-md transition-colors ${
                viewMode === 'list'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              <List className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => setViewMode('grid')}
              aria-label="Grid view"
              aria-pressed={viewMode === 'grid'}
              className={`p-1.5 rounded-md transition-colors ${
                viewMode === 'grid'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              <LayoutGrid className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>

      {/* Loading Skeleton */}
      {loading ? (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 divide-y divide-slate-100 dark:divide-slate-800">
          {[1, 2, 3, 4].map((row) => (
            <div key={row} className="flex items-center gap-4 px-5 py-4 animate-pulse">
              <div className="w-10 h-10 rounded-lg bg-slate-200 dark:bg-slate-800 shrink-0" />
              <div className="flex-1 space-y-2">
                <div className="h-4 w-48 rounded bg-slate-200 dark:bg-slate-800" />
                <div className="h-3 w-72 max-w-full rounded bg-slate-100 dark:bg-slate-800/70" />
              </div>
              <div className="hidden sm:block h-3 w-20 rounded bg-slate-100 dark:bg-slate-800/70" />
            </div>
          ))}
        </div>
      ) : filteredItems.length === 0 ? (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-6 py-16 text-center">
          <div className="w-12 h-12 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 flex items-center justify-center mx-auto mb-4">
            <Inbox className="w-6 h-6" aria-hidden="true" />
          </div>
          <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            {items.length === 0 ? 'No live items yet' : 'No matching items'}
          </h3>
          <p className="text-sm text-slate-500 dark:text-slate-400 max-w-sm mx-auto mt-1.5 leading-relaxed">
            {items.length === 0
              ? 'Publish your first entry with optional file attachments up to 10 MB. Connected users will see it immediately.'
              : 'Try adjusting your search query or active filter tab.'}
          </p>
          {items.length === 0 ? (
            <button
              type="button"
              onClick={onNewItem}
              className="mt-5 inline-flex items-center gap-2 px-4 py-2 text-sm font-medium rounded-lg bg-slate-900 text-white hover:bg-slate-800 dark:bg-emerald-600 dark:hover:bg-emerald-500 transition-colors whitespace-nowrap shrink-0"
            >
              <Plus className="w-4 h-4" aria-hidden="true" />
              Publish First Item
            </button>
          ) : (
            <button
              type="button"
              onClick={() => {
                setQuery('');
                setFilterMode('all');
              }}
              className="mt-5 inline-flex items-center gap-2 px-4 py-2 text-sm font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
            >
              Clear filters
            </button>
          )}
        </div>
      ) : viewMode === 'list' ? (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-500 dark:text-slate-400 bg-slate-50/70 dark:bg-slate-950/40">
                  <th className="py-3 pl-5 pr-3">Item</th>
                  <th className="py-3 px-3 hidden md:table-cell">Attachment</th>
                  <th className="py-3 px-3 hidden sm:table-cell">Author</th>
                  <th className="py-3 px-3 text-right whitespace-nowrap">Created</th>
                  <th className="py-3 pl-3 pr-5 text-right whitespace-nowrap">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {filteredItems.map((item) => {
                  const safeUrl = isSafeHttpUrl(item.file_url) ? item.file_url : null;
                  const authorName = item.created_by || 'Anonymous';
                  const author = userByName.get(authorName.toLowerCase());
                  const isFlashed = flashedIds.has(item.id);

                  return (
                    <tr
                      key={item.id}
                      className={`group transition-colors hover:bg-slate-50/90 dark:hover:bg-slate-800/40 ${
                        isFlashed ? 'animate-live-flash' : ''
                      }`}
                    >
                      <td className="py-3.5 pl-5 pr-3 max-w-md">
                        <button
                          type="button"
                          onClick={() => onSelectItem(item)}
                          className="flex items-start gap-3 text-left w-full group/title"
                        >
                          <div className="w-10 h-10 rounded-lg overflow-hidden border border-slate-200 dark:border-slate-700 shrink-0 bg-slate-50 dark:bg-slate-800 flex items-center justify-center">
                            {safeUrl ? (
                              <FilePreview
                                fileUrl={safeUrl}
                                fileName={item.file_name}
                                mode="thumbnail"
                              />
                            ) : (
                              <FileText
                                className="w-4 h-4 text-slate-400 dark:text-slate-500"
                                aria-hidden="true"
                              />
                            )}
                          </div>
                          <div className="min-w-0">
                            <p className="text-sm font-medium text-slate-900 dark:text-slate-100 group-hover/title:text-emerald-700 dark:group-hover/title:text-emerald-400 transition-colors truncate">
                              {item.title}
                            </p>
                            {item.description ? (
                              <p className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5 max-w-sm">
                                {item.description}
                              </p>
                            ) : (
                              <p className="text-xs text-slate-400 dark:text-slate-500 mt-0.5">
                                No description
                              </p>
                            )}
                          </div>
                        </button>
                      </td>

                      <td className="py-3.5 px-3 hidden md:table-cell whitespace-nowrap">
                        {safeUrl ? (
                          <a
                            href={safeUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1.5 text-xs font-mono text-emerald-700 dark:text-emerald-400 hover:underline max-w-[200px]"
                          >
                            <Paperclip className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                            <span className="truncate">
                              {truncateMiddle(item.file_name || 'file', 24)}
                            </span>
                          </a>
                        ) : (
                          <span className="text-xs text-slate-400 dark:text-slate-500">—</span>
                        )}
                      </td>

                      <td className="py-3.5 px-3 hidden sm:table-cell whitespace-nowrap">
                        <div className="inline-flex items-center gap-2">
                          <Avatar name={authorName} src={author?.avatar_url} size="xs" />
                          <span className="text-xs text-slate-700 dark:text-slate-300 max-w-[120px] truncate">
                            {authorName}
                          </span>
                        </div>
                      </td>

                      <td className="py-3.5 px-3 text-right whitespace-nowrap">
                        <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
                          {formatRelativeTime(item.created_at)}
                        </span>
                      </td>

                      <td className="py-3.5 pl-3 pr-5 text-right whitespace-nowrap">
                        <div className="inline-flex items-center justify-end gap-1">
                          {safeUrl && (
                            <a
                              href={safeUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              aria-label={`Open file for ${item.title}`}
                              className="p-1.5 rounded-md text-slate-400 hover:text-slate-800 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                            >
                              <ExternalLink className="w-3.5 h-3.5" />
                            </a>
                          )}
                          <button
                            type="button"
                            onClick={() => onEditItem(item)}
                            aria-label={`Edit ${item.title}`}
                            className="p-1.5 rounded-md text-slate-400 hover:text-slate-800 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onDeleteItem(item)}
                            aria-label={`Delete ${item.title}`}
                            className="p-1.5 rounded-md text-slate-400 hover:text-red-600 dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 transition-colors"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">
          {filteredItems.map((item) => {
            const safeUrl = isSafeHttpUrl(item.file_url) ? item.file_url : null;
            const authorName = item.created_by || 'Anonymous';
            const author = userByName.get(authorName.toLowerCase());
            const isFlashed = flashedIds.has(item.id);

            return (
              <article
                key={item.id}
                className={`flex flex-col rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden transition-colors hover:border-slate-300 dark:hover:border-slate-700 ${
                  isFlashed ? 'animate-live-flash ring-1 ring-emerald-500/40' : ''
                }`}
              >
                {safeUrl && (
                  <button
                    type="button"
                    onClick={() => onSelectItem(item)}
                    className="w-full h-40 overflow-hidden bg-slate-100 dark:bg-slate-800 border-b border-slate-200 dark:border-slate-800 text-left block"
                  >
                    <FilePreview
                      fileUrl={safeUrl}
                      fileName={item.file_name}
                      mode="thumbnail"
                    />
                  </button>
                )}

                <div className="flex-1 p-5 flex flex-col">
                  <button
                    type="button"
                    onClick={() => onSelectItem(item)}
                    className="text-left group/title"
                  >
                    <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 group-hover/title:text-emerald-700 dark:group-hover/title:text-emerald-400 transition-colors line-clamp-1">
                      {item.title}
                    </h3>
                  </button>

                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1.5 line-clamp-2 leading-relaxed flex-1">
                    {item.description || 'No description provided.'}
                  </p>

                  {safeUrl && (
                    <div className="mt-3 text-xs font-mono text-emerald-700 dark:text-emerald-400 truncate">
                      {item.file_name || 'Attached file'}
                    </div>
                  )}

                  <div className="flex items-center justify-between gap-2 mt-4 pt-3 border-t border-slate-100 dark:border-slate-800">
                    <div className="flex items-center gap-2 min-w-0 text-xs text-slate-500 dark:text-slate-400">
                      <Avatar name={authorName} src={author?.avatar_url} size="xs" />
                      <span className="truncate">{authorName}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums shrink-0">
                        {formatRelativeTime(item.created_at)}
                      </span>
                    </div>

                    <div className="flex items-center gap-0.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => onEditItem(item)}
                        aria-label={`Edit ${item.title}`}
                        className="p-1.5 rounded-md text-slate-400 hover:text-slate-800 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteItem(item)}
                        aria-label={`Delete ${item.title}`}
                        className="p-1.5 rounded-md text-slate-400 hover:text-red-600 dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 transition-colors"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
