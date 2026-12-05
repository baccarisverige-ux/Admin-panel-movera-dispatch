import contractJson from "../../../../contracts/contract.json" with { type: "json" };
import type { ZoneDispatch } from "./model.ts";

/**
 * v0.18.204 (contract.json#livePickupEta.setting; Fable live ETA step 3): DispatchDocument.livePickupEta { on,
 * pollAfterSeconds, staleAfterSeconds, freshFixSeconds } per zone or country Standard, Dispatch › Rides "Live pickup
 * time". Not set = off with the contract defaults; the panel publishes the field only once the admin changed it. The
 * same reading rule as the server (a missing or out-of-range value, or stale not above poll, reads as the defaults).
 */
export type LivePickupEta = { on: boolean; pollAfterSeconds: number; staleAfterSeconds: number; freshFixSeconds: number };
export type LiveEtaField = "pollAfterSeconds" | "staleAfterSeconds" | "freshFixSeconds";
type Range = { min: number; max: number; default: number };
const LP = (contractJson as unknown as { livePickupEta: { cacheSeconds: number; settingRanges: Record<LiveEtaField, Range> }; configDefaults: { livePickupEta: LivePickupEta } });
const RANGES = LP.livePickupEta.settingRanges;
export const LIVE_ETA_DEFAULTS: Readonly<LivePickupEta> = { ...LP.configDefaults.livePickupEta };
export const LIVE_ETA_RANGES: Readonly<Record<LiveEtaField, [number, number]>> = {
  pollAfterSeconds: [RANGES.pollAfterSeconds.min, RANGES.pollAfterSeconds.max],
  staleAfterSeconds: [RANGES.staleAfterSeconds.min, RANGES.staleAfterSeconds.max],
  freshFixSeconds: [RANGES.freshFixSeconds.min, RANGES.freshFixSeconds.max],
};
/** The server keeps the zone's drivers this long (contract.json#livePickupEta.cacheSeconds): the flicker margin. */
export const LIVE_ETA_CACHE_SECONDS: number = LP.livePickupEta.cacheSeconds;
export const LIVE_ETA_FIELDS: readonly LiveEtaField[] = ["pollAfterSeconds", "staleAfterSeconds", "freshFixSeconds"];
export const LIVE_ETA_HELP = "Shows riders a live pickup time on Choose your ride, updated every few seconds from where free cars are right now. It uses distance and a fixed speed, like the price quote, not live traffic.";

/** What the zone uses now: its own setting, else off with the defaults. */
export function livePickupEtaOf(zone: Pick<ZoneDispatch, "livePickupEta">): LivePickupEta {
  return zone.livePickupEta ?? { ...LIVE_ETA_DEFAULTS };
}

const inRange = (k: LiveEtaField, v: unknown): boolean => typeof v === "number" && Number.isInteger(v) && v >= LIVE_ETA_RANGES[k][0] && v <= LIVE_ETA_RANGES[k][1];

/** The document's value, or undefined (not set). Bad values read as the server reads them. */
export function livePickupEtaFromDoc(doc: unknown): ZoneDispatch["livePickupEta"] {
  const raw = (doc as { livePickupEta?: Record<string, unknown> } | null)?.livePickupEta;
  if (typeof raw !== "object" || raw === null || typeof raw["on"] !== "boolean") return undefined;
  const pick = (k: LiveEtaField): number => (inRange(k, raw[k]) ? (raw[k] as number) : LIVE_ETA_DEFAULTS[k]);
  let poll = pick("pollAfterSeconds");
  let stale = pick("staleAfterSeconds");
  if (stale <= poll) [poll, stale] = [LIVE_ETA_DEFAULTS.pollAfterSeconds, LIVE_ETA_DEFAULTS.staleAfterSeconds];
  return { on: raw["on"] as boolean, pollAfterSeconds: poll, staleAfterSeconds: stale, freshFixSeconds: pick("freshFixSeconds") };
}

export const LIVE_ETA_LABEL: Readonly<Record<LiveEtaField, string>> = {
  pollAfterSeconds: "Ask again every",
  staleAfterSeconds: "Stop the pulse after",
  freshFixSeconds: "Newest car position at most",
};

/** What stops a save, per field (the server would answer 400 invalid_document). Nothing when not set. */
export const LIVE_ETA_RANGE_TEXT = "Live pickup time: {0} must be a whole number from {1} to {2} seconds.";
export const LIVE_ETA_PAIR_TEXT = "Live pickup time: stop the pulse after must be greater than ask again every, or the server would use the defaults.";
export const LIVE_ETA_FLICKER_TEXT = "The pulse may flicker: keep stop the pulse after at least {0} s (ask again every + {1} s server cache).";
const fill = (text: string, args: readonly (string | number)[]): string => text.replace(/\{(\d)\}/g, (_, i: string) => String(args[Number(i)]));
export type LiveEtaProblem = { field: LiveEtaField; key: string; args: (string | number)[]; message: string };

export function livePickupEtaProblems(zone: Pick<ZoneDispatch, "livePickupEta">): LiveEtaProblem[] {
  if (!zone.livePickupEta) return [];
  const s = zone.livePickupEta;
  const out: LiveEtaProblem[] = [];
  for (const k of LIVE_ETA_FIELDS) {
    if (inRange(k, s[k])) continue;
    const args = [LIVE_ETA_LABEL[k].toLowerCase(), LIVE_ETA_RANGES[k][0], LIVE_ETA_RANGES[k][1]];
    out.push({ field: k, key: LIVE_ETA_RANGE_TEXT, args, message: fill(LIVE_ETA_RANGE_TEXT, args) });
  }
  if (!out.some((p) => p.field === "pollAfterSeconds" || p.field === "staleAfterSeconds") && s.staleAfterSeconds <= s.pollAfterSeconds) {
    out.push({ field: "staleAfterSeconds", key: LIVE_ETA_PAIR_TEXT, args: [], message: LIVE_ETA_PAIR_TEXT });
  }
  return out;
}

/** A warning only: with stale below poll + the server's cache, the pulse would stop and start between answers. */
export function livePickupEtaWarningArgs(zone: Pick<ZoneDispatch, "livePickupEta">): [number, number] | null {
  const s = zone.livePickupEta;
  if (!s || livePickupEtaProblems(zone).length) return null;
  return s.staleAfterSeconds < s.pollAfterSeconds + LIVE_ETA_CACHE_SECONDS ? [s.pollAfterSeconds + LIVE_ETA_CACHE_SECONDS, LIVE_ETA_CACHE_SECONDS] : null;
}
export function livePickupEtaWarning(zone: Pick<ZoneDispatch, "livePickupEta">): string | null {
  const args = livePickupEtaWarningArgs(zone);
  return args ? fill(LIVE_ETA_FLICKER_TEXT, args) : null;
}

/** A server 400 invalid_document about this setting, put against its field (null when it is about something else). */
export function livePickupEtaServerError(message: string): { field: LiveEtaField; message: string } | null {
  const m = /(livePickupEta\.(pollAfterSeconds|staleAfterSeconds|freshFixSeconds)[^.]*)/.exec(message);
  return m ? { field: m[2] as LiveEtaField, message: m[1]! } : null;
}
