/**
 * Tips & limits over a document that may have changed since the page read it (the per-value rule of live/pricingMerge.ts):
 * what goes live is what is live NOW with only the values this admin changed. When both changed the SAME value it is
 * SettingsChanged and nothing is written.
 */
import { COUNTRY_WIDE_FIELDS, STANDARD_ONLY_FIELDS, zoneSettingsOf, type CountrySettings, type CountrySettingsBook } from "../config/countrySettings.ts";
import { marketOfZone, zoneById, type MarketId } from "../markets/markets.ts";
import { changeOf, notSaved, sameDoc, scopeName, type AppChange } from "./appDocs.ts";
import { newSaveId, saveNote, TIPS_DOCS, tipsDocTitle } from "./tipsUndo.ts";
import { changedByBoth, COUNTRY_RULES_DRAFT_STANDARD_ONLY, COUNTRY_RULES_PANEL_KEYS, COUNTRY_RULES_STANDARD_ONLY_KEPT, countryOfStandard, patchChanged, savePublish, savePublishLive, sameDocument, SettingsChanged, standardKey, type ConfigHttp, type Doc, type Published } from "./configDocs.ts";

const plain = (value: unknown): value is Doc => Boolean(value) && typeof value === "object" && !Array.isArray(value);
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

export type TipsDocName = (typeof TIPS_DOCS)[number];
/**
 * One read of the tab: the settings it showed per scope and the documents they came from (`undefined` = could not be
 * read). Every scope's settings carry the read's number (CountrySettings.readNo), so an edit keeps the read it began
 * from when the page reads again under it.
 */
type TipsRead = { no: number; settings: Record<TipsDocName, Record<string, CountrySettings>>; documents: Record<TipsDocName, Map<string, Published | null | undefined>> };
type Unfinished = { press: string; saveId: string } | null;

const READS_KEPT = 50;
export function createTipsReads() {
  const reads = new Map<number, TipsRead>();
  let last = 0;
  return {
    unfinished: null as Unfinished,
    begin(): TipsRead {
      const read: TipsRead = { no: (last += 1), settings: { country_rules: {}, rider_app_config: {} }, documents: { country_rules: new Map(), rider_app_config: new Map() } };
      reads.set(read.no, read);
      reads.delete(read.no - READS_KEPT);
      return read;
    },
    /** The read an edit began from. One that is no longer kept (or another admin's) cannot be compared: refused. */
    of(no: number | undefined): TipsRead {
      const read = reads.get(no ?? last);
      if (!read) throw new SettingsChanged();
      return read;
    },
    forget() { reads.clear(); this.unfinished = null; },
  };
}

/** `showed`: what the page's values build, for a document it could not read: compared as if that had been live. */
const startOf = (copy: Published | null | undefined, showed: Doc): Doc => (copy === undefined ? showed : copy?.document ?? {});

/** `part` with what it misses of `whole`, at every level; what it has stays. */
const filled = (part: unknown, whole: unknown): unknown =>
  plain(part) && plain(whole) ? { ...part, ...Object.fromEntries(Object.entries(whole).map(([key, value]) => [key, key in part ? filled(part[key], value) : structuredClone(value)])) } : part;
/** A block this admin changed is written whole, never half (an amount without its currency). */
function writeWhole(next: Doc, before: Doc, after: Doc): Doc {
  for (const [key, value] of Object.entries(after)) if (!same(before[key], value)) next[key] = filled(next[key], value);
  return next;
}

/** The country rules one save publishes for a scope. `build`: the page's values as a document (countryRulesOf) over `now`'s. */
export function rulesToPublish(start: Published | null | undefined, now: Published | null, build: (from: "before" | "after", base: Doc | null) => Doc, standard: boolean): Doc {
  const live = now?.document ?? null;
  const after = build("after", live);
  if (!live) {
    if (start) throw new SettingsChanged();
    return after;
  }
  const before = build("before", live);
  if (changedByBoth(startOf(start, before), live, before, after)) throw new SettingsChanged();
  // The Standard's own keys never go into a zone's rules (the server refuses them there), as countryRulesOf drops them.
  const gone = new Set<string>(["usesStandard", "zoneId", ...(standard ? [] : [...COUNTRY_RULES_STANDARD_ONLY_KEPT, ...COUNTRY_RULES_DRAFT_STANDARD_ONLY, ...COUNTRY_RULES_PANEL_KEYS.filter((key) => !(key in after))])]);
  const next = patchChanged(Object.fromEntries(Object.entries(live).filter(([key]) => !gone.has(key))), before, after);
  writeWhole(next, before, after);
  // The hard maximum is the panel's own number, no admin's: it goes with a changed bonus limit, so that limit can be used.
  if (!same(before["driverBonus"], after["driverBonus"])) next["driverBonus"] = { ...(next["driverBonus"] as Doc), hardMax: (after["driverBonus"] as Doc)["hardMax"] };
  // Decision 122: chat.awayPush is never sent (awayPushNotBuilt.ts).
  if (plain(next["chat"])) delete (next["chat"] as Doc)["awayPush"];
  return next;
}

