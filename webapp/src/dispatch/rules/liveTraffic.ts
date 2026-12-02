import contractJson from "../../../../contracts/contract.json" with { type: "json" };
import type { ZoneDispatch } from "./model.ts";

/**
 * v0.18.163 (contract.json#liveTraffic.setting / recall; owner 2026-11-25 "Google trafic réel", then "the cheapest
 * method, about 2 Google calls per trip"): DispatchDocument.liveTraffic { on, offRouteMeters, offRouteSeconds,
 * behindMinutes } per zone or country Standard. Not set = the country's default (on for SE and FR, off elsewhere) and
 * the default thresholds; the panel publishes the field only once the admin changed it (an untouched zone republishes
 * the same document).
 */
type Recall = { offRouteMeters: number; offRouteSeconds: number; behindMinutes: number };
const LT = (contractJson as unknown as { liveTraffic: { defaultOnCountries: string[]; recall: { defaults: Recall; ranges: Record<keyof Recall, [number, number]> } } }).liveTraffic;
export const LIVE_TRAFFIC_DEFAULT_ON: readonly string[] = LT.defaultOnCountries;
export const RECALL_DEFAULTS: Readonly<Recall> = LT.recall.defaults;
export const RECALL_RANGES: Readonly<Record<keyof Recall, [number, number]>> = LT.recall.ranges;
/**
 * v0.18.171 (contract.json#googleRoadLines.setting; owner 2026-11-27 "Google on key screens", cap 4 calls per trip
 * including the quote): DispatchDocument.liveTraffic.roadLines { on, maxCallsPerTrip }. Not set: on follows
 * liveTraffic.on, maxCallsPerTrip 20 (Fable round 6: the safety ceiling, 10..50). The admin itself makes no Google call.
 */
/** route-eta-2026-12-01 (owner 2026-12-01 "More Google calls"): re-routes per trip (0..20, default 8), under the safety ceiling maxCallsPerTrip. */
export type RoadLines = { on: boolean; maxCallsPerTrip: number; reroutesPerTrip?: number };
export const REROUTES_RANGE: readonly [number, number] = [0, 20];
export const REROUTES_DEFAULT = 8;
export const reroutesOf = (rl: RoadLines): number => rl.reroutesPerTrip ?? REROUTES_DEFAULT;
export const clampReroutes = (v: number): number => Math.min(REROUTES_RANGE[1], Math.max(REROUTES_RANGE[0], Math.round(v)));
const reroutesInRange = (v: unknown): number | undefined => (typeof v === "number" && Number.isInteger(v) && v >= REROUTES_RANGE[0] && v <= REROUTES_RANGE[1] ? v : undefined);
/** Fable round 6 (contract.json#googleRoadLines.setting): the trip's safety ceiling on all Google calls, 10..50, default 20. */
export const ROAD_LINES_MAX_CALLS: readonly [number, number] = [10, 50];
export const ROAD_LINES_DEFAULT_MAX_CALLS = 20;
export type LiveTraffic = { on: boolean; roadLines?: RoadLines } & Recall;

/** What the zone's road lines use now: its own value, else on = live traffic on, at most 4 calls. */
export function roadLinesOf(lt: Pick<LiveTraffic, "on" | "roadLines">): RoadLines {
  return lt.roadLines ?? { on: lt.on, maxCallsPerTrip: ROAD_LINES_DEFAULT_MAX_CALLS };
}

/** Fable round 7: a stored value outside 10..50 (an old 1-4 included) reads as the default ceiling 20. */
const callsInRange = (v: unknown): number => (typeof v === "number" && Number.isInteger(v) && v >= ROAD_LINES_MAX_CALLS[0] && v <= ROAD_LINES_MAX_CALLS[1] ? v : ROAD_LINES_DEFAULT_MAX_CALLS);

/** Clamps an admin entry of the safety ceiling into 10..50. */
export const clampCallsPerTrip = (v: number): number => Math.min(ROAD_LINES_MAX_CALLS[1], Math.max(ROAD_LINES_MAX_CALLS[0], Math.round(v)));

export const liveTrafficDefault = (country: string | null | undefined): boolean => country != null && LIVE_TRAFFIC_DEFAULT_ON.includes(country);

/** What the zone uses now: its own setting, else the country default with the default thresholds. */
export function liveTrafficOf(zone: Pick<ZoneDispatch, "liveTraffic">, country: string | null | undefined): LiveTraffic {
  return zone.liveTraffic ?? { on: liveTrafficDefault(country), ...RECALL_DEFAULTS };
}

const inRange = (k: keyof Recall, v: unknown): number => {
  const [lo, hi] = RECALL_RANGES[k];
  return typeof v === "number" && Number.isFinite(v) && v >= lo && v <= hi ? v : RECALL_DEFAULTS[k];
};

/** The document's value, or undefined (not set: the country default). */
export function liveTrafficFromDoc(doc: unknown): ZoneDispatch["liveTraffic"] {
  const lt = (doc as { liveTraffic?: Record<string, unknown> } | null)?.liveTraffic;
  if (typeof lt?.["on"] !== "boolean") return undefined;
  const rl = lt["roadLines"] as Record<string, unknown> | undefined;
  const roadLines = rl && typeof rl === "object" ? { roadLines: { on: typeof rl["on"] === "boolean" ? (rl["on"] as boolean) : (lt["on"] as boolean), maxCallsPerTrip: callsInRange(rl["maxCallsPerTrip"]), ...(reroutesInRange(rl["reroutesPerTrip"]) !== undefined ? { reroutesPerTrip: reroutesInRange(rl["reroutesPerTrip"]) } : {}) } } : {};
  return { ...roadLines, on: lt["on"] as boolean, offRouteMeters: inRange("offRouteMeters", lt["offRouteMeters"]), offRouteSeconds: inRange("offRouteSeconds", lt["offRouteSeconds"]), behindMinutes: inRange("behindMinutes", lt["behindMinutes"]) };
}
