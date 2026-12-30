import { createClient } from '@supabase/supabase-js';
import crypto from 'node:crypto';

const STORAGE_BUCKET = 'app-files';
const MAX_UPLOAD_BYTES = 10 * 1024 * 1024; // 10 MB
const SESSION_COOKIE_NAME = 'pls_session';
const SESSION_TTL_SECONDS = 60 * 60 * 24 * 7; // 7 days

// Ephemeral fallback secret per cold start when SESSION_SECRET env var is unset
const EPHEMERAL_SECRET = crypto.randomBytes(32);

function getSessionSecret() {
  const configured = (process.env.SESSION_SECRET || '').trim();
  if (configured.length >= 16) {
    return Buffer.from(configured, 'utf8');
  }
  return EPHEMERAL_SECRET;
}

function normalizeSupabaseUrl(rawUrl) {
  return String(rawUrl || '')
    .trim()
    .replace(/\/+$/, '')
    .replace(/\/rest\/v1$/i, '')
    .replace(/\/+$/, '');
}

function getSupabaseClient() {
  const rawUrl = process.env.SUPABASE_URL || '';
  const rawKey =
    process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_ANON_KEY || '';
  const url = normalizeSupabaseUrl(rawUrl);
  const key = String(rawKey).trim();

  if (!url || !key) {
    return null;
  }

  return createClient(url, key, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  });
}

/* ---------------- Security Helpers ---------------- */

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(String(password), salt, 64).toString('hex');
  return `scrypt$${salt}$${derived}`;
}