type RiderWrite = Pick<AppChange, "current" | "document"> & { live: Doc | undefined };
/**
 * The write that makes the changed tip rules live in a scope's rider document, or null when there is none. The rules of
 * every app document (live/appDocs.ts): a draft with another admin's unpublished settings is refused, never published.
 */
function riderChange(id: string, start: Published | null | undefined, now: Published, before: Doc, after: Doc, again: boolean): RiderWrite | null {
  const part = (doc: Doc): Doc => ("tipRules" in doc ? { tipRules: doc["tipRules"] } : {});
  if (changedByBoth(part(startOf(start, before)), part(now.document), part(before), part(after))) throw new SettingsChanged();
  const current = { ...now, document: now.leftover ?? now.document };
  const change = changeOf("rider_app_config", id, { current, live: now.document }, (live) => writeWhole(patchChanged(live, before, after, ["tipRules"]), part(before), part(after)));
  // A chosen zone on the Standard gets its own rider document with its own rules (owner 2026-10-28).
  // The Standard's is published with the rules, as before; not in a second press of the same save, and never over a draft.
  return change ?? (sameDoc(current.document, now.document) && (now.usesStandard || (countryOfStandard(id) && !again)) ? { current, live: undefined, document: now.document } : null);
}

/** The Standard's own values: compared with the Standard alone, they never follow from a zone. */
const STANDARD_OWN: ReadonlySet<string> = new Set<keyof CountrySettings>([...COUNTRY_WIDE_FIELDS, ...STANDARD_ONLY_FIELDS, "driverPayRequest"]);
/**
 * Every chosen scope gets the values of the SHOWN one: where a colleague published a newer value there (`was` → `is`),
 * the older copy in `value` becomes the newer one. What this admin changed, or the scope keeps as its own, stays.
 */
function following(value: unknown, was: unknown, is: unknown): unknown {
  if (plain(value) && plain(was) && plain(is)) return Object.fromEntries(Object.entries(value).map(([key, own]) => [key, key in is ? following(own, was[key], is[key]) : own]));
  return !same(was, is) && same(value, was) ? is : value;
}
function followingShown(value: CountrySettings, was: CountrySettings, is: CountrySettings): CountrySettings {
  return Object.fromEntries(Object.entries(value).map(([key, own]) => [key, STANDARD_OWN.has(key) ? own : following(own, was[key as keyof CountrySettings], is[key as keyof CountrySettings])])) as CountrySettings;
}

type Save = {
  book: CountrySettingsBook;
  targets: readonly string[];
  /** The countries as last read: for a scope the tab did not show. */
  saved: CountrySettingsBook;
  reads: ReturnType<typeof createTipsReads>;
  now: () => string;
  /** What is live now, asked of the server again. */
  fresh: (doc: TipsDocName, id: string) => Promise<Published | null>;
  /** The country rules these values make (countryRulesOf). */
  build: (id: string, next: CountrySettings, base: Doc | null) => Doc;
  /** The values these live documents show on the tab (`from`: for what they do not hold). */
  settings: (id: string, from: CountrySettings, rules: Doc | null, rider: Doc | null) => CountrySettings;
  rider: (from: CountrySettingsBook, id: string, market: MarketId, own: CountrySettings) => Doc;
  written: (doc: TipsDocName, id: string) => void;
  /** A scope without any rider document gets the admin's full one. */
  create: (id: string, book: CountrySettingsBook, note: string) => Promise<void>;
};

