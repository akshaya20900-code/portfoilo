import { requireAuth } from '../lib/auth.js';
import { deleteImageAsset } from '../lib/storage.js';

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }
  if (!requireAuth(req, res)) return;

  const { url } = req.body || {};
  if (!url || typeof url !== 'string') {
    return res.status(400).json({ error: 'Missing image url.' });
  }

  try {
    const result = await deleteImageAsset(url);
    return res.status(200).json({ ok: true, ...result });
  } catch (err) {
    return res.status(503).json({ error: err.message || 'Failed to delete image.' });
  }
}
