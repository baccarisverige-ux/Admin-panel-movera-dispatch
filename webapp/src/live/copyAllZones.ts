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

/** The source's driver settings hold changes that no driver has: nothing is copied. */
export const DRIVER_DRAFT_FIRST = "Publish or discard the driver settings draft of {0} first.";

/** The slice the question reads: `copyDrafts:<source zone>` (liveSettings readSlice). */
export const COPY_DRAFTS_KEY = "copyDrafts";
/** Row L-COPY-ZONES-DRAFT (K's order 1): said in the question when other zones have a draft the copy throws away. */
export const DRAFTS_THROWN_AWAY = "Changes not published yet in {0} are thrown away.";
/** K's order 3: the copy stopped inside a zone after some of its documents were written. */
export const HALF_DONE = "{0} is half done: some of its settings are copied, the others are not. Copy again.";
/** K's order 2: the note of every publish of the copy, so History says where the settings came from (stored as written). */
export const copiedNote = (sourceName: string) => `Copied from ${sourceName}`;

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
async function readTargets(deps: CopyDeps, sourceId: string): Promise<{ zones: Target[]; skipped: string[] }> {
  const zones: Target[] = [];
  const skipped: string[] = [];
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
    }
  }
  return { zones, skipped };
}

/**
 * K's order 1: the zones whose Dispatch rules, riders' or drivers' settings hold a draft that is not live (the copy
 * writes the live values over it). Reads only; a zone that cannot be read is left out (the copy names it).
 */
export async function zonesWithDrafts(deps: CopyDeps, sourceId: string): Promise<string[]> {
  const { zones } = await readTargets(deps, sourceId);
  const waits = (served: Served) => Boolean(served.draft && !served.draft.usesStandard && unpublishedKeys(served.draft.document, served.live).length);
  return zones.filter((zone) => waits(zone.dispatch) || waits(zone.rider) || waits(zone.driver)).map((zone) => nameOf(zone.id));
}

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
  const note = copiedNote(nameOf(sourceId));
  let written = 0;
  for (const zone of zones) {
    const { id } = zone;
    written = 0;
    try {
      const riderCopy = withOwned(zone.rider.live, rider.live, RIDER_KEYS);
      const riderDoc = { ...(typeof pin === "boolean" ? writePaths(riderCopy, { features: { pin } }, RIDER_ALWAYS) : riderCopy), zoneId: id };
      if (!follows(zone.rider)) await put("rider_app_config", id, zone.rider.draft, riderDoc, []);
      const driverDoc = withRiderCard({ ...withOwned(zone.driver.live, driver.live, DRIVER_KEYS), zoneId: id }, zone.rider.live["cardPayments"]);
      await put("driver_app_config", id, zone.driver.draft, driverDoc, keysToRemove("driver_app_config", zone.driver.draft?.document, driverDoc, DRIVER_KEYS.filter((key) => key !== "appUpdate")));
      // Last: publishing the Dispatch rules also writes the zone's raise limit into its riders' document (server).
      const rulesDoc = dispatchFor(id, rules.live, zone.dispatch);
      if (!follows(zone.dispatch)) await put("dispatch", id, zone.dispatch.draft, rulesDoc, keysToRemove("dispatch", zone.dispatch.draft?.document, rulesDoc));
    } catch (error) {
      const half = written ? ` ${tr(HALF_DONE, [nameOf(id)])}` : "";
      if (!done.length) {
        if (!half) throw error;
        throw new Error(`${refusalText(error)}${half}`, { cause: error });
      }
      throw new Error(`${tr("Stopped at {0}: {1} These zones already have the settings: {2}.", [nameOf(id), refusalText(error), done.join(", ")])}${half}`, { cause: error });
    }
    done.push(nameOf(id));
  }
  const text = tr("Copied to every zone and published to their riders and drivers.");
  return skipped.length ? `${done.length ? text : ""} ${tr("Not copied to {0}: its settings could not be read. Try again.", [skipped.join(", ")])}`.trim() : text;

  async function put(doc: ConfigDocName, id: string, current: Draft | null, document: Doc, removeKeys: string[]): Promise<void> {
    const row = current ? { ...current, usesStandard: false } : null;
    if (removeKeys.length) await savePublish(http, doc, id, row, document, note, removeKeys);
    else await savePublishLive(http, doc, id, row, document, current ? await liveDocumentOf(http, doc, id) : null, note);
    written += 1;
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
