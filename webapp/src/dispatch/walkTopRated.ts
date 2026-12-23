import contract from "../../../contracts/contract.json" with { type: "json" };

/**
 * Owner decision 180, Rule 0 (leading 11:30; contract 0.18.257, D's names). Per zone in the rider document, Dispatch ›
 * Safety:
 * - RiderAppConfig.walkToPickup { on, maxMeters }: the new Set pickup screen shows the way to walk to a saved pickup and
 *   the minutes (GET /trips/{tripId}/pickup-walk); maxMeters 100–5000 whole meters. Default on, 2000 m.
 * - RiderAppConfig.topRatedRow { on }: the top-rated drivers row and its page (point 22, no rating rule). Default on.
 * The same reading rules as the server: absent (an older server) or a bad value = the default.
 */
export type WalkToPickup = { on: boolean; maxMeters: number };
export type TopRatedRow = { on: boolean };
export const WALK_MIN_METERS = 100;
export const WALK_MAX_METERS = 5000;

const D = contract.configDefaults as unknown as { walkToPickupOn?: boolean; walkToPickupMaxMeters?: number; topRatedRowOn?: boolean };
const validMeters = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v) && v >= WALK_MIN_METERS && v <= WALK_MAX_METERS;
const DEFAULT_WALK: WalkToPickup = { on: typeof D.walkToPickupOn === "boolean" ? D.walkToPickupOn : true, maxMeters: validMeters(D.walkToPickupMaxMeters) ? D.walkToPickupMaxMeters : 2000 };
const DEFAULT_TOP: TopRatedRow = { on: typeof D.topRatedRowOn === "boolean" ? D.topRatedRowOn : true };

export const walkToPickupDefault = (): WalkToPickup => ({ ...DEFAULT_WALK });
export const topRatedRowDefault = (): TopRatedRow => ({ ...DEFAULT_TOP });

export function walkToPickupOf(raw: unknown): WalkToPickup {
  const v = (typeof raw === "object" && raw !== null ? raw : {}) as { on?: unknown; maxMeters?: unknown };
  return { on: typeof v.on === "boolean" ? v.on : DEFAULT_WALK.on, maxMeters: validMeters(v.maxMeters) ? v.maxMeters : DEFAULT_WALK.maxMeters };
}

export function topRatedRowOf(raw: unknown): TopRatedRow {
  const on = (typeof raw === "object" && raw !== null ? (raw as { on?: unknown }).on : undefined);
  return { on: typeof on === "boolean" ? on : DEFAULT_TOP.on };
}
