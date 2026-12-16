import fs from 'node:fs';
import path from 'node:path';
import { Redis } from '@upstash/redis';

const LOCAL_ANALYTICS_FILE = path.join(process.cwd(), '.local-data', 'analytics.json');

export function isRedisConfigured() {
  return Boolean(process.env.UPSTASH_REDIS_REST_URL && process.env.UPSTASH_REDIS_REST_TOKEN);
}

function getRedisClient() {
  if (!isRedisConfigured()) return null;
  return new Redis({
    url: process.env.UPSTASH_REDIS_REST_URL,
    token: process.env.UPSTASH_REDIS_REST_TOKEN
  });
}

function formatDate(d) {
  return d.toISOString().slice(0, 10); // YYYY-MM-DD (UTC)
}

function getDateKeyOffset(daysAgo = 0) {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() - daysAgo);
  return formatDate(d);
}

function readLocalAnalytics() {
  try {
    if (fs.existsSync(LOCAL_ANALYTICS_FILE)) {
      return JSON.parse(fs.readFileSync(LOCAL_ANALYTICS_FILE, 'utf8'));
    }
  } catch {
    // ignore
  }
  return { total: 0, daily: {} };
}

function writeLocalAnalytics(data) {
  const dir = path.dirname(LOCAL_ANALYTICS_FILE);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(LOCAL_ANALYTICS_FILE, JSON.stringify(data, null, 2), 'utf8');
}

export async function incrementDailyVisitor(dateStr) {
  const day = /^\d{4}-\d{2}-\d{2}$/.test(String(dateStr || '')) ? dateStr : getDateKeyOffset(0);
  const redis = getRedisClient();

  if (redis) {
    const pipeline = redis.pipeline();
    pipeline.incr('fks:visitors:total');
    pipeline.incr(`fks:visitors:day:${day}`);
    const results = await pipeline.exec();
    return {
      configured: true,
      mode: 'upstash',
      total: Number(results[0] || 0),
      today: Number(results[1] || 0),
      date: day
    };
  }

  if (process.env.VERCEL !== '1') {
    const data = readLocalAnalytics();
    data.total = (data.total || 0) + 1;
    data.daily[day] = (data.daily[day] || 0) + 1;
    writeLocalAnalytics(data);
    return {
      configured: false,
      mode: 'local-dev',
      total: data.total,
      today: data.daily[day],
      date: day
    };
  }

  return { configured: false, mode: 'unconfigured', total: 0, today: 0, date: day };
}

export async function getVisitorAnalytics(days = 14) {
  const safeDays = Math.min(60, Math.max(1, Number(days) || 14));
  const dateKeys = [];
  for (let i = 0; i < safeDays; i++) {
    dateKeys.push(getDateKeyOffset(i));
  }

  const redis = getRedisClient();
  if (redis) {
    const keys = ['fks:visitors:total', ...dateKeys.map(d => `fks:visitors:day:${d}`)];
    const values = await redis.mget(...keys);
    const total = Number(values[0] || 0);
    const history = dateKeys.map((d, idx) => ({
      date: d,
      visitors: Number(values[idx + 1] || 0)
    }));
    return {
      configured: true,
      mode: 'upstash',
      total,
      today: history[0]?.visitors || 0,
      yesterday: history[1]?.visitors || 0,
      history
    };
  }

  if (process.env.VERCEL !== '1') {
    const data = readLocalAnalytics();
    const history = dateKeys.map(d => ({
      date: d,
      visitors: Number(data.daily?.[d] || 0)
    }));
    return {
      configured: false,
      mode: 'local-dev',
      total: Number(data.total || 0),
      today: history[0]?.visitors || 0,
      yesterday: history[1]?.visitors || 0,
      history
    };
  }

  return {
    configured: false,
    mode: 'unconfigured',
    total: 0,
    today: 0,
    yesterday: 0,
    history: dateKeys.map(d => ({ date: d, visitors: 0 }))
  };
}
