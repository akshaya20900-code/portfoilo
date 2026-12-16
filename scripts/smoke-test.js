import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

// Ephemeral in-memory env vars for local smoke testing ONLY (never persisted)
process.env.ADMIN_PHONE = '6303361596';
process.env.ADMIN_PASSWORD = 'test-only-password';
process.env.AUTH_SECRET = crypto.randomBytes(32).toString('hex');

const { default: health } = await import('../api/health.js');
const { default: login } = await import('../api/auth/login.js');
const { default: me } = await import('../api/auth/me.js');
const { default: logout } = await import('../api/auth/logout.js');
const { default: configApi } = await import('../api/config.js');
const { default: uploadApi } = await import('../api/upload.js');
const { default: deleteApi } = await import('../api/delete-image.js');
const { default: trackApi } = await import('../api/track.js');
const { default: analyticsApi } = await import('../api/analytics.js');
const { default: contactApi } = await import('../api/contact.js');

function mockRes() {
  const headers = {};
  const out = {
    statusCode: 200,
    headers,
    body: null,
    setHeader(k, v) { headers[k.toLowerCase()] = v; },
    status(c) { this.statusCode = c; return this; },
    json(obj) { this.body = obj; return this; }
  };
  return out;
}

async function run() {
  // 1. Health
  const hRes = mockRes();
  await health({ method: 'GET', headers: {} }, hRes);
  assert.equal(hRes.statusCode, 200);
  assert.equal(hRes.body.ok, true);
  assert.equal(hRes.body.integrations.auth, true);

  // 2. Unauthenticated write blocked (401)
  const unauthCfg = mockRes();
  await configApi({ method: 'PUT', headers: {}, body: { brand: 'X' } }, unauthCfg);
  assert.equal(unauthCfg.statusCode, 401);

  const unauthAnalytics = mockRes();
  await analyticsApi({ method: 'GET', headers: {}, query: {} }, unauthAnalytics);
  assert.equal(unauthAnalytics.statusCode, 401);

  // 3. Invalid login rejected (401)
  const badLogin = mockRes();
  await login({ method: 'POST', headers: {}, body: { phone: '6303361596', password: 'wrong' } }, badLogin);
  assert.equal(badLogin.statusCode, 401);

  // 4. Valid login sets HttpOnly cookie
  const okLogin = mockRes();
  await login({ method: 'POST', headers: {}, body: { phone: '6303361596', password: 'test-only-password' } }, okLogin);
  assert.equal(okLogin.statusCode, 200);
  const setCookie = okLogin.headers['set-cookie'];
  assert.ok(setCookie && setCookie.includes('HttpOnly'));
  const cookieHeader = setCookie.split(';')[0];

  // 5. /api/auth/me recognizes session
  const meRes = mockRes();
  await me({ method: 'GET', headers: { cookie: cookieHeader } }, meRes);
  assert.equal(meRes.body.authenticated, true);

  // 6. Config GET & PUT round-trip (local fallback)
  const getCfg1 = mockRes();
  await configApi({ method: 'GET', headers: {} }, getCfg1);
  assert.equal(getCfg1.statusCode, 200);
  assert.equal(getCfg1.body.config.brand, 'FITKAMALSEN');

  const updated = { ...getCfg1.body.config, phoneDisplay: '6303361596' };
  const putCfg = mockRes();
  await configApi({ method: 'PUT', headers: { cookie: cookieHeader }, body: { config: updated } }, putCfg);
  assert.equal(putCfg.statusCode, 200);
  assert.equal(putCfg.body.ok, true);

  // 7. Image upload & delete (1x1 transparent PNG)
  const tinyPng = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
  const upRes = mockRes();
  await uploadApi({ method: 'POST', headers: { cookie: cookieHeader }, body: { dataUrl: tinyPng, filename: 'test.png', folder: 'hero' } }, upRes);
  assert.equal(upRes.statusCode, 200);
  assert.ok(upRes.body.url);

  const delRes = mockRes();
  await deleteApi({ method: 'POST', headers: { cookie: cookieHeader }, body: { url: upRes.body.url } }, delRes);
  assert.equal(delRes.statusCode, 200);
  assert.equal(delRes.body.deleted, true);

  // 8. Visitor track & analytics
  const trRes = mockRes();
  await trackApi({ method: 'POST', headers: {}, body: { date: '2026-12-16' } }, trRes);
  assert.equal(trRes.statusCode, 200);
  assert.ok(trRes.body.total >= 1);

  const anRes = mockRes();
  await analyticsApi({ method: 'GET', headers: { cookie: cookieHeader }, query: { days: '7' } }, anRes);
  assert.equal(anRes.statusCode, 200);
  assert.ok(anRes.body.total >= 1);
  assert.equal(anRes.body.history.length, 7);

  // 9. Contact validation & graceful unconfigured Resend
  const badContact = mockRes();
  await contactApi({ method: 'POST', headers: {}, body: { name: '', phone: '123' } }, badContact);
  assert.equal(badContact.statusCode, 400);

  const okContact = mockRes();
  await contactApi({
    method: 'POST',
    headers: {},
    body: { name: 'Aarav', phone: '+91 98765 43210', email: 'aarav@example.com', goal: 'Fat Loss', message: 'Hello' }
  }, okContact);
  assert.equal(okContact.statusCode, 200);
  assert.equal(okContact.body.ok, true);
  assert.ok(okContact.body.whatsappUrl.includes('916303361596'));

  // 10. Logout
  const outRes = mockRes();
  await logout({ method: 'POST', headers: {} }, outRes);
  assert.equal(outRes.statusCode, 200);

  // Clean up .local-data created during smoke test
  const localDir = path.join(process.cwd(), '.local-data');
  if (fs.existsSync(localDir)) fs.rmSync(localDir, { recursive: true, force: true });

  console.log('ALL 10 SMOKE TESTS PASSED!');
}

run().catch(err => { console.error(err); process.exit(1); });
