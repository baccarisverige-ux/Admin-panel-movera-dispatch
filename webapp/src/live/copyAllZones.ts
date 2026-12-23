import contractJson from "../../../contracts/contract.json" with { type: "json" };
import { tr, trx } from "../i18n/core.ts";
import { longRideRefusalText } from "../dispatch/longRide.ts";
import { marketOfZone, zoneById } from "../markets/markets.ts";
import { countryOfStandard, liveDocumentOf, OWNED, RIDER_ALWAYS, savePublish, savePublishLive, standardKey, unpublishedKeys, withOwned, writePaths, zoneFacts, type ConfigDocName, type ConfigHttp, type Doc, type Draft, type HistoryEntry } from "./configDocs.ts";

/**
 * G3-D8 (owner: "Keep each zone own setting and add copy all zone botton") and ledger L-COPY-ALL-ZONES (2026-12-22: ALL
 * zone dispatch settings, also the search limit and the offer that comes back): the settings of the zone or Standard
 * being viewed go to every other zone of its country and are published. Three documents: the Dispatch rules, the
 * riders' and the drivers' app settings. Each zone keeps documents of its own (never set back to the Standard).
 *
 * Never copied, each zone keeps its own:
 * - Card & Apple Pay and its debt tries (Fable 2 follow-up A): the drivers' value stays equal to what the zone's riders
 *   are served, so a copy never turns card on and the two documents always agree;
 * - the long ride (job 21: the owner's yes is per zone);
 * - the neighbour zones (a list of zones around THIS zone), and prices and the waiting money (pricing).
 */
const ZONE_OWN = { rider: ["cardPayments", "cardDebtRetry"], driver: ["cardPayments", "longRide"], dispatch: ["neighbours"] } as const;
const without = (keys: readonly string[], own: readonly string[]) => [...new Set(keys)].filter((key) => !own.includes(key));
const RIDER_KEYS = without(OWNED.dispatch.rider, ZONE_OWN.rider);
const DRIVER_KEYS = without([...OWNED.dispatch.driver, ...OWNED.settings.driver, ...OWNED.content.driver], ZONE_OWN.driver);

/** What the question lists (StandardBar): the texts are keys of the dictionaries. */
export const COPIED_LIST = [
  "Dispatch rules: Modes, Best driver, Radar, Exclusive, Search limit, Coming back to a driver, Rider waiting, Raise price and Upgrade offer",
  "For riders and drivers: Booking, Cancel rules and fees, Waiting and stops, PIN, Share trip, Live location, Reservations, Driving limits, Ride Check, Destination and next trips",
  "Driver app: switches, app version, texts and notices",
  "Not copied, each zone keeps its own: Neighbour zones, Card & Apple Pay and its debt tries, Long ride and prices",
  "A Dispatch draft that is not published is not copied",
  "A zone that uses the Standard gets settings of its own when you copy from another zone",
  "The drivers' settings of every zone become the zone's own",
] as const;

/** The three documents in the admin's words (existing dictionary keys). */
const DOC_LABEL = { dispatch: "Dispatch rules", rider_app_config: "Rider app", driver_app_config: "Driver app" } as const;
const COPY_DOCS = ["dispatch", "rider_app_config", "driver_app_config"] as const;

/** K order 2 (L-COPY-ZONES-DRAFT): the publish note, kept in English on the server; History shows it in the admin's language. */
export const COPIED_NOTE = "Copied from {0}" as const;
/** K order 1: the question's line about drafts that the copy throws away. */
export const DRAFTS_THROWN_AWAY = "Changes that are saved but not published will be thrown away in: {0}." as const;
/** K order 3: the zone that was being written when the copy stopped. */
export const HALF_DONE = "{0} is half done: new settings in {1}; not in {2}." as const;

/** The source's driver settings hold changes that no driver has: nothing is copied. */
export const DRIVER_DRAFT_FIRST = "Publish or discard the driver settings draft of {0} first.";

const KEPT = (contractJson as unknown as { configDocs: { keptKeys: Record<string, unknown> } }).configDocs.keptKeys;
const hasPath = (doc: Doc | null | undefined, path: string): boolean => {
  let at: unknown = doc;
  for (const part of path.split(".")) {
    if (typeof at !== "object" || at === null || !(part in at)) return false;
    at = (at as Doc)[part];
  }
  return true;
};
/**
 * configDocs.keptKeys: the server keeps such a value when a save leaves it out. A value the source does not have must
 * be named to go away, else the zone would keep its old one and not be the same.
 */
