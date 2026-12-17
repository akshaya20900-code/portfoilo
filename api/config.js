import { requireAuth } from '../lib/auth.js';
import { loadSiteConfig, saveSiteConfig, patchSiteConfig } from '../lib/storage.js';

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');

  if (req.method === 'GET') {
    const { config, source } = await loadSiteConfig();
    return res.status(200).json({ ok: true, source, config });
  }

  if (req.method === 'PUT' || req.method === 'PATCH') {
    if (!requireAuth(req, res)) return;

    const incoming = req.body?.config || req.body;
    if (!incoming || typeof incoming !== 'object' || Array.isArray(incoming)) {
      return res.status(400).json({ error: 'Invalid configuration payload.' });
    }

    try {
      const saved = req.method === 'PATCH'
        ? await patchSiteConfig(incoming)
        : await saveSiteConfig(incoming);
      return res.status(200).json({ ok: true, source: saved.source, config: saved.config });
    } catch (err) {
      return res.status(503).json({ error: err.message || 'Failed to save configuration.' });
    }
  }

  return res.status(405).json({ error: 'Method not allowed' });
}
