import { isLiveData } from "../live/realData.ts";
import type { FeatureEntry } from "./featureIndex.ts";
import type { ZoneDispatch } from "./rules/model.ts";

/**
 * Settings the live page does not show (owner 2026-12-25: "hide the dead settings ... nothing deleted"): no document
 * the admin publishes carries them, or no server and no app reads them. Only the page changes: the stored values, the
 * types and every document stay as they are. The demo and the tests keep the rows (as the Alerts tab, RulesView).
 *
 * To show one again: remove its entry here.
 */
export type HiddenSetting = {
  id: string;
  /** Why it is not shown. */
  why: string;
  /** Where the value is stored, from the zone's rules ("safety.womenOnly"; a part name alone = all of it). */
  paths: readonly string[];
  /** Rows of "All features" that lead to it. */
  features?: readonly string[];
};

export const HIDDEN_SETTINGS = [
  { id: "checks", why: "Lowest rating, over the cancel rate limit, do not match, women-only: in no document, checked by nobody.", paths: ["safety"], features: ["checks"] },
  { id: "smart-waiting", why: "Collecting requests before matching: in no document.", paths: ["batching"], features: ["smart-waiting"] },
  { id: "favourite-wait", why: "The dispatch document's favourite part has on and maxKm only.", paths: ["favourite.waitSec"] },
  { id: "extras", why: "Child seat, pet, wheelchair, luggage and the switch and badge of Long trip: in no document. Long trip from (longTripKm) is sent and stays.", paths: ["extras"] },
  { id: "stop-fee", why: "The price of a stop is Pricing's; this one is in no document.", paths: ["stops.perStop"] },
  { id: "driver-cancel", why: "Search again and the lower commission after a driver cancels: in no document.", paths: ["driverCancel"], features: ["driver-cancel"] },
  { id: "rider-cancel-priority", why: "The next nearby request first after a rider cancels: in no document.", paths: ["riderCancel.priority", "riderCancel.priorityMin"] },
  { id: "airport-queue", why: "The airport queue of this tab is in no document; the real queue area is in Zones.", paths: ["airport"], features: ["airport-queue"] },
  { id: "going-home", why: "In no document; Destination mode is the real one.", paths: ["goingHome"], features: ["going-home"] },
  { id: "fairness", why: "Boost, cap per hour and pause after skips: in no document.", paths: ["fairness"], features: ["fairness"] },
  { id: "saying-no", why: "Counting and pause after a no: in no document. Go offline automatically (autoOffline) is the real one.", paths: ["decline"], features: ["saying-no"] },
  { id: "home-popup-choices", why: "Who sees the Home popup and what a closed popup does: in no document. The popup and its minutes are sent and stay.", paths: ["reservation.homePopupTo", "reservation.popupClosedExclusive"] },
  { id: "exclusive-switch", why: "The switch is in no document; the minutes (exclusiveBeforeMin) are sent, the driver app uses them, and they stay.", paths: ["reservation.toExclusive"] },
  { id: "radar-step", why: "The switch is in no document; the minutes (radarBeforeMin) are sent as stored, but nobody reads them.", paths: ["reservation.toRadar", "reservation.radarBeforeMin"] },
  { id: "after-driver-cancel", why: "onDriverCancel is sent as stored, but nobody reads it.", paths: ["reservation.onDriverCancel"] },
  { id: "running-late", why: "The late warning and the arrival watch are sent as stored, but nothing acts on them. The offline minutes (lateBackupAfterMin) are read by the server and stay.", paths: ["reservation.lateWarn", "reservation.lateEta"] },
  { id: "badges-look", why: "Riders › Promotions › Badges & look (no value of the zone's rules): not in the contract, and its two server paths do not exist.", paths: [] },
  { id: "fixed-routes", why: "Pricing's fixed routes (the pricing book, not the zone's rules): sent as stored in the pricing document, but no ride gets this price.", paths: [] },
  { id: "cancel-rate", why: "The country's cancel rate limit: in no document, used only by the checks above.", paths: [], features: ["cancel-rate"] },
] as const satisfies readonly HiddenSetting[];

