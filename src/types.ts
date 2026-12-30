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
}

export type RealtimeStatus =
  | 'connecting'
  | 'connected'
  | 'reconnecting'
  | 'offline'
  | 'error';

export type WorkspaceView = 'feed' | 'files' | 'team' | 'settings';

export type FileCategory = 'all' | 'image' | 'document' | 'media' | 'other';

export type ErrorKind =
  | 'paused'
  | 'network'
  | 'table_missing'
  | 'bucket_missing'
  | 'rls'
  | 'file_size'
  | 'realtime'
  | 'validation'
  | 'unknown';

export interface AppAlert {
  id: string;
  kind: ErrorKind;
  title: string;
  message: string;
  hint?: string;
}

export interface ConnectionDiagnostics {
  itemsTable: 'unknown' | 'ok' | 'missing' | 'error';
  usersTable: 'unknown' | 'ok' | 'missing' | 'error';
  storageBucket: 'unknown' | 'ok' | 'missing' | 'error';
  itemsCount: number | null;
  usersCount: number | null;
  lastCheckedAt: string | null;
  errorDetail: string | null;
}

export interface ToastMessage {
  id: string;
  type: 'success' | 'info' | 'error';
  message: string;
}

export interface LiveEventMeta {
  type: 'INSERT' | 'UPDATE' | 'DELETE';
  title: string;
  timestamp: string;
}
