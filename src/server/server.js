import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { StadiumDatabase } from './db.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(__dirname, '../..');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.glb': 'model/gltf-binary',
  '.gltf': 'model/gltf+json',
  '.webp': 'image/webp',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.hdr': 'application/octet-stream',
  '.woff2': 'font/woff2',
};

function sendJson(res, statusCode, data) {
  const body = JSON.stringify(data);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

async function readJsonBody(req) {
  const chunks = [];
  let totalBytes = 0;
  for await (const chunk of req) {
    totalBytes += chunk.length;
    if (totalBytes > 64 * 1024) {
      const err = new Error('Request payload too large');
      err.statusCode = 413;
      throw err;
    }
    chunks.push(chunk);
  }
  if (chunks.length === 0) return {};
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf-8'));
  } catch {
    const err = new Error('Invalid JSON body');
    err.statusCode = 400;
    throw err;
  }
}

function serveStaticFile(req, res, filePath) {
  if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
    return false;
  }
  const ext = path.extname(filePath).toLowerCase();
  const mime = MIME_TYPES[ext] || 'application/octet-stream';
  const stat = fs.statSync(filePath);
  const isHeavyAsset = ext === '.glb' || ext === '.webp' || ext === '.hdr' || ext === '.woff2';

  res.writeHead(200, {
    'Content-Type': mime,
    'Content-Length': stat.size,
    'Cache-Control': isHeavyAsset ? 'public, max-age=31536000, immutable' : 'no-cache',
  });

  if (req.method === 'HEAD') {
    res.end();
  } else {
    fs.createReadStream(filePath).pipe(res);
  }
  return true;
}

function resolveSafePath(baseDir, urlPath) {
  const normalized = path.posix.normalize(urlPath).replace(/^(\.\.(\/|\\|$))+/, '');
  const resolved = path.resolve(baseDir, normalized.replace(/^\/+/, ''));
  if (!resolved.startsWith(baseDir)) return null;
  return resolved;
}

export function createApp({
  dbPath = path.join(PROJECT_ROOT, 'data/stadium.sqlite'),
  rootDir = PROJECT_ROOT,
} = {}) {
  const db = new StadiumDatabase(dbPath);
  const publicDir = path.join(rootDir, 'public');
  const sharedDir = path.join(rootDir, 'src/shared');
  const threeDir = path.join(rootDir, 'node_modules/three');

  const server = http.createServer(async (req, res) => {
    try {
      const reqUrl = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
      const pathname = decodeURIComponent(reqUrl.pathname);

      // API Routes
      if (pathname.startsWith('/api/')) {
        if (req.method === 'GET' && pathname === '/api/health') {
          return sendJson(res, 200, { ok: true, service: 'narendra-modi-stadium-booking' });
        }

        if (req.method === 'GET' && pathname === '/api/matches') {
          return sendJson(res, 200, { matches: db.listMatches() });
        }

        const summaryMatch = pathname.match(/^\/api\/matches\/([^/]+)\/summary$/);
        if (req.method === 'GET' && summaryMatch) {
          return sendJson(res, 200, db.getMatchSummary(summaryMatch[1]));
        }

        const takenMatch = pathname.match(/^\/api\/matches\/([^/]+)\/seats-taken$/);
        if (req.method === 'GET' && takenMatch) {
          return sendJson(res, 200, db.getTakenSeatIndices(takenMatch[1]));
        }

        const blockSeatsMatch = pathname.match(/^\/api\/matches\/([^/]+)\/blocks\/([^/]+)\/seats$/);
        if (req.method === 'GET' && blockSeatsMatch) {
          return sendJson(res, 200, db.getBlockSeats(blockSeatsMatch[1], blockSeatsMatch[2]));
        }

        const holdMatch = pathname.match(/^\/api\/matches\/([^/]+)\/holds$/);
        if (req.method === 'POST' && holdMatch) {
          const body = await readJsonBody(req);
          const seatIndex = Number(body.seatIndex);
          return sendJson(res, 201, db.holdSeat(holdMatch[1], seatIndex, body.holdToken));
        }

        const releaseHoldMatch = pathname.match(/^\/api\/matches\/([^/]+)\/holds\/(\d+)$/);
        if (req.method === 'DELETE' && releaseHoldMatch) {
          const holdToken = reqUrl.searchParams.get('holdToken') || undefined;
          return sendJson(
            res,
            200,
            db.releaseHold(releaseHoldMatch[1], Number(releaseHoldMatch[2]), holdToken)
          );
        }

        const bookingCreateMatch = pathname.match(/^\/api\/matches\/([^/]+)\/bookings$/);
        if (req.method === 'POST' && bookingCreateMatch) {
          const body = await readJsonBody(req);
          return sendJson(res, 201, db.confirmBooking(bookingCreateMatch[1], body));
        }

        const bookingGetMatch = pathname.match(/^\/api\/bookings\/([^/]+)$/);
        if (req.method === 'GET' && bookingGetMatch) {
          return sendJson(res, 200, db.getBooking(bookingGetMatch[1]));
        }

        return sendJson(res, 404, { error: 'API endpoint not found' });
      }

      // Static routes (GET / HEAD)
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        res.writeHead(405);
        return res.end('Method Not Allowed');
      }

      if (pathname.startsWith('/shared/')) {
        const filePath = resolveSafePath(sharedDir, pathname.slice('/shared/'.length));
        if (filePath && serveStaticFile(req, res, filePath)) return;
      }

      if (pathname.startsWith('/vendor/three/')) {
        const filePath = resolveSafePath(threeDir, pathname.slice('/vendor/three/'.length));
        if (filePath && serveStaticFile(req, res, filePath)) return;
      }

      const relPath = pathname === '/' ? 'index.html' : pathname.slice(1);
      const publicPath = resolveSafePath(publicDir, relPath);
      if (publicPath && serveStaticFile(req, res, publicPath)) return;

      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not Found');
    } catch (err) {
      const code = err.statusCode || 500;
      sendJson(res, code, { error: err.message || 'Internal Server Error' });
    }
  });

  return { server, db };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT || 4173);
  const { server, db } = createApp();
  server.listen(port, () => {
    console.log(`Narendra Modi Stadium Booking Server running at http://localhost:${port}`);
  });
  process.on('SIGINT', () => {
    db.close();
    server.close(() => process.exit(0));
  });
}
