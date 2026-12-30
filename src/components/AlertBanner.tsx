import { AlertTriangle, Info, RefreshCw, X } from 'lucide-react';
import type { AppAlert } from '../types';

interface AlertBannerProps {
  alert: AppAlert;
  onDismiss: () => void;
  onRetry?: () => void;
}

export function AlertBanner({ alert, onDismiss, onRetry }: AlertBannerProps) {
  if (alert.kind === 'not_configured') {
    return (
      <div
        role="status"
        className="flex items-center justify-between gap-3 px-4 py-2.5 rounded-lg border border-slate-700/80 bg-[#11161f] text-slate-300 text-xs animate-fade-in"
      >
        <span className="inline-flex items-center gap-2 min-w-0">
          <Info className="w-3.5 h-3.5 text-amber-400 shrink-0" aria-hidden="true" />
          <span className="truncate">{alert.message}</span>
        </span>
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Dismiss notice"
          className="p-1 rounded text-slate-400 hover:text-slate-200 hover:bg-slate-800/80 transition-colors shrink-0"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>
    );
  }

  return (
    <div
      role="alert"
      className="flex flex-col sm:flex-row sm:items-start gap-3 p-4 rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50/80 dark:bg-red-950/30 text-red-900 dark:text-red-100 animate-fade-in"
    >
      <AlertTriangle className="w-5 h-5 text-red-600 dark:text-red-400 shrink-0 mt-0.5" aria-hidden="true" />
      <div className="flex-1 min-w-0">
        <p className="text-sm font-semibold">{alert.title}</p>
        <p className="text-sm text-red-800 dark:text-red-200/90 mt-0.5 break-words">
          {alert.message}
        </p>
        {alert.hint && (
          <p className="text-xs text-red-700/90 dark:text-red-300/80 mt-1.5 leading-relaxed">
            {alert.hint}
          </p>
        )}
        {onRetry && (
          <div className="flex flex-wrap items-center gap-2 mt-3">
            <button
              type="button"
              onClick={onRetry}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md bg-white dark:bg-slate-900 text-red-800 dark:text-red-200 border border-red-200 dark:border-red-800 hover:bg-red-100/60 dark:hover:bg-red-900/40 transition-colors whitespace-nowrap shrink-0"
            >
              <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
              Retry Sync
            </button>
          </div>
        )}
      </div>
      <button
        type="button"
        onClick={onDismiss}
        aria-label="Dismiss alert"
        className="self-end sm:self-start p-1 rounded-md text-red-600 dark:text-red-400 hover:bg-red-100 dark:hover:bg-red-900/40 transition-colors shrink-0"
      >
        <X className="w-4 h-4" />
      </button>
    </div>
  );
}
