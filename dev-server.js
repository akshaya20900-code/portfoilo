import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

// Load .env if present (without external dotenv dependency)
const envPath = path.join(process.cwd(), '.env');
if (fs.existsSync(envPath)) {
  for (const line of fs.readFileSync(envPath, 'utf8').split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq === -1) continue;
    const k = trimmed.slice(0, eq).trim();
    const v = trimmed.slice(eq + 1).trim();
    if (k && !(k in process.env)) process.env[k] = v;
  }
}

const PORT = Number(process.env.PORT || 3000);
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml'
};

function enhanceRes(res) {
  res.status = code => { res.statusCode = code; return res; };
  res.json = obj => {
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.end(JSON.stringify(obj));
    return res;
  };
  return res;
}

async function readJsonBody(req) {
  const chunks = [];
  for await (const ch of req) chunks.push(ch);
  const raw = Buffer.concat(chunks).toString('utf8');
  if (!raw) return {};
  try { return JSON.parse(raw); } catch { return {}; }
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://localhost:${PORT}`);
  const pathname = url.pathname;

  // API routes -> /api/*.js
  if (pathname.startsWith('/api/')) {
    const rel = pathname.slice(1) + '.js';
    const file = path.join(process.cwd(), rel);
    if (!fs.existsSync(file)) {
      return enhanceRes(res).status(404).json({ error: 'API route not found' });
    }
    try {
      req.query = Object.fromEntries(url.searchParams.entries());
      req.body = ['POST', 'PUT', 'PATCH'].includes(req.method) ? await readJsonBody(req) : {};
      const mod = await import(pathToFileURL(file).href + `?t=${Date.now()}`);
      return await mod.default(req, enhanceRes(res));
    } catch (err) {
      console.error('API Error:', err);
      return enhanceRes(res).status(500).json({ error: err.message || 'Internal server error' });
    }
  }

  // Local uploaded images in dev
  if (pathname.startsWith('/local-uploads/')) {
    const safeName = path.basename(pathname);
    const full = path.join(process.cwd(), '.local-data', 'uploads', safeName);
    if (fs.existsSync(full)) {
      const ext = path.extname(full).toLowerCase();
      res.setHeader('Content-Type', MIME[ext] || 'application/octet-stream');
      return fs.createReadStream(full).pipe(res);
    }
  }

  // Static files
  let target = pathname === '/' ? '/index.html' : pathname === '/admin' ? '/admin.html' : pathname;
  const full = path.join(process.cwd(), decodeURIComponent(target));
  if (fs.existsSync(full) && fs.statSync(full).isFile()) {
    const ext = path.extname(full).toLowerCase();
    res.setHeader('Content-Type', MIME[ext] || 'application/octet-stream');
    return fs.createReadStream(full).pipe(res);
  }

  res.statusCode = 404;
  res.end('Not Found');
});

server.listen(PORT, () => {
  console.log(`FITKAMALSEN local server running at http://localhost:${PORT}`);
});
