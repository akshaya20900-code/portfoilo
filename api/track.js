import crypto from 'node:crypto';
import { parseCookies, getSessionFromRequest } from '../lib/auth.js';
import { recordPageVisit } from '../lib/redis.js';

const VISITOR_COOKIE = 'fks_vid';
const BOT_UA_RE = /bot|crawl|spider|slurp|lighthouse|headless|curl|wget|python-requests|vercel-screenshot|pingdom|uptimerobot/i;

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }
  res.setHeader('Cache-Control', 'no-store');

  // Filter obvious bots & automated checks
  const ua = String(req.headers?.['user-agent'] || '');
  if (!ua || BOT_UA_RE.test(ua)) {
    return res.status(200).json({ ok: true, skipped: 'bot' });
  }

  // Never count admin dashboard visits or logged-in trainer sessions
  const referer = String(req.headers?.referer || '');
  const reqPath = String(req.body?.path || '');
  if (referer.includes('/admin') || reqPath.includes('/admin') || getSessionFromRequest(req)) {
    return res.status(200).json({ ok: true, skipped: 'admin' });
  }

  const cookies = parseCookies(req);
  let visitorId = cookies[VISITOR_COOKIE];
  const validId = typeof visitorId === 'string' && /^[0-9a-f-]{20,64}$/i.test(visitorId);

  if (!validId) {
    visitorId = crypto.randomUUID();
    const isProd = process.env.VERCEL === '1' || process.env.NODE_ENV === 'production';
    const cookieParts = [
      `${VISITOR_COOKIE}=${encodeURIComponent(visitorId)}`,
      'Path=/',
      'HttpOnly',
      'SameSite=Lax',
      'Max-Age=31536000'
    ];
    if (isProd) cookieParts.push('Secure');
    res.setHeader('Set-Cookie', cookieParts.join('; '));
  }

  try {
    const result = await recordPageVisit({
      visitorId,
      sessionId: typeof req.body?.sessionId === 'string' && /^[0-9a-f-]{8,64}$/i.test(req.body.sessionId)
        ? req.body.sessionId
        : '',
      dateOverride: req.body?.dateOverride
    });
    return res.status(200).json({ ok: true, ...result });
  } catch (err) {
    console.error('Visitor track error:', err);
    return res.status(200).json({ ok: false, configured: false, error: 'Tracking skipped' });
  }
}
