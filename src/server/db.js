import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import {
  BLOCKS,
  BLOCK_MAP,
  IPL_2026_MATCHES,
  SKYBOX_SUITES,
  STANDS,
  TOTAL_BOWL_SEATS,
  generateSeatsForBlock,
  getInitialSkyboxBooked,
  isInitiallyTaken,
} from '../shared/stadium-config.js';
import { httpError, maskEmail } from './security.js';

const MATCH_MAP = new Map(IPL_2026_MATCHES.map((m) => [m.id, m]));
const SKYBOX_MAP = new Map(SKYBOX_SUITES.map((s) => [s.id, s]));
const HOLD_TTL_MS = 5 * 60 * 1000;

// Precompute initial taken counts per block per match once for O(1) summary queries
const INITIAL_TAKEN_PER_MATCH = new Map();
for (const match of IPL_2026_MATCHES) {
  const blockCounts = new Map();
  const globalTaken = [];
  for (const block of BLOCKS) {
    let taken = 0;
    const end = block.seatStartIndex + block.seatCount;
    for (let idx = block.seatStartIndex; idx < end; idx++) {
      if (isInitiallyTaken(match.matchNo, idx)) {
        taken++;
        globalTaken.push(idx);
      }
    }
    blockCounts.set(block.id, taken);
  }
  INITIAL_TAKEN_PER_MATCH.set(match.id, { blockCounts, globalTaken });
}

