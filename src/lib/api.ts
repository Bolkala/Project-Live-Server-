import type {
  AppAlert,
  AppItem,
  AppUser,
  ConnectionDiagnostics,
  SystemSettings,
} from '../types';

export const MAX_FILE_SIZE_BYTES = 10 * 1024 * 1024; // 10 MB
const ACTIVE_USER_STORAGE_KEY = 'pls_active_user';

export interface StoredUserIdentity {
  id: string;
  username: string;
}

export function saveStoredUser(user: Pick<AppUser, 'id' | 'username'>): void {
  try {
    const payload: StoredUserIdentity = { id: user.id, username: user.username };
    window.localStorage.setItem(ACTIVE_USER_STORAGE_KEY, JSON.stringify(payload));
  } catch {
    // localStorage may be unavailable
  }
}

export function loadStoredUser(): StoredUserIdentity | null {
  try {
    const raw = window.localStorage.getItem(ACTIVE_USER_STORAGE_KEY);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (
      parsed &&
      typeof parsed === 'object' &&
      typeof (parsed as StoredUserIdentity).id === 'string' &&
      (parsed as StoredUserIdentity).id.trim().length > 0 &&
      typeof (parsed as StoredUserIdentity).username === 'string' &&
      (parsed as StoredUserIdentity).username.trim().length > 0
    ) {
      return {
        id: (parsed as StoredUserIdentity).id.trim(),
        username: (parsed as StoredUserIdentity).username.trim(),
      };
    }
    return null;
  } catch {
    return null;
  }
}

export function clearStoredUser(): void {
  try {
    window.localStorage.removeItem(ACTIVE_USER_STORAGE_KEY);
  } catch {
    // localStorage may be unavailable
  }
}

// In-memory session token fallback (never stored in localStorage/sessionStorage).
// Persistent refresh sessions use HttpOnly cookies set by /api/auth/*.
let memorySessionToken: string | null = null;

export function setMemorySessionToken(token: string | null): void {
  memorySessionToken = token;
}

export class ApiError extends Error {
  status: number;
  code: string;

  constructor(message: string, status: number, code = 'API_ERROR') {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
  }
}

export const PREVIEW_MODE_MESSAGE =
  'Live backend is hosted on Netlify — please deploy to Netlify to log in or register.';

export function isPreviewModeError(err: unknown): boolean {
  if (!(err instanceof ApiError)) return false;
  return (
    err.status === 404 ||
    err.status === 503 ||
    err.code === 'NOT_CONFIGURED' ||
    err.code === 'NON_JSON_RESPONSE' ||
    err.code === 'NETWORK_ERROR'
  );
}

export function isSafeAssetUrl(rawUrl: string | null | undefined): rawUrl is string {
  if (!rawUrl || typeof rawUrl !== 'string') return false;
  const trimmed = rawUrl.trim();
  if (trimmed.startsWith('/api/files/') && !trimmed.includes('..')) {
    return true;
  }
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function validateFileSize(file: File): string | null {
  if (file.size > MAX_FILE_SIZE_BYTES) {
    const sizeMb = (file.size / (1024 * 1024)).toFixed(2);
    return `"${file.name}" is ${sizeMb} MB, which exceeds the 10 MB maximum upload size.`;
  }
  return null;
}

async function apiRequest<T>(
  path: string,
  options: { method?: string; body?: unknown } = {}
): Promise<T> {
  const method = options.method || 'GET';
  const headers: Record<string, string> = {
    'X-Requested-With': 'XMLHttpRequest',
  };

  if (memorySessionToken) {
    headers['Authorization'] = `Bearer ${memorySessionToken}`;
  }
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }

  let response: Response;
  try {
    response = await fetch(`/api${path}`, {
      method,
      headers,
      credentials: 'include',
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    });
  } catch {
    throw new ApiError('Could not reach the backend API server.', 0, 'NETWORK_ERROR');
  }

  const contentType = response.headers.get('content-type') || '';
  const isJson = contentType.includes('application/json');

  if (!isJson) {
    // Non-JSON response (e.g. HTML 404 or SPA fallback in AI Studio preview where Netlify Functions aren't running)
    if (response.status === 404 || response.status === 200 || !response.ok) {
      throw new ApiError(
        PREVIEW_MODE_MESSAGE,
        response.status === 200 ? 404 : response.status,
        'NON_JSON_RESPONSE'
      );
    }
    throw new ApiError(PREVIEW_MODE_MESSAGE, response.status, 'NON_JSON_RESPONSE');
  }

  let data: Record<string, unknown> = {};
  try {
    const parsed: unknown = await response.json();
    if (parsed && typeof parsed === 'object') {
      data = parsed as Record<string, unknown>;
    }
  } catch {
    throw new ApiError(PREVIEW_MODE_MESSAGE, response.status, 'NON_JSON_RESPONSE');
  }

  if (!response.ok) {
    const message =
      (typeof data.error === 'string' && data.error) ||
      (response.status === 413
        ? 'File is too large for the serverless upload limit.'
        : `Request failed (${response.status}).`);
    const code = (typeof data.code === 'string' && data.code) || 'API_ERROR';
    throw new ApiError(message, response.status, code);
  }

  return data as T;
}

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || '');
      const commaIdx = result.indexOf(',');
      resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
    };
    reader.onerror = () => reject(new Error('Could not read file contents.'));
    reader.readAsDataURL(file);
  });
}

