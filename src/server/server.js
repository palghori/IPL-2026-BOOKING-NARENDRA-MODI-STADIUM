import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { TOTAL_BOWL_SEATS } from '../shared/stadium-config.js';
import { StadiumDatabase } from './db.js';
import {
  SECURITY_HEADERS,
  createRateLimiter,
  evaluateCors,
  parseAllowedOrigins,
  validateBookingCode,
  validateBookingPayload,
  validateHoldPayload,
  validateHoldToken,
  validateSlug,
} from './security.js';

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

function sendJson(res, statusCode, data, extraHeaders = {}) {
  const body = JSON.stringify(data);
  res.writeHead(statusCode, {
    ...SECURITY_HEADERS,
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...extraHeaders,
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
    ...SECURITY_HEADERS,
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
  if (resolved !== baseDir && !resolved.startsWith(baseDir + path.sep)) return null;
  return resolved;
}

function getClientIp(req) {
  const cfIp = req.headers['cf-connecting-ip'];
  if (typeof cfIp === 'string' && cfIp.trim()) return cfIp.trim();
  const xff = req.headers['x-forwarded-for'];
  if (typeof xff === 'string' && xff.trim()) {
    return xff.split(',')[0].trim();
  }
  return req.socket?.remoteAddress || 'unknown';
}

export function createApp({
  dbPath = path.join(PROJECT_ROOT, 'data/stadium.sqlite'),
  rootDir = PROJECT_ROOT,
  allowedOrigins = parseAllowedOrigins(),
  rateLimitConfig = {},
} = {}) {
  const db = new StadiumDatabase(dbPath);
  const publicDir = path.join(rootDir, 'public');
  const sharedDir = path.join(rootDir, 'src/shared');
  const threeDir = path.join(rootDir, 'node_modules/three');
  const checkRateLimit = createRateLimiter(rateLimitConfig);

  const server = http.createServer(async (req, res) => {
    try {
      const reqUrl = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
      let pathname;
      try {
        pathname = decodeURIComponent(reqUrl.pathname);
      } catch {
        return sendJson(res, 400, { error: 'Malformed URL path' });
      }

      // API Routes
      if (pathname.startsWith('/api/')) {
        const cors = evaluateCors(req, allowedOrigins);
        const corsHeaders = cors.origin
          ? {
              'Access-Control-Allow-Origin': cors.origin,
              'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
              'Access-Control-Allow-Headers': 'Content-Type',
              Vary: 'Origin',
            }
          : { Vary: 'Origin' };

        if (!cors.allowed) {
          return sendJson(res, 403, { error: 'Origin not allowed by CORS policy' });
        }

        if (req.method === 'OPTIONS') {
          res.writeHead(204, { ...SECURITY_HEADERS, ...corsHeaders });
          return res.end();
        }

        // Rate limit check (stricter on POST/DELETE mutations)
        const isWrite = req.method === 'POST' || req.method === 'DELETE';
        const rl = checkRateLimit(getClientIp(req), isWrite);
        const rateHeaders = {
          ...corsHeaders,
          'X-RateLimit-Limit': String(rl.limit),
          'X-RateLimit-Remaining': String(rl.remaining),
        };
        if (!rl.allowed) {
          return sendJson(
            res,
            429,
            { error: 'Too many requests. Please slow down and try again.' },
            { ...rateHeaders, 'Retry-After': String(rl.retryAfterSec) }
          );
        }

        if (req.method === 'GET' && pathname === '/api/health') {
          return sendJson(res, 200, { ok: true, service: 'narendra-modi-stadium-booking' }, rateHeaders);
        }

        if (req.method === 'GET' && pathname === '/api/matches') {
          return sendJson(res, 200, { matches: db.listMatches() }, rateHeaders);
        }

        const summaryMatch = pathname.match(/^\/api\/matches\/([^/]+)\/summary$/);
        if (req.method === 'GET' && summaryMatch) {
          const matchId = validateSlug(summaryMatch[1], 'matchId');
          return sendJson(res, 200, db.getMatchSummary(matchId), rateHeaders);
        }

        const takenMatch = pathname.match(/^\/api\/matches\/([^/]+)\/seats-taken$/);
        if (req.method === 'GET' && takenMatch) {
          const matchId = validateSlug(takenMatch[1], 'matchId');
          const compact = reqUrl.searchParams.get('compact') === '1';
          return sendJson(res, 200, db.getTakenSeatIndices(matchId, { compact }), rateHeaders);
        }

        const blockSeatsMatch = pathname.match(/^\/api\/matches\/([^/]+)\/blocks\/([^/]+)\/seats$/);
        if (req.method === 'GET' && blockSeatsMatch) {
          const matchId = validateSlug(blockSeatsMatch[1], 'matchId');
          const blockId = validateSlug(blockSeatsMatch[2], 'blockId');
          return sendJson(res, 200, db.getBlockSeats(matchId, blockId), rateHeaders);
        }

        const holdMatch = pathname.match(/^\/api\/matches\/([^/]+)\/holds$/);
        if (req.method === 'POST' && holdMatch) {
          const matchId = validateSlug(holdMatch[1], 'matchId');
          const body = await readJsonBody(req);
          const { seatIndex, holdToken } = validateHoldPayload(body, TOTAL_BOWL_SEATS);
          return sendJson(res, 201, db.holdSeat(matchId, seatIndex, holdToken), rateHeaders);
        }

        const releaseHoldMatch = pathname.match(/^\/api\/matches\/([^/]+)\/holds\/(\d+)$/);
        if (req.method === 'DELETE' && releaseHoldMatch) {
          const matchId = validateSlug(releaseHoldMatch[1], 'matchId');
          const seatIndex = Number(releaseHoldMatch[2]);
          const holdToken = validateHoldToken(reqUrl.searchParams.get('holdToken'), { required: true });
          return sendJson(res, 200, db.releaseHold(matchId, seatIndex, holdToken), rateHeaders);
        }

        const bookingCreateMatch = pathname.match(/^\/api\/matches\/([^/]+)\/bookings$/);
        if (req.method === 'POST' && bookingCreateMatch) {
          const matchId = validateSlug(bookingCreateMatch[1], 'matchId');
          const rawBody = await readJsonBody(req);
          const cleanPayload = validateBookingPayload(rawBody, TOTAL_BOWL_SEATS);
          return sendJson(res, 201, db.confirmBooking(matchId, cleanPayload), rateHeaders);
        }

        const bookingGetMatch = pathname.match(/^\/api\/bookings\/([^/]+)$/);
        if (req.method === 'GET' && bookingGetMatch) {
          const code = validateBookingCode(bookingGetMatch[1]);
          return sendJson(res, 200, db.getBooking(code), rateHeaders);
        }

        return sendJson(res, 404, { error: 'API endpoint not found' }, rateHeaders);
      }

      // Static routes (GET / HEAD)
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        res.writeHead(405, SECURITY_HEADERS);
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

      res.writeHead(404, { ...SECURITY_HEADERS, 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not Found');
    } catch (err) {
      const code = Number.isInteger(err?.statusCode) ? err.statusCode : 500;
      if (code >= 500) {
        console.error('[server error]', err);
        return sendJson(res, 500, { error: 'Internal Server Error' });
      }
      sendJson(res, code, { error: err.message || 'Bad Request' });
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
