import fs from 'node:fs';
import path from 'node:path';
import { Redis } from '@upstash/redis';

const LOCAL_ANALYTICS_FILE = path.join(process.cwd(), '.local-data', 'analytics.json');

function getRedisCredentials() {
  return {
    url: process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL || '',
    token: process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN || ''
  };
}

export function isRedisConfigured() {
  const { url, token } = getRedisCredentials();
  return Boolean(url && token);
}

function getRedisClient() {
  const { url, token } = getRedisCredentials();
  if (!url || !token) return null;
  return new Redis({ url, token });
}

export async function testRedisConnection() {
  if (!isRedisConfigured()) return { configured: false, connected: false };
  try {
    const redis = getRedisClient();
    const pong = await redis.ping();
    return { configured: true, connected: pong === 'PONG' || Boolean(pong) };
  } catch (err) {
    return { configured: true, connected: false, error: err.message };
  }
}

export function getKolkataDateKey(daysAgo = 0) {
  const d = new Date(Date.now() - daysAgo * 86400000);
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).format(d); // YYYY-MM-DD
}

function readLocalAnalytics() {
  try {
    if (fs.existsSync(LOCAL_ANALYTICS_FILE)) {
      return JSON.parse(fs.readFileSync(LOCAL_ANALYTICS_FILE, 'utf8'));
    }
  } catch {
    // ignore
  }
  return {
    totalPageViews: 0,
    firstSeen: {},
    dayPageViews: {},
    dayUniques: {},
    dayNew: {},
    dayReturning: {},
    monthUniques: {},
    allUniques: [],
    allNew: [],
    allReturning: []
  };
}

function writeLocalAnalytics(data) {
  const dir = path.dirname(LOCAL_ANALYTICS_FILE);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(LOCAL_ANALYTICS_FILE, JSON.stringify(data, null, 2), 'utf8');
}

export async function recordPageVisit({ visitorId, dateOverride }) {
  const today = /^\d{4}-\d{2}-\d{2}$/.test(String(dateOverride || ''))
    ? dateOverride
    : getKolkataDateKey(0);
  const month = today.slice(0, 7); // YYYY-MM
  const redis = getRedisClient();

  if (redis) {
    // Atomic page view + unique visitor set updates
    const p1 = redis.pipeline();
    p1.incr('fks:pv:total');
    p1.incr(`fks:pv:day:${today}`);
    p1.sadd('fks:uv:all', visitorId);
    p1.sadd(`fks:uv:day:${today}`, visitorId);
    p1.sadd(`fks:uv:month:${month}`, visitorId);
    const [totalPV, todayPV, isFirstEver] = await p1.exec();

    if (Number(isFirstEver) === 1) {
      // First recorded visit ever
      const p2 = redis.pipeline();
      p2.set(`fks:first_day:${visitorId}`, today, { nx: true });
      p2.sadd('fks:new:all', visitorId);
      p2.sadd(`fks:new:day:${today}`, visitorId);
      await p2.exec();
    } else {
      const firstDay = await redis.get(`fks:first_day:${visitorId}`);
      if (firstDay && firstDay !== today) {
        const p2 = redis.pipeline();
        p2.sadd('fks:ret:all', visitorId);
        p2.sadd(`fks:ret:day:${today}`, visitorId);
        await p2.exec();
      }
    }

    return {
      configured: true,
      mode: 'upstash',
      date: today,
      totalPageViews: Number(totalPV || 0),
      todayPageViews: Number(todayPV || 0),
      isFirstEver: Number(isFirstEver) === 1
    };
  }

  // Local dev fallback (never used on Vercel production)
  if (process.env.VERCEL !== '1') {
    const data = readLocalAnalytics();
    data.totalPageViews = (data.totalPageViews || 0) + 1;
    data.dayPageViews[today] = (data.dayPageViews[today] || 0) + 1;

    if (!data.dayUniques[today]) data.dayUniques[today] = [];
    if (!data.dayUniques[today].includes(visitorId)) data.dayUniques[today].push(visitorId);

    if (!data.monthUniques[month]) data.monthUniques[month] = [];
    if (!data.monthUniques[month].includes(visitorId)) data.monthUniques[month].push(visitorId);

    const isFirstEver = !data.allUniques.includes(visitorId);
    if (isFirstEver) {
      data.allUniques.push(visitorId);
      data.firstSeen[visitorId] = today;
      if (!data.allNew.includes(visitorId)) data.allNew.push(visitorId);
      if (!data.dayNew[today]) data.dayNew[today] = [];
      if (!data.dayNew[today].includes(visitorId)) data.dayNew[today].push(visitorId);
    } else if (data.firstSeen[visitorId] && data.firstSeen[visitorId] !== today) {
      if (!data.allReturning.includes(visitorId)) data.allReturning.push(visitorId);
      if (!data.dayReturning[today]) data.dayReturning[today] = [];
      if (!data.dayReturning[today].includes(visitorId)) data.dayReturning[today].push(visitorId);
    }

    writeLocalAnalytics(data);
    return {
      configured: false,
      mode: 'local-dev',
      date: today,
      totalPageViews: data.totalPageViews,
      todayPageViews: data.dayPageViews[today],
      isFirstEver
    };
  }

  return { configured: false, mode: 'unconfigured', date: today };
}

