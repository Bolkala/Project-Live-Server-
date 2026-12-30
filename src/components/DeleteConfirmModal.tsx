import { useEffect } from 'react';
import { Trash2, Loader2, X } from 'lucide-react';
import type { AppItem } from '../types';

interface DeleteConfirmModalProps {
  item: AppItem | null;
  deleting: boolean;
  onCancel: () => void;
  onConfirm: (item: AppItem) => Promise<void>;
}

export function DeleteConfirmModal({
  item,
  deleting,
  onCancel,
  onConfirm,
}: DeleteConfirmModalProps) {
  useEffect(() => {
    if (!item) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !deleting) onCancel();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [item, deleting, onCancel]);

  if (!item) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/50 backdrop-blur-[2px]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !deleting) onCancel();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="delete-modal-title"
        className="w-full max-w-md rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl animate-modal-enter overflow-hidden"
      >
        <div className="flex items-start justify-between px-6 pt-5 pb-3">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-full bg-red-100 dark:bg-red-950/60 text-red-600 dark:text-red-400 flex items-center justify-center shrink-0">
              <Trash2 className="w-4 h-4" aria-hidden="true" />
            </div>
            <h2
              id="delete-modal-title"
              className="text-base font-semibold text-slate-900 dark:text-slate-100"
            >
              Delete Item?
            </h2>
          </div>
          <button
            type="button"
            onClick={onCancel}
            disabled={deleting}
            aria-label="Close confirmation"
            className="p-1.5 rounded-md text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="px-6 pb-5 text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
          <p>
            This permanently deletes{' '}
            <span className="font-medium text-slate-900 dark:text-slate-100">
              "{item.title}"
            </span>{' '}
            from <span className="font-mono text-xs">public.app_items</span> for all active
            users.
          </p>
          {item.file_url && (
            <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
              Its attached file{' '}
              <span className="font-mono break-all">
                {item.file_name || 'attachment'}
              </span>{' '}
              will also be deleted from the <span className="font-mono">app-files</span>{' '}
              storage bucket.
            </p>
          )}
        </div>

        <div className="flex items-center justify-end gap-2.5 px-6 py-4 bg-slate-50 dark:bg-slate-950/40 border-t border-slate-200 dark:border-slate-800">
          <button
            type="button"
            onClick={onCancel}
            disabled={deleting}
            className="px-4 py-2 text-sm font-medium rounded-lg text-slate-700 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={() => onConfirm(item)}
            disabled={deleting}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium rounded-lg bg-red-600 hover:bg-red-700 text-white transition-colors whitespace-nowrap shrink-0 disabled:opacity-60"
          >
            {deleting && <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />}
            <span>{deleting ? 'Deleting...' : 'Delete Item'}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