export class StadiumDatabase {
  constructor(dbPath) {
    const dir = path.dirname(dbPath);
    if (dbPath !== ':memory:' && !fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    this.db = new DatabaseSync(dbPath);
    this.initSchema();
    this.seedMatches();
  }

  initSchema() {
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA foreign_keys = ON;

      CREATE TABLE IF NOT EXISTS matches (
        id TEXT PRIMARY KEY,
        match_no INTEGER NOT NULL,
        date TEXT NOT NULL,
        short_date TEXT NOT NULL,
        time_ist TEXT NOT NULL,
        home_team TEXT NOT NULL,
        away_team TEXT NOT NULL,
        title TEXT NOT NULL,
        is_day_match INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS seat_overrides (
        match_id TEXT NOT NULL,
        seat_index INTEGER NOT NULL,
        block_id TEXT NOT NULL,
        status TEXT NOT NULL CHECK (status IN ('held', 'booked')),
        hold_token TEXT,
        hold_expires_at INTEGER,
        booking_code TEXT,
        PRIMARY KEY (match_id, seat_index)
      );

      CREATE INDEX IF NOT EXISTS idx_seat_overrides_match_block
        ON seat_overrides(match_id, block_id, status);

      CREATE TABLE IF NOT EXISTS skybox_overrides (
        match_id TEXT NOT NULL,
        skybox_id TEXT NOT NULL,
        status TEXT NOT NULL CHECK (status IN ('held', 'booked')),
        hold_token TEXT,
        hold_expires_at INTEGER,
        booking_code TEXT,
        PRIMARY KEY (match_id, skybox_id)
      );

      CREATE TABLE IF NOT EXISTS skybox_inventory (
        match_id TEXT NOT NULL,
        skybox_id TEXT NOT NULL,
        booked_seats INTEGER NOT NULL DEFAULT 0,
        PRIMARY KEY (match_id, skybox_id)
      );

      CREATE TABLE IF NOT EXISTS bookings (
        booking_code TEXT PRIMARY KEY,
        match_id TEXT NOT NULL,
        seat_index INTEGER,
        block_id TEXT,
        stand_id TEXT NOT NULL,
        seat_label TEXT NOT NULL,
        row_num INTEGER NOT NULL,
        seat_num INTEGER NOT NULL,
        gate TEXT NOT NULL,
        category TEXT NOT NULL,
        price_inr INTEGER NOT NULL,
        is_skybox INTEGER NOT NULL DEFAULT 0,
        skybox_id TEXT,
        fan_name TEXT NOT NULL,
        fan_email TEXT NOT NULL,
        qr_payload TEXT NOT NULL,
        created_at TEXT NOT NULL
      );
    `);
  }

  seedMatches() {
    const upsert = this.db.prepare(`
      INSERT INTO matches (id, match_no, date, short_date, time_ist, home_team, away_team, title, is_day_match)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        match_no=excluded.match_no,
        date=excluded.date,
        short_date=excluded.short_date,
        time_ist=excluded.time_ist,
        home_team=excluded.home_team,
        away_team=excluded.away_team,
        title=excluded.title,
        is_day_match=excluded.is_day_match
    `);
    for (const m of IPL_2026_MATCHES) {
      upsert.run(m.id, m.matchNo, m.date, m.shortDate, m.timeIst, m.homeTeam, m.awayTeam, m.title, m.isDayMatch ? 1 : 0);
    }
  }

  pruneExpiredHolds(now = Date.now()) {
    this.db.prepare(`DELETE FROM seat_overrides WHERE status = 'held' AND hold_expires_at <= ?`).run(now);
    this.db.prepare(`DELETE FROM skybox_overrides WHERE status = 'held' AND hold_expires_at <= ?`).run(now);
  }

  requireMatch(matchId) {
    const match = MATCH_MAP.get(matchId);
    if (!match) {
      const err = new Error(`Unknown match: ${matchId}`);
      err.statusCode = 404;
      throw err;
    }
    return match;
  }

  listMatches() {
    return IPL_2026_MATCHES;
  }

  getMatchSummary(matchId) {
    const match = this.requireMatch(matchId);
    this.pruneExpiredHolds();

    const initial = INITIAL_TAKEN_PER_MATCH.get(matchId);
    const overrideRows = this.db
      .prepare(`SELECT block_id, COUNT(*) AS cnt FROM seat_overrides WHERE match_id = ? GROUP BY block_id`)
      .all(matchId);
    const overrideMap = new Map(overrideRows.map((r) => [r.block_id, Number(r.cnt)]));

    const blocks = BLOCKS.map((b) => {
      const baseTaken = initial.blockCounts.get(b.id) || 0;
      const extraTaken = overrideMap.get(b.id) || 0;
      const taken = Math.min(b.seatCount, baseTaken + extraTaken);
      const available = Math.max(0, b.seatCount - taken);
      return {
        id: b.id,
        sectorIdx: b.sectorIdx,
        standId: b.standId,
        tier: b.tier,
        tierLabel: b.tierLabel,
        code: b.code,
        name: b.name,
        category: b.category,
        priceInr: b.priceInr,
        gate: b.gate,
        centerAngleDeg: b.centerAngleDeg,
        seatCount: b.seatCount,
        availableSeats: available,
      };
    });

    const stands = STANDS.map((s) => {
      const standBlocks = blocks.filter((b) => b.standId === s.id);
      const availableSeats = standBlocks.reduce((sum, b) => sum + b.availableSeats, 0);
      const totalSeats = standBlocks.reduce((sum, b) => sum + b.seatCount, 0);
      const minPriceInr = Math.min(...standBlocks.map((b) => b.priceInr));
      return {
        ...s,
        totalSeats,
        availableSeats,
        minPriceInr,
      };
    });

    const skyboxInvRows = this.db
      .prepare(`SELECT skybox_id, booked_seats FROM skybox_inventory WHERE match_id = ?`)
      .all(matchId);
    const skyboxInvMap = new Map(skyboxInvRows.map((r) => [r.skybox_id, Number(r.booked_seats)]));
    const skyboxes = SKYBOX_SUITES.map((s, idx) => {
      const initialBooked = getInitialSkyboxBooked(match.matchNo, idx);
      const dbBooked = skyboxInvMap.get(s.id) || 0;
      const totalSeats = s.totalSeats || 6;
      const bookedSeats = Math.min(totalSeats, initialBooked + dbBooked);
      const availableSeats = Math.max(0, totalSeats - bookedSeats);
      return {
        ...s,
        totalSeats,
        bookedSeats,
        availableSeats,
        status: availableSeats > 0 ? 'available' : 'sold_out',
      };
    });

    return {
      match,
      totalBowlSeats: TOTAL_BOWL_SEATS,
      stands,
      blocks,
      skyboxes,
    };
  }

  getTakenSeatIndices(matchId, { compact = false } = {}) {
    const match = this.requireMatch(matchId);
    this.pruneExpiredHolds();

    const overrides = this.db
      .prepare(`SELECT seat_index FROM seat_overrides WHERE match_id = ?`)
      .all(matchId)
      .map((r) => Number(r.seat_index));

    if (compact) {
      return {
        matchNo: match.matchNo,
        totalSeats: TOTAL_BOWL_SEATS,
        overrideIndices: overrides,
      };
    }

    const baseTaken = INITIAL_TAKEN_PER_MATCH.get(matchId).globalTaken;
    return {
      totalSeats: TOTAL_BOWL_SEATS,
      takenIndices: [...baseTaken, ...overrides],
    };
  }

  getBlockSeats(matchId, blockId) {
    const match = this.requireMatch(matchId);
    const block = BLOCK_MAP.get(blockId);
    if (!block) {
      const err = new Error(`Unknown block: ${blockId}`);
      err.statusCode = 404;
      throw err;
    }

    this.pruneExpiredHolds();
    const overrides = this.db
      .prepare(`SELECT seat_index, status FROM seat_overrides WHERE match_id = ? AND block_id = ?`)
      .all(matchId, blockId);
    const overrideMap = new Map(overrides.map((r) => [Number(r.seat_index), r.status]));

    const seats = generateSeatsForBlock(block).map((seat) => {
      let status = 'available';
      if (isInitiallyTaken(match.matchNo, seat.seatIndex)) {
        status = 'booked';
      } else if (overrideMap.has(seat.seatIndex)) {
        status = overrideMap.get(seat.seatIndex);
      }
      return { ...seat, status };
    });

    return { block, seats };
  }

  findBlockForSeatIndex(seatIndex) {
    if (!Number.isInteger(seatIndex) || seatIndex < 0 || seatIndex >= TOTAL_BOWL_SEATS) {
      return null;
    }
    return BLOCKS.find((b) => seatIndex >= b.seatStartIndex && seatIndex < b.seatStartIndex + b.seatCount) || null;
  }

  holdSeat(matchId, seatIndex, clientToken) {
    const match = this.requireMatch(matchId);
    const block = this.findBlockForSeatIndex(seatIndex);
    if (!block) {
      const err = new Error(`Invalid seatIndex: ${seatIndex}`);
      err.statusCode = 400;
      throw err;
    }
    if (isInitiallyTaken(match.matchNo, seatIndex)) {
      const err = new Error('Seat is already booked');
      err.statusCode = 409;
      throw err;
    }

    const holdToken = clientToken || crypto.randomUUID();
    const now = Date.now();
    const expiresAt = now + HOLD_TTL_MS;

    this.db.exec('BEGIN IMMEDIATE');
    try {
      this.pruneExpiredHolds(now);
      const existing = this.db
        .prepare(`SELECT status, hold_token FROM seat_overrides WHERE match_id = ? AND seat_index = ?`)
        .get(matchId, seatIndex);

      if (existing) {
        if (existing.status === 'booked') {
          const err = new Error('Seat is already booked');
          err.statusCode = 409;
          throw err;
        }
        if (existing.hold_token !== holdToken) {
          const err = new Error('Seat is currently held by another fan');
          err.statusCode = 409;
          throw err;
        }
      }

      this.db
        .prepare(`
          INSERT INTO seat_overrides (match_id, seat_index, block_id, status, hold_token, hold_expires_at, booking_code)
          VALUES (?, ?, ?, 'held', ?, ?, NULL)
          ON CONFLICT(match_id, seat_index) DO UPDATE SET
            hold_token=excluded.hold_token,
            hold_expires_at=excluded.hold_expires_at
        `)
        .run(matchId, seatIndex, block.id, holdToken, expiresAt);

      this.db.exec('COMMIT');
      return { matchId, seatIndex, blockId: block.id, holdToken, expiresAt };
    } catch (e) {
      this.db.exec('ROLLBACK');
      throw e;
    }
  }

  releaseHold(matchId, seatIndex, holdToken) {
    this.requireMatch(matchId);
    if (!holdToken) {
      throw httpError(400, 'holdToken is required to release a seat hold');
    }
    const res = this.db
      .prepare(`DELETE FROM seat_overrides WHERE match_id = ? AND seat_index = ? AND status = 'held' AND hold_token = ?`)
      .run(matchId, seatIndex, holdToken);
    if (res.changes === 0) {
      const existing = this.db
        .prepare(`SELECT status FROM seat_overrides WHERE match_id = ? AND seat_index = ?`)
        .get(matchId, seatIndex);
      if (existing && existing.status === 'held') {
        throw httpError(403, 'Cannot release a hold owned by another fan');
      }
    }
    return { released: true };
  }

  confirmBooking(matchId, payload) {
    const match = this.requireMatch(matchId);
    const {
      seatIndex = null,
      skyboxId = null,
      skyboxQuantity = 1,
      holdToken = null,
      fanName = 'Cricket Fan',
      fanEmail = 'fan@matchday.in',
    } = payload || {};

    const cleanName = String(fanName).trim() || 'Cricket Fan';
    const cleanEmail = String(fanEmail).trim() || 'fan@matchday.in';
    const now = Date.now();
    const bookingCode = `NMS-${match.matchNo}-${crypto.randomBytes(6).toString('hex').toUpperCase()}`;

    this.db.exec('BEGIN IMMEDIATE');
    try {
      this.pruneExpiredHolds(now);

      let bookingRecord;
      let extraMeta = {};

      if (skyboxId) {
        const skyboxIdx = SKYBOX_SUITES.findIndex((s) => s.id === skyboxId);
        const skybox = skyboxIdx >= 0 ? SKYBOX_SUITES[skyboxIdx] : null;
        if (!skybox) {
          const err = new Error(`Unknown skyboxId: ${skyboxId}`);
          err.statusCode = 400;
          throw err;
        }

        const qty = Number(skyboxQuantity);
        if (!Number.isInteger(qty) || qty < 1) {
          const err = new Error('Please choose at least 1 skybox seat.');
          err.statusCode = 400;
          throw err;
        }

        const totalSeats = skybox.totalSeats || 6;
        const initialBooked = getInitialSkyboxBooked(match.matchNo, skyboxIdx);
        const invRow = this.db
          .prepare(`SELECT booked_seats FROM skybox_inventory WHERE match_id = ? AND skybox_id = ?`)
          .get(matchId, skyboxId);
        const dbBooked = invRow ? Number(invRow.booked_seats) : 0;
        const bookedBefore = Math.min(totalSeats, initialBooked + dbBooked);
        const availableSeats = Math.max(0, totalSeats - bookedBefore);

        if (availableSeats <= 0) {
          const err = new Error(`All seats in ${skybox.name} are sold out for this match.`);
          err.statusCode = 409;
          throw err;
        }
        if (qty > availableSeats) {
          const err = new Error(
            `Only ${availableSeats} seat${availableSeats === 1 ? '' : 's'} available in ${skybox.name} for this match.`
          );
          err.statusCode = 409;
          throw err;
        }

        // Release any bowl seat hold the user had before upgrading
        if (Number.isInteger(seatIndex) && holdToken) {
          this.db
            .prepare(`DELETE FROM seat_overrides WHERE match_id = ? AND seat_index = ? AND status = 'held' AND hold_token = ?`)
            .run(matchId, seatIndex, holdToken);
        }

        const nextDbBooked = dbBooked + qty;
        this.db
          .prepare(`
            INSERT INTO skybox_inventory (match_id, skybox_id, booked_seats)
            VALUES (?, ?, ?)
            ON CONFLICT(match_id, skybox_id) DO UPDATE SET
              booked_seats=excluded.booked_seats
          `)
          .run(matchId, skyboxId, nextDbBooked);

        const startSeat = bookedBefore + 1;
        const endSeat = bookedBefore + qty;
        const seatRangeText = qty === 1 ? `Seat ${startSeat}` : `Seats ${startSeat}–${endSeat} (${qty} seats)`;

        bookingRecord = {
          bookingCode,
          matchId,
          seatIndex: null,
          blockId: skybox.id,
          standId: 'south',
          seatLabel: `${skybox.name} · ${seatRangeText}`,
          rowNum: skybox.row,
          seatNum: startSeat,
          gate: skybox.gate,
          category: skybox.floor,
          priceInr: skybox.priceInr * qty,
          isSkybox: 1,
          skyboxId: skybox.id,
        };
        extraMeta = {
          quantity: qty,
          skyboxTotalSeats: totalSeats,
          skyboxBookedSeats: bookedBefore + qty,
          skyboxAvailableSeats: availableSeats - qty,
        };
      } else {
        const block = this.findBlockForSeatIndex(seatIndex);
        if (!block) {
          const err = new Error(`Invalid seatIndex: ${seatIndex}`);
          err.statusCode = 400;
          throw err;
        }
        if (isInitiallyTaken(match.matchNo, seatIndex)) {
          const err = new Error('Seat is already booked');
          err.statusCode = 409;
          throw err;
        }

        const existingSeat = this.db
          .prepare(`SELECT status, hold_token FROM seat_overrides WHERE match_id = ? AND seat_index = ?`)
          .get(matchId, seatIndex);

        if (existingSeat) {
          if (existingSeat.status === 'booked') {
            const err = new Error('Seat is already booked');
            err.statusCode = 409;
            throw err;
          }
          if (existingSeat.hold_token && existingSeat.hold_token !== holdToken) {
            const err = new Error('Seat is held by another fan');
            err.statusCode = 409;
            throw err;
          }
        }

        const seats = generateSeatsForBlock(block);
        const seatMeta = seats[seatIndex - block.seatStartIndex];

        this.db
          .prepare(`
            INSERT INTO seat_overrides (match_id, seat_index, block_id, status, hold_token, hold_expires_at, booking_code)
            VALUES (?, ?, ?, 'booked', NULL, NULL, ?)
            ON CONFLICT(match_id, seat_index) DO UPDATE SET
              status='booked', hold_token=NULL, hold_expires_at=NULL, booking_code=excluded.booking_code
          `)
          .run(matchId, seatIndex, block.id, bookingCode);

        bookingRecord = {
          bookingCode,
          matchId,
          seatIndex,
          blockId: block.id,
          standId: block.standId,
          seatLabel: `${block.name} · Row ${seatMeta.row} · Seat ${seatMeta.seatNumber}`,
          rowNum: seatMeta.row,
          seatNum: seatMeta.seatNumber,
          gate: block.gate,
          category: block.category,
          priceInr: block.priceInr,
          isSkybox: 0,
          skyboxId: null,
        };
      }

      const qrPayload = JSON.stringify({
        code: bookingCode,
        venue: 'Narendra Modi Stadium, Ahmedabad',
        match: match.title,
        date: `${match.date} · ${match.timeIst}`,
        seat: bookingRecord.seatLabel,
        gate: bookingRecord.gate,
        priceInr: bookingRecord.priceInr,
      });

      const createdAt = new Date().toISOString();
      this.db
        .prepare(`
          INSERT INTO bookings (
            booking_code, match_id, seat_index, block_id, stand_id, seat_label,
            row_num, seat_num, gate, category, price_inr, is_skybox, skybox_id,
            fan_name, fan_email, qr_payload, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `)
        .run(
          bookingRecord.bookingCode,
          bookingRecord.matchId,
          bookingRecord.seatIndex,
          bookingRecord.blockId,
          bookingRecord.standId,
          bookingRecord.seatLabel,
          bookingRecord.rowNum,
          bookingRecord.seatNum,
          bookingRecord.gate,
          bookingRecord.category,
          bookingRecord.priceInr,
          bookingRecord.isSkybox,
          bookingRecord.skyboxId,
          cleanName,
          cleanEmail,
          qrPayload,
          createdAt
        );

      this.db.exec('COMMIT');
      return {
        ...bookingRecord,
        ...extraMeta,
        match,
        fanName: cleanName,
        fanEmail: cleanEmail,
        qrPayload,
        createdAt,
      };
    } catch (e) {
      this.db.exec('ROLLBACK');
      throw e;
    }
  }

  getBooking(bookingCode) {
    const row = this.db.prepare(`SELECT * FROM bookings WHERE booking_code = ?`).get(bookingCode);
    if (!row) {
      const err = new Error(`Booking not found: ${bookingCode}`);
      err.statusCode = 404;
      throw err;
    }
    return {
      bookingCode: row.booking_code,
      matchId: row.match_id,
      match: MATCH_MAP.get(row.match_id) || null,
      seatIndex: row.seat_index,
      blockId: row.block_id,
      standId: row.stand_id,
      seatLabel: row.seat_label,
      rowNum: row.row_num,
      seatNum: row.seat_num,
      gate: row.gate,
      category: row.category,
      priceInr: row.price_inr,
      isSkybox: Boolean(row.is_skybox),
      skyboxId: row.skybox_id,
      fanName: row.fan_name,
      fanEmail: maskEmail(row.fan_email),
      qrPayload: row.qr_payload,
      createdAt: row.created_at,
    };
  }

  close() {
    this.db.close();
  }
}
