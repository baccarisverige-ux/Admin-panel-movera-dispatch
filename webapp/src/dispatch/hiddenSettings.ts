import { isLiveData } from "../live/realData.ts";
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
] as const satisfies readonly HiddenSetting[];

export type HiddenSettingId = (typeof HIDDEN_SETTINGS)[number]["id"];

/** True when the page must not show this setting: on the live page only. */
export function isHidden(id: HiddenSettingId): boolean {
  return isLiveData() && HIDDEN_SETTINGS.some((item) => item.id === id);
}

const PATHS: readonly string[] = HIDDEN_SETTINGS.flatMap((item) => item.paths);
const FEATURES = new Set<string>(HIDDEN_SETTINGS.flatMap((item) => item.features ?? []));

/** A stored value that is not shown, so a change of it is not listed or counted. */
export function isHiddenPath(path: string): boolean {
  return isLiveData() && PATHS.some((hidden) => path === hidden || path.startsWith(`${hidden}.`));
}

/** "All features" without the rows whose setting is not shown. */
export function shownFeatures<T extends { id: string }>(list: readonly T[]): readonly T[] {
  return isLiveData() ? list.filter((entry) => !FEATURES.has(entry.id)) : list;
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
  return { ...zone, safety: { ...zone.safety, minRating: false, maxCancel: false, doNotMatch: false, womenOnly: false } };
}
