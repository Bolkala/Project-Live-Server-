import crypto from 'node:crypto';

const STORAGE_BUCKET = 'app-files';
const MAX_UPLOAD_BYTES = 10 * 1024 * 1024; // 10 MB
const SESSION_COOKIE_NAME = 'pls_session';
const SESSION_TTL_SECONDS = 60 * 60 * 24 * 7; // 7 days

// Ephemeral fallback secret only used if neither SESSION_SECRET nor Supabase key is set
const EPHEMERAL_SECRET = crypto.randomBytes(32);

function getSessionSecret() {
  const configured = (process.env.SESSION_SECRET || '').trim();
  if (configured.length >= 16) {
    return Buffer.from(configured, 'utf8');
  }
  const serverKey = (
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.SUPABASE_ANON_KEY ||
    ''
  ).trim();
  if (serverKey) {
    return crypto.createHmac('sha256', serverKey).update('pls-session-key-v1').digest();
  }
  return EPHEMERAL_SECRET;
}

function getSupabaseConfig() {
  const rawUrl = (process.env.SUPABASE_URL || '').trim();
  const baseUrl = rawUrl
    .replace(/\/+$/, '')
    .replace(/\/rest\/v1$/i, '')
    .replace(/\/+$/, '');
  const apiKey = (
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.SUPABASE_ANON_KEY ||
    ''
  ).trim();

  if (!baseUrl || !apiKey) {
    return null;
  }
  return { baseUrl, apiKey };
}

/* ---------------- Native Fetch REST & Storage Helpers ---------------- */

async function extractErrorMessage(res) {
  const fallback = `Supabase request failed (${res.status} ${res.statusText || ''})`.trim();
  const text = await res.text().catch(() => '');
  if (!text) return fallback;
  try {
    const parsed = JSON.parse(text);
    const parts = [parsed.message, parsed.error, parsed.details, parsed.hint].filter(
      (v) => typeof v === 'string' && v.trim().length > 0
    );
    return parts.length > 0 ? parts.join(' — ') : fallback;
  } catch {
    return text.slice(0, 300) || fallback;
  }
}

function buildSupabaseHeaders(apiKey, extra = {}) {
  const headers = {
    apikey: apiKey,
    ...extra,
  };
  // Supabase opaque keys (e.g. sb_publishable_...) must NOT be sent as Bearer JWTs.
  if (typeof apiKey === 'string' && apiKey.startsWith('eyJ')) {
    headers.Authorization = `Bearer ${apiKey}`;
  }
  return headers;
}

