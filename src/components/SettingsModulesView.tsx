import { useEffect, useState } from 'react';
import {
  Database,
  HardDrive,
  RefreshCw,
  Loader2,
  CheckCircle2,
  XCircle,
  Copy,
  Check,
  ChevronDown,
  ChevronUp,
  Archive,
  Bell,
} from 'lucide-react';
import type {
  AppAlert,
  AppUser,
  ConnectionDiagnostics,
  DiagnosticCheck,
  SyncStatus,
  SystemSettings,
} from '../types';
import { SUPABASE_SETUP_SQL } from '../lib/sqlReference';
import { formatExactTimestamp } from '../lib/utils';
import { AdminControlSection } from './AdminControlSection';

interface SettingsModulesViewProps {
  currentUser: AppUser;
  users: AppUser[];
  settings: SystemSettings;
  diagnostics: ConnectionDiagnostics | null;
  checkingDiagnostics: boolean;
  syncStatus: SyncStatus;
  onRunDiagnostics: () => Promise<void>;
  onUsersChange: (users: AppUser[]) => void;
  onSettingsChange: (settings: SystemSettings) => void;
  onAlert: (alert: AppAlert) => void;
  onToast: (type: 'success' | 'info' | 'error', message: string) => void;
}

function StatusRow({
  label,
  sublabel,
  check,
}: {
  label: string;
  sublabel: string;
  check: DiagnosticCheck | undefined;
}) {
  const status = check?.status ?? 'unknown';
  const isOk = status === 'ok';
  const isChecking = !check;

  return (
    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 py-3.5">
      <div className="min-w-0">
        <p className="text-sm font-medium text-slate-100 font-mono truncate">{label}</p>
        <p className="text-xs text-slate-400 mt-0.5 break-words">
          {check?.detail ? check.detail : sublabel}
        </p>
      </div>

      <div className="flex items-center gap-4 shrink-0 text-xs">
        {check?.latencyMs !== null && check?.latencyMs !== undefined && (
          <span className="font-mono tabular-nums text-slate-400">{check.latencyMs} ms</span>
        )}
        {isChecking ? (
          <span className="inline-flex items-center gap-1.5 text-slate-400">
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
            Checking
          </span>
        ) : isOk ? (
          <span className="inline-flex items-center gap-1.5 text-emerald-400 font-medium">
            <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
            Connected{check.count !== null && check.count !== undefined ? ` (${check.count})` : ''}
          </span>
        ) : (
          <span className="inline-flex items-center gap-1.5 text-red-400 font-medium">
            <XCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
            {status === 'missing' ? 'Missing' : 'Error'}
          </span>
        )}
      </div>
    </div>
  );
}