/* ---------------- Public Bootstrap & Diagnostics ---------------- */

export async function fetchBootstrap(): Promise<{
  configured: boolean;
  hasUsers: boolean;
  settings: SystemSettings;
  schemaHint: string | null;
}> {
  return apiRequest('/bootstrap');
}

export async function fetchDiagnostics(): Promise<ConnectionDiagnostics> {
  return apiRequest('/diagnostics');
}

/* ---------------- Authentication ---------------- */

export async function registerAccount(params: {
  username: string;
  password: string;
  avatar_url: string | null;
}): Promise<AppUser> {
  const res = await apiRequest<{ user: AppUser; token?: string }>('/auth/register', {
    method: 'POST',
    body: params,
  });
  if (!res?.user?.id) {
    throw new ApiError(PREVIEW_MODE_MESSAGE, 404, 'NON_JSON_RESPONSE');
  }
  if (res.token) setMemorySessionToken(res.token);
  return res.user;
}

export async function loginAccount(username: string, password: string): Promise<AppUser> {
  const res = await apiRequest<{ user: AppUser; token?: string }>('/auth/login', {
    method: 'POST',
    body: { username, password },
  });
  if (!res?.user?.id) {
    throw new ApiError(PREVIEW_MODE_MESSAGE, 404, 'NON_JSON_RESPONSE');
  }
  if (res.token) setMemorySessionToken(res.token);
  return res.user;
}

export async function logoutAccount(): Promise<void> {
  try {
    await apiRequest('/auth/logout', { method: 'POST', body: {} });
  } finally {
    setMemorySessionToken(null);
  }
}

export async function fetchCurrentSession(): Promise<{
  user: AppUser;
  settings: SystemSettings;
}> {
  return apiRequest('/me');
}

export async function fetchUserStatus(userId: string): Promise<{
  exists: boolean;
  is_blocked: boolean;
  is_online: boolean;
}> {
  return apiRequest(`/auth/status?id=${encodeURIComponent(userId)}`);
}

/* ---------------- Sync & File Uploads ---------------- */

export async function fetchSyncState(): Promise<{
  currentUser: AppUser;
  users: AppUser[];
  items: AppItem[];
  settings: SystemSettings;
}> {
  return apiRequest('/sync');
}

export async function uploadFileProxy(
  file: File,
  folder: 'items' | 'avatars' = 'items'
): Promise<{ fileUrl: string; fileName: string; storagePath: string }> {
  const sizeError = validateFileSize(file);
  if (sizeError) {
    throw new ApiError(sizeError, 413, 'FILE_SIZE');
  }
  const base64 = await fileToBase64(file);
  return apiRequest('/upload', {
    method: 'POST',
    body: {
      folder,
      fileName: file.name,
      mimeType: file.type || 'application/octet-stream',
      base64,
    },
  });
}