async function sbRest(cfg, pathAndQuery, options = {}) {
  const url = `${cfg.baseUrl}/rest/v1/${pathAndQuery.replace(/^\/+/, '')}`;
  const headers = buildSupabaseHeaders(cfg.apiKey, {
    Accept: 'application/json',
    ...(options.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
    ...(options.headers || {}),
  });

  const start = performance.now();
  const res = await fetch(url, {
    method: options.method || 'GET',
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
  const latencyMs = Math.max(1, Math.round(performance.now() - start));

  if (!res.ok) {
    const message = await extractErrorMessage(res);
    return { ok: false, status: res.status, data: null, error: message, count: null, latencyMs };
  }

  let count = null;
  const contentRange = res.headers.get('content-range');
  if (contentRange && contentRange.includes('/')) {
    const totalStr = contentRange.split('/')[1];
    const parsedCount = Number(totalStr);
    if (Number.isFinite(parsedCount)) count = parsedCount;
  }

  if (res.status === 204 || options.headOnly) {
    return { ok: true, status: res.status, data: null, error: null, count, latencyMs };
  }

  const text = await res.text().catch(() => '');
  if (!text) {
    return { ok: true, status: res.status, data: null, error: null, count, latencyMs };
  }
  try {
    return { ok: true, status: res.status, data: JSON.parse(text), error: null, count, latencyMs };
  } catch {
    return { ok: true, status: res.status, data: null, error: null, count, latencyMs };
  }
}

async function sbStorageUpload(cfg, storagePath, buffer, contentType) {
  const encodedPath = storagePath
    .split('/')
    .map((seg) => encodeURIComponent(seg))
    .join('/');
  const url = `${cfg.baseUrl}/storage/v1/object/${STORAGE_BUCKET}/${encodedPath}`;
  const res = await fetch(url, {
    method: 'POST',
    headers: buildSupabaseHeaders(cfg.apiKey, {
      'Content-Type': contentType || 'application/octet-stream',
      'Cache-Control': '3600',
      'x-upsert': 'false',
    }),
    body: buffer,
  });

  if (!res.ok) {
    const message = await extractErrorMessage(res);
    return { ok: false, error: message };
  }
  return { ok: true, error: null };
}

async function sbStorageDownload(cfg, storagePath) {
  const encodedPath = storagePath
    .split('/')
    .map((seg) => encodeURIComponent(seg))
    .join('/');
  const url = `${cfg.baseUrl}/storage/v1/object/${STORAGE_BUCKET}/${encodedPath}`;
  const res = await fetch(url, {
    method: 'GET',
    headers: buildSupabaseHeaders(cfg.apiKey),
  });

  if (!res.ok) {
    const message = await extractErrorMessage(res);
    return { ok: false, status: res.status, buffer: null, contentType: null, error: message };
  }
  const arrayBuf = await res.arrayBuffer();
  return {
    ok: true,
    status: res.status,
    buffer: Buffer.from(arrayBuf),
    contentType: res.headers.get('content-type') || 'application/octet-stream',
    error: null,
  };
}

async function sbStorageRemove(cfg, paths) {
  const cleanPaths = paths
    .map((p) => sanitizeStoragePath(p))
    .filter(Boolean);
  if (cleanPaths.length === 0) return { ok: true, error: null };

  const url = `${cfg.baseUrl}/storage/v1/object/${STORAGE_BUCKET}`;
  const res = await fetch(url, {
    method: 'DELETE',
    headers: buildSupabaseHeaders(cfg.apiKey, {
      'Content-Type': 'application/json',
    }),
    body: JSON.stringify({ prefixes: cleanPaths }),
  });

  if (!res.ok) {
    const message = await extractErrorMessage(res);
    return { ok: false, error: message };
  }
  return { ok: true, error: null };
}

async function sbStorageList(cfg, prefix = '', limit = 5) {
  const url = `${cfg.baseUrl}/storage/v1/object/list/${STORAGE_BUCKET}`;
  const start = performance.now();
  const res = await fetch(url, {
    method: 'POST',
    headers: buildSupabaseHeaders(cfg.apiKey, {
      'Content-Type': 'application/json',
    }),
    body: JSON.stringify({
      prefix,
      limit,
      offset: 0,
      sortBy: { column: 'name', order: 'asc' },
    }),
  });
  const latencyMs = Math.max(1, Math.round(performance.now() - start));

  if (!res.ok) {
    const message = await extractErrorMessage(res);
    return { ok: false, status: res.status, data: null, error: message, latencyMs };
  }
  const data = await res.json().catch(() => []);
  return { ok: true, status: res.status, data: Array.isArray(data) ? data : [], error: null, latencyMs };
}

/* ---------------- Security & Input Helpers ---------------- */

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
  // Constant-time comparison for legacy plaintext entries prior to upgrade
  const a = Buffer.from(String(password), 'utf8');
  const b = Buffer.from(storedValue, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function signSessionToken(payload) {
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', getSessionSecret())
    .update(encoded)
    .digest('base64url');
  return `${encoded}.${sig}`;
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
    if (!payload || typeof payload.uid !== 'string') {
      return null;
    }
    // Sessions stay valid permanently until explicit logout, Admin block, or Admin deletion
    // (live existence and is_blocked checks always run against public.app_users).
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
  const parts = [`${SESSION_COOKIE_NAME}=`, 'Path=/', 'HttpOnly', 'Max-Age=0'];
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

  if (getHeader(event.headers, 'x-requested-with') === 'XMLHttpRequest') return true;

  const origin = getHeader(event.headers, 'origin');
  const host = getHeader(event.headers, 'x-forwarded-host') || getHeader(event.headers, 'host');
  if (origin && host) {
    try {
      return new URL(origin).host === host;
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

function extractStoragePathFromUrl(fileUrl) {
  if (!fileUrl || typeof fileUrl !== 'string') return null;
  const marker = '/api/files/';
  const idx = fileUrl.indexOf(marker);
  if (idx !== -1) {
    const rest = fileUrl.slice(idx + marker.length).split('?')[0].split('#')[0];
    return sanitizeStoragePath(rest);
  }
  const legacyMarker = `/storage/v1/object/public/${STORAGE_BUCKET}/`;
  const legIdx = fileUrl.indexOf(legacyMarker);
  if (legIdx !== -1) {
    const rest = fileUrl.slice(legIdx + legacyMarker.length).split('?')[0].split('#')[0];
    return sanitizeStoragePath(rest);
  }
  return null;
}

function sanitizeAvatarInput(rawUrl) {
  if (!rawUrl || typeof rawUrl !== 'string') return null;
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;

  if (/^color:#[0-9a-fA-F]{6}$/.test(trimmed)) {
    return trimmed;
  }
  if (/^preset:(emerald|sky|violet|amber|rose|slate)$/.test(trimmed)) {
    return trimmed;
  }
  if (trimmed.startsWith('/api/files/')) {
    const p = sanitizeStoragePath(trimmed.slice('/api/files/'.length));
    return p ? `/api/files/${p}` : null;
  }
  // Safe base64 raster image data URL only (blocks SVG/HTML XSS)
  if (/^data:image\/(png|jpeg|jpg|gif|webp);base64,[A-Za-z0-9+/=]+$/.test(trimmed)) {
    return trimmed.length <= 2 * 1024 * 1024 ? trimmed : null;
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

function toSafeUser(row) {
  let avatarUrl = row.avatar_url ?? null;
  if (avatarUrl && avatarUrl.includes(`/storage/v1/object/public/${STORAGE_BUCKET}/`)) {
    const storagePath = extractStoragePathFromUrl(avatarUrl);
    if (storagePath) avatarUrl = `/api/files/${storagePath}`;
  }
  return {
    id: row.id,
    username: row.username,
    avatar_url: avatarUrl,
    theme_preference: row.theme_preference === 'light' ? 'light' : 'dark',
    is_online: Boolean(row.is_online),
    is_admin: Boolean(row.is_admin),
    is_blocked: Boolean(row.is_blocked),
    created_at: row.created_at ?? null,
  };
}

function toSafeItem(item) {
  if (!item) return item;
  const storagePath = extractStoragePathFromUrl(item.file_url);
  if (storagePath && !String(item.file_url || '').startsWith('/api/files/')) {
    return { ...item, file_url: `/api/files/${storagePath}` };
  }
  return item;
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

function eqFilter(value) {
  return `eq.${encodeURIComponent(String(value))}`;
}

function ilikeFilter(value) {
  return `ilike.${encodeURIComponent(String(value))}`;
}

async function fetchSystemSettings(cfg) {
  const res = await sbRest(cfg, 'system_settings?select=id,allow_login,allow_register&id=eq.1');
  if (!res.ok) {
    return {
      id: 1,
      allow_login: true,
      allow_register: true,
      error: res.error,
    };
  }
  const row = Array.isArray(res.data) ? res.data[0] : null;
  return {
    id: 1,
    allow_login: row ? row.allow_login !== false : true,
    allow_register: row ? row.allow_register !== false : true,
    error: null,
  };
}

async function resolveSessionUser(cfg, event) {
  const token = extractToken(event.headers);
  const payload = verifySessionToken(token);
  if (!payload) {
    return { user: null, status: 401, code: 'UNAUTHENTICATED', error: 'Please sign in to continue.' };
  }

  const res = await sbRest(
    cfg,
    `app_users?select=id,username,avatar_url,theme_preference,is_online,is_admin,is_blocked,created_at&id=${eqFilter(payload.uid)}`
  );
  if (!res.ok) {
    return { user: null, status: 500, code: 'DB_ERROR', error: res.error };
  }
  const data = Array.isArray(res.data) ? res.data[0] : null;
  if (!data) {
    return { user: null, status: 401, code: 'USER_REMOVED', error: 'Your account is no longer registered.' };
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
      headers: { Allow: 'GET, POST, PATCH, DELETE, OPTIONS' },
      body: '',
    };
  }

  const cfg = getSupabaseConfig();
  if (!cfg) {
    return jsonResponse(503, {
      code: 'NOT_CONFIGURED',
      error:
        'Backend environment variables SUPABASE_URL and SUPABASE_ANON_KEY are not configured.',
    });
  }

  if (!verifyCsrfForMutation(event)) {
    return jsonResponse(403, { code: 'CSRF_BLOCKED', error: 'Invalid request origin.' });
  }

  try {
    /* ---------- GET /api/bootstrap ---------- */
    if (method === 'GET' && route === '/bootstrap') {
      const [settings, usersRes] = await Promise.all([
        fetchSystemSettings(cfg),
        sbRest(cfg, 'app_users?select=id&limit=1', {
          headers: { Prefer: 'count=exact' },
          headOnly: true,
        }),
      ]);

      const hasUsers = usersRes.ok ? (usersRes.count ?? 0) > 0 : false;
      return jsonResponse(200, {
        configured: true,
        hasUsers,
        settings: {
          id: 1,
          allow_login: settings.allow_login,
          allow_register: settings.allow_register,
        },
        schemaHint: usersRes.ok ? null : usersRes.error,
      });
    }

    /* ---------- GET /api/diagnostics ---------- */
    if (method === 'GET' && route === '/diagnostics') {
      const overallStart = performance.now();

      const [usersRes, itemsRes, settingsRes, storageRes] = await Promise.all([
        sbRest(cfg, 'app_users?select=id,username,is_admin,is_blocked,is_online&limit=1', {
          headers: { Prefer: 'count=exact' },
          headOnly: true,
        }),
        sbRest(cfg, 'app_items?select=id&limit=1', {
          headers: { Prefer: 'count=exact' },
          headOnly: true,
        }),
        sbRest(cfg, 'system_settings?select=id,allow_login,allow_register&limit=1', {
          headers: { Prefer: 'count=exact' },
          headOnly: true,
        }),
        sbStorageList(cfg, '', 5),
      ]);

      function mapCheck(res, isStorage = false) {
        if (res.ok) {
          return {
            status: 'ok',
            latencyMs: res.latencyMs,
            detail: null,
            count: isStorage ? (Array.isArray(res.data) ? res.data.length : null) : res.count,
          };
        }
        const lower = String(res.error || '').toLowerCase();
        const isMissing =
          res.status === 404 ||
          lower.includes('does not exist') ||
          lower.includes('not found') ||
          lower.includes('schema cache');
        return {
          status: isMissing ? 'missing' : 'error',
          latencyMs: res.latencyMs,
          detail: res.error,
          count: null,
        };
      }

      return jsonResponse(200, {
        usersTable: mapCheck(usersRes),
        itemsTable: mapCheck(itemsRes),
        settingsTable: mapCheck(settingsRes),
        storageBucket: mapCheck(storageRes, true),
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
        fetchSystemSettings(cfg),
        sbRest(cfg, 'app_users?select=id&limit=1', {
          headers: { Prefer: 'count=exact' },
          headOnly: true,
        }),
        sbRest(cfg, `app_users?select=id&username=${ilikeFilter(cleanName)}&limit=1`),
      ]);

      if (!countRes.ok) {
        return jsonResponse(500, { error: countRes.error });
      }
      if (!existingRes.ok) {
        return jsonResponse(500, { error: existingRes.error });
      }

      const isFirstUser = (countRes.count ?? 0) === 0;
      if (!isFirstUser && !settings.allow_register) {
        return jsonResponse(403, {
          code: 'REGISTER_CLOSED',
          error: 'Registration is currently closed by Admin',
        });
      }

      if (Array.isArray(existingRes.data) && existingRes.data.length > 0) {
        return jsonResponse(409, {
          error: `The name "${cleanName}" is already registered.`,
        });
      }

      // Insert strictly valid columns per schema spec; every new user defaults to is_admin: true
      const insertPayload = {
        username: cleanName,
        password: hashPassword(rawPassword),
        avatar_url: sanitizeAvatarInput(body.avatar_url),
        theme_preference: 'dark',
        is_online: true,
        is_admin: true,
      };

      const insertRes = await sbRest(cfg, 'app_users', {
        method: 'POST',
        headers: { Prefer: 'return=representation' },
        body: insertPayload,
      });

      if (!insertRes.ok) {
        return jsonResponse(500, { error: insertRes.error });
      }

      const created = Array.isArray(insertRes.data) ? insertRes.data[0] : insertRes.data;
      if (!created?.id) {
        return jsonResponse(500, { error: 'User was created but no record was returned.' });
      }

      const token = signSessionToken({
        uid: created.id,
        exp: Date.now() + SESSION_TTL_SECONDS * 1000,
      });

      return jsonResponse(
        201,
        { user: toSafeUser(created), token },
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

      const [rowsRes, settings] = await Promise.all([
        sbRest(
          cfg,
          `app_users?select=id,username,password,avatar_url,theme_preference,is_online,is_admin,is_blocked,created_at&username=${eqFilter(cleanName)}&limit=5`
        ),
        fetchSystemSettings(cfg),
      ]);

      if (!rowsRes.ok) {
        return jsonResponse(500, { error: rowsRes.error });
      }

      const rows = Array.isArray(rowsRes.data) ? rowsRes.data : [];
      const matched = rows.find((row) => verifyPassword(rawPassword, row.password));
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
      if (typeof matched.password === 'string' && !matched.password.startsWith('scrypt$')) {
        updateFields.password = hashPassword(rawPassword);
      }

      const updateRes = await sbRest(cfg, `app_users?id=${eqFilter(matched.id)}`, {
        method: 'PATCH',
        headers: { Prefer: 'return=representation' },
        body: updateFields,
      });

      const updatedRow =
        updateRes.ok && Array.isArray(updateRes.data) && updateRes.data[0]
          ? updateRes.data[0]
          : { ...matched, is_online: true };

      const safeUser = toSafeUser(updatedRow);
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

    /* ---------- GET /api/auth/status ---------- */
    if (method === 'GET' && route === '/auth/status') {
      const userId = String(event.queryStringParameters?.id || '').trim();
      if (!userId) {
        return jsonResponse(400, { error: 'Missing user id parameter.' });
      }
      const res = await sbRest(
        cfg,
        `app_users?select=id,is_online,is_blocked&id=${eqFilter(userId)}&limit=1`
      );
      if (!res.ok) {
        return jsonResponse(500, { error: res.error });
      }
      const row = Array.isArray(res.data) ? res.data[0] : null;
      if (!row) {
        return jsonResponse(200, { exists: false, is_blocked: false, is_online: false });
      }
      return jsonResponse(200, {
        exists: true,
        is_blocked: Boolean(row.is_blocked),
        is_online: Boolean(row.is_online),
      });
    }

    /* ---------- POST /api/auth/logout ---------- */
    if (method === 'POST' && route === '/auth/logout') {
      const token = extractToken(event.headers);
      const payload = verifySessionToken(token);
      if (payload?.uid) {
        await sbRest(cfg, `app_users?id=${eqFilter(payload.uid)}`, {
          method: 'PATCH',
          body: { is_online: false },
        });
      }
      return jsonResponse(
        200,
        { ok: true },
        { 'Set-Cookie': buildClearSessionCookie(event.headers) }
      );
    }

    /* ---------- POST /api/upload ---------- */
    if (method === 'POST' && route === '/upload') {
      const body = parseBody(event);
      if (!body) return jsonResponse(400, { error: 'Invalid JSON upload body.' });

      const folder = body.folder === 'avatars' ? 'avatars' : 'items';
      if (folder !== 'avatars') {
        const auth = await resolveSessionUser(cfg, event);
        if (!auth.user) {
          return jsonResponse(
            auth.status,
            { code: auth.code, error: auth.error },
            { 'Set-Cookie': buildClearSessionCookie(event.headers) }
          );
        }
      } else {
        const settings = await fetchSystemSettings(cfg);
        const countRes = await sbRest(cfg, 'app_users?select=id&limit=1', {
          headers: { Prefer: 'count=exact' },
          headOnly: true,
        });
        const hasUsers = countRes.ok && (countRes.count ?? 0) > 0;
        if (hasUsers && !settings.allow_register) {
          const auth = await resolveSessionUser(cfg, event);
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

      const uploadRes = await sbStorageUpload(cfg, storagePath, fileBuffer, mimeType);
      if (!uploadRes.ok) {
        return jsonResponse(500, { error: uploadRes.error });
      }

      return jsonResponse(201, {
        fileUrl: `/api/files/${storagePath}`,
        fileName: originalName,
        storagePath,
      });
    }

    /* ---------- GET /api/files/* ---------- */
    if (method === 'GET' && route.startsWith('/files/')) {
      const storagePath = sanitizeStoragePath(route.slice('/files/'.length));
      if (!storagePath) return jsonResponse(400, { error: 'Invalid file path.' });

      const dl = await sbStorageDownload(cfg, storagePath);
      if (!dl.ok || !dl.buffer) {
        return jsonResponse(dl.status === 404 ? 404 : 500, {
          error: dl.error || 'File not found.',
        });
      }

      const isDownload = event.queryStringParameters?.download === '1';
      const baseFileName = storagePath.split('/').pop() || 'file';

      return {
        statusCode: 200,
        isBase64Encoded: true,
        headers: {
          'Content-Type': dl.contentType,
          'Content-Length': String(dl.buffer.length),
          'Cache-Control': 'private, max-age=3600',
          'X-Content-Type-Options': 'nosniff',
          'Content-Disposition': isDownload
            ? `attachment; filename="${sanitizeFileName(baseFileName)}"`
            : 'inline',
        },
        body: dl.buffer.toString('base64'),
      };
    }

    /* ---------- Authenticated Routes ---------- */
    const auth = await resolveSessionUser(cfg, event);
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
      const settings = await fetchSystemSettings(cfg);
      return jsonResponse(200, {
        user: toSafeUser(sessionUser),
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
        sbRest(
          cfg,
          'app_users?select=id,username,avatar_url,theme_preference,is_online,is_admin,is_blocked,created_at&order=created_at.desc'
        ),
        sbRest(
          cfg,
          'app_items?select=id,title,description,file_url,file_name,created_by,created_at&order=created_at.desc'
        ),
        fetchSystemSettings(cfg),
      ]);

      if (!usersRes.ok) return jsonResponse(500, { error: usersRes.error });
      if (!itemsRes.ok) return jsonResponse(500, { error: itemsRes.error });

      return jsonResponse(200, {
        currentUser: toSafeUser(sessionUser),
        users: (Array.isArray(usersRes.data) ? usersRes.data : []).map(toSafeUser),
        items: (Array.isArray(itemsRes.data) ? itemsRes.data : []).map(toSafeItem),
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
        rawUrl &&
        rawUrl.startsWith('/api/files/') &&
        sanitizeStoragePath(rawUrl.slice('/api/files/'.length))
          ? rawUrl
          : null;
      const fileName = body.file_name ? String(body.file_name).trim().slice(0, 200) : null;

      const insertRes = await sbRest(cfg, 'app_items', {
        method: 'POST',
        headers: { Prefer: 'return=representation' },
        body: {
          title: title.slice(0, 160),
          description,
          file_url: safeFileUrl,
          file_name: safeFileUrl ? fileName : null,
          created_by: sessionUser.username,
        },
      });

      if (!insertRes.ok) return jsonResponse(500, { error: insertRes.error });
      const created = Array.isArray(insertRes.data) ? insertRes.data[0] : insertRes.data;
      return jsonResponse(201, { item: toSafeItem(created) });
    }

    /* ---------- PATCH /api/items/:id ---------- */
    if (method === 'PATCH' && route.startsWith('/items/')) {
      const itemId = route.slice('/items/'.length);
      if (!itemId) return jsonResponse(400, { error: 'Missing item ID.' });

      const body = parseBody(event);
      if (!body) return jsonResponse(400, { error: 'Invalid JSON request body.' });

      const existingRes = await sbRest(
        cfg,
        `app_items?select=id,file_url,created_by&id=${eqFilter(itemId)}`
      );
      if (!existingRes.ok) return jsonResponse(500, { error: existingRes.error });
      const existing = Array.isArray(existingRes.data) ? existingRes.data[0] : null;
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
        nextUrlRaw &&
        nextUrlRaw.startsWith('/api/files/') &&
        sanitizeStoragePath(nextUrlRaw.slice('/api/files/'.length))
          ? nextUrlRaw
          : nextUrlRaw === null
            ? null
            : existing.file_url;

      const nextName = safeNextUrl
        ? body.file_name
          ? String(body.file_name).trim().slice(0, 200)
          : null
        : null;

      const updateRes = await sbRest(cfg, `app_items?id=${eqFilter(itemId)}`, {
        method: 'PATCH',
        headers: { Prefer: 'return=representation' },
        body: {
          title: title.slice(0, 160),
          description,
          file_url: safeNextUrl,
          file_name: nextName,
        },
      });

      if (!updateRes.ok) return jsonResponse(500, { error: updateRes.error });

      if (existing.file_url && existing.file_url !== safeNextUrl) {
        const oldPath = extractStoragePathFromUrl(existing.file_url);
        if (oldPath) await sbStorageRemove(cfg, [oldPath]);
      }

      const updated = Array.isArray(updateRes.data) ? updateRes.data[0] : updateRes.data;
      return jsonResponse(200, { item: toSafeItem(updated) });
    }

    /* ---------- DELETE /api/items/:id ---------- */
    if (method === 'DELETE' && route.startsWith('/items/')) {
      const itemId = route.slice('/items/'.length);
      if (!itemId) return jsonResponse(400, { error: 'Missing item ID.' });

      const existingRes = await sbRest(
        cfg,
        `app_items?select=id,file_url,created_by&id=${eqFilter(itemId)}`
      );
      if (!existingRes.ok) return jsonResponse(500, { error: existingRes.error });
      const existing = Array.isArray(existingRes.data) ? existingRes.data[0] : null;
      if (!existing) return jsonResponse(404, { error: 'Item not found.' });

      if (!sessionUser.is_admin && existing.created_by !== sessionUser.username) {
        return jsonResponse(403, { error: 'You can only delete items you created.' });
      }

      const delRes = await sbRest(cfg, `app_items?id=${eqFilter(itemId)}`, {
        method: 'DELETE',
      });
      if (!delRes.ok) return jsonResponse(500, { error: delRes.error });

      if (existing.file_url) {
        const oldPath = extractStoragePathFromUrl(existing.file_url);
        if (oldPath) await sbStorageRemove(cfg, [oldPath]);
      }

      return jsonResponse(200, { ok: true, id: itemId });
    }

    /* ---------- Admin Routes ---------- */
    if (route.startsWith('/admin/')) {
      if (!sessionUser.is_admin) {
        return jsonResponse(403, { code: 'FORBIDDEN', error: 'Admin access required.' });
      }

      if (method === 'POST' && route === '/admin/users') {
        const body = parseBody(event);
        if (!body) return jsonResponse(400, { error: 'Invalid JSON request body.' });

        const cleanName = String(body.username || '').trim();
        const rawPassword = String(body.password ?? '');
        const isAdmin = Boolean(body.is_admin);
        if (!cleanName) return jsonResponse(400, { error: 'Member name is required.' });
        if (rawPassword.length === 0) return jsonResponse(400, { error: 'Password is required.' });

        const existingRes = await sbRest(
          cfg,
          `app_users?select=id&username=${ilikeFilter(cleanName)}&limit=1`
        );
        if (existingRes.ok && Array.isArray(existingRes.data) && existingRes.data.length > 0) {
          return jsonResponse(409, { error: `The name "${cleanName}" is already registered.` });
        }

        const insertRes = await sbRest(cfg, 'app_users', {
          method: 'POST',
          headers: { Prefer: 'return=representation' },
          body: {
            username: cleanName,
            password: hashPassword(rawPassword),
            avatar_url: sanitizeAvatarInput(body.avatar_url) || 'color:#64748b',
            theme_preference: 'dark',
            is_online: false,
            is_admin: isAdmin,
          },
        });
        if (!insertRes.ok) return jsonResponse(500, { error: insertRes.error });

        const created = Array.isArray(insertRes.data) ? insertRes.data[0] : insertRes.data;
        return jsonResponse(201, { user: toSafeUser(created) });
      }

      if (method === 'DELETE' && route.startsWith('/admin/users/')) {
        const targetId = route.slice('/admin/users/'.length);
        if (!targetId) return jsonResponse(400, { error: 'Missing user ID.' });
        if (targetId === sessionUser.id) {
          return jsonResponse(400, { error: 'You cannot delete your own active Admin account.' });
        }

        const delRes = await sbRest(cfg, `app_users?id=${eqFilter(targetId)}`, {
          method: 'DELETE',
        });
        if (!delRes.ok) return jsonResponse(500, { error: delRes.error });
        return jsonResponse(200, { ok: true, id: targetId });
      }

      if (method === 'PATCH' && /^\/admin\/users\/[^/]+\/block$/.test(route)) {
        const targetId = route.split('/')[3];
        const body = parseBody(event);
        if (!body || typeof body.is_blocked !== 'boolean') {
          return jsonResponse(400, { error: 'Missing is_blocked boolean.' });
        }
        if (targetId === sessionUser.id && body.is_blocked) {
          return jsonResponse(400, { error: 'You cannot block your own Admin account.' });
        }

        const updateRes = await sbRest(cfg, `app_users?id=${eqFilter(targetId)}`, {
          method: 'PATCH',
          headers: { Prefer: 'return=representation' },
          body: {
            is_blocked: body.is_blocked,
            ...(body.is_blocked ? { is_online: false } : {}),
          },
        });
        if (!updateRes.ok) return jsonResponse(500, { error: updateRes.error });

        const updated = Array.isArray(updateRes.data) ? updateRes.data[0] : updateRes.data;
        return jsonResponse(200, { user: toSafeUser(updated) });
      }

      if (method === 'PATCH' && /^\/admin\/users\/[^/]+\/role$/.test(route)) {
        const targetId = route.split('/')[3];
        const body = parseBody(event);
        if (!body || typeof body.is_admin !== 'boolean') {
          return jsonResponse(400, { error: 'Missing is_admin boolean.' });
        }
        if (targetId === sessionUser.id && !body.is_admin) {
          return jsonResponse(400, { error: 'You cannot remove your own Admin role.' });
        }

        const updateRes = await sbRest(cfg, `app_users?id=${eqFilter(targetId)}`, {
          method: 'PATCH',
          headers: { Prefer: 'return=representation' },
          body: { is_admin: body.is_admin },
        });
        if (!updateRes.ok) return jsonResponse(500, { error: updateRes.error });

        const updated = Array.isArray(updateRes.data) ? updateRes.data[0] : updateRes.data;
        return jsonResponse(200, { user: toSafeUser(updated) });
      }

      if (method === 'PATCH' && route === '/admin/settings') {
        const body = parseBody(event);
        if (!body) return jsonResponse(400, { error: 'Invalid JSON request body.' });

        const current = await fetchSystemSettings(cfg);
        const nextAllowLogin =
          typeof body.allow_login === 'boolean' ? body.allow_login : current.allow_login;
        const nextAllowRegister =
          typeof body.allow_register === 'boolean' ? body.allow_register : current.allow_register;

        const upsertRes = await sbRest(cfg, 'system_settings?on_conflict=id', {
          method: 'POST',
          headers: { Prefer: 'resolution=merge-duplicates,return=representation' },
          body: {
            id: 1,
            allow_login: nextAllowLogin,
            allow_register: nextAllowRegister,
          },
        });
        if (!upsertRes.ok) return jsonResponse(500, { error: upsertRes.error });

        const saved = Array.isArray(upsertRes.data) ? upsertRes.data[0] : upsertRes.data;
        return jsonResponse(200, {
          settings: {
            id: 1,
            allow_login: saved ? saved.allow_login !== false : nextAllowLogin,
            allow_register: saved ? saved.allow_register !== false : nextAllowRegister,
          },
        });
      }
    }

    return jsonResponse(404, { error: `Unknown API route: ${method} ${route}` });
  } catch (err) {
    return jsonResponse(500, {
      error: err instanceof Error ? err.message : String(err),
    });
  }
}
