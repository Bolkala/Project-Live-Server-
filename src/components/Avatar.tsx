import { useState, useEffect } from 'react';
import { isSafeHttpUrl } from '../lib/supabase';
import { getInitials } from '../lib/utils';

interface AvatarProps {
  name: string | null | undefined;
  src?: string | null;
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
  className?: string;
}

const SIZE_CLASSES: Record<NonNullable<AvatarProps['size']>, string> = {
  xs: 'w-6 h-6 text-[10px]',
  sm: 'w-8 h-8 text-xs',
  md: 'w-10 h-10 text-sm',
  lg: 'w-12 h-12 text-base',
  xl: 'w-16 h-16 text-lg',
};

const TONES = [
  'bg-emerald-600 text-white dark:bg-emerald-500/20 dark:text-emerald-300',
  'bg-slate-700 text-white dark:bg-slate-700 dark:text-slate-100',
  'bg-teal-600 text-white dark:bg-teal-500/20 dark:text-teal-300',
  'bg-cyan-700 text-white dark:bg-cyan-500/20 dark:text-cyan-300',
  'bg-sky-700 text-white dark:bg-sky-500/20 dark:text-sky-300',
  'bg-stone-600 text-white dark:bg-stone-600 dark:text-stone-100',
];

function getToneForName(name: string): string {
  let hash = 0;
  for (let i = 0; i < name.length; i++) {
    hash = (hash * 31 + name.charCodeAt(i)) | 0;
  }
  return TONES[Math.abs(hash) % TONES.length];
}

export function Avatar({ name, src, size = 'sm', className = '' }: AvatarProps) {
  const [hasError, setHasError] = useState(false);

  useEffect(() => {
    setHasError(false);
  }, [src]);

  const validSrc = isSafeHttpUrl(src) && !hasError ? src : null;
  const label = name?.trim() || 'Guest';

  if (validSrc) {
    return (
      <img
        src={validSrc}
        alt={`${label} avatar`}
        referrerPolicy="no-referrer"
        onError={() => setHasError(true)}
        className={`${SIZE_CLASSES[size]} rounded-full object-cover shrink-0 bg-slate-200 dark:bg-slate-800 ring-1 ring-black/5 dark:ring-white/10 ${className}`}
      />
    );
  }

  return (
    <div
      aria-label={label}
      className={`${SIZE_CLASSES[size]} ${getToneForName(label)} rounded-full shrink-0 flex items-center justify-center font-semibold select-none ring-1 ring-black/5 dark:ring-white/10 ${className}`}
    >
      {getInitials(label)}
    </div>
  );
}
