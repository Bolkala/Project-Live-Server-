import { useState, useEffect } from 'react';
import {
  X,
  ExternalLink,
  Download,
  Copy,
  Check,
  Pencil,
  Trash2,
} from 'lucide-react';
import type { AppItem, AppUser } from '../types';
import { isSafeAssetUrl } from '../lib/api';
import { formatExactTimestamp, isPdfFile } from '../lib/utils';
import { Avatar } from './Avatar';
import { FilePreview } from './FilePreview';

interface ItemDetailModalProps {
  item: AppItem | null;
  author?: AppUser | null;
  onClose: () => void;
  onEdit: (item: AppItem) => void;
  onDelete: (item: AppItem) => void;
}

export function ItemDetailModal({
  item,
  author,
  onClose,
  onEdit,
  onDelete,
}: ItemDetailModalProps) {
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    setCopied(false);
  }, [item?.id]);

  useEffect(() => {
    if (!item) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [item, onClose]);

  if (!item) return null;

  const safeFileUrl = isSafeAssetUrl(item.file_url) ? item.file_url : null;
  const downloadUrl = safeFileUrl
    ? safeFileUrl.startsWith('/api/files/')
      ? `${safeFileUrl}?download=1`
      : safeFileUrl
    : null;
  const authorName = item.created_by || author?.username || 'Anonymous';
  const isPdf = safeFileUrl ? isPdfFile(item.file_name, safeFileUrl) : false;

  const handleCopyUrl = async () => {
    if (!safeFileUrl) return;
    try {
      await navigator.clipboard.writeText(safeFileUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard API may be unavailable in restricted contexts
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-[2px]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="detail-modal-title"
        className="w-full max-w-3xl max-h-[90vh] flex flex-col rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl animate-modal-enter overflow-hidden"
      >
        <div className="flex items-start justify-between gap-4 px-6 py-4 border-b border-slate-200 dark:border-slate-800">
          <div className="min-w-0">
            <h2
              id="detail-modal-title"
              className="text-lg font-semibold text-slate-900 dark:text-slate-100 break-words"
            >
              {item.title}
            </h2>
            <div className="flex flex-wrap items-center gap-2 mt-1.5 text-xs text-slate-500 dark:text-slate-400">
              <div className="inline-flex items-center gap-1.5">
                <Avatar name={authorName} src={author?.avatar_url} size="xs" />
                <span className="font-medium text-slate-700 dark:text-slate-300">
                  {authorName}
                </span>
              </div>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">
                {formatExactTimestamp(item.created_at)}
              </span>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close detail view"
            className="p-1.5 rounded-md text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-6 space-y-5">
          {item.description && (
            <p className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed whitespace-pre-wrap break-words max-w-[68ch]">
              {item.description}
            </p>
          )}

          {safeFileUrl && (
            <div className="space-y-3">
              <div className="rounded-lg border border-slate-200 dark:border-slate-800 overflow-hidden bg-slate-50 dark:bg-slate-950/50">
                {isPdf ? (
                  <iframe
                    src={safeFileUrl}
                    title={item.file_name || 'PDF Preview'}
                    className="w-full h-[55vh] bg-white"
                  />
                ) : (
                  <div className="p-3 min-h-[220px] flex items-center justify-center">
                    <FilePreview
                      fileUrl={safeFileUrl}
                      fileName={item.file_name}
                      mode="full"
                    />
                  </div>
                )}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                <span className="text-xs font-mono text-slate-500 dark:text-slate-400 truncate max-w-md">
                  {item.file_name || safeFileUrl}
                </span>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={handleCopyUrl}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
                  >
                    {copied ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                        Copied URL
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" />
                        Copy URL
                      </>
                    )}
                  </button>
                  <a
                    href={downloadUrl || safeFileUrl}
                    download={item.file_name || true}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Download
                  </a>
                  <a
                    href={safeFileUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md bg-slate-900 text-white hover:bg-slate-800 dark:bg-emerald-600 dark:hover:bg-emerald-500 transition-colors whitespace-nowrap shrink-0"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    Open Original
                  </a>
                </div>
              </div>
            </div>
          )}
        </div>

        <div className="flex items-center justify-between px-6 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40">
          <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400 truncate max-w-[200px]">
            ID: {item.id}
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                onClose();
                onEdit(item);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md text-slate-700 dark:text-slate-200 hover:bg-slate-200/70 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
            >
              <Pencil className="w-3.5 h-3.5" />
              Edit
            </button>
            <button
              type="button"
              onClick={() => {
                onClose();
                onDelete(item);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md text-red-700 dark:text-red-400 hover:bg-red-100/70 dark:hover:bg-red-950/50 transition-colors whitespace-nowrap shrink-0"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Delete
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
