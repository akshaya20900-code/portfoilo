import { requireAuth } from '../lib/auth.js';
import { getVisitorAnalytics } from '../lib/redis.js';

export default async function handler(req, res) {
  if (req.method !== 'GET') {
    return res.status(405).json({ error: 'Method not allowed' });
  }
  if (!requireAuth(req, res)) return;

  res.setHeader('Cache-Control', 'no-store');
  try {
    const days = Number(req.query?.days || 14);
    const stats = await getVisitorAnalytics(days);
    return res.status(200).json({ ok: true, ...stats });
  } catch (err) {
    return res.status(503).json({ error: err.message || 'Failed to read visitor analytics.' });
  }
}
