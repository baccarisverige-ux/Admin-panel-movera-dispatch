/**
 * Settings › Features on live: the switches of the rider and driver app documents as each zone is served them. A value
 * this page does not understand is "not read" (null), never the panel's own default. A change touches only the
 * switches the admin set himself.
 */
import { configDiff, type ConfigBook } from "../config/book.ts";
import type { Doc } from "./configDocs.ts";
import type { AppDoc } from "./appDocs.ts";

const RIDER = ["wallet"] as const;
const DRIVER = ["showRating", "showAcceptance", "showCancellation"] as const;
export const FEATURE_IDS: Record<AppDoc, readonly string[]> = { rider_app_config: RIDER, driver_app_config: DRIVER };
/** Per zone: the switches of each app, null = could not be read. */
export type FeatureReads = Record<string, { rider: Record<string, boolean> | null; driver: Record<string, boolean> | null }>;
/** Slice key of the switches of the zones chosen at the top: `configFeatures:Z001,Z002`. */
export const FEATURES_KEY = "configFeatures:";

const isPlain = (value: unknown): value is Doc => typeof value === "object" && value !== null && !Array.isArray(value);

export function featuresOf(doc: AppDoc, document: Doc): Record<string, boolean> | null {
  const stored = document["features"];
  if (!isPlain(stored)) return null;
  const out: Record<string, boolean> = {};
  for (const id of FEATURE_IDS[doc]) {
    // A driver document from before the three switches has only the contract's `performance` (all of them).
    const value = stored[id] ?? (doc === "driver_app_config" ? stored["performance"] : undefined);
    if (typeof value !== "boolean") return null;
    out[id] = value;
  }
  return out;
}

/** `document` with the chosen switches; the same document when it has them already. `pin`: the zone's PIN rule, when known. */
export function patchFeatures(doc: AppDoc, document: Doc, chosen: Readonly<Record<string, boolean>>, pin?: boolean): Doc {
  const was = featuresOf(doc, document);
  if (!was) return document;
  const changed = FEATURE_IDS[doc].filter((id) => chosen[id] !== undefined && chosen[id] !== was[id]);
  if (!changed.length) return document;
  const features = { ...(document["features"] as Doc) };
  for (const id of changed) features[id] = chosen[id];
  if (doc === "driver_app_config") {
    const now = { ...was, ...Object.fromEntries(changed.map((id) => [id, chosen[id]])) } as Record<string, boolean>;
    const performance = DRIVER.some((id) => now[id]);
    if (features["performance"] !== performance) {
      // The switches the document lacks follow `performance`: written out, so that none of them is switched with it.
      for (const id of DRIVER) features[id] = now[id];
      features["performance"] = performance;
    }
  } else if (pin !== undefined) features["pin"] = pin;
  return { ...document, features };
}

/** The switches the admin set: marked by the page, or different from what the page started from. */
export function chosenSwitches(start: ConfigBook, book: ConfigBook): Record<string, boolean> {
  const known: string[] = Object.values(FEATURE_IDS).flat();
  return Object.fromEntries(book.published.switches.filter((item) => known.includes(item.id) && (item.chosen || start.published.switches.some((old) => old.app === item.app && old.id === item.id && old.on !== item.on))).map((item) => [item.id, item.on]));
}

/** What of this publish no document has a place for (plain lines): it is refused, never said to be published. */
export function notSent(start: ConfigBook, book: ConfigBook): string[] {
  const last = book.publications.at(-1);
  if (last?.kind === "scheduled") return last.diff;
  const known: string[] = Object.values(FEATURE_IDS).flat();
  const switches = book.published.switches.map((item) => (known.includes(item.id) ? start.published.switches.find((old) => old.app === item.app && old.id === item.id) ?? item : item));
  // `features.wallet` is the old book-wide copy of the wallet switch.
  return configDiff(start.published, { ...book.published, switches, features: start.published.features });
}

/** After a publish the server has the switches: the book starts again from what the page started from. */
export function sentBook(start: ConfigBook, book: ConfigBook): ConfigBook {
  const reset = <T extends ConfigBook["draft"]>(draft: T): T => ({ ...draft, switches: structuredClone(start.published.switches), features: { ...start.published.features } });
  return { ...book, draft: reset(book.draft), published: reset(book.published), history: book.history.map(reset) };
}
