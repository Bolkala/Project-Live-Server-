import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  Radio,
  Eye,
  EyeOff,
  Loader2,
  Upload,
  AlertCircle,
  Lock,
  ShieldCheck,
  Copy,
  Check,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';
import type { AppUser, SystemSettings } from '../types';
import {
  fetchBootstrap,
  interpretApiError,
  loginAccount,
  registerAccount,
  uploadFileProxy,
  validateFileSize,
} from '../lib/api';
import { SUPABASE_SETUP_SQL } from '../lib/sqlReference';
import { Avatar, AVATAR_COLOR_PRESETS } from './Avatar';

interface AuthScreenProps {
  externalNotice?: string | null;
  onClearExternalNotice?: () => void;
  onAuthenticated: (user: AppUser, isNewRegistration: boolean) => void;
}

export function AuthScreen({
  externalNotice,
  onClearExternalNotice,
  onAuthenticated,
}: AuthScreenProps) {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  // Bootstrap access settings
  const [bootLoading, setBootLoading] = useState(true);
  const [hasUsers, setHasUsers] = useState(true);
  const [settings, setSettings] = useState<SystemSettings>({
    id: 1,
    allow_login: true,
    allow_register: true,
  });
  const [backendError, setBackendError] = useState<string | null>(null);

  // Register avatar options
  const [selectedPreset, setSelectedPreset] = useState<string>(AVATAR_COLOR_PRESETS[0].id);
  const [uploadedAvatarUrl, setUploadedAvatarUrl] = useState<string | null>(null);
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [showSqlHint, setShowSqlHint] = useState(false);
  const [copiedSql, setCopiedSql] = useState(false);

  useEffect(() => {
    let active = true;
    async function load() {
      setBootLoading(true);
      try {
        const res = await fetchBootstrap();
        if (!active) return;
        setHasUsers(res.hasUsers);
        setSettings(res.settings);
        setBackendError(null);
        // Guide brand-new empty workspaces straight to first Admin setup
        if (!res.hasUsers) {
          setMode('register');
        }
      } catch (err) {
        if (!active) return;
        const parsed = interpretApiError(err, 'Connecting to backend');
        setBackendError(parsed.message);
        if (parsed.kind === 'table_missing' || parsed.kind === 'not_configured') {
          setShowSqlHint(true);
        }
      } finally {
        if (active) setBootLoading(false);
      }
    }
    void load();
    return () => {
      active = false;
    };
  }, []);

  const registrationClosed = hasUsers && !settings.allow_register;
  const loginsPaused = hasUsers && !settings.allow_login;
  const previewAvatarSrc = uploadedAvatarUrl || selectedPreset;

  const handleAvatarUpload = async (file: File | undefined | null) => {
    if (!file) return;
    setErrorMsg(null);
    if (!file.type.startsWith('image/')) {
      setErrorMsg('Please choose an image file (PNG, JPG, WebP, or GIF).');
      return;
    }
    const sizeErr = validateFileSize(file);
    if (sizeErr) {
      setErrorMsg(sizeErr);
      return;
    }

    setUploadingAvatar(true);
    try {
      const uploaded = await uploadFileProxy(file, 'avatars');
      setUploadedAvatarUrl(uploaded.fileUrl);
    } catch (err) {
      const parsed = interpretApiError(err, 'Avatar upload');
      setErrorMsg(parsed.message);
    } finally {
      setUploadingAvatar(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    onClearExternalNotice?.();
    setSubmitting(true);

    try {
      if (mode === 'login') {
        const user = await loginAccount(username, password);
        onAuthenticated(user, false);
      } else {
        if (registrationClosed) {
          setErrorMsg('Registration is currently closed by Admin');
          return;
        }
        const user = await registerAccount({
          username,
          password,
          avatar_url: uploadedAvatarUrl || selectedPreset,
        });
        onAuthenticated(user, true);
      }
    } catch (err) {
      const parsed = interpretApiError(
        err,
        mode === 'login' ? 'Sign in' : 'Registration'
      );
      setErrorMsg(parsed.message);
      if (parsed.kind === 'table_missing' || parsed.kind === 'not_configured') {
        setShowSqlHint(true);
      }
    } finally {
      setSubmitting(false);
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

  const visibleError = errorMsg || externalNotice || null;

  return (
    <div className="min-h-screen w-full flex items-center justify-center p-4 sm:p-6 bg-[#090c10] text-slate-100 relative overflow-hidden">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_top,rgba(16,185,129,0.09),transparent_55%)]"
      />

      <div className="relative w-full max-w-md space-y-6 animate-fade-in">
        <div className="text-center space-y-2">
          <div className="w-11 h-11 rounded-xl bg-emerald-600/15 border border-emerald-500/30 text-emerald-400 flex items-center justify-center mx-auto">
            <Radio className="w-5 h-5" aria-hidden="true" />
          </div>
          <h1 className="font-display text-2xl font-semibold tracking-tight text-slate-50">
            Project Live Server
          </h1>
          <p className="text-sm text-slate-400">
            Private real-time workspace
          </p>
        </div>

        <div className="rounded-2xl border border-slate-800 bg-[#11161f] p-6 sm:p-7 shadow-2xl shadow-black/40">
          {/* Segmented Mode Switch */}
          <div
            role="tablist"
            aria-label="Authentication mode"
            className="grid grid-cols-2 gap-1 p-1 rounded-lg bg-[#090c10] border border-slate-800/80 mb-6"
          >
            <button
              role="tab"
              type="button"
              aria-selected={mode === 'login'}
              onClick={() => {
                setMode('login');
                setErrorMsg(null);
                onClearExternalNotice?.();
              }}
              className={`py-2 text-sm font-medium rounded-md transition-colors whitespace-nowrap ${
                mode === 'login'
                  ? 'bg-slate-800 text-white shadow-xs'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Login
            </button>
            <button
              role="tab"
              type="button"
              aria-selected={mode === 'register'}
              onClick={() => {
                setMode('register');
                setErrorMsg(null);
                onClearExternalNotice?.();
              }}
              className={`py-2 text-sm font-medium rounded-md transition-colors whitespace-nowrap ${
                mode === 'register'
                  ? 'bg-slate-800 text-white shadow-xs'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Register
            </button>
          </div>

          {/* Backend configuration error notice */}
          {backendError && (
            <div
              role="alert"
              className="mb-4 flex items-start gap-2.5 p-3 rounded-lg border border-amber-900/70 bg-amber-950/40 text-amber-200 text-xs leading-relaxed"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-amber-400" aria-hidden="true" />
              <span className="break-words">{backendError}</span>
            </div>
          )}

          {/* First-user Admin notice */}
          {!bootLoading && !backendError && !hasUsers && mode === 'register' && (
            <div className="mb-4 flex items-start gap-2.5 p-3 rounded-lg border border-emerald-900/70 bg-emerald-950/35 text-emerald-200 text-xs leading-relaxed">
              <ShieldCheck className="w-4 h-4 shrink-0 mt-0.5 text-emerald-400" aria-hidden="true" />
              <span>
                No accounts exist yet. The first user registered will automatically receive{' '}
                <strong className="font-semibold text-white">Admin</strong> privileges.
              </span>
            </div>
          )}

          {/* Global Login Paused notice */}
          {!bootLoading && mode === 'login' && loginsPaused && (
            <div className="mb-4 flex items-start gap-2.5 p-3 rounded-lg border border-amber-900/70 bg-amber-950/35 text-amber-200 text-xs leading-relaxed">
              <Lock className="w-4 h-4 shrink-0 mt-0.5 text-amber-400" aria-hidden="true" />
              <span>
                Logins are currently paused by Admin. Only Admin accounts can sign in right now.
              </span>
            </div>
          )}

          {/* Inline Error / Blocked Account Notice */}
          {visibleError && (
            <div
              role="alert"
              className="mb-5 flex items-start gap-2.5 p-3 rounded-lg border border-red-900/70 bg-red-950/40 text-red-200 text-xs leading-relaxed"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-400" aria-hidden="true" />
              <span className="break-words">{visibleError}</span>
            </div>
          )}

          {/* Registration Closed Notice (hides Register form) */}
          {mode === 'register' && registrationClosed ? (
            <div className="py-8 px-4 rounded-xl border border-slate-800 bg-[#090c10] text-center space-y-2.5">
              <div className="w-10 h-10 rounded-full bg-slate-800 text-amber-400 flex items-center justify-center mx-auto">
                <Lock className="w-4 h-4" aria-hidden="true" />
              </div>
              <p className="text-sm font-semibold text-slate-100">
                Registration is currently closed by Admin
              </p>
              <p className="text-xs text-slate-400 leading-relaxed">
                New accounts cannot be created right now. Contact your workspace Admin for access.
              </p>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-4">
              {mode === 'register' && (
                <div className="flex flex-col items-center gap-3 pb-2">
                  <Avatar name={username || 'User'} src={previewAvatarSrc} size="xl" />
                  <div className="flex flex-wrap items-center justify-center gap-2">
                    {AVATAR_COLOR_PRESETS.map((preset) => {
                      const active = !uploadedAvatarUrl && selectedPreset === preset.id;
                      return (
                        <button
                          key={preset.id}
                          type="button"
                          aria-label={`Choose ${preset.label} avatar color`}
                          onClick={() => {
                            setUploadedAvatarUrl(null);
                            setSelectedPreset(preset.id);
                          }}
                          className={`w-6 h-6 rounded-full ${preset.bgClass} transition-transform ${
                            active
                              ? 'ring-2 ring-white ring-offset-2 ring-offset-[#11161f] scale-110'
                              : 'opacity-70 hover:opacity-100'
                          }`}
                        />
                      );
                    })}

                    <input
                      ref={fileInputRef}
                      type="file"
                      accept="image/*"
                      onChange={(e) => void handleAvatarUpload(e.target.files?.[0])}
                      className="sr-only"
                    />
                    <button
                      type="button"
                      disabled={uploadingAvatar}
                      onClick={() => fileInputRef.current?.click()}
                      className="ml-1 inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium rounded-md border border-slate-700 bg-slate-900 text-slate-300 hover:bg-slate-800 hover:text-white transition-colors whitespace-nowrap shrink-0 disabled:opacity-60"
                    >
                      {uploadingAvatar ? (
                        <Loader2 className="w-3 h-3 animate-spin" />
                      ) : (
                        <Upload className="w-3 h-3" />
                      )}
                      {uploadedAvatarUrl ? 'Change' : 'Upload'}
                    </button>
                  </div>
                </div>
              )}

              <div>
                <label
                  htmlFor="auth-name"
                  className="block text-xs font-medium text-slate-300 mb-1.5"
                >
                  Name
                </label>
                <input
                  id="auth-name"
                  type="text"
                  required
                  autoComplete="username"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="Enter your name"
                  className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-slate-700 bg-[#090c10] text-slate-100 placeholder:text-slate-500 focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 outline-none transition-colors"
                />
              </div>

              <div>
                <label
                  htmlFor="auth-password"
                  className="block text-xs font-medium text-slate-300 mb-1.5"
                >
                  Password
                </label>
                <div className="relative">
                  <input
                    id="auth-password"
                    type={showPassword ? 'text' : 'password'}
                    required
                    autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Enter password"
                    className="w-full pl-3.5 pr-10 py-2.5 text-sm rounded-lg border border-slate-700 bg-[#090c10] text-slate-100 placeholder:text-slate-500 focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 outline-none transition-colors"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-500 hover:text-slate-200 transition-colors"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <button
                type="submit"
                disabled={submitting || uploadingAvatar || bootLoading}
                className="w-full mt-2 inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white transition-colors disabled:opacity-60"
              >
                {submitting && <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />}
                <span>
                  {submitting
                    ? mode === 'login'
                      ? 'Signing in...'
                      : 'Creating account...'
                    : mode === 'login'
                      ? 'Sign In'
                      : 'Create Account'}
                </span>
              </button>
            </form>
          )}

          {/* Optional SQL migration helper */}
          <div className="mt-5 pt-4 border-t border-slate-800/80">
            <button
              type="button"
              onClick={() => setShowSqlHint((prev) => !prev)}
              className="w-full flex items-center justify-between text-xs text-slate-500 hover:text-slate-300 transition-colors"
            >
              <span>Database SQL setup & migration reference</span>
              {showSqlHint ? (
                <ChevronUp className="w-3.5 h-3.5" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5" />
              )}
            </button>

            {showSqlHint && (
              <div className="mt-3 space-y-2 animate-fade-in">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] text-slate-400">
                    Sets up tables, columns, and <span className="font-mono">system_settings</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => void handleCopySql()}
                    className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded border border-slate-700 text-slate-300 hover:bg-slate-800 whitespace-nowrap shrink-0"
                  >
                    {copiedSql ? (
                      <>
                        <Check className="w-3 h-3 text-emerald-400" />
                        Copied
                      </>
                    ) : (
                      <>
                        <Copy className="w-3 h-3" />
                        Copy SQL
                      </>
                    )}
                  </button>
                </div>
                <pre className="max-h-44 overflow-auto p-3 rounded-lg bg-[#090c10] border border-slate-800 text-[11px] font-mono text-slate-300 leading-relaxed">
                  <code>{SUPABASE_SETUP_SQL}</code>
                </pre>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
