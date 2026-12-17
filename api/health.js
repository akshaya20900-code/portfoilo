import { isAuthConfigured } from '../lib/auth.js';
import { testBlobConnection } from '../lib/storage.js';
import { testRedisConnection } from '../lib/redis.js';

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  const [blob, redis] = await Promise.all([
    testBlobConnection(),
    testRedisConnection()
  ]);

  res.status(200).json({
    ok: true,
    integrations: {
      auth: { configured: isAuthConfigured(), connected: isAuthConfigured() },
      blob,
      redis,
      resend: { required: false, status: 'not_required' }
    }
  });
}