export async function createItemApi(payload: {
  title: string;
  description: string | null;
  file_url: string | null;
  file_name: string | null;
}): Promise<AppItem> {
  const res = await apiRequest<{ item: AppItem }>('/items', {
    method: 'POST',
    body: payload,
  });
  return res.item;
}

export async function updateItemApi(
  id: string,
  payload: {
    title: string;
    description: string | null;
    file_url?: string | null;
    file_name?: string | null;
  }
): Promise<AppItem> {
  const res = await apiRequest<{ item: AppItem }>(`/items/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: payload,
  });
  return res.item;
}

export async function deleteItemApi(id: string): Promise<void> {
  await apiRequest(`/items/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

/* ---------------- Admin Controls ---------------- */

export async function adminCreateUserApi(payload: {
  username: string;
  password: string;
  is_admin: boolean;
}): Promise<AppUser> {
  const res = await apiRequest<{ user: AppUser }>('/admin/users', {
    method: 'POST',
    body: payload,
  });
  return res.user;
}

export async function adminDeleteUserApi(userId: string): Promise<void> {
  await apiRequest(`/admin/users/${encodeURIComponent(userId)}`, {
    method: 'DELETE',
  });
}

export async function adminSetUserBlockedApi(
  userId: string,
  isBlocked: boolean
): Promise<AppUser> {
  const res = await apiRequest<{ user: AppUser }>(
    `/admin/users/${encodeURIComponent(userId)}/block`,
    {
      method: 'PATCH',
      body: { is_blocked: isBlocked },
    }
  );
  return res.user;
}

export async function adminSetUserRoleApi(
  userId: string,
  isAdmin: boolean
): Promise<AppUser> {
  const res = await apiRequest<{ user: AppUser }>(
    `/admin/users/${encodeURIComponent(userId)}/role`,
    {
      method: 'PATCH',
      body: { is_admin: isAdmin },
    }
  );
  return res.user;
}

export async function adminUpdateSettingsApi(
  updates: Partial<Pick<SystemSettings, 'allow_login' | 'allow_register'>>
): Promise<SystemSettings> {
  const res = await apiRequest<{ settings: SystemSettings }>('/admin/settings', {
    method: 'PATCH',
    body: updates,
  });
  return res.settings;
}

/* ---------------- Friendly Error Mapper ---------------- */

export function interpretApiError(err: unknown, context: string): AppAlert {
  const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

  if (err instanceof ApiError) {
    if (isPreviewModeError(err)) {
      return {
        id,
        kind: 'not_configured',
        title: 'Preview Mode',
        message: PREVIEW_MODE_MESSAGE,
      };
    }
    if (err.code === 'BLOCKED') {
      return {
        id,
        kind: 'blocked',
        title: 'Account Blocked',
        message: 'Your account has been blocked by the Admin',
      };
    }
    if (err.code === 'LOGIN_PAUSED') {
      return {
        id,
        kind: 'login_paused',
        title: 'Logins Paused',
        message: 'Logins are currently paused by Admin',
      };
    }
    if (err.code === 'REGISTER_CLOSED') {
      return {
        id,
        kind: 'register_closed',
        title: 'Registration Closed',
        message: 'Registration is currently closed by Admin',
      };
    }
    if (err.code === 'FILE_SIZE' || err.status === 413) {
      return {
        id,
        kind: 'file_size',
        title: 'File Too Large',
        message: err.message,
      };
    }
    if (err.code === 'TABLE_MISSING') {
      return {
        id,
        kind: 'table_missing',
        title: 'Database Table or Column Missing',
        message: `${context}: ${err.message}`,
      };
    }
    if (err.code === 'FORBIDDEN') {
      return {
        id,
        kind: 'forbidden',
        title: 'Access Denied',
        message: err.message,
      };
    }
    return {
      id,
      kind: 'unknown',
      title: `${context} Failed`,
      message: err.message,
    };
  }

  return {
    id,
    kind: 'unknown',
    title: `${context} Failed`,
    message: err instanceof Error ? err.message : 'An unexpected error occurred.',
  };
}
