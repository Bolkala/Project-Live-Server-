import { createClient } from '@supabase/supabase-js';
import type { AppAlert, AppUser, ConnectionDiagnostics, DiagnosticCheck } from '../types';

export const STORAGE_BUCKET = 'app-files';
export const MAX_FILE_SIZE_BYTES = 10 * 1024 * 1024; // 10 MB

const DEFAULT_SUPABASE_URL = 'https://lsquumijgvxgfeldkvvn.supabase.co/rest/v1/';
const DEFAULT_SUPABASE_ANON_KEY = 'sb_publishable_icgHCJBti2KTMndqUV84pA_9d2jCNOm';

/**
 * Normalizes a Supabase project URL by stripping trailing slashes and any
 * accidental `/rest/v1` REST endpoint suffix so @supabase/supabase-js can reach
 * PostgREST, Storage, and Realtime endpoints properly.
 */
export function normalizeSupabaseUrl(rawUrl: string): string {
  return rawUrl
    .trim()
    .replace(/\/+$/, '')
    .replace(/\/rest\/v1$/i, '')
    .replace(/\/+$/, '');
}

const envUrl = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const envKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

export const SUPABASE_URL = normalizeSupabaseUrl(
  envUrl && envUrl.trim().length > 0 ? envUrl : DEFAULT_SUPABASE_URL
);

export const SUPABASE_ANON_KEY = (
  envKey && envKey.trim().length > 0 ? envKey : DEFAULT_SUPABASE_ANON_KEY
).trim();

export const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
  realtime: {
    params: {
      eventsPerSecond: 10,
    },
  },
  auth: {
    persistSession: false,
    autoRefreshToken: false,
  },
});