export type HiddenSettingId = (typeof HIDDEN_SETTINGS)[number]["id"];

/** True when the page must not show this setting: on the live page only. */
export function isHidden(id: HiddenSettingId): boolean {
  return isLiveData() && HIDDEN_SETTINGS.some((item) => item.id === id);
}

const PATHS: readonly string[] = HIDDEN_SETTINGS.flatMap((item) => item.paths);
const FEATURES = new Set<string>((HIDDEN_SETTINGS as readonly HiddenSetting[]).flatMap((item) => item.features ?? []));

/** A stored value that is not shown, so a change of it is not listed or counted. */
export function isHiddenPath(path: string): boolean {
  return isLiveData() && PATHS.some((hidden) => path === hidden || path.startsWith(`${hidden}.`));
}

/** Rows of "All features" that lead to a card with fewer settings on live: their words there. */
const LIVE_WORDS: Record<string, { phrase?: string; keywords?: string; card?: string }> = {
  "special-requests": { phrase: "Long trip from", card: "Long trip from" },
  stops: { keywords: "max stops" },
  "resv-running-late": { phrase: "Offline driver loses the ride", keywords: "offline backup leave now" },
};

/** "All features" without the rows whose setting is not shown. */
export function shownFeatures(list: readonly FeatureEntry[]): readonly FeatureEntry[] {
  if (!isLiveData()) return list;
  return list.filter((entry) => !FEATURES.has(entry.id)).map((entry) => {
    const words = LIVE_WORDS[entry.id];
    if (!words) return entry;
    const { card, ...text } = words;
    return { ...entry, ...text, ...(card && "dispatch" in entry ? { dispatch: { ...entry.dispatch, card } } : {}) };
  });
}

type Part = Record<string, unknown>;

/**
 * `next` with the hidden values of `own`: what a copy, a preset or a publish may not change without the admin seeing it.
 * `own` is the zone's own rules (or what is live). The demo gets `next` as it is.
 */
export function keepHidden(next: ZoneDispatch, own: ZoneDispatch): ZoneDispatch {
  if (!isLiveData()) return next;
  const out = structuredClone(next) as unknown as Part;
  for (const path of PATHS) {
    const keys = path.split(".");
    const last = keys.pop()!;
    let to: Part | undefined = out;
    let from: Part | undefined = own as unknown as Part;
    for (const key of keys) {
      to = to?.[key] as Part | undefined;
      from = from?.[key] as Part | undefined;
    }
    if (!to || !from) continue;
    if (from[last] === undefined) delete to[last];
    else to[last] = structuredClone(from[last]);
  }
  return out as unknown as ZoneDispatch;
}

/** The zone as the checks and previews of the live page see it: a hidden setting is off, so it can neither stop a publish nor show in a preview. */
export function shownZone(zone: ZoneDispatch): ZoneDispatch {
  if (!isLiveData()) return zone;
  return {
    ...zone,
    safety: { ...zone.safety, minRating: false, maxCancel: false, doNotMatch: false, womenOnly: false },
    batching: { ...zone.batching, on: false },
    // The driver's offer marks a long trip by its km alone.
    extras: zone.extras.map((extra) => ({ ...extra, on: extra.id === "long_trip", badge: extra.id === "long_trip" })),
    stops: { ...zone.stops, perStop: 0 },
    driverCancel: { ...zone.driverCancel, on: false },
    riderCancel: { ...zone.riderCancel, priority: false },
    airport: { ...zone.airport, on: false },
    goingHome: { ...zone.goingHome, on: false },
    fairness: { ...zone.fairness, idleBoost: false, hourCap: false, skipPause: false },
    decline: { ...zone.decline, on: false },
    // The Exclusive minutes count whatever the hidden switch says; there is no Radar step.
    reservation: { ...zone.reservation, homePopupTo: "list", popupClosedExclusive: false, toExclusive: true, toRadar: false, onDriverCancel: "byTime", lateWarn: false, lateEta: { ...zone.reservation.lateEta, on: false } },
  };
}
