import fs from 'node:fs';
import path from 'node:path';
import { put, list, del } from '@vercel/blob';
import { DEFAULT_CONFIG } from './defaults.js';

const CONFIG_PATHNAME = 'fitkamalsen/site-config.json';
const LOCAL_DIR = path.join(process.cwd(), '.local-data');
const LOCAL_CONFIG_FILE = path.join(LOCAL_DIR, 'site-config.json');
const LOCAL_UPLOADS_DIR = path.join(LOCAL_DIR, 'uploads');

export function isBlobConfigured() {
  return Boolean(process.env.BLOB_READ_WRITE_TOKEN);
}

export async function testBlobConnection() {
  if (!isBlobConfigured()) return { configured: false, connected: false };
  try {
    await list({ prefix: 'fitkamalsen/', limit: 1 });
    return { configured: true, connected: true };
  } catch (err) {
    return { configured: true, connected: false, error: err.message };
  }
}

function ensureLocalDirs() {
  if (!fs.existsSync(LOCAL_UPLOADS_DIR)) {
    fs.mkdirSync(LOCAL_UPLOADS_DIR, { recursive: true });
  }
}

export async function loadSiteConfig() {
  if (isBlobConfigured()) {
    try {
      const { blobs } = await list({ prefix: CONFIG_PATHNAME, limit: 1 });
      const match = blobs.find(b => b.pathname === CONFIG_PATHNAME) || blobs[0];
      if (match && match.url) {
        const res = await fetch(`${match.url}?t=${Date.now()}`, { cache: 'no-store' });
        if (res.ok) {
          const data = await res.json();
          return { config: { ...DEFAULT_CONFIG, ...data }, source: 'blob' };
        }
      }
    } catch (err) {
      console.error('Blob loadSiteConfig error:', err);
    }
    return { config: structuredClone(DEFAULT_CONFIG), source: 'default' };
  }

  // Local dev fallback (when running locally without BLOB_READ_WRITE_TOKEN)
  if (process.env.VERCEL !== '1' && fs.existsSync(LOCAL_CONFIG_FILE)) {
    try {
      const data = JSON.parse(fs.readFileSync(LOCAL_CONFIG_FILE, 'utf8'));
      return { config: { ...DEFAULT_CONFIG, ...data }, source: 'local' };
    } catch {
      // ignore corrupted local file
    }
  }

  return { config: structuredClone(DEFAULT_CONFIG), source: 'default' };
}

export async function saveSiteConfig(nextConfig) {
  const merged = {
    ...DEFAULT_CONFIG,
    ...nextConfig,
    updatedAt: new Date().toISOString()
  };
  const body = JSON.stringify(merged, null, 2);

  if (isBlobConfigured()) {
    const blob = await put(CONFIG_PATHNAME, body, {
      access: 'public',
      addRandomSuffix: false,
      allowOverwrite: true,
      contentType: 'application/json; charset=utf-8'
    });
    return { config: merged, url: blob.url, source: 'blob' };
  }

  if (process.env.VERCEL !== '1') {
    ensureLocalDirs();
    fs.writeFileSync(LOCAL_CONFIG_FILE, body, 'utf8');
    return { config: merged, url: null, source: 'local' };
  }

  throw new Error('Vercel Blob is not configured. Add BLOB_READ_WRITE_TOKEN in Vercel Project Settings.');
}

export async function patchSiteConfig(partial) {
  const { config: current } = await loadSiteConfig();
  const merged = {
    ...current,
    ...partial,
    about: partial.about ? { ...current.about, ...partial.about } : current.about,
    availability: partial.availability ? { ...current.availability, ...partial.availability } : current.availability
  };
  return saveSiteConfig(merged);
}

export async function uploadImageAsset({ buffer, contentType, filename, folder = 'general' }) {
  const safeFolder = String(folder || 'general').replace(/[^a-z0-9_-]/gi, '');
  const ext = contentType === 'image/png' ? 'png' : contentType === 'image/webp' ? 'webp' : 'jpg';
  const base = path.basename(String(filename || 'photo'), path.extname(String(filename || 'photo')))
    .replace(/[^a-z0-9_-]/gi, '-')
    .slice(0, 40) || 'photo';
  const pathname = `fitkamalsen/${safeFolder}/${Date.now()}-${base}.${ext}`;

  if (isBlobConfigured()) {
    const blob = await put(pathname, buffer, {
      access: 'public',
      contentType: contentType || 'image/jpeg'
    });
    return { url: blob.url, pathname: blob.pathname, source: 'blob' };
  }

  if (process.env.VERCEL !== '1') {
    ensureLocalDirs();
    const localName = `${safeFolder}-${Date.now()}-${base}.${ext}`;
    fs.writeFileSync(path.join(LOCAL_UPLOADS_DIR, localName), buffer);
    return { url: `/local-uploads/${localName}`, pathname: localName, source: 'local' };
  }

  throw new Error('Vercel Blob is not configured. Add BLOB_READ_WRITE_TOKEN in Vercel Project Settings.');
}

export async function deleteImageAsset(url) {
  if (!url || typeof url !== 'string') return { deleted: false };

  if (isBlobConfigured() && url.startsWith('http')) {
    await del(url);
    return { deleted: true, source: 'blob' };
  }

  if (process.env.VERCEL !== '1' && url.startsWith('/local-uploads/')) {
    const file = path.basename(url);
    const full = path.join(LOCAL_UPLOADS_DIR, file);
    if (fs.existsSync(full)) fs.unlinkSync(full);
    return { deleted: true, source: 'local' };
  }

  return { deleted: false };
}