function verifyPassword(password, storedValue) {
  if (typeof storedValue !== 'string' || storedValue.length === 0) return false;
  if (storedValue.startsWith('scrypt$')) {
    const parts = storedValue.split('$');
    if (parts.length !== 3) return false;
    const [, salt, hashHex] = parts;
    try {
      const derived = crypto.scryptSync(String(password), salt, 64);
      const expected = Buffer.from(hashHex, 'hex');
      if (derived.length !== expected.length) return false;
      return crypto.timingSafeEqual(derived, expected);
    } catch {
      return false;
    }
  }
  // Safe constant-time check for pre-existing legacy rows before upgrade
  const a = Buffer.from(String(password), 'utf8');
  const b = Buffer.from(storedValue, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function signSessionToken(payload) {
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const signature = crypto
    .createHmac('sha256', getSessionSecret())
    .update(encoded)
    .digest('base64url');
  return `${encoded}.${signature}`;
}

function verifySessionToken(token) {
  if (!token || typeof token !== 'string') return null;
  const dotIdx = token.indexOf('.');
  if (dotIdx <= 0) return null;
  const encoded = token.slice(0, dotIdx);
  const sig = token.slice(dotIdx + 1);
  if (!encoded || !sig) return null;

  try {
    const expectedSig = crypto
      .createHmac('sha256', getSessionSecret())
      .update(encoded)
      .digest('base64url');
    const a = Buffer.from(sig, 'utf8');
    const b = Buffer.from(expectedSig, 'utf8');
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;

    const payload = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'));
    if (!payload || typeof payload.uid !== 'string' || typeof payload.exp !== 'number') {
      return null;
    }
    if (Date.now() > payload.exp) return null;
    return payload;
  } catch {
    return null;
  }
}

function getHeader(headers, name) {
  if (!headers) return '';
  const target = name.toLowerCase();
  for (const [k, v] of Object.entries(headers)) {
    if (k.toLowerCase() === target) {
      return Array.isArray(v) ? v[0] || '' : String(v || '');
    }
  }
  return '';
}

function parseCookies(cookieHeader) {
  const out = {};
  if (!cookieHeader) return out;
  for (const pair of cookieHeader.split(';')) {
    const idx = pair.indexOf('=');
    if (idx === -1) continue;
    const key = pair.slice(0, idx).trim();
    const val = pair.slice(idx + 1).trim();
    if (key) out[key] = decodeURIComponent(val);
  }
  return out;
}

function isHttpsRequest(headers) {
  const proto = getHeader(headers, 'x-forwarded-proto').toLowerCase();
  if (proto === 'https') return true;
  const origin = getHeader(headers, 'origin').toLowerCase();
  return origin.startsWith('https://');
}

function buildSessionCookie(token, headers) {
  const secure = isHttpsRequest(headers);
  const parts = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    `Max-Age=${SESSION_TTL_SECONDS}`,
  ];
  if (secure) {
    parts.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    parts.push('SameSite=Lax');
  }
  return parts.join('; ');
}

function buildClearSessionCookie(headers) {
  const secure = isHttpsRequest(headers);
  const parts = [
    `${SESSION_COOKIE_NAME}=`,
    'Path=/',
    'HttpOnly',
    'Max-Age=0',
  ];
  if (secure) {
    parts.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    parts.push('SameSite=Lax');
  }
  return parts.join('; ');
}

function extractToken(headers) {
  const auth = getHeader(headers, 'authorization');
  if (auth.toLowerCase().startsWith('bearer ')) {
    const token = auth.slice(7).trim();
    if (token) return token;
  }
  const cookies = parseCookies(getHeader(headers, 'cookie'));
  return cookies[SESSION_COOKIE_NAME] || null;
}

function verifyCsrfForMutation(event) {
  const method = String(event.httpMethod || 'GET').toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') return true;

  const requestedWith = getHeader(event.headers, 'x-requested-with');
  if (requestedWith === 'XMLHttpRequest') return true;

  const origin = getHeader(event.headers, 'origin');
  const host = getHeader(event.headers, 'x-forwarded-host') || getHeader(event.headers, 'host');
  if (origin && host) {
    try {
      const originHost = new URL(origin).host;
      if (originHost === host) return true;
    } catch {
      return false;
    }
  }
  return false;
}

function sanitizeFileName(originalName) {
  const trimmed = String(originalName || 'file').trim() || 'file';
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

  return safeExt ? `${safeBase || 'file'}.${safeExt}` : safeBase || 'file';
}

function sanitizeStoragePath(rawPath) {
  if (!rawPath || typeof rawPath !== 'string') return null;
  let decoded = '';
  try {
    decoded = decodeURIComponent(rawPath);
  } catch {
    return null;
  }
  const cleaned = decoded.trim().replace(/^\/+/, '');
  if (!cleaned || cleaned.includes('..') || cleaned.includes('\\') || cleaned.includes('\0')) {
    return null;
  }
  return cleaned;
}

function extractStoragePathFromAppUrl(fileUrl) {
  if (!fileUrl || typeof fileUrl !== 'string') return null;
  const marker = '/api/files/';
  const idx = fileUrl.indexOf(marker);
  if (idx !== -1) {
    const rest = fileUrl.slice(idx + marker.length).split('?')[0].split('#')[0];
    return sanitizeStoragePath(rest);
  }
  // Support legacy direct Supabase public URLs without ever exposing them to client
  const legacyMarker = `/storage/v1/object/public/${STORAGE_BUCKET}/`;
  const legIdx = fileUrl.indexOf(legacyMarker);
  if (legIdx !== -1) {
    const rest = fileUrl.slice(legIdx + legacyMarker.length).split('?')[0].split('#')[0];
    return sanitizeStoragePath(rest);
  }
  return null;
}

function toSafeUser(row) {
  return {
    id: row.id,
    username: row.username,
    avatar_url: row.avatar_url ?? null,
    theme_preference: row.theme_preference === 'light' ? 'light' : 'dark',
    is_online: Boolean(row.is_online),
    is_admin: Boolean(row.is_admin),
    is_blocked: Boolean(row.is_blocked),
    created_at: row.created_at ?? null,
  };
}

function normalizeProxyItemUrl(item) {
  if (!item) return item;
  const storagePath = extractStoragePathFromAppUrl(item.file_url);
  if (storagePath && !String(item.file_url || '').startsWith('/api/files/')) {
    return {
      ...item,
      file_url: `/api/files/${storagePath}`,
    };
  }
  return item;
}

function normalizeProxyUserAvatar(user) {
  const safe = toSafeUser(user);
  if (safe.avatar_url && safe.avatar_url.includes(`/storage/v1/object/public/${STORAGE_BUCKET}/`)) {
    const storagePath = extractStoragePathFromAppUrl(safe.avatar_url);
    if (storagePath) {
      safe.avatar_url = `/api/files/${storagePath}`;
    }
  }
  return safe;
}

function sanitizeAvatarInput(rawUrl) {
  if (!rawUrl || typeof rawUrl !== 'string') return null;
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith('preset:')) {
    const preset = trimmed.slice(7);
    if (['emerald', 'sky', 'violet', 'amber', 'rose', 'slate'].includes(preset)) {
      return trimmed;
    }
    return null;
  }
  if (trimmed.startsWith('/api/files/')) {
    const path = sanitizeStoragePath(trimmed.slice('/api/files/'.length));
    return path ? `/api/files/${path}` : null;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return trimmed;
    }
  } catch {
    return null;
  }
  return null;
}