function keysToRemove(doc: ConfigDocName, stored: Doc | null | undefined, sent: Doc, parts?: readonly string[]): string[] {
  const kept = Array.isArray(KEPT[doc]) ? (KEPT[doc] as string[]) : [];
  return kept.filter((path) => (!parts || parts.includes(path.split(".")[0]!)) && hasPath(stored, path) && !hasPath(sent, path));
}

/** `document` without Card & Apple Pay. */
function withoutCard(document: Doc): Doc {
  const { cardPayments: _source, ...rest } = document;
  void _source;
  return rest;
}

/** Card & Apple Pay of a driver document set to the value the zone's riders get (absent there = absent here). */
export function withRiderCard(document: Doc, card: unknown): Doc {
  const next = withoutCard(document);
  return card === undefined ? next : { ...next, cardPayments: structuredClone(card) };
}

/** The Dispatch rules of `source` as the zone's own document. */
function dispatchFor(id: string, source: Doc, target: Served): Doc {
  const facts = zoneFacts(id);
  const was = target.draft?.document;
  const next: Doc = { ...structuredClone(source), version: was?.["version"] ?? 1, publishedAt: was?.["publishedAt"] ?? new Date(0).toISOString(), zoneId: id, country: facts.country, timeZone: was?.["timeZone"] ?? facts.timeZone };
  delete next["usesStandard"];
  for (const key of ZONE_OWN.dispatch) {
    if (key in target.live) next[key] = structuredClone(target.live[key]);
    else delete next[key];
  }
  return next;
}

/** One document of a zone: its draft row (null = none on the server) and what is served LIVE today. */
type Served = { draft: Draft | null; live: Doc };

export type CopyDeps = {
  http: ConfigHttp;
  targets: (sourceId: string) => string[];
  draft: (doc: ConfigDocName, id: string, fresh?: boolean) => Promise<Draft | null>;
  isUnknown: (id: string) => boolean;
  published: (doc: ConfigDocName, id: string) => Promise<Doc | null>;
  requireServerFor: (driver: Doc | null, id: string) => Promise<void>;
  /** The zone's document was written: forget the read, it has settings of its own and nothing waits. */
  written: (doc: ConfigDocName, id: string) => void;
};

/**
 * What the zone's people are SERVED: its own LIVE (published) document, else (on the Standard, or never published its
 * own) the Standard's. Never a draft (an unpublished draft is what nobody gets). null = the server has none.
 */
async function servedOf(deps: CopyDeps, doc: ConfigDocName, id: string): Promise<Served | null> {
  const country = countryOfStandard(id) ?? marketOfZone(id)?.id;
  const draft = await deps.draft(doc, id, true);
  if (deps.isUnknown(id) || !country) return null;
  const own = draft && !draft.usesStandard ? await deps.published(doc, id) : null;
  const live = own ?? (await deps.published(doc, standardKey(country)));
  // Nothing was ever published: the server's first document (version 1) is what is served.
  const first = draft && draft.version <= 1 ? draft.document : null;
  return live || first ? { draft, live: (live ?? first)! } : null;
}

type Target = { id: string; rider: Served; dispatch: Served; driver: Served };
const nameOf = (id: string) => zoneById(id)?.name ?? id;

/** Reads everything first; a zone that cannot be read in full gets nothing and is named. */
async function readTargets(deps: CopyDeps, sourceId: string): Promise<{ zones: Target[]; skipped: string[]; unread: string[] }> {
  const zones: Target[] = [];
  const skipped: string[] = [];
  // L-COPY-ZONES-UNCHECKED: zones whose read failed (not those with nothing served): their drafts are not known.
  const unread: string[] = [];
  for (const id of deps.targets(sourceId).filter((zone) => !deps.isUnknown(zone))) {
    try {
      const driver = await servedOf(deps, "driver_app_config", id);
      if (deps.isUnknown(id)) continue; // a zone the server does not have is not written
      // Fable 2 follow-up E2: riders that cannot be read are never given the Standard's card value in their place.
      const rider = await servedOf(deps, "rider_app_config", id);
      const dispatch = await servedOf(deps, "dispatch", id);
      if (driver && rider && dispatch) zones.push({ id, rider, dispatch, driver });
      else skipped.push(nameOf(id));
    } catch {
      skipped.push(nameOf(id));
      unread.push(nameOf(id));
    }
  }
  return { zones, skipped, unread };
}

