import { useState, useEffect } from 'react';
import { isSafeHttpUrl } from '../lib/supabase';
import { getInitials } from '../lib/utils';

export const AVATAR_COLOR_PRESETS = [
  { id: 'preset:emerald', label: 'Emerald', bgClass: 'bg-emerald-600 text-white' },
  { id: 'preset:sky', label: 'Sky', bgClass: 'bg-sky-600 text-white' },
  { id: 'preset:violet', label: 'Violet', bgClass: 'bg-violet-600 text-white' },
  { id: 'preset:amber', label: 'Amber', bgClass: 'bg-amber-600 text-white' },
  { id: 'preset:rose', label: 'Rose', bgClass: 'bg-rose-600 text-white' },
  { id: 'preset:slate', label: 'Slate', bgClass: 'bg-slate-600 text-white' },
] as const;

const PRESET_CLASS_MAP = new Map<string, string>(
  AVATAR_COLOR_PRESETS.map((p) => [p.id, p.bgClass])
);

const DEFAULT_TONES = [
  'bg-emerald-600 text-white',
  'bg-sky-600 text-white',
  'bg-violet-600 text-white',
  'bg-teal-600 text-white',
  'bg-cyan-700 text-white',
  'bg-slate-600 text-white',
];

function getToneForName(name: string): string {
  let hash = 0;
  for (let i = 0; i < name.length; i++) {
    hash = (hash * 31 + name.charCodeAt(i)) | 0;
  }
  return DEFAULT_TONES[Math.abs(hash) % DEFAULT_TONES.length];
}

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

export function Avatar({ name, src, size = 'sm', className = '' }: AvatarProps) {
  const [hasError, setHasError] = useState(false);

  useEffect(() => {
    setHasError(false);
  }, [src]);

  const validSrc = isSafeHttpUrl(src) && !hasError ? src : null;
  const presetClass = src ? PRESET_CLASS_MAP.get(src) : undefined;
  const label = name?.trim() || 'User';

  if (validSrc) {
    return (
      <img
        src={validSrc}
        alt={`${label} avatar`}
        referrerPolicy="no-referrer"
        onError={() => setHasError(true)}
        className={`${SIZE_CLASSES[size]} rounded-full object-cover shrink-0 bg-slate-800 ring-1 ring-white/10 ${className}`}
      />
    );
  }

  return (
    <div
      aria-label={label}
      className={`${SIZE_CLASSES[size]} ${presetClass || getToneForName(label)} rounded-full shrink-0 flex items-center justify-center font-semibold select-none ring-1 ring-white/10 ${className}`}
    >
      {getInitials(label)}
    </div>
  );
}
