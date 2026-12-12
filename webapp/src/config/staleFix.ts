import { tr } from "../i18n/core.ts";

/**
 * Contract v0.18.218 (contract.json#staleFix; owner "A: stay visible", default 20 min): a driver app in the background on
 * a phone that stands still sends its last position again (GeoFix.resentAt). Such a position of a car that stands still
 * counts for the rider's nearby cars and for dispatch for CountryRules.staleFixMaxMinutes (COUNTRY STANDARD only,
 * whole minutes 5-60, never saved = 20). Admin › Pricing › Tips & limits › card "Parked cars with an old position".
 * The live maps show "Old position · measured X min ago" from LiveDriver.oldPosition / positionAgeSeconds.
 */
export const STALE_FIX_DEFAULT = 20;
export const STALE_FIX_RANGE = { min: 5, max: 60 } as const;

const ok = (value: unknown): value is number => typeof value === "number" && Number.isInteger(value) && value >= STALE_FIX_RANGE.min && value <= STALE_FIX_RANGE.max;

/** The stored value; missing or outside the range is the default (the server reads it the same way). */
export function staleFixMinutesOf(raw: unknown): number {
  return ok(raw) ? raw : STALE_FIX_DEFAULT;
}

/** What stops a save (the server would answer 400 invalid_document). */
export function staleFixIssues(name: string, minutes: number): string[] {
  return ok(minutes) ? [] : [tr("{0} Old position of a parked car: must be a whole number of minutes from {1} to {2}.", [name, STALE_FIX_RANGE.min, STALE_FIX_RANGE.max])];
}

/** The save dialog line when the minutes change. */
export function staleFixLines(before: number, after: number): string[] {
  return before === after ? [] : [tr("Old position of a parked car counts for: {0} min → {1} min", [before, after])];
}

/**
 * Written only when it is not the default or the stored document already has it, so a server older than v0.18.218
 * still takes the save unchanged.
 */
export function staleFixPart(minutes: number | undefined, stored: unknown): { staleFixMaxMinutes?: number } {
  if (minutes === undefined) return stored === undefined ? {} : { staleFixMaxMinutes: stored as number };
  return minutes !== STALE_FIX_DEFAULT || stored !== undefined ? { staleFixMaxMinutes: minutes } : {};
}

/** The whole minutes since the shown point was measured when the server marks it old (LiveDriver.oldPosition), else null. */
export function oldPositionMinutes(live: { oldPosition?: boolean; positionAgeSeconds?: number } | null | undefined): number | null {
  if (!live || live.oldPosition !== true || typeof live.positionAgeSeconds !== "number" || !Number.isFinite(live.positionAgeSeconds)) return null;
  return Math.max(0, Math.floor(live.positionAgeSeconds / 60));
}

/** "Old position · measured 7 min ago", or null when the position is not old. */
export function oldPositionText(minutes: number | null | undefined): string | null {
  return minutes === null || minutes === undefined ? null : tr("Old position · measured {0} min ago", [minutes]);
}
