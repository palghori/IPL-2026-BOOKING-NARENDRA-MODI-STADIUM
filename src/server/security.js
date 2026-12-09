/**
 * Application Security Controls (OWASP Top 10 Hardening):
 * - Strict schema validation & sanitization
 * - Sliding-window rate limiting
 * - Security headers (CSP, HSTS, X-Frame-Options, nosniff, Referrer-Policy)
 * - Strict CORS origin allowlist
 */

const SLUG_RE = /^[a-z0-9-]{2,64}$/;
const HOLD_TOKEN_RE = /^[a-zA-Z0-9_-]{8,64}$/;
const BOOKING_CODE_RE = /^NMS-\d{1,3}-[A-F0-9]{6,16}$/;
const EMAIL_RE = /^[^\s@<>]{1,64}@[^\s@<>]{1,120}\.[a-zA-Z]{2,24}$/;

export function httpError(statusCode, message) {
  const err = new Error(message);
  err.statusCode = statusCode;
  return err;
}

export function sanitizePlainText(value, maxLen = 80) {
  if (typeof value !== 'string') return '';
  // Strip ASCII control chars and angle brackets to neutralize HTML/tag payloads
  return value.replace(/[\u0000-\u001F\u007F<>]/g, '').trim().slice(0, maxLen);
}

export function validateSlug(value, label = 'id') {
  if (typeof value !== 'string' || !SLUG_RE.test(value)) {
    throw httpError(400, `Invalid ${label}`);
  }
  return value;
}

export function validateHoldToken(token, { required = false } = {}) {
  if (token === undefined || token === null || token === '') {
    if (required) throw httpError(400, 'Missing holdToken');
    return null;
  }
  if (typeof token !== 'string' || !HOLD_TOKEN_RE.test(token)) {
    throw httpError(400, 'Invalid holdToken format');
  }
  return token;
}

export function validateHoldPayload(body, totalSeats) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw httpError(400, 'Request body must be a JSON object');
  }
  const seatIndex = Number(body.seatIndex);
  if (!Number.isInteger(seatIndex) || seatIndex < 0 || seatIndex >= totalSeats) {
    throw httpError(400, 'Invalid seatIndex');
  }
  const holdToken = validateHoldToken(body.holdToken, { required: false });
  return { seatIndex, holdToken };
}

export function validateBookingPayload(body, totalSeats) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw httpError(400, 'Request body must be a JSON object');
  }

  const fanName = sanitizePlainText(body.fanName ?? 'Cricket Fan', 80);
  if (fanName.length < 1) {
    throw httpError(400, 'Invalid fanName');
  }

  const rawEmail = sanitizePlainText(body.fanEmail ?? 'fan@matchday.in', 180).toLowerCase();
  if (!EMAIL_RE.test(rawEmail)) {
    throw httpError(400, 'Invalid fanEmail');
  }

  const holdToken = validateHoldToken(body.holdToken, { required: false });

  let skyboxId = null;
  let skyboxQuantity = 1;
  let seatIndex = null;

  if (body.skyboxId !== undefined && body.skyboxId !== null && body.skyboxId !== '') {
    skyboxId = validateSlug(String(body.skyboxId), 'skyboxId');
    const qty = Number(body.skyboxQuantity ?? 1);
    if (!Number.isInteger(qty) || qty < 1 || qty > 6) {
      throw httpError(400, 'skyboxQuantity must be an integer between 1 and 6');
    }
    skyboxQuantity = qty;
    if (body.seatIndex !== undefined && body.seatIndex !== null) {
      const idx = Number(body.seatIndex);
      if (!Number.isInteger(idx) || idx < 0 || idx >= totalSeats) {
        throw httpError(400, 'Invalid seatIndex');
      }
      seatIndex = idx;
    }
  } else {
    const idx = Number(body.seatIndex);
    if (!Number.isInteger(idx) || idx < 0 || idx >= totalSeats) {
      throw httpError(400, 'Invalid seatIndex');
    }
    seatIndex = idx;
  }

  return {
    seatIndex,
    skyboxId,
    skyboxQuantity,
    holdToken,
    fanName,
    fanEmail: rawEmail,
  };
}

export function validateBookingCode(code) {
  if (typeof code !== 'string' || !BOOKING_CODE_RE.test(code)) {
    throw httpError(400, 'Invalid booking code format');
  }
  return code;
}

export function maskEmail(email) {
  const parts = String(email || '').split('@');
  if (parts.length !== 2) return '***';
  const [local, domain] = parts;
  const shown = local.slice(0, Math.min(2, local.length));
  return `${shown}***@${domain}`;
}

export const IMPORTMAP_HASH = 'sha256-0NpJibtJni/vs9bJacK4pk7ARr1j/VocnRgknH7kXyc=';

export const CSP_HEADER = [
  "default-src 'self'",
  `script-src 'self' '${IMPORTMAP_HASH}' https://www.youtube.com https://s.ytimg.com`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https://i.ytimg.com",
  "connect-src 'self' blob: data: https://www.youtube.com",
  "worker-src 'self' blob:",
  "frame-src https://www.youtube.com https://www.youtube-nocookie.com",
  "font-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "frame-ancestors 'none'",
].join('; ');

export const SECURITY_HEADERS = {
  'Content-Security-Policy': CSP_HEADER,
  'Strict-Transport-Security': 'max-age=31536000; includeSubDomains',
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
};

export function parseAllowedOrigins(envVal = process.env.ALLOWED_ORIGINS || '') {
  const list = envVal
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  return new Set(list);
}

export function evaluateCors(req, allowedOrigins) {
  const origin = req.headers.origin;
  if (!origin) return { allowed: true, origin: null }; // Same-origin GET or non-browser client

  const host = req.headers.host;
  if (host && (origin === `https://${host}` || origin === `http://${host}`)) {
    return { allowed: true, origin };
  }

  if (allowedOrigins.has(origin)) {
    return { allowed: true, origin };
  }

  return { allowed: false, origin };
}

export function createRateLimiter({ windowMs = 60_000, maxRead = 180, maxWrite = 30 } = {}) {
  const buckets = new Map();

  const prune = (now) => {
    if (buckets.size < 2000) return;
    for (const [key, entry] of buckets) {
      if (now - entry.windowStart >= windowMs) buckets.delete(key);
    }
  };

  return function checkRateLimit(clientKey, isWrite = false, now = Date.now()) {
    prune(now);
    const key = `${isWrite ? 'w' : 'r'}:${clientKey}`;
    const limit = isWrite ? maxWrite : maxRead;
    let entry = buckets.get(key);
    if (!entry || now - entry.windowStart >= windowMs) {
      entry = { windowStart: now, count: 0 };
      buckets.set(key, entry);
    }
    entry.count++;
    const remaining = Math.max(0, limit - entry.count);
    const resetSec = Math.ceil((entry.windowStart + windowMs - now) / 1000);
    return {
      allowed: entry.count <= limit,
      limit,
      remaining,
      retryAfterSec: Math.max(1, resetSec),
    };
  };
}
