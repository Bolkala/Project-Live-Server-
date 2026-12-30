import { useState, useEffect } from 'react';
import { isSafeAssetUrl } from '../lib/api';
import { getInitials } from '../lib/utils';

export const AVATAR_COLOR_PRESETS = [
  { id: 'color:#10b981', hex: '#10b981', label: 'Emerald', bgClass: 'bg-emerald-500 text-white' },
  { id: 'color:#0ea5e9', hex: '#0ea5e9', label: 'Sky', bgClass: 'bg-sky-500 text-white' },
  { id: 'color:#8b5cf6', hex: '#8b5cf6', label: 'Violet', bgClass: 'bg-violet-500 text-white' },
  { id: 'color:#f59e0b', hex: '#f59e0b', label: 'Amber', bgClass: 'bg-amber-500 text-white' },
  { id: 'color:#f43f5e', hex: '#f43f5e', label: 'Rose', bgClass: 'bg-rose-500 text-white' },
  { id: 'color:#64748b', hex: '#64748b', label: 'Slate', bgClass: 'bg-slate-500 text-white' },
] as const;

const PRESET_CLASS_MAP = new Map<string, string>([
  ['color:#10b981', 'bg-emerald-600 text-white'],
  ['color:#0ea5e9', 'bg-sky-600 text-white'],
  ['color:#8b5cf6', 'bg-violet-600 text-white'],
  ['color:#f59e0b', 'bg-amber-600 text-white'],
  ['color:#f43f5e', 'bg-rose-600 text-white'],
  ['color:#64748b', 'bg-slate-600 text-white'],
  // Backward compatibility for earlier preset tokens
  ['preset:emerald', 'bg-emerald-600 text-white'],
  ['preset:sky', 'bg-sky-600 text-white'],
  ['preset:violet', 'bg-violet-600 text-white'],
  ['preset:amber', 'bg-amber-600 text-white'],
  ['preset:rose', 'bg-rose-600 text-white'],
  ['preset:slate', 'bg-slate-600 text-white'],
]);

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

function isSafeImageDataUrl(src: string | null | undefined): boolean {
  if (!src) return false;
  return /^data:image\/(png|jpeg|jpg|gif|webp);base64,[A-Za-z0-9+/=]+$/.test(src.trim());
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

  const isRasterData = isSafeImageDataUrl(src);
  const validSrc = (isSafeAssetUrl(src) || isRasterData) && !hasError ? src : null;
  const presetKey = src ? src.trim().toLowerCase() : '';
  const presetClass = presetKey ? PRESET_CLASS_MAP.get(presetKey) : undefined;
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
