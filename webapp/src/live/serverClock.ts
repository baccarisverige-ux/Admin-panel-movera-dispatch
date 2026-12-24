/**
 * LOC-7 (rider-location PLAN.md, admin part): ages on the live card are counted by the SERVER's clock, never by the
 * admin's own computer clock (which can be minutes or hours off). Each GET /admin/live/drivers answer carries
 * serverTime; the gap between it and this computer's clock at that moment is kept, and serverNow() is this computer's
 * clock moved by that gap. Before any answer (or after one without a valid serverTime) the gap is 0: as before.
 */
let gapMs = 0;

/** The server's time of an answer just received (an ISO time); an invalid or missing one changes nothing. */
export function noteServerTime(serverTime: string | null | undefined, receivedAt: number = Date.now()): void {
  const server = typeof serverTime === "string" ? Date.parse(serverTime) : Number.NaN;
  if (Number.isFinite(server)) gapMs = server - receivedAt;
}

/** Now, by the server's clock (as far as the last answer told). */
export function serverNow(): number {
  return Date.now() + gapMs;
}

/** Tests only: back to "no answer yet". */
export function resetServerClock(): void {
  gapMs = 0;
}
