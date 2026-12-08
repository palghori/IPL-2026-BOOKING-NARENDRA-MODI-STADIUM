import assert from 'node:assert/strict';
import test from 'node:test';
import { createApp } from '../src/server/server.js';

test('Narendra Modi Stadium Backend API & Assets', async (t) => {
  const { server, db } = createApp({ dbPath: ':memory:' });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  t.after(() => {
    db.close();
    server.close();
  });

  await t.test('GET /api/health & GET /api/matches returns all 9 IPL 2026 fixtures', async () => {
    const hRes = await fetch(`${baseUrl}/api/health`);
    assert.equal(hRes.status, 200);
    const health = await hRes.json();
    assert.equal(health.ok, true);

    const mRes = await fetch(`${baseUrl}/api/matches`);
    assert.equal(mRes.status, 200);
    const { matches } = await mRes.json();
    assert.equal(matches.length, 9);
    assert.equal(matches[0].title, 'Gujarat Titans vs Rajasthan Royals');
    assert.equal(matches[3].title, 'Gujarat Titans vs Mumbai Indians');
    assert.equal(matches[8].title, 'Gujarat Titans vs Delhi Capitals');
  });

  await t.test('GET /api/matches/match-33/summary returns 4 stands, 64 blocks, INR tiers & 4 skyboxes', async () => {
    const res = await fetch(`${baseUrl}/api/matches/match-33/summary`);
    assert.equal(res.status, 200);
    const summary = await res.json();

    assert.equal(summary.stands.length, 4);
    assert.equal(summary.blocks.length, 64);
    assert.equal(summary.skyboxes.length, 4);
    assert.equal(summary.totalBowlSeats, 131968);

    const prices = new Set(summary.blocks.map((b) => b.priceInr));
    for (const expected of [1000, 1500, 1800, 3000, 10000, 12000, 18000, 25000]) {
      assert.ok(prices.has(expected), `Expected price tier ₹${expected} in blocks`);
    }
  });

  await t.test('GET /api/matches/match-33/seats-taken has ~30% initial occupancy', async () => {
    const res = await fetch(`${baseUrl}/api/matches/match-33/seats-taken`);
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(data.totalSeats, 131968);
    const ratio = data.takenIndices.length / data.totalSeats;
    assert.ok(ratio > 0.28 && ratio < 0.32, `Unexpected occupancy ratio: ${ratio}`);
  });

  await t.test('Seat hold, conflict guard, booking & QR lookup lifecycle', async () => {
    const summaryRes = await fetch(`${baseUrl}/api/matches/match-33/summary`);
    const summary = await summaryRes.json();
    const blockId = summary.blocks[0].id;

    const seatsRes = await fetch(`${baseUrl}/api/matches/match-33/blocks/${blockId}/seats`);
    assert.equal(seatsRes.status, 200);
    const { seats } = await seatsRes.json();
    const freeSeats = seats.filter((s) => s.status === 'available');
    assert.ok(freeSeats.length > 10);

    const targetSeat = freeSeats[0];
    const otherSeat = freeSeats[1];

    // Hold seat by Fan A
    const holdRes = await fetch(`${baseUrl}/api/matches/match-33/holds`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ seatIndex: targetSeat.seatIndex, holdToken: 'fan-a-token' }),
    });
    assert.equal(holdRes.status, 201);

    // Fan B cannot hold the same seat
    const conflictHold = await fetch(`${baseUrl}/api/matches/match-33/holds`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ seatIndex: targetSeat.seatIndex, holdToken: 'fan-b-token' }),
    });
    assert.equal(conflictHold.status, 409);

    // Fan A confirms booking
    const bookRes = await fetch(`${baseUrl}/api/matches/match-33/bookings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        seatIndex: targetSeat.seatIndex,
        holdToken: 'fan-a-token',
        fanName: 'Aarav Patel',
        fanEmail: 'aarav@example.in',
      }),
    });
    assert.equal(bookRes.status, 201);
    const ticket = await bookRes.json();
    assert.ok(ticket.bookingCode.startsWith('NMS-33-'));
    assert.equal(ticket.priceInr, targetSeat.priceInr);

    // Duplicate booking fails with 409
    const dupBook = await fetch(`${baseUrl}/api/matches/match-33/bookings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ seatIndex: targetSeat.seatIndex }),
    });
    assert.equal(dupBook.status, 409);

    // Ticket verification lookup succeeds
    const lookupRes = await fetch(`${baseUrl}/api/bookings/${ticket.bookingCode}`);
    assert.equal(lookupRes.status, 200);
    const verified = await lookupRes.json();
    assert.equal(verified.fanName, 'Aarav Patel');
    assert.equal(verified.seatIndex, targetSeat.seatIndex);

    // Skybox upgrade releases bowl seat hold and books skybox
    await fetch(`${baseUrl}/api/matches/match-33/holds`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ seatIndex: otherSeat.seatIndex, holdToken: 'fan-c-token' }),
    });

    const initialBox = summary.skyboxes[0];
    const bookQty = 2;
    const upgradeRes = await fetch(`${baseUrl}/api/matches/match-33/bookings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        seatIndex: otherSeat.seatIndex,
        skyboxId: initialBox.id,
        skyboxQuantity: bookQty,
        holdToken: 'fan-c-token',
        fanName: 'Diya Shah',
        fanEmail: 'diya@example.in',
      }),
    });
    assert.equal(upgradeRes.status, 201);
    const upgradeTicket = await upgradeRes.json();
    assert.equal(upgradeTicket.isSkybox, 1);
    assert.equal(upgradeTicket.quantity, bookQty);
    assert.equal(upgradeTicket.priceInr, initialBox.priceInr * bookQty);

    // Attempting to book more seats than remaining returns 409 with remaining count
    const remaining = initialBox.availableSeats - bookQty;
    const overflowRes = await fetch(`${baseUrl}/api/matches/match-33/bookings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        skyboxId: initialBox.id,
        skyboxQuantity: remaining + 1,
        fanName: 'Rohan Joshi',
        fanEmail: 'rohan@example.in',
      }),
    });
    assert.equal(overflowRes.status, 409);
    const overflowBody = await overflowRes.json();
    assert.ok(overflowBody.error.includes(`Only ${remaining} seat`));

    // Verify otherSeat is available again after upgrade released its hold
    const afterSeatsRes = await fetch(`${baseUrl}/api/matches/match-33/blocks/${blockId}/seats`);
    const afterSeats = (await afterSeatsRes.json()).seats;
    const restored = afterSeats.find((s) => s.seatIndex === otherSeat.seatIndex);
    assert.equal(restored.status, 'available');
  });

  await t.test('Serves optimized GLB assets, shared config, and Three.js ES module', async () => {
    for (const assetPath of [
      '/assets/stadium-desktop.glb',
      '/assets/stadium-mobile.glb',
      '/shared/stadium-config.js',
      '/vendor/three/build/three.module.js',
    ]) {
      const res = await fetch(`${baseUrl}${assetPath}`, { method: 'HEAD' });
      assert.equal(res.status, 200, `Expected 200 for ${assetPath}`);
    }
  });
});
