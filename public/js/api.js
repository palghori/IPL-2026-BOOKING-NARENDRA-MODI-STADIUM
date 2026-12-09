/**
 * REST client for Narendra Modi Stadium Booking Backend
 */

async function requestJson(url, options = {}) {
  const res = await fetch(url, {
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
    ...options,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `Request failed (${res.status})`);
  }
  return data;
}

export function fetchMatches() {
  return requestJson('/api/matches');
}

export function fetchMatchSummary(matchId) {
  return requestJson(`/api/matches/${encodeURIComponent(matchId)}/summary`);
}

export function fetchTakenSeats(matchId, { compact = true } = {}) {
  const qs = compact ? '?compact=1' : '';
  return requestJson(`/api/matches/${encodeURIComponent(matchId)}/seats-taken${qs}`);
}

export function fetchBlockSeats(matchId, blockId) {
  return requestJson(`/api/matches/${encodeURIComponent(matchId)}/blocks/${encodeURIComponent(blockId)}/seats`);
}

export function holdSeat(matchId, seatIndex, holdToken) {
  return requestJson(`/api/matches/${encodeURIComponent(matchId)}/holds`, {
    method: 'POST',
    body: JSON.stringify({ seatIndex, holdToken }),
  });
}

export function releaseSeatHold(matchId, seatIndex, holdToken) {
  const qs = holdToken ? `?holdToken=${encodeURIComponent(holdToken)}` : '';
  return requestJson(`/api/matches/${encodeURIComponent(matchId)}/holds/${seatIndex}${qs}`, {
    method: 'DELETE',
  });
}

export function confirmBooking(matchId, payload) {
  return requestJson(`/api/matches/${encodeURIComponent(matchId)}/bookings`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function lookupBooking(bookingCode) {
  return requestJson(`/api/bookings/${encodeURIComponent(bookingCode)}`);
}
