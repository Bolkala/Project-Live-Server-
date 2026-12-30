import { useMemo, useState } from 'react';
import {
  Search,
  Copy,
  Check,
  Download,
  ExternalLink,
  Trash2,
  Upload,
  FolderOpen,
} from 'lucide-react';
import type { AppItem, FileCategory } from '../types';
import { isSafeHttpUrl, STORAGE_BUCKET } from '../lib/supabase';
import { formatRelativeTime, getFileCategory, getFileExtension } from '../lib/utils';
import { FilePreview } from './FilePreview';

interface FilesViewProps {
  items: AppItem[];
  onUploadClick: () => void;
  onSelectItem: (item: AppItem) => void;
  onDeleteItem: (item: AppItem) => void;
}

export function FilesView({
  items,
  onUploadClick,
  onSelectItem,
  onDeleteItem,
}: FilesViewProps) {
  const [category, setCategory] = useState<FileCategory>('all');
  const [query, setQuery] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const fileItems = useMemo(
    () => items.filter((item) => isSafeHttpUrl(item.file_url)),
    [items]
  );

  const filteredFiles = useMemo(() => {
    const q = query.trim().toLowerCase();
    return fileItems.filter((item) => {
      if (category !== 'all') {
        const cat = getFileCategory(item.file_name, item.file_url);
        if (cat !== category) return false;
      }
      if (!q) return true;
      return (
        (item.file_name || '').toLowerCase().includes(q) ||
        item.title.toLowerCase().includes(q) ||
        (item.created_by || '').toLowerCase().includes(q)
      );
    });
  }, [fileItems, category, query]);

  const handleCopy = async (id: string, url: string) => {
    try {
      await navigator.clipboard.writeText(url);
      setCopiedId(id);
      setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1600);
    } catch {
      // Clipboard API may be unavailable
    }
  };

  return (
    <div className="space-y-6 animate-fade-in">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            Public files stored in the{' '}
            <span className="font-mono text-xs text-slate-900 dark:text-slate-200">
              {STORAGE_BUCKET}
            </span>{' '}
            bucket · Max 10 MB per upload ·{' '}
            <span className="font-mono tabular-nums">{fileItems.length}</span> stored
          </p>
        </div>
        <button
          type="button"
          onClick={onUploadClick}
          className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 self-start sm:self-auto"
        >
          <Upload className="w-3.5 h-3.5" aria-hidden="true" />
          Upload File
        </button>
      </div>

      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="relative flex-1 max-w-sm">
          <Search
            className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
            aria-hidden="true"
          />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filter by filename or item title..."
            className="w-full pl-9 pr-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:border-emerald-600 dark:focus:border-emerald-500 focus:ring-2 focus:ring-emerald-600/15 outline-none"
          />
        </div>

        <div
          role="tablist"
          aria-label="Filter file types"
          className="inline-flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800/80 overflow-x-auto self-start"
        >
          {(
            [
              { id: 'all', label: 'All' },
              { id: 'image', label: 'Images' },
              { id: 'document', label: 'Documents' },
              { id: 'media', label: 'Media' },
              { id: 'other', label: 'Other' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={category === tab.id}
              onClick={() => setCategory(tab.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                category === tab.id
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {filteredFiles.length === 0 ? (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-6 py-16 text-center">
          <div className="w-12 h-12 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 flex items-center justify-center mx-auto mb-4">
            <FolderOpen className="w-6 h-6" aria-hidden="true" />
          </div>
          <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            {fileItems.length === 0 ? 'No files uploaded yet' : 'No files match this filter'}
          </h3>
          <p className="text-sm text-slate-500 dark:text-slate-400 max-w-sm mx-auto mt-1.5 leading-relaxed">
            {fileItems.length === 0
              ? 'Attach any file up to 10 MB to a live item to upload it to the app-files bucket.'
              : 'Try another file type tab or clear your search filter.'}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
          {filteredFiles.map((item) => {
            const safeUrl = item.file_url as string;
            const ext = getFileExtension(item.file_name || safeUrl).toUpperCase() || 'FILE';
            const isCopied = copiedId === item.id;

            return (
              <div
                key={item.id}
                className="flex flex-col rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden hover:border-slate-300 dark:hover:border-slate-700 transition-colors"
              >
                <button
                  type="button"
                  onClick={() => onSelectItem(item)}
                  className="w-full h-36 bg-slate-100 dark:bg-slate-800 overflow-hidden border-b border-slate-200 dark:border-slate-800 block"
                >
                  <FilePreview fileUrl={safeUrl} fileName={item.file_name} mode="thumbnail" />
                </button>

                <div className="p-4 flex-1 flex flex-col">
                  <p
                    title={item.file_name || item.title}
                    className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate"
                  >
                    {item.file_name || item.title}
                  </p>
                  <div className="flex items-center gap-1.5 mt-1 text-xs text-slate-500 dark:text-slate-400">
                    <span className="font-mono">{ext}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums">
                      {formatRelativeTime(item.created_at)}
                    </span>
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400 truncate mt-1">
                    {item.title}
                  </p>

                  <div className="flex items-center justify-between gap-1 mt-4 pt-3 border-t border-slate-100 dark:border-slate-800">
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => handleCopy(item.id, safeUrl)}
                        aria-label="Copy public file URL"
                        className="p-1.5 rounded-md text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                      >
                        {isCopied ? (
                          <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
                      </button>
                      <a
                        href={safeUrl}
                        download={item.file_name || true}
                        target="_blank"
                        rel="noopener noreferrer"
                        aria-label="Download file"
                        className="p-1.5 rounded-md text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                      >
                        <Download className="w-3.5 h-3.5" />
                      </a>
                      <a
                        href={safeUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        aria-label="Open file in new tab"
                        className="p-1.5 rounded-md text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                      </a>
                    </div>
                    <button
                      type="button"
                      onClick={() => onDeleteItem(item)}
                      aria-label={`Delete ${item.file_name || item.title}`}
                      className="p-1.5 rounded-md text-slate-400 hover:text-red-600 dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 transition-colors"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
