import { incrementDailyVisitor } from '../lib/redis.js';

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }
  res.setHeader('Cache-Control', 'no-store');

  try {
    const { date } = req.body || {};
    const result = await incrementDailyVisitor(date);
    return res.status(200).json({ ok: true, ...result });
  } catch (err) {
    console.error('Visitor track error:', err);
    return res.status(200).json({ ok: false, configured: false, error: 'Tracking skipped' });
  }
}
