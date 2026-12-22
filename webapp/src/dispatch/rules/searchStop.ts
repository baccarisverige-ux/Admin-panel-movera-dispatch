import contract from "../../../../contracts/contract.json" with { type: "json" };

/**
 * The search limit (owner 2026-12-22, contract.json#dispatch.searchStop, v0.18.232), DispatchDocument.searchStopAfterMin: a
 * ride "now" with no driver ends by itself this many minutes after its search started. Whole minutes, 5 to 120, default 15.
 */
const { min, max, default: standard } = contract.dispatch.searchStop;
export const SEARCH_STOP = { min, max, default: standard };

export const isSearchStop = (value: unknown): value is number => typeof value === "number" && Number.isInteger(value) && value >= SEARCH_STOP.min && value <= SEARCH_STOP.max;

/** searchStop.nearbyStep: "No driver nearby" set at or after the limit never shows (the search ended first). A hint only, never a refusal. */
export const nearbyNeverShown = (zone: { searchStopAfterMin: number; noDriverNearby: { on: boolean; afterSec: number } }): boolean =>
  zone.noDriverNearby.on && zone.noDriverNearby.afterSec >= zone.searchStopAfterMin * 60;