export function isSafeHttpUrl(rawUrl: string | null | undefined): rawUrl is string {
  if (!rawUrl || typeof rawUrl !== 'string') return false;
  try {
    const parsed = new URL(rawUrl.trim());
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function sanitizeFileName(originalName: string): string {
  const trimmed = originalName.trim() || 'file';
  const lastDot = trimmed.lastIndexOf('.');
  const base = lastDot > 0 ? trimmed.slice(0, lastDot) : trimmed;
  const ext = lastDot > 0 ? trimmed.slice(lastDot + 1) : '';

  const safeBase = base
    .toLowerCase()
    .replace(/[^a-z0-9-_]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 60);

  const safeExt = ext
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '')
    .slice(0, 12);

  const finalBase = safeBase || 'attachment';
  return safeExt ? `${finalBase}.${safeExt}` : finalBase;
}

export function extractStoragePathFromUrl(fileUrl: string | null | undefined): string | null {
  if (!fileUrl || !isSafeHttpUrl(fileUrl)) return null;

  try {
    const url = new URL(fileUrl);
    const marker = `/storage/v1/object/public/${STORAGE_BUCKET}/`;
    const idx = url.pathname.indexOf(marker);
    if (idx === -1) return null;

    const rawPath = url.pathname.slice(idx + marker.length);
    const decoded = decodeURIComponent(rawPath).replace(/^\/+/, '');
    if (!decoded || decoded.includes('..')) return null;

    return decoded;
  } catch {
    return null;
  }
}

export function validateFileSize(file: File): string | null {
  if (file.size > MAX_FILE_SIZE_BYTES) {
    const sizeMb = (file.size / (1024 * 1024)).toFixed(2);
    return `"${file.name}" is ${sizeMb} MB, which exceeds the 10 MB maximum upload size.`;
  }
  return null;
}

export async function uploadFileToBucket(
  file: File,
  folder: 'items' | 'avatars' = 'items'
): Promise<{ publicUrl: string; storagePath: string; fileName: string }> {
  const sizeError = validateFileSize(file);
  if (sizeError) {
    throw new Error(sizeError);
  }

  const safeName = sanitizeFileName(file.name);
  const uniquePrefix = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const storagePath = `${folder}/${uniquePrefix}-${safeName}`;

  const { error: uploadError } = await supabase.storage
    .from(STORAGE_BUCKET)
    .upload(storagePath, file, {
      cacheControl: '3600',
      upsert: false,
      contentType: file.type || undefined,
    });

  if (uploadError) {
    throw uploadError;
  }

  const { data } = supabase.storage.from(STORAGE_BUCKET).getPublicUrl(storagePath);
  if (!data?.publicUrl || !isSafeHttpUrl(data.publicUrl)) {
    throw new Error('Could not retrieve a public URL for the uploaded file.');
  }

  return {
    publicUrl: data.publicUrl,
    storagePath,
    fileName: file.name,
  };
}

export async function deleteFileFromBucket(fileUrl: string | null | undefined): Promise<{
  deleted: boolean;
  error: Error | null;
}> {
  const storagePath = extractStoragePathFromUrl(fileUrl);
  if (!storagePath) {
    return { deleted: false, error: null };
  }

  const { error } = await supabase.storage.from(STORAGE_BUCKET).remove([storagePath]);
  if (error) {
    return { deleted: false, error: new Error(error.message) };
  }
  return { deleted: true, error: null };
}

/* ---------------- Custom Name + Password Auth (public.app_users) ---------------- */

export async function registerUserAccount(params: {
  username: string;
  password: string;
  avatarUrl: string | null;
}): Promise<AppUser> {
  const cleanName = params.username.trim();
  if (!cleanName) {
    throw new Error('Please enter a name.');
  }
  if (params.password.length === 0) {
    throw new Error('Please enter a password.');
  }

  const { data: existing, error: checkError } = await supabase
    .from('app_users')
    .select('id')
    .ilike('username', cleanName)
    .limit(1);

  if (checkError) {
    throw checkError;
  }

  if (existing && existing.length > 0) {
    throw new Error(`The name "${cleanName}" is already registered. Try logging in instead.`);
  }

  const payload = {
    username: cleanName,
    password: params.password,
    avatar_url: params.avatarUrl,
    theme_preference: 'dark' as const,
    is_online: true,
    created_at: new Date().toISOString(),
  };

  const { data, error } = await supabase
    .from('app_users')
    .insert(payload)
    .select('id, username, avatar_url, theme_preference, is_online, created_at')
    .single();

  if (error) {
    throw error;
  }

  return data as AppUser;
}

export async function loginUserAccount(username: string, password: string): Promise<AppUser> {
  const cleanName = username.trim();
  if (!cleanName || password.length === 0) {
    throw new Error('Please enter both your name and password.');
  }

  const { data, error } = await supabase
    .from('app_users')
    .select('id, username, avatar_url, theme_preference, is_online, created_at')
    .eq('username', cleanName)
    .eq('password', password)
    .limit(1);

  if (error) {
    throw error;
  }

  const matched = data?.[0] as AppUser | undefined;
  if (!matched) {
    throw new Error('Invalid name or password. Check your spelling or register a new account.');
  }

  const { data: updated, error: updateError } = await supabase
    .from('app_users')
    .update({ is_online: true })
    .eq('id', matched.id)
    .select('id, username, avatar_url, theme_preference, is_online, created_at')
    .single();

  if (updateError) {
    return { ...matched, is_online: true };
  }

  return (updated ?? { ...matched, is_online: true }) as AppUser;
}

export async function setUserOnlineStatus(userId: string, isOnline: boolean): Promise<void> {
  if (!userId) return;
  try {
    await supabase
      .from('app_users')
      .update({ is_online: isOnline })
      .eq('id', userId);
  } catch {
    // Best-effort status sync
  }
}

/* ---------------- Error Interpretation ---------------- */

interface SupabaseErrorLike {
  message?: string;
  code?: string;
  details?: string;
  hint?: string;
  status?: number;
  statusCode?: string | number;
}

export function interpretSupabaseError(err: unknown, context: string): AppAlert {
  const e = (err ?? {}) as SupabaseErrorLike;
  const message =
    typeof err === 'string'
      ? err
      : e.message || e.details || 'An unexpected error occurred while contacting Supabase.';
  const lower = message.toLowerCase();
  const code = String(e.code || e.statusCode || e.status || '');
  const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

  if (lower.includes('exceeds the 10 mb') || lower.includes('payload too large') || code === '413') {
    return {
      id,
      kind: 'file_size',
      title: 'File Exceeds 10 MB Limit',
      message,
      hint: 'Choose a smaller file or compress it under 10 MB before uploading.',
    };
  }

  if (
    lower.includes('paused') ||
    lower.includes('service unavailable') ||
    lower.includes('database is shutting down') ||
    code === '503' ||
    code === '521' ||
    code === '522' ||
    code === '523'
  ) {
    return {
      id,
      kind: 'paused',
      title: 'Supabase Project Appears Paused',
      message: `${context}: ${message}`,
      hint: 'Open your Supabase Dashboard and restore/resume the project, then retry.',
    };
  }

  if (
    lower.includes('failed to fetch') ||
    lower.includes('networkerror') ||
    lower.includes('err_name_not_resolved') ||
    lower.includes('load failed')
  ) {
    return {
      id,
      kind: 'paused',
      title: 'Cannot Reach Supabase Server',
      message: `${context}: Could not connect to ${SUPABASE_URL}.`,
      hint: 'Check your network connection or verify the Supabase project is active.',
    };
  }

  if (
    code === '42703' ||
    code === 'PGRST204' ||
    lower.includes('column') && (lower.includes('does not exist') || lower.includes('schema cache'))
  ) {
    return {
      id,
      kind: 'table_missing',
      title: 'Database Column Missing',
      message: `${context}: ${message}`,
      hint: 'Run the updated SQL migration to add password, is_online, and created_at columns to public.app_users.',
    };
  }

  if (
    code === '42P01' ||
    code === 'PGRST205' ||
    (lower.includes('relation') && lower.includes('does not exist')) ||
    lower.includes('could not find the table')
  ) {
    return {
      id,
      kind: 'table_missing',
      title: 'Database Table Missing',
      message: `${context}: ${message}`,
      hint: 'Open the SQL setup snippet to create public.app_users and public.app_items.',
    };
  }

  if (lower.includes('bucket not found')) {
    return {
      id,
      kind: 'bucket_missing',
      title: `Storage Bucket "${STORAGE_BUCKET}" Not Found`,
      message: `${context}: ${message}`,
      hint: `Create a public storage bucket named "${STORAGE_BUCKET}" in Supabase Storage.`,
    };
  }

  if (
    code === '42501' ||
    code === '403' ||
    lower.includes('row-level security') ||
    lower.includes('permission denied')
  ) {
    return {
      id,
      kind: 'rls',
      title: 'Permission Denied by Row-Level Security',
      message: `${context}: ${message}`,
      hint: 'Ensure RLS policies allow public/anon read & write on app_users, app_items, and app-files.',
    };
  }

  return {
    id,
    kind: 'unknown',
    title: `${context} Failed`,
    message,
    hint: e.hint || undefined,
  };
}

/* ---------------- Connection Diagnostics with Latency Ping ---------------- */

async function measureQuery(
  fn: () => Promise<{ error: { code?: string; message: string } | null; count?: number | null }>
): Promise<DiagnosticCheck> {
  const start = performance.now();
  try {
    const res = await fn();
    const latencyMs = Math.max(1, Math.round(performance.now() - start));
    if (res.error) {
      const code = String(res.error.code || '');
      const lower = res.error.message.toLowerCase();
      const missing =
        code === '42P01' ||
        code === 'PGRST205' ||
        code === '42703' ||
        code === 'PGRST204' ||
        lower.includes('does not exist') ||
        lower.includes('not found') ||
        lower.includes('schema cache');
      return {
        status: missing ? 'missing' : 'error',
        latencyMs,
        detail: res.error.message,
        count: null,
      };
    }
    return {
      status: 'ok',
      latencyMs,
      detail: null,
      count: res.count ?? null,
    };
  } catch (err) {
    const latencyMs = Math.max(1, Math.round(performance.now() - start));
    return {
      status: 'error',
      latencyMs,
      detail: err instanceof Error ? err.message : String(err),
      count: null,
    };
  }
}

export async function runConnectionDiagnostics(): Promise<ConnectionDiagnostics> {
  const totalStart = performance.now();

  const [usersTable, itemsTable, storageBucket] = await Promise.all([
    measureQuery(async () => {
      const r = await supabase
        .from('app_users')
        .select('id, username, avatar_url, theme_preference, is_online, created_at', {
          count: 'exact',
          head: true,
        });
      return { error: r.error, count: r.count };
    }),
    measureQuery(async () => {
      const r = await supabase
        .from('app_items')
        .select('id', { count: 'exact', head: true });
      return { error: r.error, count: r.count };
    }),
    measureQuery(async () => {
      const r = await supabase.storage.from(STORAGE_BUCKET).list('', { limit: 10 });
      return { error: r.error, count: r.data ? r.data.length : null };
    }),
  ]);

  const overallPingMs = Math.max(1, Math.round(performance.now() - totalStart));

  return {
    usersTable,
    itemsTable,
    storageBucket,
    overallPingMs,
    lastCheckedAt: new Date().toISOString(),
  };
}

export const SUPABASE_SETUP_SQL = `-- Run in Supabase SQL Editor to create or upgrade tables for Project Live Server.

create table if not exists public.app_users (
  id uuid primary key default gen_random_uuid(),
  username text not null,
  password text,
  avatar_url text,
  theme_preference text not null default 'dark',
  is_online boolean not null default false,
  created_at timestamptz not null default now()
);

-- Safe migrations if app_users already exists:
alter table public.app_users add column if not exists password text;
alter table public.app_users add column if not exists is_online boolean not null default false;
alter table public.app_users add column if not exists created_at timestamptz not null default now();

create table if not exists public.app_items (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  description text,
  file_url text,
  file_name text,
  created_by text,
  created_at timestamptz not null default now()
);

-- Enable Realtime replication
alter publication supabase_realtime add table public.app_users;
alter publication supabase_realtime add table public.app_items;

-- Open RLS policies (adjust to Supabase Auth in production)
alter table public.app_users enable row level security;
alter table public.app_items enable row level security;

create policy "Allow public read app_users" on public.app_users for select using (true);
create policy "Allow public insert app_users" on public.app_users for insert with check (true);
create policy "Allow public update app_users" on public.app_users for update using (true);
create policy "Allow public delete app_users" on public.app_users for delete using (true);

create policy "Allow public read app_items" on public.app_items for select using (true);
create policy "Allow public insert app_items" on public.app_items for insert with check (true);
create policy "Allow public update app_items" on public.app_items for update using (true);
create policy "Allow public delete app_items" on public.app_items for delete using (true);

-- Storage bucket 'app-files' (create as Public in Storage UI, then add policies)
create policy "Allow public read app-files" on storage.objects for select using (bucket_id = 'app-files');
create policy "Allow public upload app-files" on storage.objects for insert with check (bucket_id = 'app-files');
create policy "Allow public update app-files" on storage.objects for update using (bucket_id = 'app-files');
create policy "Allow public delete app-files" on storage.objects for delete using (bucket_id = 'app-files');`;
