import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { StadiumDatabase } from '../src/server/db.js';

const ROOT = path.resolve(import.meta.dirname, '..');

test('StadiumDatabase & 132K Seating Core Logic (in-process)', async (t) => {
  const db = new StadiumDatabase(':memory:');
  t.after(() => db.close());

  await t.test('Matches & 131,968 seats across 64 blocks and 4 stands', () => {
    const matches = db.listMatches();
    assert.equal(matches.length, 9);

    const summary = db.getMatchSummary('match-33');
    assert.equal(summary.stands.length, 4);
    assert.equal(summary.blocks.length, 64);
    assert.equal(summary.skyboxes.length, 4);
    assert.equal(summary.totalBowlSeats, 131968);

    const taken = db.getTakenSeatIndices('match-33');
    const ratio = taken.takenIndices.length / taken.totalSeats;
    assert.ok(ratio > 0.28 && ratio < 0.32, `Unexpected occupancy ratio: ${ratio}`);
  });

  await t.test('Seat hold, conflict guard, booking & skybox upgrade', () => {
    const summary = db.getMatchSummary('match-33');
    const blockId = summary.blocks[0].id;
    const { seats } = db.getBlockSeats('match-33', blockId);
    const free = seats.filter((s) => s.status === 'available');
    assert.ok(free.length > 20);

    const s1 = free[0];
    const s2 = free[1];

    const hold = db.holdSeat('match-33', s1.seatIndex, 'token-a');
    assert.equal(hold.seatIndex, s1.seatIndex);

    assert.throws(() => db.holdSeat('match-33', s1.seatIndex, 'token-b'), /held by another fan/);

    const ticket = db.confirmBooking('match-33', {
      seatIndex: s1.seatIndex,
      holdToken: 'token-a',
      fanName: 'Aarav Patel',
      fanEmail: 'aarav@example.in',
    });
    assert.ok(ticket.bookingCode.startsWith('NMS-33-'));
    assert.equal(ticket.priceInr, s1.priceInr);

    const verified = db.getBooking(ticket.bookingCode);
    assert.equal(verified.fanName, 'Aarav Patel');

    assert.throws(
      () => db.confirmBooking('match-33', { seatIndex: s1.seatIndex }),
      /already booked/
    );

    // Verify skybox availability varies across matches & supports partial seat bookings
    const m4Sky = db.getMatchSummary('match-4').skyboxes;
    const m33Sky = db.getMatchSummary('match-33').skyboxes;
    const m40Sky = db.getMatchSummary('match-40').skyboxes;
    assert.ok(
      m4Sky[0].availableSeats !== m33Sky[0].availableSeats ||
        m33Sky[0].availableSeats !== m40Sky[0].availableSeats ||
        m4Sky[1].availableSeats !== m33Sky[1].availableSeats,
      'Expected skybox availability to vary across matches'
    );

    const targetBox = m33Sky[0]; // 6 total seats, 3..6 available
    const initialAvail = targetBox.availableSeats;
    assert.equal(targetBox.totalSeats, 6);
    assert.ok(initialAvail >= 3);

    db.holdSeat('match-33', s2.seatIndex, 'token-c');
    const bookQty = 2;
    const skyTicket = db.confirmBooking('match-33', {
      seatIndex: s2.seatIndex,
      skyboxId: targetBox.id,
      skyboxQuantity: bookQty,
      holdToken: 'token-c',
      fanName: 'Diya Shah',
      fanEmail: 'diya@example.in',
    });
    assert.equal(skyTicket.isSkybox, 1);
    assert.equal(skyTicket.quantity, bookQty);
    assert.equal(skyTicket.priceInr, targetBox.priceInr * bookQty);
    assert.equal(skyTicket.skyboxAvailableSeats, initialAvail - bookQty);

    // Requesting more seats than remain must fail with exact remaining count message
    const remaining = initialAvail - bookQty;
    assert.throws(
      () =>
        db.confirmBooking('match-33', {
          skyboxId: targetBox.id,
          skyboxQuantity: remaining + 1,
          fanName: 'Kabir Mehta',
          fanEmail: 'kabir@example.in',
        }),
      new RegExp(`Only ${remaining} seat`)
    );

    const after = db.getBlockSeats('match-33', blockId).seats.find((x) => x.seatIndex === s2.seatIndex);
    assert.equal(after.status, 'available');
  });

  await t.test('Optimized GLBs, Poly Haven env assets, and Three.js modules exist on disk', () => {
    for (const rel of [
      'public/assets/stadium-desktop.glb',
      'public/assets/stadium-mobile.glb',
      'public/assets/env/sky_1k.hdr',
      'public/assets/env/sky_2k.hdr',
      'public/assets/env/sun.json',
      'public/assets/env/grass_diff.webp',
      'public/assets/env/grass_nor.webp',
      'public/assets/env/asphalt_diff.webp',
      'public/assets/env/asphalt_nor.webp',
      'public/assets/env/paving_diff.webp',
      'public/assets/env/paving_nor.webp',
      'public/index.html',
      'public/css/style.css',
      'public/js/app.js',
      'public/js/environment.js',
      'public/js/trees.js',
      'node_modules/three/build/three.module.js',
    ]) {
      assert.ok(fs.existsSync(path.join(ROOT, rel)), `Missing file: ${rel}`);
    }
  });
});
