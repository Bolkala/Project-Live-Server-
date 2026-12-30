import { useMemo, useRef, useState, type DragEvent, type FormEvent } from 'react';
import {
  Search,
  Upload,
  File as FileIcon,
  Trash2,
  Pencil,
  ExternalLink,
  Copy,
  Check,
  Download,
  Loader2,
  AlertCircle,
  LayoutGrid,
  List,
  FolderOpen,
  FileText,
} from 'lucide-react';
import type { AppItem, AppUser } from '../types';
import { isSafeAssetUrl, MAX_FILE_SIZE_BYTES, validateFileSize } from '../lib/api';
import { formatFileSize, formatRelativeTime, truncateMiddle } from '../lib/utils';
import { Avatar } from './Avatar';
import { FilePreview } from './FilePreview';
import type { ItemFormPayload } from './ItemModal';

type FilterMode = 'all' | 'files' | 'notes';
type ViewMode = 'list' | 'grid';

interface FilesHubViewProps {
  items: AppItem[];
  users: AppUser[];
  loading: boolean;
  flashedIds: Set<string>;
  activeUsername: string;
  submitting: boolean;
  uploadStep: string | null;
  onCreateItem: (payload: ItemFormPayload) => Promise<boolean>;
  onSelectItem: (item: AppItem) => void;
  onEditItem: (item: AppItem) => void;
  onDeleteItem: (item: AppItem) => void;
}

