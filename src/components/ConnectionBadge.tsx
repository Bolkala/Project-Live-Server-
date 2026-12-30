import type { RealtimeStatus } from '../types';

interface ConnectionBadgeProps {
  status: RealtimeStatus;
  onClick?: () => void;
  compact?: boolean;
}

const STATUS_META: Record<
  RealtimeStatus,
  { label: string; shortLabel: string; dotClass: string; textClass: string; title: string }
> = {
  connected: {
    label: 'Realtime Live',
    shortLabel: 'Live',
    dotClass: 'bg-emerald-500',
    textClass: 'text-emerald-700 dark:text-emerald-400',
    title: 'Subscribed to Supabase Realtime postgres_changes',
  },
  connecting: {
    label: 'Connecting...',
    shortLabel: 'Connecting',
    dotClass: 'bg-amber-500',
    textClass: 'text-amber-700 dark:text-amber-400',
    title: 'Opening Supabase Realtime WebSocket connection',
  },
  reconnecting: {
    label: 'Reconnecting...',
    shortLabel: 'Syncing',
    dotClass: 'bg-amber-500',
    textClass: 'text-amber-700 dark:text-amber-400',
    title: 'Re-establishing Supabase Realtime connection',
  },
  offline: {
    label: 'Offline',
    shortLabel: 'Offline',
    dotClass: 'bg-slate-400 dark:bg-slate-500',
    textClass: 'text-slate-600 dark:text-slate-400',
    title: 'Browser or Supabase Realtime channel is offline',
  },
  error: {
    label: 'Sync Error',
    shortLabel: 'Error',
    dotClass: 'bg-red-500',
    textClass: 'text-red-700 dark:text-red-400',
    title: 'Supabase Realtime encountered a connection error',
  },
};

export function ConnectionBadge({ status, onClick, compact = false }: ConnectionBadgeProps) {
  const meta = STATUS_META[status];
  const Tag = onClick ? 'button' : 'div';

  return (
    <Tag
      type={onClick ? 'button' : undefined}
      onClick={onClick}
      title={meta.title}
      className={`inline-flex items-center gap-2 text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
        onClick
          ? 'px-2.5 py-1.5 rounded-md hover:bg-slate-100 dark:hover:bg-slate-800/80 focus-visible:outline-2 focus-visible:outline-offset-2'
          : ''
      } ${meta.textClass}`}
    >
      <span className="relative flex h-2 w-2 shrink-0" aria-hidden="true">
        {(status === 'connected' || status === 'connecting' || status === 'reconnecting') && (
          <span
            className={`absolute inline-flex h-full w-full rounded-full opacity-50 ${
              status === 'connected' ? 'animate-ping' : 'animate-pulse'
            } ${meta.dotClass}`}
          />
        )}
        <span className={`relative inline-flex rounded-full h-2 w-2 ${meta.dotClass}`} />
      </span>
      <span>{compact ? meta.shortLabel : meta.label}</span>
    </Tag>
  );
}
