import { requireAuth } from '../lib/auth.js';
import { uploadImageAsset } from '../lib/storage.js';

const ALLOWED_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const MAX_BYTES = 4 * 1024 * 1024; // 4 MB safe ceiling under Vercel's 4.5 MB limit

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }
  if (!requireAuth(req, res)) return;

  const { dataUrl, filename, folder } = req.body || {};
  if (!dataUrl || typeof dataUrl !== 'string') {
    return res.status(400).json({ error: 'Missing image dataUrl.' });
  }

  const match = dataUrl.match(/^data:(image\/[a-zA-Z0-9+.-]+);base64,([A-Za-z0-9+/=]+)$/);
  if (!match) {
    return res.status(400).json({ error: 'Invalid base64 image format.' });
  }

  const contentType = match[1].toLowerCase();
  if (!ALLOWED_TYPES.has(contentType)) {
    return res.status(400).json({ error: 'Only JPEG, PNG, and WebP images are supported.' });
  }

  const buffer = Buffer.from(match[2], 'base64');
  if (!buffer.length || buffer.length > MAX_BYTES) {
    return res.status(413).json({ error: 'Image must be smaller than 4 MB after compression.' });
  }

  try {
    const uploaded = await uploadImageAsset({ buffer, contentType, filename, folder });
    return res.status(200).json({ ok: true, ...uploaded });
  } catch (err) {
    return res.status(503).json({ error: err.message || 'Image upload failed.' });
  }
}