type Fill = (text: string, values?: readonly (string | number)[]) => string;
/** A zone's own draft that holds changes its people do not get: the copy writes over it. */
const waits = (served: Served) => Boolean(served.draft && !served.draft.usesStandard && unpublishedKeys(served.draft.document, served.live).length);
const servedOfDoc = (zone: Target, doc: (typeof COPY_DOCS)[number]): Served => (doc === "dispatch" ? zone.dispatch : doc === "rider_app_config" ? zone.rider : zone.driver);

export type WaitingDraft = { zoneId: string; zone: string; docs: (typeof COPY_DOCS)[number][] };

/** K order 1: every target zone with a waiting draft, and in which of the three documents. Reads only. */
export async function waitingDrafts(deps: CopyDeps, sourceId: string): Promise<WaitingDraft[]> {
  const { zones, unread } = await readTargets(deps, sourceId);
  // L-COPY-ZONES-UNCHECKED: a zone that could not be read is not "no drafts": the check fails, and the question asks
  // for a second clear yes before anything is copied.
  if (unread.length) throw new Error(`Not checked: ${unread.join(", ")}`);
  return zones.map((zone) => ({ zoneId: zone.id, zone: nameOf(zone.id), docs: COPY_DOCS.filter((doc) => waits(servedOfDoc(zone, doc))) })).filter((zone) => zone.docs.length > 0);
}

/** The question's line; null when no zone has a waiting draft. */
export function waitingDraftsLine(found: readonly WaitingDraft[], t: Fill): string | null {
  if (!found.length) return null;
  return t(DRAFTS_THROWN_AWAY, [found.map((zone) => `${zone.zone} (${zone.docs.map((doc) => t(DOC_LABEL[doc])).join(", ")})`).join(", ")]);
}

/** History: the copy's note in the admin's language; any other note as it was written. */
export function copiedNoteText(note: string, t: Fill): string {
  const copied = /^Copied from (.+)$/.exec(note);
  return copied ? t(COPIED_NOTE, [copied[1]!]) : note;
}

