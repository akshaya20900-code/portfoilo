import { getSessionFromRequest, isAuthConfigured } from '../../lib/auth.js';

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  const session = getSessionFromRequest(req);
  return res.status(200).json({
    authenticated: Boolean(session),
    authConfigured: isAuthConfigured()
  });
}