export function FilesHubView({
  items,
  users,
  loading,
  flashedIds,
  activeUsername,
  submitting,
  uploadStep,
  onCreateItem,
  onSelectItem,
  onEditItem,
  onDeleteItem,
}: FilesHubViewProps) {
  // Inline upload form state
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // List controls
  const [query, setQuery] = useState('');
  const [filterMode, setFilterMode] = useState<FilterMode>('all');
  const [viewMode, setViewMode] = useState<ViewMode>('list');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const userByName = useMemo(() => {
    const map = new Map<string, AppUser>();
    for (const u of users) map.set(u.username.toLowerCase(), u);
    return map;
  }, [users]);

  const filesCount = useMemo(
    () => items.filter((item) => isSafeAssetUrl(item.file_url)).length,
    [items]
  );

  const filteredItems = useMemo(() => {
    const q = query.trim().toLowerCase();
    return items.filter((item) => {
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
  }, [items, query, filterMode]);

  const handleFilePick = (file: File | undefined | null) => {
    if (!file) return;
    const sizeErr = validateFileSize(file);
    if (sizeErr) {
      setFormError(sizeErr);
      if (fileInputRef.current) fileInputRef.current.value = '';
      return;
    }
    setFormError(null);
    setSelectedFile(file);
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    if (submitting) return;
    handleFilePick(e.dataTransfer.files?.[0]);
  };

  const handleFormSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const trimmedTitle = title.trim();
    if (!trimmedTitle) {
      setFormError('Please enter a title before uploading.');
      return;
    }
    if (selectedFile) {
      const sizeErr = validateFileSize(selectedFile);
      if (sizeErr) {
        setFormError(sizeErr);
        return;
      }
    }
    setFormError(null);
    const ok = await onCreateItem({
      title: trimmedTitle,
      description: description.trim(),
      selectedFile,
      removeExistingFile: false,
    });
    if (ok) {
      setTitle('');
      setDescription('');
      setSelectedFile(null);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleCopyUrl = async (id: string, url: string) => {
    try {
      await navigator.clipboard.writeText(url);
      setCopiedId(id);
      setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1600);
    } catch {
      // Clipboard API may be unavailable
    }
  };

  return (
    <div className="space-y-8 animate-fade-in">
      {/* Page Title */}
      <div>
        <h1 className="font-display text-xl sm:text-2xl font-semibold tracking-tight text-slate-50">
          Files & Shared Records
        </h1>
        <p className="text-sm text-slate-400 mt-1 tabular-nums">
          {items.length} items · {filesCount} files stored securely · Max 10 MB per upload
        </p>
      </div>

      {/* Inline Upload & Publish Form */}
      <section className="rounded-xl border border-slate-800 bg-[#11161f] p-5 sm:p-6">
        <div className="flex items-center justify-between gap-2 mb-4">
          <h2 className="text-sm font-semibold text-slate-100">Upload File or Create Item</h2>
          <span className="text-xs text-slate-400">
            Posting as <span className="text-slate-200 font-medium">{activeUsername}</span>
          </span>
        </div>

        {formError && (
          <div
            role="alert"
            className="mb-4 flex items-start gap-2.5 p-3 rounded-lg border border-red-900/70 bg-red-950/40 text-red-200 text-xs"
          >
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-400" />
            <span>{formError}</span>
          </div>
        )}

        <form onSubmit={handleFormSubmit} className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <div className="lg:col-span-7 space-y-3">
            <input
              type="text"
              required
              maxLength={160}
              disabled={submitting}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Title (e.g., Release Notes or Design Mockup)"
              className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-slate-700 bg-[#090c10] text-slate-100 placeholder:text-slate-500 focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 outline-none disabled:opacity-60"
            />
            <textarea
              rows={2}
              maxLength={2000}
              disabled={submitting}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Optional description or notes..."
              className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-slate-700 bg-[#090c10] text-slate-100 placeholder:text-slate-500 focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 outline-none resize-none disabled:opacity-60"
            />
          </div>

          <div className="lg:col-span-5 flex flex-col gap-3">
            <input
              ref={fileInputRef}
              type="file"
              disabled={submitting}
              onChange={(e) => handleFilePick(e.target.files?.[0])}
              className="sr-only"
            />

            {selectedFile ? (
              <div className="flex-1 flex items-center justify-between gap-3 p-3 rounded-lg border border-emerald-700/60 bg-emerald-950/30">
                <div className="flex items-center gap-2.5 min-w-0">
                  <FileIcon className="w-4 h-4 text-emerald-400 shrink-0" />
                  <div className="min-w-0">
                    <p className="text-xs font-medium text-slate-100 truncate">
                      {selectedFile.name}
                    </p>
                    <p className="text-[11px] font-mono tabular-nums text-emerald-300/80">
                      {formatFileSize(selectedFile.size)} · Ready
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => {
                    setSelectedFile(null);
                    if (fileInputRef.current) fileInputRef.current.value = '';
                  }}
                  aria-label="Remove selected file"
                  className="p-1.5 rounded text-slate-400 hover:text-red-400 hover:bg-slate-900/70 transition-colors shrink-0"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            ) : (
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  if (!submitting) setIsDragging(true);
                }}
                onDragLeave={() => setIsDragging(false)}
                onDrop={handleDrop}
                onClick={() => !submitting && fileInputRef.current?.click()}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if ((e.key === 'Enter' || e.key === ' ') && !submitting) {
                    e.preventDefault();
                    fileInputRef.current?.click();
                  }
                }}
                className={`flex-1 min-h-[76px] flex flex-col items-center justify-center gap-1 px-4 py-3 rounded-lg border border-dashed cursor-pointer transition-colors ${
                  isDragging
                    ? 'border-emerald-500 bg-emerald-950/30'
                    : 'border-slate-700 bg-[#090c10] hover:border-slate-500'
                }`}
              >
                <div className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-200">
                  <Upload className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
                  <span>Attach file (drag or click)</span>
                </div>
                <span className="text-[11px] font-mono tabular-nums text-slate-500">
                  Max {formatFileSize(MAX_FILE_SIZE_BYTES)}
                </span>
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white transition-colors disabled:opacity-60"
            >
              {submitting ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>{uploadStep || 'Publishing...'}</span>
                </>
              ) : (
                <>
                  <Upload className="w-4 h-4" />
                  <span>{selectedFile ? 'Upload & Publish' : 'Publish Item'}</span>
                </>
              )}
            </button>
          </div>
        </form>
      </section>

      {/* Filter & View Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex flex-col sm:flex-row sm:items-center gap-3 flex-1 min-w-0">
          <div className="relative flex-1 max-w-md">
            <Search
              className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search titles, filenames, or authors..."
              className="w-full pl-9 pr-3 py-2 text-sm rounded-lg border border-slate-800 bg-[#11161f] text-slate-100 placeholder:text-slate-500 focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 outline-none"
            />
          </div>

          <div
            role="tablist"
            aria-label="Filter items"
            className="inline-flex items-center gap-1 p-1 rounded-lg bg-[#11161f] border border-slate-800 self-start"
          >
            {(
              [
                { id: 'all', label: 'All' },
                { id: 'files', label: 'With Files' },
                { id: 'notes', label: 'Notes Only' },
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
                    ? 'bg-slate-800 text-white'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        <div className="inline-flex items-center p-1 rounded-lg bg-[#11161f] border border-slate-800 self-start sm:self-auto">
          <button
            type="button"
            onClick={() => setViewMode('list')}
            aria-label="List view"
            aria-pressed={viewMode === 'list'}
            className={`p-1.5 rounded-md transition-colors ${
              viewMode === 'list' ? 'bg-slate-800 text-white' : 'text-slate-400 hover:text-slate-200'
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
              viewMode === 'grid' ? 'bg-slate-800 text-white' : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <LayoutGrid className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* File List / Grid */}
      {loading ? (
        <div className="rounded-xl border border-slate-800 bg-[#11161f] divide-y divide-slate-800/80">
          {[1, 2, 3].map((row) => (
            <div key={row} className="flex items-center gap-4 px-5 py-4 animate-pulse">
              <div className="w-10 h-10 rounded-lg bg-slate-800 shrink-0" />
              <div className="flex-1 space-y-2">
                <div className="h-4 w-48 rounded bg-slate-800" />
                <div className="h-3 w-72 max-w-full rounded bg-slate-800/60" />
              </div>
            </div>
          ))}
        </div>
      ) : filteredItems.length === 0 ? (
        <div className="rounded-xl border border-slate-800 bg-[#11161f] px-6 py-14 text-center">
          <div className="w-12 h-12 rounded-full bg-slate-800/80 text-slate-400 flex items-center justify-center mx-auto mb-3">
            <FolderOpen className="w-6 h-6" aria-hidden="true" />
          </div>
          <h3 className="text-base font-semibold text-slate-100">
            {items.length === 0 ? 'No files or items yet' : 'No matching entries'}
          </h3>
          <p className="text-sm text-slate-400 mt-1">
            {items.length === 0
              ? 'Use the upload form above to share your first file or note live.'
              : 'Try adjusting your search or filter.'}
          </p>
        </div>
      ) : viewMode === 'list' ? (
        <div className="rounded-xl border border-slate-800 bg-[#11161f] overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-800 text-xs font-medium text-slate-400 bg-[#0d121a]">
                  <th className="py-3 pl-5 pr-3">Item / Preview</th>
                  <th className="py-3 px-3 hidden md:table-cell">File</th>
                  <th className="py-3 px-3 hidden sm:table-cell">Author</th>
                  <th className="py-3 px-3 text-right whitespace-nowrap">Uploaded</th>
                  <th className="py-3 pl-3 pr-5 text-right whitespace-nowrap">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {filteredItems.map((item) => {
                  const safeUrl = isSafeAssetUrl(item.file_url) ? item.file_url : null;
                  const downloadUrl = safeUrl
                    ? safeUrl.startsWith('/api/files/')
                      ? `${safeUrl}?download=1`
                      : safeUrl
                    : null;
                  const authorName = item.created_by || 'Anonymous';
                  const author = userByName.get(authorName.toLowerCase());
                  const isFlashed = flashedIds.has(item.id);
                  const isCopied = copiedId === item.id;

                  return (
                    <tr
                      key={item.id}
                      className={`hover:bg-slate-800/35 transition-colors ${
                        isFlashed ? 'animate-live-flash' : ''
                      }`}
                    >
                      <td className="py-3.5 pl-5 pr-3 max-w-md">
                        <button
                          type="button"
                          onClick={() => onSelectItem(item)}
                          className="flex items-start gap-3 text-left w-full group"
                        >
                          <div className="w-10 h-10 rounded-lg overflow-hidden border border-slate-700 shrink-0 bg-slate-900 flex items-center justify-center">
                            {safeUrl ? (
                              <FilePreview
                                fileUrl={safeUrl}
                                fileName={item.file_name}
                                mode="thumbnail"
                              />
                            ) : (
                              <FileText className="w-4 h-4 text-slate-500" aria-hidden="true" />
                            )}
                          </div>
                          <div className="min-w-0">
                            <p className="text-sm font-medium text-slate-100 group-hover:text-emerald-400 transition-colors truncate">
                              {item.title}
                            </p>
                            <p className="text-xs text-slate-400 truncate mt-0.5 max-w-sm">
                              {item.description || 'No description'}
                            </p>
                          </div>
                        </button>
                      </td>

                      <td className="py-3.5 px-3 hidden md:table-cell whitespace-nowrap">
                        {safeUrl ? (
                          <a
                            href={safeUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="font-mono text-xs text-emerald-400 hover:underline truncate max-w-[200px] inline-block align-bottom"
                          >
                            {truncateMiddle(item.file_name || 'file', 24)}
                          </a>
                        ) : (
                          <span className="text-xs text-slate-500">—</span>
                        )}
                      </td>

                      <td className="py-3.5 px-3 hidden sm:table-cell whitespace-nowrap">
                        <div className="inline-flex items-center gap-2">
                          <Avatar name={authorName} src={author?.avatar_url} size="xs" />
                          <span className="text-xs text-slate-300 max-w-[120px] truncate">
                            {authorName}
                          </span>
                        </div>
                      </td>

                      <td className="py-3.5 px-3 text-right font-mono text-xs tabular-nums text-slate-400 whitespace-nowrap">
                        {formatRelativeTime(item.created_at)}
                      </td>

                      <td className="py-3.5 pl-3 pr-5 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-0.5">
                          {safeUrl && (
                            <>
                              <button
                                type="button"
                                onClick={() => void handleCopyUrl(item.id, safeUrl)}
                                aria-label="Copy file URL"
                                className="p-1.5 rounded-md text-slate-400 hover:text-slate-100 hover:bg-slate-800 transition-colors"
                              >
                                {isCopied ? (
                                  <Check className="w-3.5 h-3.5 text-emerald-400" />
                                ) : (
                                  <Copy className="w-3.5 h-3.5" />
                                )}
                              </button>
                              <a
                                href={downloadUrl || safeUrl}
                                download={item.file_name || true}
                                target="_blank"
                                rel="noopener noreferrer"
                                aria-label="Download file"
                                className="p-1.5 rounded-md text-slate-400 hover:text-slate-100 hover:bg-slate-800 transition-colors"
                              >
                                <Download className="w-3.5 h-3.5" />
                              </a>
                            </>
                          )}
                          <button
                            type="button"
                            onClick={() => onEditItem(item)}
                            aria-label={`Edit ${item.title}`}
                            className="p-1.5 rounded-md text-slate-400 hover:text-slate-100 hover:bg-slate-800 transition-colors"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onDeleteItem(item)}
                            aria-label={`Delete ${item.title}`}
                            className="p-1.5 rounded-md text-slate-400 hover:text-red-400 hover:bg-red-950/40 transition-colors"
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
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {filteredItems.map((item) => {
            const safeUrl = isSafeAssetUrl(item.file_url) ? item.file_url : null;
            const authorName = item.created_by || 'Anonymous';
            const author = userByName.get(authorName.toLowerCase());
            const isFlashed = flashedIds.has(item.id);

            return (
              <article
                key={item.id}
                className={`flex flex-col rounded-xl border border-slate-800 bg-[#11161f] overflow-hidden hover:border-slate-700 transition-colors ${
                  isFlashed ? 'animate-live-flash ring-1 ring-emerald-500/40' : ''
                }`}
              >
                {safeUrl && (
                  <button
                    type="button"
                    onClick={() => onSelectItem(item)}
                    className="w-full h-40 overflow-hidden bg-slate-900 border-b border-slate-800 block"
                  >
                    <FilePreview fileUrl={safeUrl} fileName={item.file_name} mode="thumbnail" />
                  </button>
                )}

                <div className="flex-1 p-4 flex flex-col">
                  <button
                    type="button"
                    onClick={() => onSelectItem(item)}
                    className="text-left group"
                  >
                    <h3 className="text-sm font-semibold text-slate-100 group-hover:text-emerald-400 transition-colors line-clamp-1">
                      {item.title}
                    </h3>
                  </button>

                  <p className="text-xs text-slate-400 mt-1 line-clamp-2 flex-1 leading-relaxed">
                    {item.description || 'No description provided.'}
                  </p>

                  {safeUrl && (
                    <a
                      href={safeUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="mt-2.5 inline-flex items-center gap-1 font-mono text-xs text-emerald-400 hover:underline truncate"
                    >
                      <span className="truncate">{item.file_name || 'Attached file'}</span>
                      <ExternalLink className="w-3 h-3 shrink-0" />
                    </a>
                  )}

                  <div className="flex items-center justify-between gap-2 mt-4 pt-3 border-t border-slate-800/80">
                    <div className="flex items-center gap-2 min-w-0 text-xs text-slate-400">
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
                        className="p-1.5 rounded-md text-slate-400 hover:text-slate-100 hover:bg-slate-800 transition-colors"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteItem(item)}
                        aria-label={`Delete ${item.title}`}
                        className="p-1.5 rounded-md text-slate-400 hover:text-red-400 hover:bg-red-950/40 transition-colors"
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
