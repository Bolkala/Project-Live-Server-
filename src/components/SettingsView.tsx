import { useState, useEffect, useRef, type FormEvent } from 'react';
import {
  Sun,
  Moon,
  Upload,
  Loader2,
  Check,
  Copy,
  RefreshCw,
  ChevronDown,
  ChevronUp,
  Database,
  AlertCircle,
} from 'lucide-react';
import type {
  AppUser,
  ConnectionDiagnostics,
  RealtimeStatus,
  ThemePreference,
} from '../types';
import {
  isSafeHttpUrl,
  STORAGE_BUCKET,
  SUPABASE_SETUP_SQL,
  SUPABASE_URL,
  uploadFileToBucket,
  validateFileSize,
} from '../lib/supabase';
import { formatExactTimestamp } from '../lib/utils';
import { Avatar } from './Avatar';
import { ConnectionBadge } from './ConnectionBadge';

interface SettingsViewProps {
  activeUser: AppUser;
  realtimeStatus: RealtimeStatus;
  diagnostics: ConnectionDiagnostics | null;
  checkingDiagnostics: boolean;
  onSaveProfile: (updates: {
    username: string;
    avatar_url: string | null;
    theme_preference: ThemePreference;
  }) => Promise<void>;
  onThemeChangeInstant: (theme: ThemePreference) => void;
  onRunDiagnostics: () => Promise<void>;
  onReconnectRealtime: () => void;
  onAvatarUploadError: (err: unknown) => void;
  expandSqlInitially?: boolean;
}

