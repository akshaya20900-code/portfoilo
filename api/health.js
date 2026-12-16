import { isAuthConfigured } from '../lib/auth.js';
import { isBlobConfigured } from '../lib/storage.js';
import { isRedisConfigured } from '../lib/redis.js';

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  res.status(200).json({
    ok: true,
    integrations: {
      auth: isAuthConfigured(),
      blob: isBlobConfigured(),
      redis: isRedisConfigured(),
      resend: Boolean(process.env.RESEND_API_KEY)
    }
  });
}
