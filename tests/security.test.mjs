import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { StadiumDatabase } from '../src/server/db.js';
import {
  SECURITY_HEADERS,
  createRateLimiter,
  evaluateCors,
  maskEmail,
  sanitizePlainText,
  validateBookingCode,
  validateBookingPayload,
  validateHoldPayload,
  validateHoldToken,
  validateSlug,
} from '../src/server/security.js';
import { TOTAL_BOWL_SEATS } from '../src/shared/stadium-config.js';

test('OWASP Input Validation & Sanitization', () => {
  assert.equal(sanitizePlainText('  <b>Aarav</b>\u0007  '), 'bAarav/b');
  assert.equal(validateSlug('match-33', 'matchId'), 'match-33');
  assert.throws(() => validateSlug('../etc/passwd', 'matchId'), /Invalid matchId/);

  assert.throws(() => validateHoldToken(null, { required: true }), /Missing holdToken/);
  assert.throws(() => validateHoldToken('bad token!'), /Invalid holdToken/);

  assert.throws(() => validateHoldPayload({ seatIndex: -1 }, TOTAL_BOWL_SEATS), /Invalid seatIndex/);
  assert.throws(() => validateHoldPayload({ seatIndex: TOTAL_BOWL_SEATS }, TOTAL_BOWL_SEATS), /Invalid seatIndex/);

  assert.throws(
    () => validateBookingPayload({ seatIndex: 10, fanEmail: 'not-an-email' }, TOTAL_BOWL_SEATS),
    /Invalid fanEmail/
  );
  assert.throws(
    () => validateBookingPayload({ skyboxId: 'skybox-418', skyboxQuantity: 99 }, TOTAL_BOWL_SEATS),
    /between 1 and 6/
  );

  assert.throws(() => validateBookingCode('NMS-33-DROP TABLE'), /Invalid booking code/);
  assert.equal(validateBookingCode('NMS-33-A1B2C3D4E5F6'), 'NMS-33-A1B2C3D4E5F6');
  assert.equal(maskEmail('aarav.patel@example.in'), 'aa***@example.in');
});

test('Hold Authorization, Hijack Defense, Entropy & Email Masking', () => {
  const db = new StadiumDatabase(':memory:');
  try {
    const summary = db.getMatchSummary('match-33');
    const freeSeat = db.getBlockSeats('match-33', summary.blocks[0].id).seats.find((s) => s.status === 'available');

    db.holdSeat('match-33', freeSeat.seatIndex, 'fan-alpha-token');

    // Cannot release hold without token or with wrong token
    assert.throws(() => db.releaseHold('match-33', freeSeat.seatIndex, null), /holdToken is required/);
    assert.throws(() => db.releaseHold('match-33', freeSeat.seatIndex, 'fan-evil-token'), /owned by another fan/);

    // Cannot steal held seat by omitting holdToken at booking time
    assert.throws(
      () => db.confirmBooking('match-33', { seatIndex: freeSeat.seatIndex, holdToken: null }),
      /held by another fan/
    );

    // Owner confirms with matching holdToken -> gets 12-char hex token & masked email on lookup
    const ticket = db.confirmBooking('match-33', {
      seatIndex: freeSeat.seatIndex,
      holdToken: 'fan-alpha-token',
      fanName: 'Aarav Patel',
      fanEmail: 'aarav.patel@example.in',
    });
    assert.match(ticket.bookingCode, /^NMS-33-[A-F0-9]{12}$/);

    const lookedUp = db.getBooking(ticket.bookingCode);
    assert.equal(lookedUp.fanEmail, 'aa***@example.in');
  } finally {
    db.close();
  }
});

test('Rate Limiter, Strict CORS & Security Headers', () => {
  const check = createRateLimiter({ windowMs: 60_000, maxRead: 3, maxWrite: 2 });
  assert.equal(check('1.2.3.4', true, 1000).allowed, true);
  assert.equal(check('1.2.3.4', true, 1001).allowed, true);
  const blocked = check('1.2.3.4', true, 1002);
  assert.equal(blocked.allowed, false);
  assert.ok(blocked.retryAfterSec >= 1);

  const allowedSet = new Set(['https://trusted.example.com']);
  assert.equal(
    evaluateCors({ headers: { host: 'localhost:4173', origin: 'http://localhost:4173' } }, allowedSet).allowed,
    true
  );
  assert.equal(
    evaluateCors({ headers: { host: 'localhost:4173', origin: 'https://trusted.example.com' } }, allowedSet).allowed,
    true
  );
  assert.equal(
    evaluateCors({ headers: { host: 'localhost:4173', origin: 'https://evil.attacker.com' } }, allowedSet).allowed,
    false
  );

  assert.ok(SECURITY_HEADERS['Content-Security-Policy'].includes("object-src 'none'"));
  assert.equal(SECURITY_HEADERS['X-Frame-Options'], 'DENY');
  assert.equal(SECURITY_HEADERS['X-Content-Type-Options'], 'nosniff');

  // Verify CSP script-src includes the exact SHA-256 hash of public/index.html's importmap
  const indexPath = path.resolve(import.meta.dirname, '../public/index.html');
  const html = fs.readFileSync(indexPath, 'utf-8');
  const match = html.match(/<script type="importmap">([\s\S]*?)<\/script>/);
  assert.ok(match, 'Expected <script type="importmap"> in public/index.html');
  const expectedHash = `sha256-${crypto.createHash('sha256').update(match[1], 'utf-8').digest('base64')}`;
  assert.ok(
    SECURITY_HEADERS['Content-Security-Policy'].includes(`'${expectedHash}'`),
    `CSP must allow importmap hash '${expectedHash}'`
  );
});