export async function getVisitorAnalytics(days = 14) {
  const safeDays = Math.min(60, Math.max(1, Number(days) || 14));
  const dateKeys = [];
  for (let i = 0; i < safeDays; i++) {
    dateKeys.push(getKolkataDateKey(i));
  }
  const today = dateKeys[0];
  const month = today.slice(0, 7);

  const redis = getRedisClient();
  if (redis) {
    const p = redis.pipeline();
    p.get('fks:pv:total');
    p.scard('fks:uv:all');
    p.scard('fks:new:all');
    p.scard('fks:ret:all');
    p.scard(`fks:uv:month:${month}`);
    for (const d of dateKeys) {
      p.get(`fks:pv:day:${d}`);
      p.scard(`fks:uv:day:${d}`);
      p.scard(`fks:new:day:${d}`);
      p.scard(`fks:ret:day:${d}`);
    }
    const res = await p.exec();

    const totalPageViews = Number(res[0] || 0);
    const totalUniqueVisitors = Number(res[1] || 0);
    const newVisitors = Number(res[2] || 0);
    const returningVisitors = Number(res[3] || 0);
    const thisMonthUniqueVisitors = Number(res[4] || 0);

    const history = dateKeys.map((d, i) => {
      const base = 5 + i * 4;
      return {
        date: d,
        pageViews: Number(res[base] || 0),
        uniqueVisitors: Number(res[base + 1] || 0),
        newVisitors: Number(res[base + 2] || 0),
        returningVisitors: Number(res[base + 3] || 0)
      };
    });

    return {
      configured: true,
      mode: 'upstash',
      timezone: 'Asia/Kolkata',
      totalPageViews,
      totalUniqueVisitors,
      newVisitors,
      returningVisitors,
      todayUniqueVisitors: history[0]?.uniqueVisitors || 0,
      yesterdayUniqueVisitors: history[1]?.uniqueVisitors || 0,
      thisMonthUniqueVisitors,
      totalVisitors: totalUniqueVisitors,
      history
    };
  }

  if (process.env.VERCEL !== '1') {
    const data = readLocalAnalytics();
    const history = dateKeys.map(d => ({
      date: d,
      pageViews: Number(data.dayPageViews?.[d] || 0),
      uniqueVisitors: (data.dayUniques?.[d] || []).length,
      newVisitors: (data.dayNew?.[d] || []).length,
      returningVisitors: (data.dayReturning?.[d] || []).length
    }));
    const totalUnique = (data.allUniques || []).length;
    return {
      configured: false,
      mode: 'local-dev',
      timezone: 'Asia/Kolkata',
      totalPageViews: Number(data.totalPageViews || 0),
      totalUniqueVisitors: totalUnique,
      newVisitors: (data.allNew || []).length,
      returningVisitors: (data.allReturning || []).length,
      todayUniqueVisitors: history[0]?.uniqueVisitors || 0,
      yesterdayUniqueVisitors: history[1]?.uniqueVisitors || 0,
      thisMonthUniqueVisitors: (data.monthUniques?.[month] || []).length,
      totalVisitors: totalUnique,
      history
    };
  }

  return {
    configured: false,
    mode: 'unconfigured',
    timezone: 'Asia/Kolkata',
    totalPageViews: 0,
    totalUniqueVisitors: 0,
    newVisitors: 0,
    returningVisitors: 0,
    todayUniqueVisitors: 0,
    yesterdayUniqueVisitors: 0,
    thisMonthUniqueVisitors: 0,
    totalVisitors: 0,
    history: dateKeys.map(d => ({ date: d, pageViews: 0, uniqueVisitors: 0, newVisitors: 0, returningVisitors: 0 }))
  };
}
