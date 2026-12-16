import {
  verifyCredentials,
  createSessionToken,
  setSessionCookie,
  isAuthConfigured
} from '../../lib/auth.js';

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  if (!isAuthConfigured()) {
    return res.status(503).json({
      error: 'Admin authentication is not configured. Set ADMIN_PHONE, ADMIN_PASSWORD (or ADMIN_PASSWORD_HASH), and AUTH_SECRET in Vercel Environment Variables.'
    });
  }

  const { phone, password } = req.body || {};
  const result = verifyCredentials(phone, password);
  if (!result.ok) {
    return res.status(401).json({ error: 'Invalid mobile number or password.' });
  }

  const token = createSessionToken(phone);
  setSessionCookie(res, token);
  return res.status(200).json({ ok: true });
}
