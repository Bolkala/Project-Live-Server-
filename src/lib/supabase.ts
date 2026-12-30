import { createClient } from '@supabase/supabase-js';
import type { AppAlert, ConnectionDiagnostics } from '../types';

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

/**
 * Extracts the bucket-relative object path from a Supabase Storage public URL.
 * Returns null if the URL does not point to the configured `app-files` bucket.
 */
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

interface SupabaseErrorLike {
  message?: string;
  code?: string;
  details?: string;
  hint?: string;
  status?: number;
  statusCode?: string | number;
}

export function interpretSupabaseError(
  err: unknown,
  context: string
): AppAlert {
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
    lower.includes('project is paused') ||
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
      title: 'Supabase Project Appears Paused or Unavailable',
      message: `${context}: ${message}`,
      hint: 'Open your Supabase Dashboard and restore/resume the project if it has gone inactive, then click Retry.',
    };
  }

  if (
    lower.includes('failed to fetch') ||
    lower.includes('networkerror') ||
    lower.includes('err_name_not_resolved') ||
    lower.includes('load failed') ||
    lower.includes('fetch failed')
  ) {
    return {
      id,
      kind: 'paused',
      title: 'Cannot Reach Supabase Server',
      message: `${context}: Could not connect to ${SUPABASE_URL}.`,
      hint: 'Your Supabase project may be paused, or your network connection may be interrupted. Restore the project in Supabase Dashboard or check your connection.',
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
      hint: 'Open Settings → Setup SQL Reference to create public.app_items and public.app_users.',
    };
  }

  if (
    lower.includes('bucket not found') ||
    (lower.includes('bucket') && lower.includes('not found'))
  ) {
    return {
      id,
      kind: 'bucket_missing',
      title: `Storage Bucket "${STORAGE_BUCKET}" Not Found`,
      message: `${context}: ${message}`,
      hint: `Create a public storage bucket named "${STORAGE_BUCKET}" in Supabase Storage with public read/write policies.`,
    };
  }

  if (
    code === '42501' ||
    code === '403' ||
    lower.includes('row-level security') ||
    lower.includes('permission denied') ||
    lower.includes('violates row-level security')
  ) {
    return {
      id,
      kind: 'rls',
      title: 'Permission Denied by Row-Level Security',
      message: `${context}: ${message}`,
      hint: 'Ensure RLS policies on app_items, app_users, and the app-files storage bucket allow public/anon operations for this workspace.',
    };
  }

  if (lower.includes('realtime') || lower.includes('channel')) {
    return {
      id,
      kind: 'realtime',
      title: 'Realtime Sync Issue',
      message: `${context}: ${message}`,
      hint: 'Confirm Realtime is enabled for public.app_items and public.app_users in Supabase Database → Replication.',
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

export async function runConnectionDiagnostics(): Promise<ConnectionDiagnostics> {
  const result: ConnectionDiagnostics = {
    itemsTable: 'unknown',
    usersTable: 'unknown',
    storageBucket: 'unknown',
    itemsCount: null,
    usersCount: null,
    lastCheckedAt: new Date().toISOString(),
    errorDetail: null,
  };

  try {
    const itemsRes = await supabase
      .from('app_items')
      .select('id', { count: 'exact', head: true });
    if (itemsRes.error) {
      const code = String(itemsRes.error.code || '');
      const msg = itemsRes.error.message.toLowerCase();
      if (code === '42P01' || code === 'PGRST205' || msg.includes('does not exist') || msg.includes('could not find the table')) {
        result.itemsTable = 'missing';
      } else {
        result.itemsTable = 'error';
      }
      result.errorDetail = itemsRes.error.message;
    } else {
      result.itemsTable = 'ok';
      result.itemsCount = itemsRes.count ?? 0;
    }
  } catch (err) {
    result.itemsTable = 'error';
    result.errorDetail = err instanceof Error ? err.message : String(err);
  }

  try {
    const usersRes = await supabase
      .from('app_users')
      .select('id', { count: 'exact', head: true });
    if (usersRes.error) {
      const code = String(usersRes.error.code || '');
      const msg = usersRes.error.message.toLowerCase();
      if (code === '42P01' || code === 'PGRST205' || msg.includes('does not exist') || msg.includes('could not find the table')) {
        result.usersTable = 'missing';
      } else {
        result.usersTable = 'error';
      }
      if (!result.errorDetail) result.errorDetail = usersRes.error.message;
    } else {
      result.usersTable = 'ok';
      result.usersCount = usersRes.count ?? 0;
    }
  } catch (err) {
    result.usersTable = 'error';
    if (!result.errorDetail) {
      result.errorDetail = err instanceof Error ? err.message : String(err);
    }
  }

  try {
    const storageRes = await supabase.storage.from(STORAGE_BUCKET).list('', { limit: 1 });
    if (storageRes.error) {
      const msg = storageRes.error.message.toLowerCase();
      result.storageBucket = msg.includes('not found') ? 'missing' : 'error';
      if (!result.errorDetail) result.errorDetail = storageRes.error.message;
    } else {
      result.storageBucket = 'ok';
    }
  } catch (err) {
    result.storageBucket = 'error';
    if (!result.errorDetail) {
      result.errorDetail = err instanceof Error ? err.message : String(err);
    }
  }

  return result;
}

export const SUPABASE_SETUP_SQL = `-- Run this in your Supabase SQL Editor if tables or policies are not yet configured.

create table if not exists public.app_items (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  description text,
  file_url text,
  file_name text,
  created_by text,
  created_at timestamptz not null default now()
);

create table if not exists public.app_users (
  id uuid primary key default gen_random_uuid(),
  username text not null,
  avatar_url text,
  theme_preference text not null default 'light' check (theme_preference in ('light', 'dark'))
);

-- Enable Realtime replication
alter publication supabase_realtime add table public.app_items;
alter publication supabase_realtime add table public.app_users;

-- Open RLS policies (adjust to auth.uid() when adding Supabase Auth)
alter table public.app_items enable row level security;
alter table public.app_users enable row level security;

create policy "Allow public read app_items" on public.app_items for select using (true);
create policy "Allow public insert app_items" on public.app_items for insert with check (true);
create policy "Allow public update app_items" on public.app_items for update using (true);
create policy "Allow public delete app_items" on public.app_items for delete using (true);

create policy "Allow public read app_users" on public.app_users for select using (true);
create policy "Allow public insert app_users" on public.app_users for insert with check (true);
create policy "Allow public update app_users" on public.app_users for update using (true);

-- Storage bucket 'app-files' (create as Public in Storage UI, then add policies)
create policy "Allow public read app-files" on storage.objects for select using (bucket_id = 'app-files');
create policy "Allow public upload app-files" on storage.objects for insert with check (bucket_id = 'app-files');
create policy "Allow public update app-files" on storage.objects for update using (bucket_id = 'app-files');
create policy "Allow public delete app-files" on storage.objects for delete using (bucket_id = 'app-files');`;