function jsonResponse(statusCode, body, extraHeaders = {}) {
  return {
    statusCode,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      ...extraHeaders,
    },
    body: JSON.stringify(body),
  };
}

function parseBody(event) {
  if (!event.body) return {};
  try {
    const raw = event.isBase64Encoded
      ? Buffer.from(event.body, 'base64').toString('utf8')
      : event.body;
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

function normalizeRoutePath(event) {
  let path = String(event.path || '/');
  path = path.replace(/^\/\.netlify\/functions\/api/, '');
  path = path.replace(/^\/api/, '');
  if (!path.startsWith('/')) path = '/' + path;
  if (path.length > 1 && path.endsWith('/')) path = path.slice(0, -1);
  return path;
}

async function fetchSystemSettings(supabase) {
  const { data, error } = await supabase
    .from('system_settings')
    .select('id, allow_login, allow_register')
    .eq('id', 1)
    .maybeSingle();

  if (error) {
    // Graceful default if table hasn't been created yet
    return {
      id: 1,
      allow_login: true,
      allow_register: true,
      tableMissing: true,
      error: error.message,
    };
  }

  if (!data) {
    return {
      id: 1,
      allow_login: true,
      allow_register: true,
      tableMissing: false,
      error: null,
    };
  }

  return {
    id: 1,
    allow_login: data.allow_login !== false,
    allow_register: data.allow_register !== false,
    tableMissing: false,
    error: null,
  };
}

async function resolveSessionUser(supabase, event) {
  const token = extractToken(event.headers);
  const payload = verifySessionToken(token);
  if (!payload) {
    return { user: null, status: 401, code: 'UNAUTHENTICATED', error: 'Please sign in to continue.' };
  }

  const { data, error } = await supabase
    .from('app_users')
    .select('id, username, avatar_url, theme_preference, is_online, is_admin, is_blocked, created_at')
    .eq('id', payload.uid)
    .maybeSingle();

  if (error) {
    return { user: null, status: 500, code: 'DB_ERROR', error: 'Unable to verify your account.' };
  }

  if (!data) {
    return {
      user: null,
      status: 401,
      code: 'USER_REMOVED',
      error: 'Your account is no longer registered.',
    };
  }

  if (data.is_blocked) {
    return {
      user: null,
      status: 403,
      code: 'BLOCKED',
      error: 'Your account has been blocked by the Admin',
    };
  }

  return { user: data, status: 200, code: null, error: null };
}

/* ---------------- Main Serverless Handler ---------------- */

export async function handler(event) {
  const method = String(event.httpMethod || 'GET').toUpperCase();
  const route = normalizeRoutePath(event);

  if (method === 'OPTIONS') {
    return {
      statusCode: 204,
      headers: {
        'Allow': 'GET, POST, PATCH, DELETE, OPTIONS',
      },
      body: '',
    };
  }

  const supabase = getSupabaseClient();
  if (!supabase) {
    return jsonResponse(503, {
      code: 'NOT_CONFIGURED',
      error:
        'Backend database is not configured. Set SUPABASE_URL and SUPABASE_ANON_KEY in your environment variables.',
    });
  }

  if (!verifyCsrfForMutation(event)) {
    return jsonResponse(403, { code: 'CSRF_BLOCKED', error: 'Invalid request origin.' });
  }

  try {
    /* ---------- GET /api/bootstrap ---------- */
    if (method === 'GET' && route === '/bootstrap') {
      const [settings, usersCountRes] = await Promise.all([
        fetchSystemSettings(supabase),
        supabase.from('app_users').select('id', { count: 'exact', head: true }),
      ]);

      const hasUsers =
        usersCountRes.error ? false : (usersCountRes.count ?? 0) > 0;

      return jsonResponse(200, {
        configured: true,
        hasUsers,
        settings: {
          id: 1,
          allow_login: settings.allow_login,
          allow_register: settings.allow_register,
        },
        schemaHint: usersCountRes.error ? usersCountRes.error.message : null,
      });
    }

    /* ---------- GET /api/diagnostics ---------- */
    if (method === 'GET' && route === '/diagnostics') {
      const overallStart = performance.now();

      async function ping(fn) {
        const start = performance.now();
        try {
          const res = await fn();
          const latencyMs = Math.max(1, Math.round(performance.now() - start));
          if (res.error) {
            const msg = String(res.error.message || 'Error');
            const code = String(res.error.code || '');
            const lower = msg.toLowerCase();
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
              detail: msg,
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
          return {
            status: 'error',
            latencyMs: Math.max(1, Math.round(performance.now() - start)),
            detail: err instanceof Error ? err.message : String(err),
            count: null,
          };
        }
      }

      const [usersTable, itemsTable, settingsTable, storageBucket] = await Promise.all([
        ping(() =>
          supabase
            .from('app_users')
            .select('id, username, password, is_admin, is_blocked, is_online, created_at', {
              count: 'exact',
              head: true,
            })
        ),
        ping(() => supabase.from('app_items').select('id', { count: 'exact', head: true })),
        ping(() =>
          supabase
            .from('system_settings')
            .select('id, allow_login, allow_register', { count: 'exact', head: true })
        ),
        ping(async () => {
          const r = await supabase.storage.from(STORAGE_BUCKET).list('', { limit: 5 });
          return { error: r.error, count: r.data ? r.data.length : null };
        }),
      ]);

      return jsonResponse(200, {
        usersTable,
        itemsTable,
        settingsTable,
        storageBucket,
        overallPingMs: Math.max(1, Math.round(performance.now() - overallStart)),
        lastCheckedAt: new Date().toISOString(),
      });
    }

    /* ---------- POST /api/auth/register ---------- */
    if (method === 'POST' && route === '/auth/register') {
      const body = parseBody(event);
      if (!body) return jsonResponse(400, { error: 'Invalid JSON request body.' });

      const cleanName = String(body.username || '').trim();
      const rawPassword = String(body.password ?? '');
      if (!cleanName) return jsonResponse(400, { error: 'Please enter a name.' });
      if (rawPassword.length === 0) return jsonResponse(400, { error: 'Please enter a password.' });

      const [settings, countRes, existingRes] = await Promise.all([
        fetchSystemSettings(supabase),
        supabase.from('app_users').select('id', { count: 'exact', head: true }),
        supabase.from('app_users').select('id').ilike('username', cleanName).limit(1),
      ]);

      if (countRes.error) {
        return jsonResponse(500, {
          code: 'TABLE_MISSING',
          error: countRes.error.message,
        });
      }
      if (existingRes.error) {
        return jsonResponse(500, { error: existingRes.error.message });
      }

      const isFirstUser = (countRes.count ?? 0) === 0;

      if (!isFirstUser && !settings.allow_register) {
        return jsonResponse(403, {
          code: 'REGISTER_CLOSED',
          error: 'Registration is currently closed by Admin',
        });
      }

      if (existingRes.data && existingRes.data.length > 0) {
        return jsonResponse(409, {
          error: `The name "${cleanName}" is already registered.`,
        });
      }

      const passwordHash = hashPassword(rawPassword);
      const avatarUrl = sanitizeAvatarInput(body.avatar_url);

      const { data: created, error: insertError } = await supabase
        .from('app_users')
        .insert({
          username: cleanName,
          password: passwordHash,
          avatar_url: avatarUrl,
          theme_preference: 'dark',
          is_online: true,
          is_admin: isFirstUser,
          is_blocked: false,
          created_at: new Date().toISOString(),
        })
        .select('id, username, avatar_url, theme_preference, is_online, is_admin, is_blocked, created_at')
        .single();

      if (insertError) {
        return jsonResponse(500, { error: insertError.message });
      }

      const token = signSessionToken({
        uid: created.id,
        exp: Date.now() + SESSION_TTL_SECONDS * 1000,
      });

      return jsonResponse(
        201,
        { user: normalizeProxyUserAvatar(created), token },
        { 'Set-Cookie': buildSessionCookie(token, event.headers) }
      );
    }

    /* ---------- POST /api/auth/login ---------- */
    if (method === 'POST' && route === '/auth/login') {
      const body = parseBody(event);
      if (!body) return jsonResponse(400, { error: 'Invalid JSON request body.' });

      const cleanName = String(body.username || '').trim();
      const rawPassword = String(body.password ?? '');
      if (!cleanName || rawPassword.length === 0) {
        return jsonResponse(400, { error: 'Please enter both your name and password.' });
      }

      const [{ data: rows, error }, settings] = await Promise.all([
        supabase
          .from('app_users')
          .select('id, username, password, avatar_url, theme_preference, is_online, is_admin, is_blocked, created_at')
          .eq('username', cleanName)
          .limit(5),
        fetchSystemSettings(supabase),
      ]);

      if (error) {
        return jsonResponse(500, { error: error.message });
      }

      const matched = (rows || []).find((row) => verifyPassword(rawPassword, row.password));
      if (!matched) {
        return jsonResponse(401, { error: 'Invalid name or password.' });
      }

      if (matched.is_blocked) {
        return jsonResponse(403, {
          code: 'BLOCKED',
          error: 'Your account has been blocked by the Admin',
        });
      }

      if (!settings.allow_login && !matched.is_admin) {
        return jsonResponse(403, {
          code: 'LOGIN_PAUSED',
          error: 'Logins are currently paused by Admin',
        });
      }

      const updateFields = { is_online: true };
      // Seamlessly upgrade any legacy plain-text password hash on first login
      if (typeof matched.password === 'string' && !matched.password.startsWith('scrypt$')) {
        updateFields.password = hashPassword(rawPassword);
      }

      const { data: updated } = await supabase
        .from('app_users')
        .update(updateFields)
        .eq('id', matched.id)
        .select('id, username, avatar_url, theme_preference, is_online, is_admin, is_blocked, created_at')
        .single();

      const safeUser = normalizeProxyUserAvatar(updated || { ...matched, is_online: true });
      const token = signSessionToken({
        uid: safeUser.id,
        exp: Date.now() + SESSION_TTL_SECONDS * 1000,
      });

      return jsonResponse(
        200,
        { user: safeUser, token },
        { 'Set-Cookie': buildSessionCookie(token, event.headers) }
      );
    }

    /* ---------- POST /api/auth/logout ---------- */
    if (method === 'POST' && route === '/auth/logout') {
      const token = extractToken(event.headers);
      const payload = verifySessionToken(token);
      if (payload?.uid) {
        await supabase.from('app_users').update({ is_online: false }).eq('id', payload.uid);
      }
      return jsonResponse(
        200,
        { ok: true },
        { 'Set-Cookie': buildClearSessionCookie(event.headers) }
      );
    }

    /* ---------- POST /api/upload (allows avatar upload on Register or authenticated item uploads) ---------- */
    if (method === 'POST' && route === '/upload') {
      const body = parseBody(event);
      if (!body) return jsonResponse(400, { error: 'Invalid JSON upload body.' });

      const folder = body.folder === 'avatars' ? 'avatars' : 'items';
      // Require authentication for item uploads (avatars allowed during registration when open)
      if (folder !== 'avatars') {
        const auth = await resolveSessionUser(supabase, event);
        if (!auth.user) {
          return jsonResponse(auth.status, { code: auth.code, error: auth.error }, {
            'Set-Cookie': buildClearSessionCookie(event.headers),
          });
        }
      } else {
        const settings = await fetchSystemSettings(supabase);
        const countRes = await supabase.from('app_users').select('id', { count: 'exact', head: true });
        const hasUsers = !countRes.error && (countRes.count ?? 0) > 0;
        if (hasUsers && !settings.allow_register) {
          const auth = await resolveSessionUser(supabase, event);
          if (!auth.user) {
            return jsonResponse(403, { error: 'Registration is currently closed by Admin' });
          }
        }
      }

      const rawBase64 = String(body.base64 || '').replace(/^data:[^;]+;base64,/, '');
      if (!rawBase64) return jsonResponse(400, { error: 'Missing file data.' });

      const fileBuffer = Buffer.from(rawBase64, 'base64');
      if (fileBuffer.length === 0) return jsonResponse(400, { error: 'Uploaded file is empty.' });
      if (fileBuffer.length > MAX_UPLOAD_BYTES) {
        return jsonResponse(413, { error: 'File exceeds the 10 MB maximum upload size.' });
      }

      const originalName = String(body.fileName || 'file').trim() || 'file';
      const mimeType = String(body.mimeType || 'application/octet-stream').trim();
      if (folder === 'avatars' && !mimeType.startsWith('image/')) {
        return jsonResponse(400, { error: 'Avatar must be an image file.' });
      }

      const safeName = sanitizeFileName(originalName);
      const storagePath = `${folder}/${Date.now()}-${crypto.randomBytes(4).toString('hex')}-${safeName}`;

      const { error: uploadError } = await supabase.storage
        .from(STORAGE_BUCKET)
        .upload(storagePath, fileBuffer, {
          contentType: mimeType,
          cacheControl: '3600',
          upsert: false,
        });

      if (uploadError) {
        return jsonResponse(500, { error: uploadError.message });
      }

      return jsonResponse(201, {
        fileUrl: `/api/files/${storagePath}`,
        fileName: originalName,
        storagePath,
      });
    }

    /* ---------- GET /api/files/* (Server-side Storage Proxy) ---------- */
    if (method === 'GET' && route.startsWith('/files/')) {
      const storagePath = sanitizeStoragePath(route.slice('/files/'.length));
      if (!storagePath) {
        return jsonResponse(400, { error: 'Invalid file path.' });
      }

      const { data, error } = await supabase.storage.from(STORAGE_BUCKET).download(storagePath);
      if (error || !data) {
        return jsonResponse(404, { error: 'File not found.' });
      }

      const arrayBuf = await data.arrayBuffer();
      const buffer = Buffer.from(arrayBuf);
      const download = event.queryStringParameters?.download === '1';
      const baseFileName = storagePath.split('/').pop() || 'file';
      const contentType = data.type || 'application/octet-stream';

      return {
        statusCode: 200,
        isBase64Encoded: true,
        headers: {
          'Content-Type': contentType,
          'Content-Length': String(buffer.length),
          'Cache-Control': 'private, max-age=3600',
          'X-Content-Type-Options': 'nosniff',
          'Content-Disposition': download
            ? `attachment; filename="${sanitizeFileName(baseFileName)}"`
            : 'inline',
        },
        body: buffer.toString('base64'),
      };
    }

    /* ---------- Authenticated Routes Below ---------- */
    const auth = await resolveSessionUser(supabase, event);
    if (!auth.user) {
      return jsonResponse(
        auth.status,
        { code: auth.code, error: auth.error },
        { 'Set-Cookie': buildClearSessionCookie(event.headers) }
      );
    }
    const sessionUser = auth.user;

    /* ---------- GET /api/me ---------- */
    if (method === 'GET' && route === '/me') {
      const settings = await fetchSystemSettings(supabase);
      return jsonResponse(200, {
        user: normalizeProxyUserAvatar(sessionUser),
        settings: {
          id: 1,
          allow_login: settings.allow_login,
          allow_register: settings.allow_register,
        },
      });
    }

    /* ---------- GET /api/sync ---------- */
    if (method === 'GET' && route === '/sync') {
      const [usersRes, itemsRes, settings] = await Promise.all([
        supabase
          .from('app_users')
          .select('id, username, avatar_url, theme_preference, is_online, is_admin, is_blocked, created_at')
          .order('created_at', { ascending: false }),
        supabase
          .from('app_items')
          .select('id, title, description, file_url, file_name, created_by, created_at')
          .order('created_at', { ascending: false }),
        fetchSystemSettings(supabase),
      ]);

      if (usersRes.error) return jsonResponse(500, { error: usersRes.error.message });
      if (itemsRes.error) return jsonResponse(500, { error: itemsRes.error.message });

      return jsonResponse(200, {
        currentUser: normalizeProxyUserAvatar(sessionUser),
        users: (usersRes.data || []).map(normalizeProxyUserAvatar),
        items: (itemsRes.data || []).map(normalizeProxyItemUrl),
        settings: {
          id: 1,
          allow_login: settings.allow_login,
          allow_register: settings.allow_register,
        },
      });
    }

    /* ---------- POST /api/items ---------- */
    if (method === 'POST' && route === '/items') {
      const body = parseBody(event);
      if (!body) return jsonResponse(400, { error: 'Invalid JSON request body.' });

      const title = String(body.title || '').trim();
      if (!title) return jsonResponse(400, { error: 'Title is required.' });

      const description = body.description ? String(body.description).trim().slice(0, 2000) : null;
      const rawUrl = body.file_url ? String(body.file_url).trim() : null;
      const safeFileUrl =
        rawUrl && rawUrl.startsWith('/api/files/') && sanitizeStoragePath(rawUrl.slice('/api/files/'.length))
          ? rawUrl
          : null;
      const fileName = body.file_name ? String(body.file_name).trim().slice(0, 200) : null;

      const { data, error } = await supabase
        .from('app_items')
        .insert({
          title: title.slice(0, 160),
          description,
          file_url: safeFileUrl,
          file_name: safeFileUrl ? fileName : null,
          created_by: sessionUser.username,
        })
        .select('id, title, description, file_url, file_name, created_by, created_at')
        .single();

      if (error) return jsonResponse(500, { error: error.message });
      return jsonResponse(201, { item: normalizeProxyItemUrl(data) });
    }

    /* ---------- PATCH /api/items/:id ---------- */
    if (method === 'PATCH' && route.startsWith('/items/')) {
      const itemId = route.slice('/items/'.length);
      if (!itemId) return jsonResponse(400, { error: 'Missing item ID.' });

      const body = parseBody(event);
      if (!body) return jsonResponse(400, { error: 'Invalid JSON request body.' });

      const { data: existing, error: fetchErr } = await supabase
        .from('app_items')
        .select('id, file_url, created_by')
        .eq('id', itemId)
        .maybeSingle();

      if (fetchErr) return jsonResponse(500, { error: fetchErr.message });
      if (!existing) return jsonResponse(404, { error: 'Item not found.' });

      if (!sessionUser.is_admin && existing.created_by !== sessionUser.username) {
        return jsonResponse(403, { error: 'You can only edit items you created.' });
      }

      const title = String(body.title || '').trim();
      if (!title) return jsonResponse(400, { error: 'Title is required.' });

      const description = body.description ? String(body.description).trim().slice(0, 2000) : null;
      const nextUrlRaw =
        body.file_url === null
          ? null
          : typeof body.file_url === 'string'
            ? body.file_url.trim()
            : existing.file_url;

      const safeNextUrl =
        nextUrlRaw && nextUrlRaw.startsWith('/api/files/') && sanitizeStoragePath(nextUrlRaw.slice('/api/files/'.length))
          ? nextUrlRaw
          : nextUrlRaw === null
            ? null
            : existing.file_url;

      const nextName = safeNextUrl
        ? body.file_name
          ? String(body.file_name).trim().slice(0, 200)
          : null
        : null;

      const { data, error } = await supabase
        .from('app_items')
        .update({
          title: title.slice(0, 160),
          description,
          file_url: safeNextUrl,
          file_name: nextName,
        })
        .eq('id', itemId)
        .select('id, title, description, file_url, file_name, created_by, created_at')
        .single();

      if (error) return jsonResponse(500, { error: error.message });

      // Clean up replaced/removed file from storage
      if (existing.file_url && existing.file_url !== safeNextUrl) {
        const oldPath = extractStoragePathFromAppUrl(existing.file_url);
        if (oldPath) {
          await supabase.storage.from(STORAGE_BUCKET).remove([oldPath]);
        }
      }

      return jsonResponse(200, { item: normalizeProxyItemUrl(data) });
    }

    /* ---------- DELETE /api/items/:id ---------- */
    if (method === 'DELETE' && route.startsWith('/items/')) {
      const itemId = route.slice('/items/'.length);
      if (!itemId) return jsonResponse(400, { error: 'Missing item ID.' });

      const { data: existing, error: fetchErr } = await supabase
        .from('app_items')
        .select('id, file_url, created_by')
        .eq('id', itemId)
        .maybeSingle();

      if (fetchErr) return jsonResponse(500, { error: fetchErr.message });
      if (!existing) return jsonResponse(404, { error: 'Item not found.' });

      if (!sessionUser.is_admin && existing.created_by !== sessionUser.username) {
        return jsonResponse(403, { error: 'You can only delete items you created.' });
      }

      const { error } = await supabase.from('app_items').delete().eq('id', itemId);
      if (error) return jsonResponse(500, { error: error.message });

      if (existing.file_url) {
        const oldPath = extractStoragePathFromAppUrl(existing.file_url);
        if (oldPath) {
          await supabase.storage.from(STORAGE_BUCKET).remove([oldPath]);
        }
      }

      return jsonResponse(200, { ok: true, id: itemId });
    }

    /* ---------- Admin-Only Routes Below ---------- */
    if (route.startsWith('/admin/')) {
      if (!sessionUser.is_admin) {
        return jsonResponse(403, { code: 'FORBIDDEN', error: 'Admin access required.' });
      }

      /* POST /api/admin/users — Add Member Immediately */
      if (method === 'POST' && route === '/admin/users') {
        const body = parseBody(event);
        if (!body) return jsonResponse(400, { error: 'Invalid JSON request body.' });

        const cleanName = String(body.username || '').trim();
        const rawPassword = String(body.password ?? '');
        const isAdmin = Boolean(body.is_admin);
        if (!cleanName) return jsonResponse(400, { error: 'Member name is required.' });
        if (rawPassword.length === 0) return jsonResponse(400, { error: 'Password is required.' });

        const { data: existing } = await supabase
          .from('app_users')
          .select('id')
          .ilike('username', cleanName)
          .limit(1);

        if (existing && existing.length > 0) {
          return jsonResponse(409, { error: `The name "${cleanName}" is already registered.` });
        }

        const { data: created, error } = await supabase
          .from('app_users')
          .insert({
            username: cleanName,
            password: hashPassword(rawPassword),
            avatar_url: sanitizeAvatarInput(body.avatar_url) || 'preset:slate',
            theme_preference: 'dark',
            is_online: false,
            is_admin: isAdmin,
            is_blocked: false,
            created_at: new Date().toISOString(),
          })
          .select('id, username, avatar_url, theme_preference, is_online, is_admin, is_blocked, created_at')
          .single();

        if (error) return jsonResponse(500, { error: error.message });
        return jsonResponse(201, { user: normalizeProxyUserAvatar(created) });
      }

      /* DELETE /api/admin/users/:id — Remove Member Immediately */
      if (method === 'DELETE' && route.startsWith('/admin/users/')) {
        const targetId = route.slice('/admin/users/'.length);
        if (!targetId) return jsonResponse(400, { error: 'Missing user ID.' });
        if (targetId === sessionUser.id) {
          return jsonResponse(400, { error: 'You cannot delete your own active Admin account.' });
        }

        const { error } = await supabase.from('app_users').delete().eq('id', targetId);
        if (error) return jsonResponse(500, { error: error.message });
        return jsonResponse(200, { ok: true, id: targetId });
      }

      /* PATCH /api/admin/users/:id/block — Block / Unblock Member */
      if (method === 'PATCH' && /^\/admin\/users\/[^/]+\/block$/.test(route)) {
        const targetId = route.split('/')[3];
        const body = parseBody(event);
        if (!body || typeof body.is_blocked !== 'boolean') {
          return jsonResponse(400, { error: 'Missing is_blocked boolean.' });
        }
        if (targetId === sessionUser.id && body.is_blocked) {
          return jsonResponse(400, { error: 'You cannot block your own Admin account.' });
        }

        const updatePayload = {
          is_blocked: body.is_blocked,
          ...(body.is_blocked ? { is_online: false } : {}),
        };

        const { data, error } = await supabase
          .from('app_users')
          .update(updatePayload)
          .eq('id', targetId)
          .select('id, username, avatar_url, theme_preference, is_online, is_admin, is_blocked, created_at')
          .single();

        if (error) return jsonResponse(500, { error: error.message });
        return jsonResponse(200, { user: normalizeProxyUserAvatar(data) });
      }

      /* PATCH /api/admin/users/:id/role — Toggle Admin role */
      if (method === 'PATCH' && /^\/admin\/users\/[^/]+\/role$/.test(route)) {
        const targetId = route.split('/')[3];
        const body = parseBody(event);
        if (!body || typeof body.is_admin !== 'boolean') {
          return jsonResponse(400, { error: 'Missing is_admin boolean.' });
        }
        if (targetId === sessionUser.id && !body.is_admin) {
          return jsonResponse(400, { error: 'You cannot remove your own Admin role.' });
        }

        const { data, error } = await supabase
          .from('app_users')
          .update({ is_admin: body.is_admin })
          .eq('id', targetId)
          .select('id, username, avatar_url, theme_preference, is_online, is_admin, is_blocked, created_at')
          .single();

        if (error) return jsonResponse(500, { error: error.message });
        return jsonResponse(200, { user: normalizeProxyUserAvatar(data) });
      }

      /* PATCH /api/admin/settings — Global Access Switches */
      if (method === 'PATCH' && route === '/admin/settings') {
        const body = parseBody(event);
        if (!body) return jsonResponse(400, { error: 'Invalid JSON request body.' });

        const current = await fetchSystemSettings(supabase);
        const nextAllowLogin =
          typeof body.allow_login === 'boolean' ? body.allow_login : current.allow_login;
        const nextAllowRegister =
          typeof body.allow_register === 'boolean' ? body.allow_register : current.allow_register;

        const { data, error } = await supabase
          .from('system_settings')
          .upsert(
            {
              id: 1,
              allow_login: nextAllowLogin,
              allow_register: nextAllowRegister,
            },
            { onConflict: 'id' }
          )
          .select('id, allow_login, allow_register')
          .single();

        if (error) return jsonResponse(500, { error: error.message });
        return jsonResponse(200, {
          settings: {
            id: 1,
            allow_login: data.allow_login !== false,
            allow_register: data.allow_register !== false,
          },
        });
      }
    }

    return jsonResponse(404, { error: `Unknown API route: ${method} ${route}` });
  } catch (err) {
    return jsonResponse(500, {
      error: err instanceof Error ? err.message : 'Internal server error.',
    });
  }
}
