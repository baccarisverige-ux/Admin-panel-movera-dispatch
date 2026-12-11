/**
 * Contract v0.18.219 (contract.json#oldPositionOffers; owner chose both A and B after v0.18.218): a driver whose
 * position is old (a parked car whose phone only re-sends its last position) may be asleep, so his automatic Exclusive
 * offer lives DispatchDocument.exclusive.oldPositionSeconds (per zone, whole seconds 5-30, never saved = 8), never
 * longer than the zone's Exclusive time. Admin › Dispatch › Exclusive › "Time to accept with an old position".
 * The server also asks such a driver after a fresh-position driver at a similar distance (0.5 km); that has no setting.
 */
export const OLD_POSITION_SECONDS_DEFAULT = 8;
export const OLD_POSITION_SECONDS_RANGE = { min: 5, max: 30 } as const;

const ok = (value: unknown): value is number => typeof value === "number" && Number.isInteger(value) && value >= OLD_POSITION_SECONDS_RANGE.min && value <= OLD_POSITION_SECONDS_RANGE.max;

/** The stored value; missing or outside the range is the default (the server reads it the same way). */
export function oldPositionSecondsOf(raw: unknown): number {
  return ok(raw) ? raw : OLD_POSITION_SECONDS_DEFAULT;
}

/** What stops a save (the server would answer 400 invalid_document). English, like the other dispatch checks. */
export function oldPositionSecondsIssues(seconds: number | undefined): string[] {
  return seconds === undefined || ok(seconds) ? [] : ["Exclusive: time to accept with an old position must be 5 to 30 whole seconds."];
}

/**
 * The document part: written only when it is not the default or the stored document already has it, so a server
 * before v0.18.219 gets the same document as before.
 */
export function oldPositionSecondsPart(seconds: number | undefined, stored: unknown): { oldPositionSeconds?: number } {
  const value = seconds ?? OLD_POSITION_SECONDS_DEFAULT;
  return value !== OLD_POSITION_SECONDS_DEFAULT || stored !== undefined ? { oldPositionSeconds: value } : {};
}
