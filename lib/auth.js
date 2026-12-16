import crypto from 'node:crypto';

const COOKIE_NAME = 'fks_session';
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

function getSecret() {
  return process.env.AUTH_SECRET || '';
}

function safeEqual(a, b) {
  const bufA = Buffer.from(String(a), 'utf8');
  const bufB = Buffer.from(String(b), 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function normalizePhone(val) {
  return String(val || '').replace(/[\s\-()+]/g, '');
}

export function isAuthConfigured() {
  return Boolean(
    process.env.ADMIN_PHONE &&
    (process.env.ADMIN_PASSWORD_HASH || process.env.ADMIN_PASSWORD) &&
    getSecret()
  );
}

export function verifyCredentials(phoneInput, passwordInput) {
  if (!isAuthConfigured()) {
    return { ok: false, reason: 'AUTH_NOT_CONFIGURED' };
  }

  const expectedPhone = normalizePhone(process.env.ADMIN_PHONE);
  const actualPhone = normalizePhone(phoneInput);
  if (!expectedPhone || !actualPhone || !safeEqual(actualPhone, expectedPhone)) {
    return { ok: false, reason: 'INVALID_CREDENTIALS' };
  }

  const hashEnv = process.env.ADMIN_PASSWORD_HASH || '';
  if (hashEnv.includes(':')) {
    const [salt, storedHex] = hashEnv.split(':');
    if (!salt || !storedHex) return { ok: false, reason: 'INVALID_CREDENTIALS' };
    const derived = crypto.scryptSync(String(passwordInput || ''), salt, 64).toString('hex');
    if (safeEqual(derived, storedHex)) return { ok: true };
    return { ok: false, reason: 'INVALID_CREDENTIALS' };
  }

  const plainEnv = process.env.ADMIN_PASSWORD || '';
  if (plainEnv && safeEqual(String(passwordInput || ''), plainEnv)) {
    return { ok: true };
  }
  return { ok: false, reason: 'INVALID_CREDENTIALS' };
}

export function createSessionToken(phone) {
  const secret = getSecret();
  if (!secret) throw new Error('AUTH_SECRET is not configured');
  const payload = Buffer.from(
    JSON.stringify({ sub: normalizePhone(phone), exp: Date.now() + SESSION_TTL_MS }),
    'utf8'
  ).toString('base64url');
  const sig = crypto.createHmac('sha256', secret).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

export function verifySessionToken(token) {
  const secret = getSecret();
  if (!secret || !token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [payload, sig] = parts;
  const expectedSig = crypto.createHmac('sha256', secret).update(payload).digest('base64url');
  if (!safeEqual(sig, expectedSig)) return null;
  try {
    const data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    if (!data || !data.exp || Date.now() > data.exp) return null;
    return data;
  } catch {
    return null;
  }
}

export function parseCookies(req) {
  const header = req.headers?.cookie || '';
  const out = {};
  for (const pair of header.split(';')) {
    const idx = pair.indexOf('=');
    if (idx === -1) continue;
    const k = pair.slice(0, idx).trim();
    const v = pair.slice(idx + 1).trim();
    if (k) out[k] = decodeURIComponent(v);
  }
  return out;
}

export function getSessionFromRequest(req) {
  const cookies = parseCookies(req);
  return verifySessionToken(cookies[COOKIE_NAME]);
}

export function setSessionCookie(res, token) {
  const isProd = process.env.VERCEL === '1' || process.env.NODE_ENV === 'production';
  const parts = [
    `${COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Strict',
    `Max-Age=${Math.floor(SESSION_TTL_MS / 1000)}`
  ];
  if (isProd) parts.push('Secure');
  res.setHeader('Set-Cookie', parts.join('; '));
}

export function clearSessionCookie(res) {
  const isProd = process.env.VERCEL === '1' || process.env.NODE_ENV === 'production';
  const parts = [
    `${COOKIE_NAME}=`,
    'Path=/',
    'HttpOnly',
    'SameSite=Strict',
    'Max-Age=0'
  ];
  if (isProd) parts.push('Secure');
  res.setHeader('Set-Cookie', parts.join('; '));
}

export function requireAuth(req, res) {
  const session = getSessionFromRequest(req);
  if (!session) {
    res.status(401).json({ error: 'Unauthorized. Please log in.' });
    return null;
  }
  return session;
}
