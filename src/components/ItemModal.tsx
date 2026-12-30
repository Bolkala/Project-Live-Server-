import { useState, useRef, useEffect, type FormEvent, type DragEvent } from 'react';
import { X, Upload, File as FileIcon, Trash2, AlertCircle, Loader2 } from 'lucide-react';
import type { AppItem } from '../types';
import { MAX_FILE_SIZE_BYTES, validateFileSize } from '../lib/supabase';
import { formatFileSize } from '../lib/utils';

export interface ItemFormPayload {
  title: string;
  description: string;
  selectedFile: File | null;
  removeExistingFile: boolean;
}

interface ItemModalProps {
  open: boolean;
  mode: 'create' | 'edit';
  initialItem?: AppItem | null;
  submitting: boolean;
  uploadStep?: string | null;
  activeUsername: string;
  onClose: () => void;
  onSubmit: (payload: ItemFormPayload) => Promise<void>;
}

export function ItemModal({
  open,
  mode,
  initialItem,
  submitting,
  uploadStep,
  activeUsername,
  onClose,
  onSubmit,
}: ItemModalProps) {
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [removeExistingFile, setRemoveExistingFile] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    setTitle(mode === 'edit' && initialItem ? initialItem.title : '');
    setDescription(mode === 'edit' && initialItem?.description ? initialItem.description : '');
    setSelectedFile(null);
    setRemoveExistingFile(false);
    setFormError(null);
    setIsDragging(false);
  }, [open, mode, initialItem]);

  useEffect(() => {
    if (!open) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !submitting) onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [open, submitting, onClose]);

  if (!open) return null;

  const handleFileSelection = (file: File | undefined | null) => {
    if (!file) return;
    const sizeErr = validateFileSize(file);
    if (sizeErr) {
      setFormError(sizeErr);
      if (fileInputRef.current) fileInputRef.current.value = '';
      return;
    }
    setFormError(null);
    setSelectedFile(file);
    setRemoveExistingFile(false);
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    if (submitting) return;
    const file = e.dataTransfer.files?.[0];
    handleFileSelection(file);
  };

  const handleFormSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const trimmedTitle = title.trim();
    if (!trimmedTitle) {
      setFormError('Please enter a title for this item.');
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
    await onSubmit({
      title: trimmedTitle,
      description: description.trim(),
      selectedFile,
      removeExistingFile,
    });
  };

  const hasExistingFile =
    mode === 'edit' && initialItem?.file_url && !removeExistingFile && !selectedFile;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/50 backdrop-blur-[2px]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !submitting) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="item-modal-title"
        className="w-full max-w-lg rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl animate-modal-enter overflow-hidden"
      >
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 dark:border-slate-800">
          <div>
            <h2
              id="item-modal-title"
              className="text-base font-semibold text-slate-900 dark:text-slate-100"
            >
              {mode === 'create' ? 'New Live Item' : 'Edit Item'}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              {mode === 'create'
                ? `Synced to public.app_items as ${activeUsername}`
                : 'Changes broadcast live to all connected users'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            aria-label="Close modal"
            className="p-1.5 rounded-md text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors disabled:opacity-50"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleFormSubmit} className="p-6 space-y-5">
          {formError && (
            <div
              role="alert"
              className="flex items-start gap-2.5 p-3 rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 text-red-800 dark:text-red-200 text-xs"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-600 dark:text-red-400" />
              <span className="leading-relaxed">{formError}</span>
            </div>
          )}

          <div>
            <label
              htmlFor="item-title"
              className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
            >
              Title
            </label>
            <input
              id="item-title"
              type="text"
              required
              maxLength={160}
              disabled={submitting}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g., Q4 Architecture Spec"
              className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:border-emerald-600 dark:focus:border-emerald-500 focus:ring-2 focus:ring-emerald-600/15 outline-none transition-colors disabled:opacity-60"
            />
          </div>

          <div>
            <label
              htmlFor="item-description"
              className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
            >
              Description
            </label>
            <textarea
              id="item-description"
              rows={3}
              maxLength={2000}
              disabled={submitting}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Add notes, context, or instructions for your team..."
              className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:border-emerald-600 dark:focus:border-emerald-500 focus:ring-2 focus:ring-emerald-600/15 outline-none transition-colors resize-none disabled:opacity-60"
            />
          </div>

          <div>
            <div className="flex items-center justify-between mb-1.5">
              <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                File Attachment
              </span>
              <span className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                Max {formatFileSize(MAX_FILE_SIZE_BYTES)}
              </span>
            </div>

            <input
              ref={fileInputRef}
              type="file"
              disabled={submitting}
              onChange={(e) => handleFileSelection(e.target.files?.[0])}
              className="sr-only"
              id="item-file-input"
            />

            {selectedFile ? (
              <div className="flex items-center justify-between gap-3 p-3 rounded-lg border border-emerald-200 dark:border-emerald-800/70 bg-emerald-50/60 dark:bg-emerald-950/30">
                <div className="flex items-center gap-2.5 min-w-0">
                  <FileIcon className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0" />
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                      {selectedFile.name}
                    </p>
                    <p className="text-xs text-slate-600 dark:text-slate-400 font-mono tabular-nums">
                      {formatFileSize(selectedFile.size)} · Ready to upload to app-files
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
                  className="p-1.5 rounded-md text-slate-500 hover:text-red-600 dark:text-slate-400 dark:hover:text-red-400 hover:bg-white dark:hover:bg-slate-900 transition-colors shrink-0"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            ) : hasExistingFile ? (
              <div className="flex items-center justify-between gap-3 p-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/50">
                <div className="flex items-center gap-2.5 min-w-0">
                  <FileIcon className="w-4 h-4 text-slate-600 dark:text-slate-300 shrink-0" />
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                      {initialItem?.file_name || 'Attached file'}
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Currently stored in app-files
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => fileInputRef.current?.click()}
                    className="px-2.5 py-1 text-xs font-medium rounded-md text-slate-700 dark:text-slate-200 hover:bg-slate-200/70 dark:hover:bg-slate-700 transition-colors whitespace-nowrap"
                  >
                    Replace
                  </button>
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => setRemoveExistingFile(true)}
                    aria-label="Remove existing file"
                    className="p-1.5 rounded-md text-slate-500 hover:text-red-600 dark:text-slate-400 dark:hover:text-red-400 hover:bg-slate-200/70 dark:hover:bg-slate-700 transition-colors"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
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
                className={`flex flex-col items-center justify-center gap-2 p-6 rounded-lg border border-dashed cursor-pointer transition-colors ${
                  isDragging
                    ? 'border-emerald-500 bg-emerald-50/70 dark:bg-emerald-950/30'
                    : 'border-slate-300 dark:border-slate-700 bg-slate-50/60 dark:bg-slate-950/50 hover:border-slate-400 dark:hover:border-slate-600 hover:bg-slate-50 dark:hover:bg-slate-800/40'
                }`}
              >
                <Upload className="w-5 h-5 text-slate-500 dark:text-slate-400" aria-hidden="true" />
                <div className="text-center">
                  <p className="text-sm font-medium text-slate-700 dark:text-slate-200">
                    Click to attach or drag a file here
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    Images, PDFs, documents, audio, or video up to 10 MB
                  </p>
                </div>
              </div>
            )}

            {mode === 'edit' && removeExistingFile && initialItem?.file_url && (
              <div className="flex items-center justify-between mt-2 text-xs text-amber-700 dark:text-amber-400">
                <span>Existing file will be removed from storage on save.</span>
                <button
                  type="button"
                  onClick={() => setRemoveExistingFile(false)}
                  className="underline hover:no-underline whitespace-nowrap shrink-0"
                >
                  Undo
                </button>
              </div>
            )}
          </div>

          <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-slate-100 dark:border-slate-800">
            <button
              type="button"
              onClick={onClose}
              disabled={submitting}
              className="px-4 py-2 text-sm font-medium rounded-lg text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium rounded-lg bg-slate-900 text-white hover:bg-slate-800 dark:bg-emerald-600 dark:hover:bg-emerald-500 transition-colors whitespace-nowrap shrink-0 disabled:opacity-60"
            >
              {submitting && <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />}
              <span>
                {submitting
                  ? uploadStep || 'Saving...'
                  : mode === 'create'
                    ? 'Publish Item'
                    : 'Save Changes'}
              </span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
