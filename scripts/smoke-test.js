import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

// Ephemeral in-memory env vars for local smoke testing ONLY (never persisted)
process.env.ADMIN_PHONE = '6303361596';
process.env.ADMIN_PASSWORD = 'test-only-password';
process.env.AUTH_SECRET = crypto.randomBytes(32).toString('hex');

const localDir = path.join(process.cwd(), '.local-data');
if (fs.existsSync(localDir)) fs.rmSync(localDir, { recursive: true, force: true });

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
const { getKolkataDateKey } = await import('../lib/redis.js');

function mockRes() {
  const headers = {};
  return {
    statusCode: 200,
    headers,
    body: null,
    setHeader(k, v) { headers[k.toLowerCase()] = v; },
    status(c) { this.statusCode = c; return this; },
    json(obj) { this.body = obj; return this; }
  };
}

async function run() {
  // 1. Health
  const hRes = mockRes();
  await health({ method: 'GET', headers: {} }, hRes);
  assert.equal(hRes.statusCode, 200);
  assert.equal(hRes.body.integrations.auth.connected, true);
  assert.equal(hRes.body.integrations.resend.status, 'not_required');

  // 2. Unauthenticated write blocked (401)
  const unauthPatch = mockRes();
  await configApi({ method: 'PATCH', headers: {}, body: { brand: 'X' } }, unauthPatch);
  assert.equal(unauthPatch.statusCode, 401);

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
  const adminCookie = setCookie.split(';')[0];

  // 5. /api/auth/me recognizes session
  const meRes = mockRes();
  await me({ method: 'GET', headers: { cookie: adminCookie } }, meRes);
  assert.equal(meRes.body.authenticated, true);

  // 6. Partial PATCH preserves unrelated sections
  const putCfg = mockRes();
  await configApi({ method: 'PATCH', headers: { cookie: adminCookie }, body: { config: { phoneDisplay: '6303361596' } } }, putCfg);
  assert.equal(putCfg.statusCode, 200);
  assert.equal(putCfg.body.config.brand, 'FITKAMALSEN');
  assert.equal(putCfg.body.config.phoneDisplay, '6303361596');

  // 7. Image upload & delete
  const tinyPng = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
  const upRes = mockRes();
  await uploadApi({ method: 'POST', headers: { cookie: adminCookie }, body: { dataUrl: tinyPng, filename: 'test.png', folder: 'hero' } }, upRes);
  assert.equal(upRes.statusCode, 200);
  assert.ok(upRes.body.url);

  const delRes = mockRes();
  await deleteApi({ method: 'POST', headers: { cookie: adminCookie }, body: { url: upRes.body.url } }, delRes);
  assert.equal(delRes.statusCode, 200);
  assert.equal(delRes.body.deleted, true);

  // 8. Bot & Admin exclusion in /api/track
  const botRes = mockRes();
  await trackApi({ method: 'POST', headers: { 'user-agent': 'Googlebot/2.1' }, body: { path: '/' } }, botRes);
  assert.equal(botRes.body.skipped, 'bot');

  const admTrackRes = mockRes();
  await trackApi({ method: 'POST', headers: { 'user-agent': 'Mozilla/5.0', cookie: adminCookie }, body: { path: '/' } }, admTrackRes);
  assert.equal(admTrackRes.body.skipped, 'admin');

  // 9. Exact Day 1 (5 visits) + Day 2 (returning visit) 8-KPI accuracy
  const yesterday = getKolkataDateKey(1);
  const today = getKolkataDateKey(0);
  const browserUA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)';

  // First visit on yesterday -> captures fks_vid cookie
  const v1 = mockRes();
  await trackApi({ method: 'POST', headers: { 'user-agent': browserUA }, body: { path: '/', dateOverride: yesterday } }, v1);
  const vidCookie = v1.headers['set-cookie'].split(';')[0];
  assert.ok(vidCookie.startsWith('fks_vid='));

  // 4 more visits on yesterday with same fks_vid cookie
  for (let i = 0; i < 4; i++) {
    const vi = mockRes();
    await trackApi({ method: 'POST', headers: { 'user-agent': browserUA, cookie: vidCookie }, body: { path: '/', dateOverride: yesterday } }, vi);
  }

  let an1 = mockRes();
  await analyticsApi({ method: 'GET', headers: { cookie: adminCookie }, query: { days: '7' } }, an1);
  assert.equal(an1.body.totalPageViews, 5);
  assert.equal(an1.body.totalUniqueVisitors, 1);
  assert.equal(an1.body.newVisitors, 1);
  assert.equal(an1.body.returningVisitors, 0);
  assert.equal(an1.body.yesterdayUniqueVisitors, 1);

  // Returning visit today with same fks_vid cookie
  const vToday = mockRes();
  await trackApi({ method: 'POST', headers: { 'user-agent': browserUA, cookie: vidCookie }, body: { path: '/', dateOverride: today } }, vToday);

  let an2 = mockRes();
  await analyticsApi({ method: 'GET', headers: { cookie: adminCookie }, query: { days: '7' } }, an2);
  assert.equal(an2.body.totalPageViews, 6);
  assert.equal(an2.body.totalUniqueVisitors, 1);
  assert.equal(an2.body.newVisitors, 1);
  assert.equal(an2.body.returningVisitors, 1);
  assert.equal(an2.body.todayUniqueVisitors, 1);
  assert.equal(an2.body.yesterdayUniqueVisitors, 1);
  assert.equal(an2.body.thisMonthUniqueVisitors, 1);
  assert.equal(an2.body.totalVisitors, 1);

  // 10. Contact validation & Logout
  const badContact = mockRes();
  await contactApi({ method: 'POST', headers: {}, body: { name: '', phone: '123' } }, badContact);
  assert.equal(badContact.statusCode, 400);

  const outRes = mockRes();
  await logout({ method: 'POST', headers: {} }, outRes);
  assert.equal(outRes.statusCode, 200);

  if (fs.existsSync(localDir)) fs.rmSync(localDir, { recursive: true, force: true });
  console.log('ALL 10 PRODUCTION SMOKE TESTS PASSED!');
}

run().catch(err => { console.error(err); process.exit(1); });