export function SettingsView({
  activeUser,
  realtimeStatus,
  diagnostics,
  checkingDiagnostics,
  onSaveProfile,
  onThemeChangeInstant,
  onRunDiagnostics,
  onReconnectRealtime,
  onAvatarUploadError,
  expandSqlInitially = false,
}: SettingsViewProps) {
  const [username, setUsername] = useState(activeUser.username);
  const [avatarUrl, setAvatarUrl] = useState(activeUser.avatar_url || '');
  const [themePref, setThemePref] = useState<ThemePreference>(activeUser.theme_preference);
  const [saving, setSaving] = useState(false);
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const [avatarError, setAvatarError] = useState<string | null>(null);
  const [sqlExpanded, setSqlExpanded] = useState(expandSqlInitially);
  const [copiedSql, setCopiedSql] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setUsername(activeUser.username);
    setAvatarUrl(activeUser.avatar_url || '');
    setThemePref(activeUser.theme_preference);
  }, [activeUser.id, activeUser.username, activeUser.avatar_url, activeUser.theme_preference]);

  useEffect(() => {
    if (expandSqlInitially) {
      setSqlExpanded(true);
    }
  }, [expandSqlInitially]);

  const handleAvatarFile = async (file: File | undefined | null) => {
    if (!file) return;
    setAvatarError(null);
    if (!file.type.startsWith('image/')) {
      setAvatarError('Please select an image file (PNG, JPG, WebP, or GIF) for your avatar.');
      return;
    }
    const sizeErr = validateFileSize(file);
    if (sizeErr) {
      setAvatarError(sizeErr);
      return;
    }

    setUploadingAvatar(true);
    try {
      const uploaded = await uploadFileToBucket(file, 'avatars');
      setAvatarUrl(uploaded.publicUrl);
    } catch (err) {
      setAvatarError(err instanceof Error ? err.message : 'Avatar upload failed.');
      onAvatarUploadError(err);
    } finally {
      setUploadingAvatar(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const trimmedName = username.trim();
    if (!trimmedName) {
      setAvatarError('Username cannot be empty.');
      return;
    }
    const cleanUrl = avatarUrl.trim();
    if (cleanUrl && !isSafeHttpUrl(cleanUrl)) {
      setAvatarError('Avatar URL must start with https:// or http://');
      return;
    }
    setAvatarError(null);
    setSaving(true);
    try {
      await onSaveProfile({
        username: trimmedName,
        avatar_url: cleanUrl || null,
        theme_preference: themePref,
      });
    } finally {
      setSaving(false);
    }
  };

  const handleCopySql = async () => {
    try {
      await navigator.clipboard.writeText(SUPABASE_SETUP_SQL);
      setCopiedSql(true);
      setTimeout(() => setCopiedSql(false), 1800);
    } catch {
      // Clipboard may be unavailable
    }
  };

  const renderCheckLabel = (state: 'unknown' | 'ok' | 'missing' | 'error') => {
    if (state === 'ok') {
      return <span className="text-emerald-700 dark:text-emerald-400 font-medium">Ready</span>;
    }
    if (state === 'missing') {
      return <span className="text-amber-700 dark:text-amber-400 font-medium">Missing</span>;
    }
    if (state === 'error') {
      return <span className="text-red-700 dark:text-red-400 font-medium">Unreachable</span>;
    }
    return <span className="text-slate-500 dark:text-slate-400">Not checked</span>;
  };

  return (
    <div className="max-w-3xl space-y-8 animate-fade-in">
      {/* User Profile Section */}
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800">
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            User Profile & Preferences
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Changes sync automatically with{' '}
            <span className="font-mono">public.app_users</span>.
          </p>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-6">
          {avatarError && (
            <div
              role="alert"
              className="flex items-start gap-2.5 p-3 rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/30 text-red-800 dark:text-red-200 text-xs"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{avatarError}</span>
            </div>
          )}

          <div className="flex flex-col sm:flex-row sm:items-center gap-5">
            <Avatar name={username || activeUser.username} src={avatarUrl || null} size="xl" />
            <div className="flex-1 min-w-0 space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  onChange={(e) => handleAvatarFile(e.target.files?.[0])}
                  className="sr-only"
                />
                <button
                  type="button"
                  disabled={uploadingAvatar}
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 disabled:opacity-60"
                >
                  {uploadingAvatar ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Upload className="w-3.5 h-3.5" />
                  )}
                  {uploadingAvatar ? 'Uploading...' : 'Upload Avatar'}
                </button>
                {avatarUrl && (
                  <button
                    type="button"
                    onClick={() => setAvatarUrl('')}
                    className="px-3 py-1.5 text-xs font-medium rounded-lg text-slate-500 hover:text-red-600 dark:text-slate-400 dark:hover:text-red-400 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
                  >
                    Remove
                  </button>
                )}
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Upload an image to <span className="font-mono">{STORAGE_BUCKET}</span> (max 10
                MB) or paste a direct image URL below.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label
                htmlFor="profile-username"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
              >
                Username
              </label>
              <input
                id="profile-username"
                type="text"
                required
                maxLength={60}
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                className="w-full px-3.5 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:border-emerald-600 dark:focus:border-emerald-500 focus:ring-2 focus:ring-emerald-600/15 outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="profile-avatar-url"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
              >
                Avatar URL
              </label>
              <input
                id="profile-avatar-url"
                type="url"
                value={avatarUrl}
                onChange={(e) => setAvatarUrl(e.target.value)}
                placeholder="https://..."
                className="w-full px-3.5 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:border-emerald-600 dark:focus:border-emerald-500 focus:ring-2 focus:ring-emerald-600/15 outline-none font-mono text-xs"
              />
            </div>
          </div>

          <div>
            <span className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-2">
              Theme Preference
            </span>
            <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800/80">
              <button
                type="button"
                onClick={() => {
                  setThemePref('light');
                  onThemeChangeInstant('light');
                }}
                className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  themePref === 'light'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                <Sun className="w-3.5 h-3.5" aria-hidden="true" />
                Light
              </button>
              <button
                type="button"
                onClick={() => {
                  setThemePref('dark');
                  onThemeChangeInstant('dark');
                }}
                className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  themePref === 'dark'
                    ? 'bg-slate-900 text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                <Moon className="w-3.5 h-3.5" aria-hidden="true" />
                Dark
              </button>
            </div>
          </div>

          <div className="flex items-center justify-between pt-4 border-t border-slate-100 dark:border-slate-800">
            <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400 truncate max-w-[220px]">
              Profile ID: {activeUser.id}
            </span>
            <button
              type="submit"
              disabled={saving || uploadingAvatar}
              className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium rounded-lg bg-slate-900 text-white hover:bg-slate-800 dark:bg-emerald-600 dark:hover:bg-emerald-500 transition-colors whitespace-nowrap shrink-0 disabled:opacity-60"
            >
              {saving && <Loader2 className="w-4 h-4 animate-spin" />}
              {saving ? 'Syncing...' : 'Save Profile'}
            </button>
          </div>
        </form>
      </section>

      {/* Supabase Connection & Diagnostics */}
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-6 py-4 border-b border-slate-200 dark:border-slate-800">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Supabase Live Connection
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 font-mono truncate max-w-md">
              {SUPABASE_URL}
            </p>
          </div>
          <ConnectionBadge status={realtimeStatus} />
        </div>

        <div className="p-6 space-y-5">
          <div className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
            <div className="flex items-center justify-between py-2.5">
              <span className="font-mono text-xs text-slate-700 dark:text-slate-300">
                public.app_items
              </span>
              <div className="flex items-center gap-3 text-xs">
                {diagnostics?.itemsCount !== null && diagnostics?.itemsCount !== undefined && (
                  <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400">
                    {diagnostics.itemsCount} rows
                  </span>
                )}
                {renderCheckLabel(diagnostics?.itemsTable || 'unknown')}
              </div>
            </div>
            <div className="flex items-center justify-between py-2.5">
              <span className="font-mono text-xs text-slate-700 dark:text-slate-300">
                public.app_users
              </span>
              <div className="flex items-center gap-3 text-xs">
                {diagnostics?.usersCount !== null && diagnostics?.usersCount !== undefined && (
                  <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400">
                    {diagnostics.usersCount} rows
                  </span>
                )}
                {renderCheckLabel(diagnostics?.usersTable || 'unknown')}
              </div>
            </div>
            <div className="flex items-center justify-between py-2.5">
              <span className="font-mono text-xs text-slate-700 dark:text-slate-300">
                storage.{STORAGE_BUCKET}
              </span>
              <span className="text-xs">
                {renderCheckLabel(diagnostics?.storageBucket || 'unknown')}
              </span>
            </div>
          </div>

          {diagnostics?.errorDetail && (
            <p className="text-xs text-red-700 dark:text-red-400 font-mono bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900/50 rounded-lg p-3 break-words">
              {diagnostics.errorDetail}
            </p>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <span className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
              {diagnostics?.lastCheckedAt
                ? `Last checked ${formatExactTimestamp(diagnostics.lastCheckedAt)}`
                : 'Run a check to verify tables and storage bucket'}
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onReconnectRealtime}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
              >
                Reconnect Realtime
              </button>
              <button
                type="button"
                disabled={checkingDiagnostics}
                onClick={onRunDiagnostics}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg bg-slate-900 text-white hover:bg-slate-800 dark:bg-emerald-600 dark:hover:bg-emerald-500 transition-colors whitespace-nowrap shrink-0 disabled:opacity-60"
              >
                {checkingDiagnostics ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <RefreshCw className="w-3.5 h-3.5" />
                )}
                Test Connection
              </button>
            </div>
          </div>
        </div>

        {/* Collapsible SQL Reference */}
        <div className="border-t border-slate-200 dark:border-slate-800">
          <button
            type="button"
            onClick={() => setSqlExpanded((prev) => !prev)}
            className="w-full flex items-center justify-between px-6 py-3.5 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors"
          >
            <span className="inline-flex items-center gap-2">
              <Database className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
              Setup SQL Reference (Tables, Realtime & Storage Policies)
            </span>
            {sqlExpanded ? (
              <ChevronUp className="w-4 h-4 text-slate-400" />
            ) : (
              <ChevronDown className="w-4 h-4 text-slate-400" />
            )}
          </button>

          {sqlExpanded && (
            <div className="px-6 pb-5 space-y-3 animate-fade-in">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Run in your Supabase SQL Editor if any table, policy, or Realtime publication
                  is missing.
                </p>
                <button
                  type="button"
                  onClick={handleCopySql}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
                >
                  {copiedSql ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                      Copied
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" />
                      Copy SQL
                    </>
                  )}
                </button>
              </div>
              <pre className="p-4 rounded-lg bg-slate-950 text-slate-200 text-xs font-mono overflow-x-auto leading-relaxed border border-slate-800">
                <code>{SUPABASE_SETUP_SQL}</code>
              </pre>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