export function SettingsModulesView({
  currentUser,
  users,
  settings,
  diagnostics,
  checkingDiagnostics,
  syncStatus,
  onRunDiagnostics,
  onUsersChange,
  onSettingsChange,
  onAlert,
  onToast,
}: SettingsModulesViewProps) {
  const [sqlOpen, setSqlOpen] = useState(false);
  const [copiedSql, setCopiedSql] = useState(false);

  useEffect(() => {
    void onRunDiagnostics();
  }, [onRunDiagnostics]);

  const handleCopySql = async () => {
    try {
      await navigator.clipboard.writeText(SUPABASE_SETUP_SQL);
      setCopiedSql(true);
      setTimeout(() => setCopiedSql(false), 1800);
    } catch {
      // Clipboard API may be unavailable
    }
  };

  const allOk =
    diagnostics &&
    diagnostics.usersTable.status === 'ok' &&
    diagnostics.itemsTable.status === 'ok' &&
    diagnostics.settingsTable.status === 'ok' &&
    diagnostics.storageBucket.status === 'ok';

  return (
    <div className="max-w-3xl space-y-6 animate-fade-in">
      <div>
        <h1 className="font-display text-xl sm:text-2xl font-semibold tracking-tight text-slate-50">
          Settings
        </h1>
        <p className="text-sm text-slate-400 mt-1">
          Connection diagnostics{currentUser.is_admin ? ', admin access controls,' : ''} and workspace modules
        </p>
      </div>

      {/* Admin Control Panel (only rendered for Admins) */}
      {currentUser.is_admin && (
        <AdminControlSection
          currentUser={currentUser}
          users={users}
          settings={settings}
          onUsersChange={onUsersChange}
          onSettingsChange={onSettingsChange}
          onAlert={onAlert}
          onToast={onToast}
        />
      )}

      {/* 1. Connection Block (proxied via /api/diagnostics — zero URL/key exposure) */}
      <section className="rounded-xl border border-slate-800 bg-[#11161f] overflow-hidden">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-6 py-4 border-b border-slate-800">
          <div className="flex items-start gap-3 min-w-0">
            <div className="w-9 h-9 rounded-lg bg-slate-800/80 text-emerald-400 flex items-center justify-center shrink-0">
              <Database className="w-4 h-4" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <h2 className="text-base font-semibold text-slate-100">Connection</h2>
              <p className="text-xs font-mono text-slate-400 mt-0.5 truncate">
                Serverless Backend Proxy (/api/*)
              </p>
            </div>
          </div>

          {diagnostics && (
            <span
              className={`inline-flex items-center gap-1.5 text-xs font-medium shrink-0 ${
                allOk ? 'text-emerald-400' : 'text-red-400'
              }`}
            >
              <span
                aria-hidden="true"
                className={`w-2 h-2 rounded-full ${allOk ? 'bg-emerald-500' : 'bg-red-500'}`}
              />
              {allOk ? 'All Systems Ready' : 'Attention Needed'}
            </span>
          )}
        </div>

        <div className="px-6 py-2 divide-y divide-slate-800/70">
          <StatusRow
            label="database.app_users"
            sublabel="Member accounts, roles, blocks, and live online state"
            check={diagnostics?.usersTable}
          />
          <StatusRow
            label="database.app_items"
            sublabel="Shared file records and notes metadata"
            check={diagnostics?.itemsTable}
          />
          <StatusRow
            label="database.system_settings"
            sublabel="Global login and registration access switches"
            check={diagnostics?.settingsTable}
          />
          <StatusRow
            label="storage.app-files"
            sublabel="Cloud storage bucket checked server-side via .list()"
            check={diagnostics?.storageBucket}
          />
          <div className="flex items-center justify-between py-3.5 text-sm">
            <div>
              <p className="font-medium text-slate-100 font-mono text-sm">sync.stream</p>
              <p className="text-xs text-slate-400 mt-0.5">
                Live polling sync for online members, files, and admin blocks
              </p>
            </div>
            <span
              className={`inline-flex items-center gap-1.5 text-xs font-medium ${
                syncStatus === 'connected'
                  ? 'text-emerald-400'
                  : syncStatus === 'error'
                    ? 'text-red-400'
                    : 'text-amber-400'
              }`}
            >
              <span
                aria-hidden="true"
                className={`w-2 h-2 rounded-full ${
                  syncStatus === 'connected'
                    ? 'bg-emerald-500'
                    : syncStatus === 'error'
                      ? 'bg-red-500'
                      : 'bg-amber-500'
                }`}
              />
              {syncStatus === 'connected'
                ? 'Live'
                : syncStatus === 'connecting'
                  ? 'Connecting'
                  : syncStatus === 'offline'
                    ? 'Offline'
                    : 'Error'}
            </span>
          </div>
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-6 py-4 bg-[#0d121a] border-t border-slate-800">
          <div className="text-xs text-slate-400 font-mono tabular-nums flex flex-wrap items-center gap-2">
            {diagnostics?.overallPingMs !== null && diagnostics?.overallPingMs !== undefined && (
              <span>Ping: {diagnostics.overallPingMs} ms</span>
            )}
            {diagnostics?.lastCheckedAt && (
              <>
                <span aria-hidden="true">·</span>
                <span>Checked {formatExactTimestamp(diagnostics.lastCheckedAt)}</span>
              </>
            )}
          </div>

          <button
            type="button"
            disabled={checkingDiagnostics}
            onClick={() => void onRunDiagnostics()}
            className="inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-semibold rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white transition-colors whitespace-nowrap shrink-0 disabled:opacity-60"
          >
            {checkingDiagnostics ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <RefreshCw className="w-3.5 h-3.5" />
            )}
            {checkingDiagnostics ? 'Checking...' : 'Re-run Diagnostics'}
          </button>
        </div>

        {/* Collapsible SQL reference */}
        <div className="border-t border-slate-800">
          <button
            type="button"
            onClick={() => setSqlOpen((prev) => !prev)}
            className="w-full flex items-center justify-between px-6 py-3 text-xs font-medium text-slate-400 hover:text-slate-200 hover:bg-slate-800/30 transition-colors"
          >
            <span className="inline-flex items-center gap-2">
              <HardDrive className="w-3.5 h-3.5" aria-hidden="true" />
              Database SQL Setup & Migration Reference
            </span>
            {sqlOpen ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
          </button>

          {sqlOpen && (
            <div className="px-6 pb-5 space-y-3 animate-fade-in">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs text-slate-400">
                  Run in your Supabase SQL Editor if any check reports Missing or Error.
                </span>
                <button
                  type="button"
                  onClick={() => void handleCopySql()}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md border border-slate-700 text-slate-200 hover:bg-slate-800 whitespace-nowrap shrink-0"
                >
                  {copiedSql ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-emerald-400" />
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
              <pre className="p-4 rounded-lg bg-[#090c10] border border-slate-800 text-xs font-mono text-slate-300 overflow-x-auto leading-relaxed">
                <code>{SUPABASE_SETUP_SQL}</code>
              </pre>
            </div>
          )}
        </div>
      </section>

      {/* 2. Backup Block (Placeholder) */}
      <section className="rounded-xl border border-slate-800 bg-[#11161f] p-6">
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="w-9 h-9 rounded-lg bg-slate-800/80 text-slate-400 flex items-center justify-center shrink-0">
              <Archive className="w-4 h-4" aria-hidden="true" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-slate-100">Backup</h2>
              <p className="text-xs text-slate-400 mt-0.5 leading-relaxed">
                Automated snapshots, JSON export archives, and point-in-time restore tools.
              </p>
            </div>
          </div>
          <span className="text-xs font-medium text-slate-500 whitespace-nowrap shrink-0">
            Coming Soon
          </span>
        </div>
      </section>

      {/* 3. Notification Block (Placeholder) */}
      <section className="rounded-xl border border-slate-800 bg-[#11161f] p-6">
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="w-9 h-9 rounded-lg bg-slate-800/80 text-slate-400 flex items-center justify-center shrink-0">
              <Bell className="w-4 h-4" aria-hidden="true" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-slate-100">Notifications</h2>
              <p className="text-xs text-slate-400 mt-0.5 leading-relaxed">
                Browser alerts for new member sign-ins, file uploads, and mentions.
              </p>
            </div>
          </div>
          <span className="text-xs font-medium text-slate-500 whitespace-nowrap shrink-0">
            Coming Soon
          </span>
        </div>
      </section>
    </div>
  );
}
