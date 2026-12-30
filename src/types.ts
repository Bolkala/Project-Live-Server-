export type ThemePreference = 'light' | 'dark';

export interface AppItem {
  id: string;
  title: string;
  description: string | null;
  file_url: string | null;
  file_name: string | null;
  created_by: string | null;
  created_at: string;
}

export interface AppUser {
  id: string;
  username: string;
  avatar_url: string | null;
  theme_preference: ThemePreference;
  is_online: boolean;
  is_admin: boolean;
  is_blocked: boolean;
  created_at: string | null;
}

export interface SystemSettings {
  id: number;
  allow_login: boolean;
  allow_register: boolean;
}

export type SyncStatus =
  | 'connecting'
  | 'connected'
  | 'offline'
  | 'error';

export type WorkspaceView = 'home' | 'files' | 'chat' | 'project' | 'setting' | 'admin';

export type FileCategory = 'all' | 'image' | 'document' | 'media' | 'other';

export type ErrorKind =
  | 'not_configured'
  | 'paused'
  | 'network'
  | 'blocked'
  | 'login_paused'
  | 'register_closed'
  | 'table_missing'
  | 'bucket_missing'
  | 'rls'
  | 'file_size'
  | 'forbidden'
  | 'validation'
  | 'unknown';

export interface AppAlert {
  id: string;
  kind: ErrorKind;
  title: string;
  message: string;
  hint?: string;
}

export interface DiagnosticCheck {
  status: 'unknown' | 'ok' | 'missing' | 'error';
  latencyMs: number | null;
  detail: string | null;
  count?: number | null;
}

export interface ConnectionDiagnostics {
  usersTable: DiagnosticCheck;
  itemsTable: DiagnosticCheck;
  settingsTable: DiagnosticCheck;
  storageBucket: DiagnosticCheck;
  overallPingMs: number | null;
  lastCheckedAt: string | null;
}

export interface ToastMessage {
  id: string;
  type: 'success' | 'info' | 'error';
  message: string;
}