/** Saves the chosen scopes, the Standards first; answers the zones that got it through their Standard. */
export async function saveTips(http: ConfigHttp, { book, targets, saved, reads, now, fresh, build, settings, rider, written, create }: Save): Promise<string[]> {
  const read = reads.of(targets.map((id) => book.zones?.[id]?.readNo).find((no) => no !== undefined));
  // The same values for the other chosen scopes as the ones that are live in the shown one after this save.
  const shown = targets.length > 1 ? book.shownScope : undefined;
  const shownWas = shown === undefined ? undefined : { ...read.settings.country_rules[shown], tipRules: read.settings.rider_app_config[shown]?.tipRules } as CountrySettings;
  const shownRules = shown !== undefined && shownWas?.tipRules ? await fresh("country_rules", shown) : null;
  const shownIs = shownRules && settings(shown!, shownWas!, shownRules.document, (await fresh("rider_app_config", shown!))?.document ?? null);
  const scopes = [...targets.filter((id) => countryOfStandard(id)), ...targets.filter((id) => !countryOfStandard(id))].flatMap((id) => {
    const market = marketOfZone(id);
    if (!market) return [];
    const country = market.id as MarketId;
    const sent = zoneSettingsOf(book, country, id);
    const after = shownIs && id !== shown ? followingShown(sent, shownWas!, shownIs) : sent;
    const before = (doc: TipsDocName) => read.settings[doc][id] ?? zoneSettingsOf(saved, country, id);
    const riderDoc = (from: "before" | "after") => rider(from === "before" ? saved : book, id, country, from === "before" ? before("rider_app_config") : after);
    return [{ id, country, sent, after, before, riderDoc, viaStandard: !countryOfStandard(id) && targets.includes(standardKey(country)) }];
  });
  // A second press of a save that did not finish is the same save: Undo finds all its documents by one id.
  const press = JSON.stringify(scopes.map(({ id, sent }) => [id, { ...sent, readNo: undefined }]));
  const again = reads.unfinished?.press === press;
  const saveId = again ? reads.unfinished!.saveId : newSaveId(now());

  const riderPlan = async ({ id, riderDoc, viaStandard }: (typeof scopes)[number]): Promise<RiderWrite | "create" | null> => {
    const live = await fresh("rider_app_config", id);
    if (!live) return "create";
    return viaStandard && live.usesStandard ? null : riderChange(id, read.documents.rider_app_config.get(id), live, riderDoc("before"), riderDoc("after"), again);
  };
  // Everything is read and compared before the first write.
  const rules = new Map<string, { current: Published | null; document: Doc }>();
  const left: Array<{ doc: TipsDocName; id: string }> = [];
  for (const scope of scopes) {
    const { id, country, after, before, viaStandard } = scope;
    const current = await fresh("country_rules", id);
    if (!(viaStandard && current?.usesStandard)) {
      const document = rulesToPublish(read.documents.country_rules.get(id), current, (from, base) => build(id, from === "before" ? before("country_rules") : after, base), id === standardKey(country));
      rules.set(id, { current, document });
      if (!current?.liveDocument || current.usesStandard || !sameDocument(current.liveDocument, document)) left.push({ doc: "country_rules", id });
    }
    if (await riderPlan(scope)) left.push({ doc: "rider_app_config", id });
  }
  const parts = left.length;
  /** Live now: the next press of the same page compares with it, and a failure later does not name it. */
  const done = (doc: TipsDocName, { id, after }: (typeof scopes)[number]) => {
    const index = left.findIndex((item) => item.doc === doc && item.id === id);
    if (index >= 0) left.splice(index, 1);
    read.documents[doc].delete(id);
    read.settings[doc][id] = after;
  };
  reads.unfinished = { press, saveId };
  try {
    for (const scope of scopes) {
      const { id, country, after } = scope;
      const own = rules.get(id);
      if (own) {
        await savePublish(http, "country_rules", id, own.current, own.document, saveNote(saveId, own.current?.usesStandard === true));
        written("country_rules", id);
        done("country_rules", scope);
      }
      // v0.18.10 (G8): the tip rules (cash after the trip, typed amount + max) live in the rider app document. Read again:
      // publishing the rules rewrites it on the server.
      const change = await riderPlan(scope);
      if (change === "create") await create(id, { ...book, countries: { ...book.countries, [country]: after } }, saveNote(saveId, false));
      else if (change) {
        await savePublishLive(http, "rider_app_config", id, change.current, change.document, change.live, saveNote(saveId, change.current.usesStandard === true));
        written("rider_app_config", id);
      }
      done("rider_app_config", scope);
    }
  } catch (error) {
    throw parts > 1 ? notSaved(error, left.map((item) => `${tipsDocTitle(item.doc)} · ${scopeName(item.id)}`)) : error;
  }
  reads.unfinished = null;
  return scopes.filter(({ id }) => !rules.has(id)).map(({ id }) => zoneById(id)?.name ?? id);
}