type DraftCheck = { state: "checking" } | { state: "done"; zones: WaitingDraft[] } | { state: "failed" };
/** The question's check, per source zone: the live panel registers the reader (the demo has none: nothing is shown). */
export const copyDrafts = (() => {
  let reader: ((sourceId: string) => Promise<WaitingDraft[]>) | null = null;
  const states = new Map<string, DraftCheck>();
  const running = new Map<string, Promise<WaitingDraft[]>>();
  const listeners = new Set<() => void>();
  const changed = () => listeners.forEach((listener) => listener());
  return {
    register(read: ((sourceId: string) => Promise<WaitingDraft[]>) | null) {
      reader = read;
      states.clear();
      running.clear();
      changed();
    },
    /** Reads again (the question asks each time it opens); two asks at once share one read. */
    check(sourceId: string): Promise<WaitingDraft[]> {
      const read = reader;
      if (!read) return Promise.resolve([]);
      const already = running.get(sourceId);
      if (already) return already;
      states.set(sourceId, { state: "checking" });
      changed();
      const out = read(sourceId).then(
        (zones) => {
          if (reader === read) states.set(sourceId, { state: "done", zones });
          return zones;
        },
        (error: unknown) => {
          if (reader === read) states.set(sourceId, { state: "failed" });
          throw error;
        },
      ).finally(() => {
        running.delete(sourceId);
        changed();
      });
      running.set(sourceId, out);
      return out;
    },
    get(sourceId: string): DraftCheck | undefined {
      return states.get(sourceId);
    },
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
})();

export async function copyToAllZones(deps: CopyDeps, sourceId: string): Promise<string> {
  const { http } = deps;
  if (!(countryOfStandard(sourceId) ?? marketOfZone(sourceId))) throw new Error("Choose a zone first.");
  const unread = (error?: unknown) => new Error(tr("Nothing was copied: the live settings of {0} could not be read. Try again.", [nameOf(sourceId)]), { cause: error });
  const [driver, rider, rules] = await Promise.all((["driver_app_config", "rider_app_config", "dispatch"] as const).map((doc) => servedOf(deps, doc, sourceId))).catch((error: unknown) => {
    throw unread(error);
  });
  if (!driver || !rider || !rules) throw unread();
  // Only what is live is copied: a waiting driver settings draft is decided first (Fable 1, 2026-12-22).
  if (driver.draft && !driver.draft.usesStandard && unpublishedKeys(driver.draft.document, driver.live).length) throw new Error(tr(DRIVER_DRAFT_FIRST, [nameOf(sourceId)]));
  await deps.requireServerFor(driver.live, sourceId);
  // G2: the riders' features.pin mirrors the zone's pickupPin.required, which is copied to the drivers.
  const pin = (driver.live["pickupPin"] as Doc | undefined)?.["required"];
  const { zones, skipped } = await readTargets(deps, sourceId);
  // From the Standard: a zone that uses it has these already and stays on it (owner 2026-11-16 "Stay on Standard").
  const follows = (target: Served) => Boolean(countryOfStandard(sourceId)) && target.draft?.usesStandard === true;
  const done: string[] = [];
  const country = countryOfStandard(sourceId);
  const note = COPIED_NOTE.replace("{0}", country ? `${country} Standard` : nameOf(sourceId));
  for (const zone of zones) {
    const { id } = zone;
    // K order 3: what of this zone has the new settings when it stops in the middle.
    const has: (typeof COPY_DOCS)[number][] = [];
    try {
      const riderCopy = withOwned(zone.rider.live, rider.live, RIDER_KEYS);
      const riderDoc = { ...(typeof pin === "boolean" ? writePaths(riderCopy, { features: { pin } }, RIDER_ALWAYS) : riderCopy), zoneId: id };
      if (!follows(zone.rider)) await put("rider_app_config", id, zone.rider, riderDoc, []);
      has.push("rider_app_config");
      const driverDoc = withRiderCard({ ...withOwned(zone.driver.live, driver.live, DRIVER_KEYS), zoneId: id }, zone.rider.live["cardPayments"]);
      await put("driver_app_config", id, zone.driver, driverDoc, keysToRemove("driver_app_config", zone.driver.draft?.document, driverDoc, DRIVER_KEYS.filter((key) => key !== "appUpdate")));
      has.push("driver_app_config");
      // Last: publishing the Dispatch rules also writes the zone's raise limit into its riders' document (server).
      const rulesDoc = dispatchFor(id, rules.live, zone.dispatch);
      if (!follows(zone.dispatch)) await put("dispatch", id, zone.dispatch, rulesDoc, keysToRemove("dispatch", zone.dispatch.draft?.document, rulesDoc));
    } catch (error) {
      if (!done.length && !has.length) throw error;
      const missing = (["rider_app_config", "driver_app_config", "dispatch"] as const).filter((doc) => !has.includes(doc));
      const half = has.length ? ` ${tr(HALF_DONE, [nameOf(id), has.map((doc) => tr(DOC_LABEL[doc])).join(", "), missing.map((doc) => tr(DOC_LABEL[doc])).join(", ")])}` : "";
      const why = `${refusalText(error)}${half}`;
      if (!done.length) throw new Error(tr("Stopped at {0}: {1}", [nameOf(id), why]), { cause: error });
      throw new Error(tr("Stopped at {0}: {1} These zones already have the settings: {2}.", [nameOf(id), why, done.join(", ")]), { cause: error });
    }
    done.push(nameOf(id));
  }
  const text = tr("Copied to every zone and published to their riders and drivers.");
  return skipped.length ? `${done.length ? text : ""} ${tr("Not copied to {0}: its settings could not be read. Try again.", [skipped.join(", ")])}`.trim() : text;

  async function put(doc: ConfigDocName, id: string, served: Served, document: Doc, removeKeys: string[]): Promise<void> {
    const current = served.draft;
    const row = current ? { ...current, usesStandard: false } : null;
    if (removeKeys.length) await savePublish(http, doc, id, row, document, note, removeKeys);
    // K order 1: a waiting draft is thrown away, as the question said: written even when the live document already
    // equals the copy (else the draft would stay).
    else await savePublishLive(http, doc, id, row, document, current && !waits(served) ? await liveDocumentOf(http, doc, id) : null, note);
    deps.written(doc, id);
  }
}

/** The refusal in the admin's language when the panel has the words. */
function refusalText(error: unknown): string {
  const known = longRideRefusalText(error);
  return known ? tr(known) : error instanceof Error ? trx(error.message) : "";
}

/** The scope's newest PUBLISHED document (History, limit 1; a zone or a country's Standard); null = none. Throws when unreadable. */
export async function publishedDocumentOf(http: ConfigHttp, doc: ConfigDocName, id: string): Promise<Doc | null> {
  const standardOf = countryOfStandard(id);
  const scope = standardOf ? `country=${standardOf}` : `zoneId=${encodeURIComponent(id)}`;
  const page = await http.json<{ items?: HistoryEntry[] }>(`/admin/config/${doc}/history?${scope}&limit=1`);
  return page.items?.[0]?.document ?? null;
}
