import { LIVE_ETA_LABEL, livePickupEtaServerError } from "../dispatch/rules/livePickupEta.ts";
import { searchingSheetOf } from "../dispatch/searchingSheet.ts";
import { busyLabelOf } from "../dispatch/busyLabel.ts";
import { CARD_ON_QUESTION, cardPaymentsOf, confirmCardChanges, confirmCardOn } from "../dispatch/cardPayments.ts";
/**
 * The demo's Pricing, Dispatch, Settings and Tips & limits against the Movera server (contract v0.8.0 settings flow).
 * Reading a slice loads the server's drafts of every zone and of each country's Standard into the demo store;
 * publishing a page saves and publishes the server documents it owns at once (no second admin, owner 2026-10-27).
 */
import { liveLocationOf } from "../dispatch/rules/liveLocation.ts";
import { callSettingsOf } from "../config/callSettings.ts";
import { chatSettingsOf } from "../config/chatSettings.ts";
import { driverSoundOf } from "../config/driverSound.ts";
import { dontMatchOf } from "../config/dontMatchSettings.ts";
import { emergencyNumbersOf } from "../config/emergencyNumbers.ts";
import { sosContactsSmsOf } from "../config/sosContactsSms.ts";
import { staleFixMinutesOf } from "../config/staleFix.ts";
import { SMS_OTHER_HOME, smsOtherOf, smsSignInOf } from "../config/smsSignIn.ts";
import { biometricSignInOf } from "../config/biometricSignIn.ts";
import { MARKETS, hasLiveMarketZones, marketOfZone, standardZoneId, zoneById, type Market, type MarketId } from "../markets/markets.ts";
import { bankDetailsModeChangeWaits } from "./bankDetailsMode.ts";
import { BANK_MODE_WORDS } from "./bankDetailsWords.ts";
import { bankPayoutsChangeWaits } from "./bankPayouts.ts";
import { BANK_PAYOUTS_WORDS } from "./bankPayoutsWords.ts";
import { patchPickupPay, pickupMoved, pickupPayOf, samePickupPay } from "./pickupPayDoc.ts";
import { cancelReasonLines } from "../dispatch/offers.ts";
import { normalizeConfig, type ConfigBook } from "../config/book.ts";
import { FEATURE_IDS, FEATURES_KEY, chosenSwitches, featuresOf, notSent, patchFeatures, sentBook, type FeatureReads } from "./featuresDoc.ts";
import { sharedReads } from "./sharedReads.ts";
import { pageCopies } from "./pageCopies.ts";
import { COUNTRY_KEYS, notCarried, withDriverRules, withRiderRules } from "./countryRulesDoc.ts";
import { patchReasonLists, patchReasonWords } from "./cancelReasonLists.ts";
import { withSwitchedOn } from "../dispatch/standardReasons.ts";
import { appReader, changeOf, notSaved, scopeName, UNREAD, writeChange, type AppChange, type AppDoc } from "./appDocs.ts";
import { noPickupPay, withDriverSide, type PickupPay } from "../pricing/pickupPay.ts";
import { defaultZoneBook, normalizeStore, unpublishedPriceZones, zoneBook, SLICE_KEY as PRICING_KEY, type PricingStore } from "../pricing/zonePricing.ts";
import { catalogChanges, explainCleaningFee, readPricingExtras, scheduleOf, sendCatalog, surgeChanges, type HistoryIndex } from "./livePricingOps.ts";
import { DISPATCH_KEY, draftRules, rideCheckDefault, zoneDefault, normalizeDispatchBook, liveRules, liveCountry, countryLines, type CountryDispatch, type DispatchBook } from "../dispatch/rules.ts";
import { COUNTRY_SETTINGS_KEY, debtSettingsOfRules, payRequestOfRules, personLimitsOf, TIP_CASH_IN_CAR_MINUTES, TIP_FLAGS, ZONE_RULES_KEY, languagesChanged, methodsChanged, walletFirstChanged, mixedTipAcross, type MixedTipRules, normalizeCountrySettingsBook, countrySettingsOf, driverBonusHardMax, zoneSettingsOf, type CountrySettings, type CountrySettingsBook } from "../config/countrySettings.ts";
import { appConfigState, driverAppConfig, riderAppConfig } from "../config/appConfigs.ts";
import {
  OWNED,
  dispatchOwnedFor,
  RIDER_ALWAYS,
  writePaths,
  keepPaths,
  type OwnedParts,
  SettingsChanged,
  bookOfPricing,
  countryRulesOf,
  dispatchDocumentOf,
  pricingDocumentOf,
  withoutRemovedPricingKeys,
  publishedView, readDraft, readPublished, forgetUnanswered,
  rulesOfDispatch,
  restoreVersion,
  saveDraftOnly,
  savePublish, savePublishLive, liveDocumentOf,
  unpublishedKeys,
  type HistoryEntry,
  countryOfStandard,
  standardKey,
  goBackToStandard,
  scopeOf,
  patchChanged,
  zoneFacts,
  type ConfigDocName, type ConfigHttp, type Doc, type Draft,
} from "./configDocs.ts";
import { copiedNoteText, copyDrafts, copyToAllZones, publishedDocumentOf as publishedOf, waitingDrafts, type CopyDeps } from "./copyAllZones.ts";
import { ONBOARDING_SETTINGS_KEY, OPEN, normalizeSettingsBook, wireDocument, type SettingsBook, type SettingsDoc } from "../drivers/onboardingSettings.ts";
import { registerCountryTypes } from "./format.ts";
import { tr, trx } from "../i18n/core.ts";
import { COUNTRY_LABEL } from "../i18n/countries.ts";
import { APP_LANGUAGES, ZONE_PAYMENT_METHODS, type AppLanguage, type ZonePaymentMethod } from "../config/zoneDefaults.ts";
import { ApiError } from "../api/httpClient.ts";
import { TIPS_LAST_SAVE_KEY, lastTipsSave, newSaveId, saveNote, savedLine, shownDocuments, undoBlocked, undoTipsSave, type TipsSave, type UndoOutcome } from "./tipsUndo.ts";
import { withPickupLock } from "../pricing/pickupLock.ts";
import { LONG_RIDE_NO_CATEGORIES, LONG_RIDE_NO_VAT, LONG_RIDE_ON_QUESTION, LONG_RIDE_SERVER_OLD, LONG_RIDE_SINCE, LONG_RIDE_STANDARD_ON, LONG_RIDE_SUPER_ONLY, longRideOf, longRideRefusal, longRideRefusalText, needsNeverCategories, NEVER_CATEGORIES_SINCE, sameLongRide, sameNeverCategories, turnsLongRideOn } from "../dispatch/longRide.ts";
import { readVatRuleReady } from "../dispatch/longRideLive.ts";
import { contractAtLeast, needsRideCheckServer, RIDE_CHECK_SERVER_OLD, RIDE_CHECK_SINCE } from "../dispatch/rideCheckServer.ts";
import { REOFFER_DEFAULT, REOFFER_SERVER_OLD, REOFFER_SINCE, reofferOf, sameReoffer, type ReofferRules } from "../dispatch/reoffer.ts";
import { readDispatchTools, sendToolCalls, toolCalls, toolRefusal, toolsOf, type DispatchTools } from "./dispatchTools.ts";

/** Every zone of the admin's markets and each country's Standard. */
export function settingsScopes(): string[] {
  return MARKETS.flatMap((market) => [standardZoneId(market.id), ...market.zones.map((zone) => zone.id)]);
}

/**
 * The countries the live panel reads: the open ones, and a closed one (TN, OPEN false) only when the server's zone list
 * holds zones of it. A closed country's seeds have nothing on the server, so asking for them only gave 404s on every
 * page load (owner G2c, 2026-10-30); but a zone the server lists has its own documents (fee-zero 2026-11-15: Grand
 * Tunis' app fee 0 was published, yet the page never read the zone back and showed the built-in 10 %).
 */
export function readMarkets(): Market[] {
  return MARKETS.filter((market) => OPEN[market.id] || (hasLiveMarketZones() && market.zones.length > 0));
}

/** The scopes the live panel reads: each read country's Standard and zones (readMarkets). */
export function readScopes(): string[] {
  return readMarkets().flatMap((market) => [standardZoneId(market.id), ...market.zones.map((zone) => zone.id)]);
}

type Listener = () => void;

/** G3-D8: the zones "Copy to all zones" changes: every open zone of the source's country except the source. */
export function copyTargets(sourceId: string): string[] {
  const country = countryOfStandard(sourceId) ?? marketOfZone(sourceId)?.id;
  return readScopes().filter((id) => id !== sourceId && !countryOfStandard(id) && marketOfZone(id)?.id === country);
}

const CONFIG_KEY = "config";

/** "Uses standard" marks per document and zone, read from the server's drafts (usesStandard). */
export const standardMarks = (() => {
  const marks = new Map<string, boolean>();
  const listeners = new Set<Listener>();
  return {
    set(doc: ConfigDocName, zoneId: string, value: boolean) {
      marks.set(`${doc}:${zoneId}`, value);
      listeners.forEach((listener) => listener());
    },
    /** true: uses its country's Standard; false: has its own; undefined: not known (demo, or nothing on the server). */
    get(doc: ConfigDocName, zoneId: string): boolean | undefined {
      return marks.get(`${doc}:${zoneId}`);
    },
    subscribe(listener: Listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
})();

/**
 * G3: the parts of a zone's rider/driver app document that are saved on the server but not live (keys only).
 * [] = nothing waiting; undefined = not known (a Standard, the demo, or not read yet).
 */
export const unpublishedMarks = (() => {
  const marks = new Map<string, string[]>();
  const listeners = new Set<Listener>();
  return {
    set(doc: ConfigDocName, zoneId: string, keys: string[] | undefined) {
      if (keys === undefined) marks.delete(`${doc}:${zoneId}`);
      else marks.set(`${doc}:${zoneId}`, keys);
      listeners.forEach((listener) => listener());
    },
    get(doc: ConfigDocName, zoneId: string): string[] | undefined {
      return marks.get(`${doc}:${zoneId}`);
    },
    subscribe(listener: Listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
})();

/** A command's answer that also carries the slice as it is now, so the page shows it at once (CommandResult.slice). */
export type SettingsAnswer = { message: string; slice: { key: string; value: unknown } };

export type LiveSettings = {
  /** Drops everything read for the signed-in admin (the dispatch tools, the zone drafts, the session's slices). */
  forget: () => void;
  readSlice: (key: string, fallback: unknown) => Promise<unknown> | null;
  command: (action: string, input: { targetId: string; value?: unknown; scope?: string }) => Promise<string | SettingsAnswer> | null;
};

const notFound = (error: unknown) => (error as { status?: number } | null)?.status === 404;

/** Live G8 6c: how many zones Settings › Payment methods publishes at the same time. */
export const METHODS_AT_ONCE = 4;

/** Runs `work` for every item, at most `limit` at the same time. */
export async function inBatches<T>(items: readonly T[], limit: number, work: (item: T) => Promise<void>): Promise<void> {
  let next = 0;
  const lane = async () => {
    while (next < items.length) await work(items[next++]!);
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, lane));
}

export function createLiveSettings(server: ConfigHttp, now: () => string = () => new Date().toISOString()): LiveSettings {
  const { http, shown, forget: forgetReads } = sharedReads(server);
  const drafts = new Map<string, Draft | null>();
  const slices = new Map<string, unknown>();
  const key = (doc: ConfigDocName, id: string) => `${doc}:${id}`;

  const unknownZones = new Set<string>();
  /** The last Tips & limits save read per country, for a while (shownTipsSave, SF-A3). */
  const tipsSaves = new Map<string, { at: number; save: Promise<TipsSave | null> }>();
  const TIPS_SAVE_FOR_MS = 120_000;
  /** Commands of this panel still running, and a count that moves when one starts or ends (MF-R3-2). */
  let commandsRunning = 0;
  let commandEpoch = 0;
  /*
   * Live sweep 2026-11-02 H1: what each page's model looked like when it was last READ FROM THE SERVER (or after a
   * publish the server took). A publish writes only what differs between this baseline and the admin's edited model,
   * over the server's document. Draft saves, tool saves and surges never move a baseline.
   */
  const baseline: { dispatch: DispatchBook | null; pricing: PricingStore | null; countries: CountrySettingsBook | null; zoneRules: Record<string, CountrySettings> | null; configStart: unknown; config: Map<string, unknown>; onboarding: Map<string, Doc> } = { dispatch: null, pricing: null, countries: null, zoneRules: null, configStart: undefined, config: new Map(), onboarding: new Map() };
  const resetBaselines = () => {
    baseline.dispatch = null;
    baseline.pricing = null;
    baseline.countries = null;
    baseline.zoneRules = null;
    baseline.configStart = undefined;
    baseline.config.clear();
    baseline.onboarding.clear();
  };
  const readAt = new Map<string, number>();
  /** `from`: the shared reads (showing only); a publish keeps asking the server. */
  async function draft(doc: ConfigDocName, id: string, fresh = false, from: ConfigHttp = http): Promise<Draft | null> {
    // A zone the server does not have is not asked again in this session; a fresh read is reused for 10 s.
    if (unknownZones.has(id)) return null;
    const recent = Date.now() - (readAt.get(key(doc, id)) ?? 0) < 10_000;
    if ((!fresh || recent) && drafts.has(key(doc, id))) return drafts.get(key(doc, id)) ?? null;
    let found: Draft | null = null;
    try {
      found = await readDraft(from, doc, id);
    } catch (error) {
      // A zone the server does not have (zone_not_found) keeps the demo's values.
      if (!notFound(error) && (error as { status?: number } | null)?.status !== 400) throw error;
      if (notFound(error)) unknownZones.add(id);
    }
    drafts.set(key(doc, id), found);
    readAt.set(key(doc, id), Date.now());
    if (found) standardMarks.set(doc, id, found.usesStandard === true);
    return found;
  }

  const pricingCopies = pageCopies(http, "pricing", async (id) => publishedView(await draft("pricing", id, true), id, (standard) => draft("pricing", standard, true)));

  let historyIndex: HistoryIndex = new Map();
  let surgeVersions: Record<string, number> = {};

  async function readPricing(fallback: unknown): Promise<PricingStore> {
    const store = normalizeStore(fallback);
    const zones = { ...store.zones };
    const early = appReader(shown);
    await Promise.all(readScopes().map(async (id) => {
      const found = await pricingCopies.show(id);
      if (found) zones[id] = bookOfPricing(found.document, zoneBook(store, id), found.usesStandard === true);
      // Asked now, used by withPickupPay below: the page does not wait for one after the other.
      if (!unknownZones.has(id)) void early("driver_app_config", id).catch(() => null);
    }));
    // v0.7.1: the car type catalog, the running manual surges and the pricing history come from the server too.
    const known = readScopes().filter((id) => !unknownZones.has(id) && drafts.get(key("pricing", id)));
    const extras = await readPricingExtras(http, normalizeStore({ ...store, zones }), known);
    historyIndex = extras.index;
    surgeVersions = extras.surgeVersions;
    // Launch fix 2026-11-20: zones with no published prices, so Start surge is off with the reason (not a 503 after).
    const noPrices = unpublishedPriceZones(readMarkets(), (id) => drafts.get(key("pricing", id)), (country) => standardZoneId(country as MarketId));
    const next: PricingStore = await withPickupPay({ ...extras.store, noPrices, seen: pricingCopies.versions() });
    slices.set(PRICING_KEY, next);
    baseline.pricing = next;
    return next;
  }

  /**
   * MONEY: the driver side of Pickup pay is the driver document's (DriverAppConfig.pickupPay), read as drivers are
   * served it. A zone whose document could not be read or understood is marked (pickupRead null) and shows no amounts.
   */
  async function withPickupPay(store: PricingStore): Promise<PricingStore> {
    const served = appReader(shown);
    const zones = { ...store.zones };
    const ids = store.categories.map((category) => category.id);
    const read = new Map<string, PickupPay | null>();
    await Promise.all(readScopes().map(async (id) => {
      const facts = zoneFacts(id);
      const pay = unknownZones.has(id) ? null : await served("driver_app_config", id).then(({ live }) => pickupPayOf(live, ids, facts.currency, facts.factor)).catch(() => null);
      read.set(id, pay);
      const book = zoneBook(store, id);
      zones[id] = { ...book, pickupPay: withDriverSide(book.pickupPay, pay ?? noPickupPay(ids)), pickupRead: pay };
    }));
    // History keeps the price versions only: a row never shows another pickup pay than the one drivers get now.
    const history = store.history.map((row) => ({ ...row, books: Object.fromEntries(Object.entries(row.books).map(([id, book]) => [id, read.has(id) ? { ...book, pickupPay: withDriverSide(book.pickupPay, read.get(id) ?? noPickupPay(ids)), pickupRead: read.get(id) } : book])) }));
    return { ...store, zones, history };
  }

  /**
   * MONEY: the driver documents a Pricing publish writes: only the zones whose pickup pay the admin changed against
   * what was read. Everything is read and checked first; a zone that was not read stops the publish before any write.
   */
  async function pickupChanges(store: PricingStore, zoneIds: readonly string[]): Promise<{ changed: Set<string>; writes: AppChange[]; viaStandard: string[] }> {
    const readOf = (id: string) => zoneBook(store, id).pickupRead;
    const nowOf = (id: string) => zoneBook(store, id).pickupPay;
    const start = (id: string) => (readOf(id) === undefined ? defaultZoneBook(id, store.categories).pickupPay : readOf(id) ?? noPickupPay(Object.keys(nowOf(id).rates)));
    const changed = new Set(zoneIds.filter((id) => !samePickupPay(start(id), nowOf(id))));
    for (const id of changed) if (!readOf(id)) throw new Error(`${scopeName(id)} · ${tr("Pickup pay")}: ${tr(UNREAD)}`);
    const served = appReader(http);
    const writes: AppChange[] = [];
    const viaStandard: string[] = [];
    for (const id of standardsFirst([...changed])) {
      const found = await served("driver_app_config", id).catch((error: unknown) => { throw new Error(`${scopeName(id)} · ${tr("Pickup pay")}: ${tr(UNREAD)}`, { cause: error }); });
      const standardId = standardKey(marketOfZone(id)?.id ?? "");
      if (id !== standardId && found.current.usesStandard && changed.has(standardId) && samePickupPay(nowOf(id), nowOf(standardId))) {
        viaStandard.push(id);
        continue;
      }
      if (pickupMoved(found.live, readOf(id)!, nowOf(id), zoneFacts(id))) throw new SettingsChanged();
      const change = changeOf("driver_app_config", id, found, (doc) => patchPickupPay(doc, readOf(id)!, nowOf(id), zoneFacts(id).currency));
      if (change) writes.push(change);
    }
    return { changed, writes, viaStandard };
  }

  const standardsFirst = (ids: readonly string[]) => [...ids.filter((id) => countryOfStandard(id)), ...ids.filter((id) => !countryOfStandard(id))];

  /** Writes checked app document changes one by one; `part` names them when one fails. */
  async function writeAppChanges(changes: readonly AppChange[], part: string, alsoMissing: readonly string[] = []): Promise<void> {
    for (const [index, change] of changes.entries()) {
      try {
        await writeChange(http, change);
      } catch (error) {
        throw notSaved(error, [...new Set([...changes.slice(index).map((item) => `${part} · ${scopeName(item.id)}`), ...alsoMissing])]);
      } finally {
        drafts.delete(key(change.doc, change.id));
      }
      unpublishedMarks.set(change.doc, change.id, countryOfStandard(change.id) ? undefined : []);
      if (change.current.usesStandard) standardMarks.set(change.doc, change.id, false);
    }
  }

  /** History rows of the Dispatch page (rev) → the zone, its server version and the version before it there. */
  const dispatchVersions = new Map<number, { zoneId: string; version: number; previous: number | null; liveVersion: number }>();

  const pricingSlice = () => normalizeStore(slices.get(PRICING_KEY) ?? null);

  /** Manage categories: the catalog changes the page asks for, sent to the server's one catalog. */
  async function saveCatalog(value: PricingStore, done: string): Promise<string> {
    await sendCatalog(http, catalogChanges(pricingSlice().categories, value.categories));
    await readPricing(value);
    return done;
  }

  /** Manual surge Start / Stop per zone (PUT …/surge, POST …/surge/end); the slider's value is the maximum. */
  async function sendSurges(value: PricingStore): Promise<string> {
    for (const change of surgeChanges(pricingSlice(), value)) {
      const path = `/admin/zones/${encodeURIComponent(change.zoneId)}/surge`;
      const version = surgeVersions[change.zoneId] ?? 0;
      if (change.manual) {
        const started = await http.put<{ version: number }>(path, scheduleOf(change.manual, version));
        surgeVersions[change.zoneId] = started.version;
      } else if (version > 0) {
        await http.post(`${path}/end`, { expectedVersion: version });
        surgeVersions[change.zoneId] = 0;
      }
    }
    slices.set(PRICING_KEY, value);
    return "Saved.";
  }

  /** Restore a history row, or Undo last publish: the server publishes that version again. */
  async function restore(rev: number | null): Promise<string> {
    const row = rev === null ? null : historyIndex.get(rev);
    if (!row) throw new Error("That revision is not on the server.");
    // A Standard's row (standard-<CC>) is restored by its country (live 2026-11-16, server commit fad59d5).
    // B10: a revision with a cleaning fee above the maximum is refused; the panel says so in its own words.
    const restoredFee = pricingSlice().history.find((item) => item.rev === rev)?.books[row.zoneId]?.fees.cleaningFee;
    const liveFee = zoneBook(pricingSlice(), row.zoneId).fees.cleaningFee;
    await http.post("/admin/config/pricing/restore", { ...scopeOf(row.zoneId), version: row.version, expectedVersion: row.liveVersion }).catch((error: unknown) => { throw explainCleaningFee(error, row.zoneId, restoredFee, liveFee); });
    drafts.delete(key("pricing", row.zoneId));
    await readPricing(pricingSlice());
    return "Restored.";
  }

  async function undoLast(): Promise<string> {
    const store = pricingSlice();
    const latest = store.history[0];
    const row = latest ? historyIndex.get(latest.rev) : undefined;
    if (!row) throw new Error("Nothing to undo yet.");
    const before = [...historyIndex.entries()].filter(([, item]) => item.zoneId === row.zoneId && item.version < row.version).sort((a, b) => b[1].version - a[1].version)[0];
    if (!before) throw new Error("Nothing to undo yet.");
    return restore(before[0]);
  }

  /** BQ-S10 round 2 (supervisor SF-A1): zones whose rider document (the Share trip and pickup entrance chips switches) could not be read. */
  const riderUnread = new Set<string>();
  /**
   * G2 follow-up (reviewer NO-GO on #408 at a74b69dc): zones whose pickupPin.required was read from the server by the
   * last successful Dispatch read (or set by a Dispatch publish). A Settings publish writes the rider features.pin only
   * for these; otherwise it is not known and the server's value stays (never false by default).
   */
  let pinKnown = new Set<string>();

  /**
   * MONEY: a country's own rules are its Standard's documents, read as they are served. A document that could not be
   * read or understood marks the country (`unread`): its values are not shown and never sent.
   */
  async function readCountryRules(book: DispatchBook): Promise<DispatchBook["liveCountries"]> {
    const served = appReader(shown);
    const out = { ...book.liveCountries };
    await Promise.all(readMarkets().map(async ({ id }) => {
      const base = liveCountry(book, id);
      const [driver, rider] = await Promise.all((["driver_app_config", "rider_app_config"] as const).map((doc) => served(doc, standardKey(id)).then((found) => found.live, () => null)));
      const withDriver = driver ? withDriverRules(base, driver) : null;
      const withRider = rider ? withRiderRules(withDriver ?? base, rider) : null;
      const next = { ...(withRider ?? withDriver ?? base) };
      delete next.unread;
      out[id] = withDriver && withRider ? next : { ...next, unread: { driver: !withDriver, rider: !withRider } };
    }));
    return out;
  }

  /**
   * MONEY: the documents a country's changed rules go to: its Standard and every zone of the country with a document of
   * its own (a zone on the Standard gets it there). Everything is read and checked before the first write.
   */
  async function countryChanges(prior: DispatchBook, book: DispatchBook, countries: readonly MarketId[]): Promise<{ part: string; writes: AppChange[] }[]> {
    const out: { part: string; writes: AppChange[] }[] = [];
    for (const country of countries) {
      const part = tr("Rules for all of {0}", [trx(MARKETS.find((item) => item.id === country)?.name ?? country)]);
      const stop = (cause?: unknown) => new Error(`${part}: ${tr(UNREAD)}`, { cause });
      const was = liveCountry(prior, country);
      const now = liveCountry(book, country);
      if (was.unread?.driver || (was.unread?.rider && cancelReasonLines(was.cancelReasons, now.cancelReasons).length)) throw stop();
      const standardId = standardKey(country);
      const [before, after] = [was, now].map((rules) => stateWith({ dispatch: { ...prior, liveCountries: { ...prior.liveCountries, [country]: rules } } })) as [ReturnType<typeof stateWith>, ReturnType<typeof stateWith>];
      // C9: the lists and the words of the driver's cancel reasons are patched on their own (cancelReasonLists.ts), so a
      // zone keeps its own longer list and a reason that is only switched on writes no title; the words' "before" holds
      // the switched-on standard reasons with the app's own words.
      const words = stateWith({ dispatch: { ...prior, liveCountries: { ...prior.liveCountries, [country]: { ...was, cancelReasons: withSwitchedOn(was.cancelReasons, now.cancelReasons) } } } });
      const [driverBefore, driverAfter, wordsBefore] = [before, after, words].map((state) => driverAppConfig(standardId, state) as unknown as Doc) as [Doc, Doc, Doc];
      const patchDriver = (doc: Doc): Doc => {
        const next = patchChanged(doc, driverBefore, driverAfter, COUNTRY_KEYS.driver.filter((item) => item !== "cancelReasons" && item !== "texts"));
        const lists = patchReasonLists(doc["cancelReasons"], driverBefore["cancelReasons"], driverAfter["cancelReasons"]);
        if (lists !== undefined) next["cancelReasons"] = lists;
        const texts = patchReasonWords(doc["texts"], wordsBefore["texts"], driverAfter["texts"]);
        if (texts !== undefined) next["texts"] = texts;
        return next;
      };
      const patchOf = { driver_app_config: patchDriver, rider_app_config: (doc: Doc) => patchChanged(doc, riderAppConfig(standardId, before) as unknown as Doc, riderAppConfig(standardId, after) as unknown as Doc, COUNTRY_KEYS.rider) };
      const served = appReader(http);
      const writes: AppChange[] = [];
      let written: CountryDispatch = was;
      // The Standard last: it is what the page shows, so a publish that stops halfway still shows the old rule and is sent again.
      for (const id of [...readScopes().filter((zone) => !countryOfStandard(zone) && marketOfZone(zone)?.id === country && !unknownZones.has(zone)), standardId]) {
        for (const doc of ["driver_app_config", "rider_app_config"] as const) {
          if (doc === "rider_app_config" && was.unread?.rider) continue;
          const found = await served(doc, id).catch((error: unknown) => { throw stop(error); });
          if (id !== standardId && found.current.usesStandard) continue;
          const change = changeOf(doc, id, found, patchOf[doc]);
          if (change) writes.push(change);
          if (id !== standardId) continue;
          const read = doc === "driver_app_config" ? withDriverRules : withRiderRules;
          const stored = read(was, found.live);
          // Another admin changed the country's rules after this page read them.
          if (!stored || countryLines(was, stored).length) throw new SettingsChanged();
          written = read(written, patchOf[doc](found.live)) ?? written;
        }
      }
      // A rule the documents have no place for is never said to be live: nothing of the publish is sent.
      const [lost] = notCarried(written, now);
      if (lost) throw new Error(tr("This cannot be saved on the server yet: {0}. Put it back, then publish the rest.", [lost]));
      out.push({ part, writes });
    }
    return out;
  }

  async function readDispatch(fallback: unknown): Promise<DispatchBook> {
    const book = normalizeDispatchBook(fallback);
    const live = { ...book.live };
    const drivers = new Map<string, Doc | null>();
    const riders = new Map<string, Doc | null>();
    const pinRead = new Set<string>();
    const countryRules = readCountryRules(book);
    await Promise.all(readScopes().map(async (id) => {
      // One read first tells whether the server knows the zone at all.
      const rules = await draft("dispatch", id, true);
      const driver = unknownZones.has(id) ? null : await draft("driver_app_config", id, true, shown);
      drivers.set(id, driver?.document ?? null);
      if (typeof (driver?.document?.["pickupPin"] as { required?: unknown } | undefined)?.required === "boolean") pinRead.add(id);
      // One rider document read serves v0.18.115 BQ-V21 (the pickup entrance chips switch, Dispatch › Rides) and
      // v0.18.116 BQ-S10 (the Share trip switch, Dispatch › Safety). Read on its own (never marks the zone unknown); a
      // zone without one, or a failed read, keeps the rules' own values.
      // S10 round 2 (supervisor SF-A1): a FAILED read is remembered, so the next Dispatch publish of the zone leaves
      // shareTrip and booking.pickupSpots out (the values shown are then only the browser's own).
      riderUnread.delete(id);
      const rider = driver ? await readDraft(shown, "rider_app_config", id).catch(() => { riderUnread.add(id); return null; }) : null;
      riders.set(id, rider?.document ?? null);
      // G3: what of the zone's app documents is saved but not live (shown above the editor).
      if (driver && !countryOfStandard(id)) await markUnpublished("driver_app_config", id, driver).catch(() => undefined);
      if (rules || driver) live[id] = rulesOfDispatch(rules?.document ?? null, driver?.document ?? null, liveRules(book, id), rider?.document ?? null);
    }));
    // Owner 2026-10-28: History shows the server's published versions, so "Ångra" can put the one before back.
    const rows: Array<HistoryEntry & { zoneId: string }> = [];
    await Promise.all(Object.keys(live).filter((id) => !countryOfStandard(id) && readScopes().includes(id)).map(async (id) => {
      const page = await http.json<{ items?: HistoryEntry[] }>(`/admin/config/dispatch/history?zoneId=${encodeURIComponent(id)}&limit=10`).catch(() => null);
      for (const item of page?.items ?? []) rows.push({ ...item, zoneId: id });
    }));
    rows.sort((a, b) => Date.parse(b.publishedAt) - Date.parse(a.publishedAt) || b.version - a.version);
    // Checker #204: a zone whose server draft is newer than what is live (Save draft) shows the LIVE document as live
    // and the draft as its draft, so Publish now still has something to publish (it read the draft as live before).
    const draftsOf: Record<string, ReturnType<typeof liveRules>> = {};
    for (const id of Object.keys(live)) {
      const rules = drafts.get(key("dispatch", id));
      if (!rules || rules.usesStandard || rules.version <= rules.liveVersion || rules.liveVersion < 1) continue;
      const newest = rows.filter((row) => row.zoneId === id).sort((a, b) => b.version - a.version)[0];
      if (!newest) continue;
      const shown = live[id]!;
      live[id] = rulesOfDispatch(newest.document, drivers.get(id) ?? null, liveRules(book, id), riders.get(id) ?? null);
      if (JSON.stringify(shown) !== JSON.stringify(live[id])) draftsOf[id] = shown;
    }
    const liveCountries = await countryRules;
    dispatchVersions.clear();
    const versions: DispatchBook["versions"] = rows.map((row, i) => {
      const rev = rows.length - i;
      const older = rows.filter((other) => other.zoneId === row.zoneId && other.version < row.version).sort((a, b) => b.version - a.version)[0];
      const liveVersion = Math.max(...rows.filter((other) => other.zoneId === row.zoneId).map((other) => other.version));
      dispatchVersions.set(rev, { zoneId: row.zoneId, version: row.version, previous: older?.version ?? null, liveVersion });
      const name = zoneById(row.zoneId)?.name ?? row.zoneId;
      return {
        rev,
        at: row.publishedAt,
        actorId: row.publishedBy ?? "",
        note: row.action === "restore" ? `Undo: version ${row.restoredFrom ?? "?"} again` : copiedNoteText(row.note ?? "", (text, values) => tr(text as Parameters<typeof tr>[0], values as string[])),
        zoneIds: [row.zoneId],
        lines: [`${name} · version ${row.version}`],
        live: { ...live, [row.zoneId]: rulesOfDispatch(row.document, drivers.get(row.zoneId) ?? null, liveRules(book, row.zoneId), riders.get(row.zoneId) ?? null) },
        liveCountries,
      };
    });
    // v0.18.6 (owner G4-F2..F4, F6): saved presets, driver groups, radar zones and their rules, and events are the
    // server's (contract.json#dispatchTools), never the demo's samples. Dispatch changes never wait for a second admin
    // (G4-F1) and cancel checks are built with group 5 (G4-F5), so neither has anything on live.
    const tools = await readTools();
    const next = { ...book, live, liveCountries, draft: { ...book.draft, ...draftsOf }, ...tools, approvals: [], cancelChecks: {}, ...(versions.length ? { versions } : {}) };
    slices.set(DISPATCH_KEY, next);
    baseline.dispatch = next;
    pinKnown = pinRead;
    return next;
  }

  /** A country_rules document as the panel's Tips & limits, over the country's other settings. */
  function settingsOfRules(base: CountrySettings, market: (typeof MARKETS)[number], document: unknown): CountrySettings {
    const doc = document as { tips?: Array<{ amount: { amountMinor: number }; enabled: boolean }>; raiseSteps?: Array<{ amount: { amountMinor: number }; enabled: boolean }>; driverBonus?: { defaultLimit?: { amountMinor: number } } };
    const options = (list: typeof doc.tips, prefix: string) => (list ?? []).map((item, index) => ({ id: `${prefix}${index + 1}`, amount: item.amount.amountMinor / market.minorUnits, enabled: item.enabled }));
    return {
      ...base,
      ...(doc.tips ? { tips: options(doc.tips, "t") } : {}),
      ...(doc.raiseSteps ? { raiseSteps: options(doc.raiseSteps, "r") } : {}),
      ...(doc.driverBonus?.defaultLimit ? { driverBonusLimit: doc.driverBonus.defaultLimit.amountMinor / market.minorUnits } : {}),
      // v0.18.26: per-person limits (CountryRules.limits).
      personLimits: personLimitsOf((document as { limits?: unknown }).limits),
      // v0.18.33: CountryRules.onTripOffers (missing = 70).
      chainLateFreeCancelMin: (() => { const v = (document as { onTripOffers?: { lateFreeCancelMin?: unknown } }).onTripOffers?.lateFreeCancelMin; return typeof v === "number" && v >= 0 && v <= 120 ? v : 10; })(),
      // v0.18.38 §62: CountryRules.calls (missing = the defaults).
      calls: callSettingsOf((document as { calls?: unknown }).calls),
      // v0.18.56 §78: CountryRules.chat (missing = the defaults).
      chat: chatSettingsOf((document as { chat?: unknown }).chat),
      // v0.18.346 (contract.json#driverSound): CountryRules.driverSound (missing = the start values).
      driverSound: driverSoundOf((document as { driverSound?: unknown }).driverSound),
      // v0.18.43 §64: CountryRules.dontMatchAgain (missing = the defaults).
      dontMatchAgain: dontMatchOf((document as { dontMatchAgain?: unknown }).dontMatchAgain),
      // v0.18.57 §79: CountryRules.emergencyNumbers (missing = the country default).
      emergencyNumbers: emergencyNumbersOf((document as { emergencyNumbers?: unknown }).emergencyNumbers, market.id as MarketId),
      // v0.18.101 §92 (BQ-V34): CountryRules.sosContactsSms (missing = on).
      sosContactsSms: sosContactsSmsOf((document as { sosContactsSms?: unknown }).sosContactsSms),
      // v0.18.218 (contract.json#staleFix): CountryRules.staleFixMaxMinutes (missing = 20).
      staleFixMaxMinutes: staleFixMinutesOf((document as { staleFixMaxMinutes?: unknown }).staleFixMaxMinutes),
      // v0.18.133 (contract.json#smsSignIn): CountryRules.smsSignIn (missing = off, 200 a day).
      smsSignIn: smsSignInOf((document as { smsSignIn?: unknown }).smsSignIn),
      // v0.18.157 (contract.json#smsSignIn.otherCountries): missing = on, 50.
      smsSignInOther: smsOtherOf((document as { smsSignInOtherCountries?: unknown }).smsSignInOtherCountries),
      // v0.18.189 (contract.json#biometricSignIn): missing = on, no maximum age.
      biometricSignIn: biometricSignInOf((document as { biometricSignIn?: unknown }).biometricSignIn),
      onTripMinDonePct: (() => { const v = (document as { onTripOffers?: { minRouteDonePct?: unknown } }).onTripOffers?.minRouteDonePct; return typeof v === "number" && v >= 0 && v <= 100 ? v : 70; })(),
      // Fix job 0 (owner A2-1): read on the Standard; the server ignores a zone's own value.
      ...((document as { walletCreditMax?: { amountMinor: number } }).walletCreditMax ? { walletCreditMax: (document as { walletCreditMax: { amountMinor: number } }).walletCreditMax.amountMinor / market.minorUnits } : {}),
      // S5 J9 (v0.18.84): Max rider debt and the driver owes-limit (the Standard's; missing or another currency = default).
      ...debtSettingsOfRules(document, market.id as MarketId),
      // v0.18.139: the monthly pay request (the Standard's; missing = off).
      ...payRequestOfRules(document, market.id as MarketId),
      // v0.18.110 BQ-V44: CountryRules.bonusCampaignMax (missing = the contract default).
      ...((document as { bonusCampaignMax?: { amountMinor: number } }).bonusCampaignMax ? { bonusCampaignMax: (document as { bonusCampaignMax: { amountMinor: number } }).bonusCampaignMax.amountMinor / market.minorUnits } : {}),
      ...((document as { driverPayChangeMax?: { amountMinor: number } }).driverPayChangeMax ? { driverPayChangeMax: (document as { driverPayChangeMax: { amountMinor: number } }).driverPayChangeMax.amountMinor / market.minorUnits } : {}),
    };
  }

  /**
   * Each open zone's served `doc` (its own document, else the Standard's), in the market's zone order; null when nothing
   * is known for the zone. Read directly: a zone without a document of its own is no reason to stop reading the others.
   */
  async function servedDocs(market: (typeof MARKETS)[number], doc: ConfigDocName, standard: Doc | null): Promise<Array<[string, Doc | null]>> {
    return Promise.all(market.zones.map(async (zone): Promise<[string, Doc | null]> => {
      const found = unknownZones.has(zone.id) ? null : await readDraft(http, doc, zone.id).catch(() => null);
      if (!found || found.usesStandard) return [zone.id, standard];
      return [zone.id, found.document];
    }));
  }

  /** The payment methods every open zone of the country serves; null if none is known. */
  function servedMethods(zoneDocs: Array<[string, Doc | null]>, standard: unknown): { on: string[]; mixed: Partial<Record<ZonePaymentMethod, string[]>> } | null {
    const standardList = Array.isArray(standard) ? (standard as string[]) : null;
    const zoneLists = zoneDocs.map(([zone, doc]): [string, string[] | null] => {
      const list = (doc as { paymentMethods?: unknown } | null)?.paymentMethods;
      return [zone, Array.isArray(list) ? (list as string[]) : null];
    });
    const known = zoneLists.filter((entry): entry is [string, string[]] => entry[1] !== null);
    if (!known.length) return standardList ? { on: standardList, mixed: {} } : null;
    const on = known.reduce((all, [, list]) => all.filter((method) => list.includes(method)), known[0][1]);
    // Live G8 fix 1 (decision driver-g8.md #2): a method some zones serve and others do not is mixed, with the zones
    // where it is off, so the page never shows one zone's choice as the whole country's.
    const mixed: Partial<Record<ZonePaymentMethod, string[]>> = {};
    for (const method of ZONE_PAYMENT_METHODS) {
      if (on.includes(method) || !known.some(([, list]) => list.includes(method))) continue;
      mixed[method] = known.filter(([, list]) => !list.includes(method)).map(([zone]) => zone);
    }
    return { on, mixed };
  }

  /** A served rider document's tip rules (contract RiderAppConfig.tipRules); absent = both off (the apps' default). */
  function tipRulesOf(doc: Doc | null, market: (typeof MARKETS)[number], base: CountrySettings["tipRules"]): CountrySettings["tipRules"] {
    const raw = (doc as { tipRules?: { cashAfterTrip?: unknown; customAmount?: unknown; customMax?: { amountMinor?: number }; cashInCarMinutes?: unknown } } | null)?.tipRules;
    // v0.18.91 job C8: the cash-tip time in the car the zone serves; missing / out of range = the default (5).
    const minutes = raw?.cashInCarMinutes;
    const cashInCarMinutes = typeof minutes === "number" && Number.isInteger(minutes) && minutes >= TIP_CASH_IN_CAR_MINUTES.min && minutes <= TIP_CASH_IN_CAR_MINUTES.max ? minutes : TIP_CASH_IN_CAR_MINUTES.default;
    return { cashAfterTrip: raw?.cashAfterTrip === true, customAmount: raw?.customAmount === true, customMax: typeof raw?.customMax?.amountMinor === "number" ? raw.customMax.amountMinor / market.minorUnits : base.customMax, cashInCarMinutes };
  }

  /**
   * Live G8 round 3 item 1: the tip rules the zones serve. Tips & limits saves each chosen zone's rider document, so the
   * Standard alone is not what the riders get. Zones that differ make a switch mixed, with the zones where it is off.
   */
  function servedTipRules(zoneDocs: Array<[string, Doc | null]>, market: (typeof MARKETS)[number], base: CountrySettings["tipRules"]): { rules: CountrySettings["tipRules"]; mixed?: MixedTipRules } | null {
    const known = zoneDocs.filter((entry): entry is [string, Doc] => entry[1] !== null).map(([zone, doc]) => [zone, tipRulesOf(doc, market, base)] as const);
    if (!known.length) return null;
    const mixed = mixedTipAcross(known);
    const rules = { ...known[0][1] };
    for (const flag of TIP_FLAGS) if (mixed?.[flag]) rules[flag] = false;
    return { rules, ...(mixed ? { mixed } : {}) };
  }

  /** Live G8 round 3 item 2: the default language the zones serve to `app` (the most common one); null if none is known. */
  function servedLanguage(zoneDocs: Array<[string, Doc | null]>, app: "rider" | "driver" | "admin"): AppLanguage | null {
    const counts = new Map<AppLanguage, number>();
    for (const [, doc] of zoneDocs) {
      const value = (doc as { languages?: { default?: Record<string, unknown> } } | null)?.languages?.default?.[app];
      if ((APP_LANGUAGES as readonly unknown[]).includes(value)) counts.set(value as AppLanguage, (counts.get(value as AppLanguage) ?? 0) + 1);
    }
    let best: AppLanguage | null = null;
    for (const [lang, count] of counts) if (best === null || count > (counts.get(best) ?? 0)) best = lang;
    return best;
  }

  async function readCountries(fallback: unknown): Promise<CountrySettingsBook> {
    // Live G8 fix 2: the pages ask with a null fallback (useCountrySettings, I18nProvider); reading `.countries` of it
    // threw before any request, so the page showed the defaults (every method ticked) instead of what the server serves.
    const book = normalizeCountrySettingsBook(fallback ?? null);
    const countries = { ...book.countries };
    await Promise.all(readMarkets().map(async (market) => {
      const found = await draft("country_rules", standardKey(market.id), true);
      if (found) countries[market.id] = settingsOfRules(countrySettingsOf(book, market.id), market, found.document);
      // v0.18.10 (G8): payment methods, tip rules and languages as the riders and drivers of the country get them.
      const rider = await draft("rider_app_config", standardKey(market.id), true).catch(() => null);
      // Read directly: a Standard without a driver document is no reason to stop reading its other documents.
      const driver = await readDraft(http, "driver_app_config", standardKey(market.id)).catch(() => null);
      const doc = rider?.document ?? null;
      const base = countries[market.id] ?? countrySettingsOf(book, market.id);
      // Live G8 6c: a method is ticked only when the server serves it. The riders get their zone's own document (or the
      // Standard when the zone follows it), so the zones' documents are read too: the Standard alone could still hold a
      // method the zones no longer serve, and then the page showed it ticked and Save stayed off ("no unsaved change").
      const [riderZones, driverZones] = await Promise.all([servedDocs(market, "rider_app_config", doc), servedDocs(market, "driver_app_config", driver?.document ?? null)]);
      const served = servedMethods(riderZones, (doc as { paymentMethods?: unknown } | null)?.paymentMethods);
      const tips = servedTipRules(riderZones, market, base.tipRules) ?? (doc ? { rules: tipRulesOf(doc, market, base.tipRules) } : null);
      const lang = { rider: servedLanguage(riderZones, "rider"), driver: servedLanguage(driverZones, "driver"), admin: servedLanguage(riderZones, "admin") };
      const on = served?.on;
      const mixed = served && Object.keys(served.mixed).length ? served.mixed : undefined;
      countries[market.id] = {
        ...base,
        ...(on ? { paymentMethods: { cash: on.includes("cash"), card: on.includes("card"), apple_pay: on.includes("apple_pay"), google_pay: on.includes("google_pay") }, mixedMethods: mixed } : {}),
        ...(tips ? { tipRules: tips.rules, mixedTipRules: tips.mixed } : {}),
        // v0.18.33 (owner Q6): "Use wallet first" is on unless the Standard or a zone of the country has it off.
        walletFirst: [doc, ...riderZones.map(([, zoneDoc]) => zoneDoc)].every((d) => (d as { wallet?: { usedFirst?: unknown } } | null)?.wallet?.usedFirst !== false),
        languages: { rider: lang.rider ?? base.languages.rider, driver: lang.driver ?? base.languages.driver, admin: lang.admin ?? base.languages.admin },
      };
    }));
    const next = { ...book, countries };
    slices.set(COUNTRY_SETTINGS_KEY, next);
    baseline.countries = next;
    return next;
  }

  /**
   * v0.8.1 (owner 2026-10-28): Tips & limits of every zone and Standard as the server has them ("Uses standard"
   * marked). Read only when the Tips & limits tab opens, so the rest of the panel does not wait for it.
   */
  async function readZoneRules(): Promise<Record<string, CountrySettings>> {
    const book = (slices.get(COUNTRY_SETTINGS_KEY) as CountrySettingsBook | undefined) ?? { draftRev: 0, countries: {} as CountrySettingsBook["countries"] };
    const zones: Record<string, CountrySettings> = {};
    await Promise.all(readScopes().map(async (id) => {
      const market = marketOfZone(id);
      if (!market) return;
      // A zone the server cannot answer for keeps its country's values (the tab still opens).
      const found = await draft("country_rules", id, true).catch(() => null);
      const base = countrySettingsOf(book, market.id);
      const settings = found ? settingsOfRules(base, market, found.document) : base;
      // Live G8 round 3 item 1: the tip rules this scope's riders get (its own rider document, else the Standard's).
      // The page read them only from the country's Standard, so after a zone save it showed the switch off.
      const own = await draft("rider_app_config", id, true).catch(() => null);
      const served = own && !own.usesStandard ? own : await draft("rider_app_config", standardKey(market.id), true).catch(() => null);
      const rest = { ...settings, mixedTipRules: undefined };
      if (found || served) zones[id] = served ? { ...rest, tipRules: tipRulesOf(served.document, market, base.tipRules) } : rest;
    }));
    baseline.zoneRules = zones;
    return zones;
  }

  /** G3: compares a zone's app draft with its live document and remembers what is not published (keys only). */
  async function markUnpublished(doc: ConfigDocName, id: string, current: Draft | null): Promise<Doc | null | undefined> {
    const live = await liveDocumentOf(shown, doc, id);
    unpublishedMarks.set(doc, id, current && live && !current.usesStandard ? unpublishedKeys(current.document, live) : live === null && current && !current.usesStandard ? Object.keys(current.document).filter((k) => k !== "version" && k !== "publishedAt") : undefined);
    return live;
  }

  /**
   * The rider and driver documents a page owns parts of, built by the admin's exporters, over the server's.
   * G3 (owner: every admin setting must work on live): compared with what is LIVE, not with the draft, so a draft
   * that already holds the change is published too; a scope with nothing on the server gets the admin's full
   * document (it was skipped before, so the change never reached the apps). `source` builds the parts from another
   * scope (a zone that follows its country's Standard rules gets the Standard's parts). `save` (a Tips & limits
   * save): its id goes into the publish note, and with `viaStandard` a zone whose document uses the Standard is left
   * on it (the Standard is saved too, so the zone gets the change by using it).
   */
  async function publishAppParts(id: string, owned: OwnedParts, state: ReturnType<typeof appConfigState>, source: string, before: ReturnType<typeof appConfigState>, save?: { saveId?: string; viaStandard: boolean }): Promise<void> {
    for (const [doc, keys, build] of [["rider_app_config", owned.rider, riderAppConfig], ["driver_app_config", owned.driver, driverAppConfig]] as const) {
      if (!keys.length) continue;
      const current = await draft(doc, id, true);
      if (save?.viaStandard && current?.usesStandard === true) continue;
      const was = build(source, before) as unknown as Doc;
      // S10 admin rebase over V21 (SF-A1): paths that were never read from the server (booking.pickupSpots after a
      // failed rider read) are built as they were before the edit, so they are not written (left out of a new document).
      const serverKeeps = doc === "rider_app_config" ? owned.riderServerKeeps ?? [] : [];
      const built = serverKeeps.length ? keepPaths(build(source, state) as unknown as Doc, current ? was : null, serverKeeps) : (build(source, state) as unknown as Doc);
      // Live sweep 2026-11-02 H1: with the state before the edit, only the fields the admin changed are written over
      // the server's document; fields the page does not show (booking horizon, rest minutes…) stay the server's.
      const patched = current ? patchChanged(current.document, was, built, keys) : { ...built, ...("zoneId" in built && !countryOfStandard(id) ? { zoneId: id } : {}) };
      // G2: features.pin (and any riderAlways path) is written on every publish, so a stale server value is corrected.
      const always = doc === "rider_app_config" ? owned.riderAlways ?? [] : [];
      const written = current && always.length ? writePaths(patched, built, always) : patched;
      // Job 21: a changed long ride goes out whole, as the server reads it (a stored raise above 50 is refused on a save).
      // MONEY: a document made new here never carries pickup pay: no admin set it (Pricing › Pickup pay does).
      // The same for the country's rules (Dispatch reads them first): only a country publish sets them.
      if (!current) for (const name of ["pickupPay", "drivingLimits", "cancelReasons"]) delete written[name];
      // The feature switches (the rider's wallet) too: only Settings › Features sets them. The server serves features.pin itself.
      if (!current && !keys.includes("features")) delete written["features"];
      if (!current && doc === "driver_app_config") delete (written["waiting"] as Doc | undefined)?.["driverSharePct"];
      const document = current && keys.includes("longRide") && JSON.stringify(written["longRide"]) !== JSON.stringify(current.document["longRide"]) ? { ...written, longRide: { ...(written["longRide"] as Doc), ...(built["longRide"] as Doc) } } : written;
      const live = current ? await liveDocumentOf(http, doc, id) : null;
      await savePublishLive(http, doc, id, current, document, live, save?.saveId ? saveNote(save.saveId, current?.usesStandard === true) : undefined);
      drafts.delete(key(doc, id));
      unpublishedMarks.set(doc, id, countryOfStandard(id) ? undefined : []);
      if (current?.usesStandard) standardMarks.set(doc, id, false);
    }
  }

  /**
   * G3: a zone with its own app document never sees its country's Standard (the server serves the zone's row). When
   * the Standard's Dispatch rules are published, the zones whose Dispatch rules follow the Standard but whose app
   * documents are their own get the Standard's parts too, so their drivers really get the change.
   */
  async function followers(standardId: string, rulesDoc: ConfigDocName): Promise<string[]> {
    const country = countryOfStandard(standardId);
    if (!country) return [];
    const zones = readScopes().filter((id) => marketOfZone(id)?.id === country && !countryOfStandard(id) && !unknownZones.has(id));
    const out: string[] = [];
    for (const id of zones) {
      const rules = await draft(rulesDoc, id).catch(() => null);
      if (rules?.usesStandard !== true) continue;
      const app = await draft("driver_app_config", id).catch(() => null);
      if (app && app.usesStandard !== true) out.push(id);
    }
    return out;
  }

  const stateWith = (patch: Record<string, unknown>) => appConfigState({ pricing: slices.get(PRICING_KEY), dispatch: slices.get(DISPATCH_KEY), countrySettings: slices.get(COUNTRY_SETTINGS_KEY), ...patch, now: now() });

  async function publishPricing(store: PricingStore): Promise<string> {
    const zoneIds = store.history[0]?.rev === store.draftRev ? store.history[0].zoneIds : [];
    // Live sweep 2026-11-02: only what the admin changed since the server read goes over the server's document.
    const prior = baseline.pricing ?? (await readPricing(null));
    const copies = await pricingCopies.toPublish(zoneIds, store.seen);
    const pickup = await pickupChanges(store, zoneIds);
    const pickupParts = pickup.writes.map((change) => `${tr("Pickup pay")} · ${scopeName(change.id)}`);
    for (const [index, id] of zoneIds.entries()) {
      const current = copies.get(id) ?? null;
      const built = pricingDocumentOf(zoneBook(store, id), id, current?.document ?? null);
      // v0.18.222 (contract.json#pickupLock): the served pickupLock (with its source) is never sent back as is; it is
      // written only when edited or the document's own, and "Use country standard" names it in removeKeys.
      const lock = zoneBook(store, id).fees.pickupLock;
      const merged = current ? patchChanged(current.document, pricingDocumentOf(zoneBook(prior, id), id, current.document), built) : built;
      // v0.18.259: once any part of fees.cleaningClaims is written, the whole object goes (on, chargeOn, askWithinHours),
      // never a half object; untouched, nothing is added (an older server keeps its document as it is).
      wholeCleaningClaims(merged, built);
      // Only the pickup pay changed: the zone's prices are not published again (a zone on the Standard gets no copy).
      if (pickup.changed.has(id) && JSON.stringify(pricingDocumentOf(zoneBook(prior, id), id, current?.document ?? null)) === JSON.stringify(built)) continue;
      // B10: a cleaning fee above the maximum is refused (400 invalid_document); the panel says so in its own words.
      await savePublish(http, "pricing", id, current, withoutRemovedPricingKeys(withPickupLock(merged, lock).document), undefined, withPickupLock(merged, lock).removeKeys)
        .catch((error: unknown) => {
          const own = explainCleaningFee(error, id, zoneBook(store, id).fees.cleaningFee, zoneBook(prior, id).fees.cleaningFee);
          const left = [...zoneIds.slice(index).map((zone) => `${tr("Prices")} · ${scopeName(zone)}`), ...pickupParts];
          throw zoneIds.length + pickupParts.length > 1 ? notSaved(own, left) : own;
        })
        .finally(() => drafts.delete(key("pricing", id)));
      // fee-zero 2026-11-15: the page re-reads right after a publish; the draft read before it (10 s cache) would show
      // the old values again (app fee 0 → 10). Like Dispatch, the next read asks the server.
      pricingCopies.forget(id);
    }
    // Publishing prices rewrites the driver document on the server (waiting, pickup fee): the pickup pay goes over that one.
    await writeAppChanges(pickup.writes.length ? (await pickupChanges(store, zoneIds).catch((error: unknown) => { throw notSaved(error, pickupParts); })).writes : [], tr("Pickup pay"));
    slices.set(PRICING_KEY, store);
    baseline.pricing = store;
    if (pickup.viaStandard.length) return tr("Published. These zones use the Standard and got it through the Standard, with no copy of their own: {0}.", [pickup.viaStandard.map(scopeName).join(", ")]);
    return "Published.";
  }

  const toolsHttp = { json: http.json, post: http.post, put: http.put, del: (path: string) => (http.del ? http.del(path) : Promise.reject(new Error("DELETE is not available."))) };

  /** The server's dispatch tools; what the last read (or save) saw is what the next save is compared with. */
  let lastTools: DispatchTools = { presets: [], groups: [], radarZones: [], radarZoneRules: [], events: [] };
  let toolsAt = 0;
  async function readTools(): Promise<DispatchTools> {
    // Deliberate, like the zone drafts: a state fresher than 10 s is reused, so the page's re-read right after a save
    // shows what the save's answers made, never a list the server has not caught up with yet. It heals itself: a
    // refusal (409 version_mismatch, 404) or a failed read drops the window and the next read asks the server.
    if (Date.now() - toolsAt < 10_000) return lastTools;
    toolsAt = 0;
    lastTools = await readDispatchTools(toolsHttp);
    toolsAt = Date.now();
    return lastTools;
  }

  /** Another admin (or none) is signed in: nothing read for the one before may be shown or compared with. */
  function forget(): void {
    lastTools = { presets: [], groups: [], radarZones: [], radarZoneRules: [], events: [] };
    toolsAt = 0;
    forgetReads();
    forgetUnanswered(http);
    pricingCopies.forget();
    onboardingCopies.forget();
    drafts.clear();
    readAt.clear();
    unknownZones.clear();
    tipsSaves.clear();
    slices.clear();
    resetBaselines();
  }

  /**
   * v0.18.6 (G4-F2..F4, F6): a save from Presets, Driver groups, Radar zones, Radar zone rules or Events. The page
   * hands the whole book; each item that differs from what the server had becomes one POST / PUT / DELETE with its
   * version. Afterwards the server's items are read again (new ids and versions).
   */
  async function saveTools(book: DispatchBook, done: string): Promise<string | SettingsAnswer> {
    const calls = toolCalls(lastTools, toolsOf(book));
    // Job 34: a preset holds a dispatch document's parts, so the same rule as for a zone.
    await requireReofferServer(calls.map((call) => ({ before: REOFFER_DEFAULT, after: reofferOf((call.body as { values?: Doc } | undefined)?.values?.["reoffer"]) })));
    let applied: DispatchTools | null;
    try {
      applied = await sendToolCalls(toolsHttp, calls, lastTools);
    } catch (error) {
      const text = toolRefusal(error);
      toolsAt = 0;
      await readTools().catch(() => undefined);
      if (text && error instanceof ApiError) throw new ApiError(error.status, text, { code: error.code, reason: error.reason ?? undefined, retryable: false });
      throw error;
    }
    // The server's answers (201 item, 200 item, 204) are the new state; only an answer that is not the item makes a re-read.
    if (applied) {
      lastTools = applied;
      toolsAt = Date.now();
    } else {
      toolsAt = 0;
      await readTools();
    }
    const next = { ...normalizeDispatchBook(book), ...lastTools };
    slices.set(DISPATCH_KEY, next);
    if (!calls.length) return "Nothing changed.";
    // The page gets the new list with the answer, so the row is gone (or there) before the slice is read again.
    return { message: done, slice: { key: DISPATCH_KEY, value: next } };
  }

  /** Owner 2026-10-28: "Spara utkast" keeps the changed zones' rules on the server as a draft, not live. */
  async function saveDispatchDraft(book: DispatchBook, scope: string | undefined): Promise<string> {
    const chosen = (scope ?? "").split(",").filter((id) => settingsScopes().includes(id));
    const zoneIds = Object.keys(book.draft).filter((id) => settingsScopes().includes(id) && (!chosen.length || chosen.includes(id)));
    if (!zoneIds.length) throw new Error("Nothing to save. Change a rule first.");
    // Every zone is read before the first is written: a refused change writes nothing (job 34).
    const stored = new Map<string, Awaited<ReturnType<typeof draft>>>();
    for (const id of zoneIds) stored.set(id, await draft("dispatch", id, true));
    await requireReofferServer(zoneIds.map((id) => ({ before: reofferOf(stored.get(id)?.document["reoffer"]), after: draftRules(book, id).reoffer })));
    for (const id of zoneIds) {
      const current = stored.get(id) ?? null;
      const built = dispatchDocumentOf(draftRules(book, id), id, current?.document ?? null);
      // U1 (safe config saves): start from the stored document, like publishDispatch; only what the panel changed is written.
      // The "before" falls back to the zone default (never the edited rules), so an edit of a key the stored document lacks is sent.
      const document = current ? patchChanged(current.document, dispatchDocumentOf(rulesOfDispatch(current.document, null, zoneDefault(id)), id, current.document), built) : built;
      // A block the stored document lacks is written whole (not only the edited leaf), as before U1.
      if (current) for (const part of Object.keys(document)) if (!(part in current.document) && part in built) document[part] = built[part];
      await saveDraftOnly(http, "dispatch", id, current, document);
      drafts.delete(key("dispatch", id));
    }
    slices.set(DISPATCH_KEY, book);
    return "Draft saved on the server. It is not live until you publish.";
  }

  /** Owner 2026-10-28: "Ångra" puts back the zone's version before the chosen one (a new version, in the Audit). */
  async function undoDispatch(targetId: string): Promise<string> {
    const rev = Number(/(\d+)$/.exec(targetId)?.[1]);
    const row = dispatchVersions.get(rev);
    if (!row) throw new Error("That version was not found. Open History again.");
    if (row.previous === null) throw new Error("There is no earlier version of this zone to go back to.");
    await restoreVersion(http, "dispatch", row.zoneId, row.previous, row.liveVersion);
    drafts.delete(key("dispatch", row.zoneId));
    return "Undone. The version before is live again.";
  }

  async function publishDispatch(book: DispatchBook): Promise<string> {
    const version = book.versions[0];
    const zoneIds = version && version.rev === book.draftRev ? version.zoneIds : [];
    // Live sweep 2026-11-02 H1: the book as read from the server is the "before"; only what differs is written.
    // Never the slice: draft and tool saves overwrite it with the edited book. Never read yet: read the server first.
    const prior = baseline.dispatch ?? (await readDispatch(book));
    const before = stateWith({ dispatch: prior });
    // MONEY: the country's rules go on their own, to the Standard and to every zone with its own documents (below).
    const countries = (version && version.rev === book.draftRev ? version.countryIds ?? [] : []).filter((id): id is MarketId => MARKETS.some((market) => market.id === id));
    // v0.18.233 (job 32): asked only when the change needs it, and before anything is written.
    const priorBook = normalizeDispatchBook(prior);
    if (zoneIds.some((id) => needsRideCheckServer(liveRules(priorBook, id).rideCheck, liveRules(book, id).rideCheck))) await requireRideCheckServer();
    await requireReofferServer(zoneIds.map((id) => ({ before: liveRules(priorBook, id).reoffer, after: liveRules(book, id).reoffer })));
    await requireLongRide(zoneIds.map((id) => ({ id, before: liveRules(priorBook, id).longRide, after: liveRules(book, id).longRide })));
    // contract.json#bankPayouts.pendingDraft: said here, before the zone's other documents are written.
    await Promise.all(zoneIds.filter((id) => !countryOfStandard(id)).map(async (id) => {
      const saved = await draft("driver_app_config", id, true).catch(() => null);
      if (!saved) return;
      const live = await liveDocumentOf(http, "driver_app_config", id);
      if (bankPayoutsChangeWaits(saved, live)) throw new Error(`${scopeName(id)}: ${tr(BANK_PAYOUTS_WORDS.changeWaitsElsewhere)}`);
      if (bankDetailsModeChangeWaits(saved, live)) throw new Error(`${scopeName(id)}: ${tr(BANK_MODE_WORDS.changeWaitsElsewhere)}`);
    }));
    // BQ-S10 round 2 (supervisor SF-A1): a Share trip value that was never read from the server is not published. A
    // book that changes it for such a zone is refused before anything is written. S10 admin rebase over V21: the same
    // for the pickup entrance chips switch (V21), read from the same rider document.
    for (const id of zoneIds) {
      if (!riderUnread.has(id)) continue;
      const was = liveRules(normalizeDispatchBook(prior), id);
      const next = liveRules(book, id);
      if ((next.shareTrip?.on ?? true) !== (was.shareTrip?.on ?? true)) throw new Error("Share trip could not be read from the server for this zone. Reload the page and try again.");
      if ((next.pickupSpots?.on ?? true) !== (was.pickupSpots?.on ?? true)) throw new Error("Pickup entrance chips could not be read from the server for this zone. Reload the page and try again.");
      // v0.18.144: the same for Live location (switch and banner distance), read from the same rider document.
      if (JSON.stringify(liveLocationOf(next)) !== JSON.stringify(liveLocationOf(was))) throw new Error("Live location could not be read from the server for this zone. Reload the page and try again.");
      // v0.18.192: the same for the searching sheet cards (rider document).
      if (JSON.stringify(searchingSheetOf(next.searchingSheet)) !== JSON.stringify(searchingSheetOf(was.searchingSheet))) throw new Error("Searching sheet cards could not be read from the server for this zone. Reload the page and try again.");
      // v0.18.200: the same for the busy pill setting (rider document).
      if (JSON.stringify(busyLabelOf(next.busyLabel)) !== JSON.stringify(busyLabelOf(was.busyLabel))) throw new Error("Busy on Choose your ride could not be read from the server for this zone. Reload the page and try again.");
      // v0.18.223: the same for Card & Apple Pay (rider document): a zone switched off can never come back on by itself.
      if (JSON.stringify(cardPaymentsOf(next.cardPayments)) !== JSON.stringify(cardPaymentsOf(was.cardPayments))) throw new Error("Card & Apple Pay could not be read from the server for this zone. Reload the page and try again.");
    }
    const countryParts = (await countryChanges(priorBook, book, countries)).map((item) => item.part);
    slices.set(DISPATCH_KEY, book);
    // A zone's publish leaves the country's rules of its documents as the server has them.
    const state = stateWith({ dispatch: { ...book, liveCountries: priorBook.liveCountries } });
    // Owner 2026-11-16 "Stay on Standard (Rec.)": the Standard first; a zone that uses the Standard and is published
    // with the SAME rules as its Standard is not given a copy (it gets them by using the Standard, and stays on it).
    // A zone whose rules differ from the Standard's still gets its own: that is how a zone is made different.
    const viaStandardNames: string[] = [];
    const ordered = standardsFirst(zoneIds);
    for (const [index, id] of ordered.entries()) try {
      const current = await draft("dispatch", id, true);
      const standardId = countryOfStandard(id) ? null : standardKey(marketOfZone(id)?.id ?? "");
      if (standardId && zoneIds.includes(standardId) && current?.usesStandard === true && JSON.stringify({ ...liveRules(book, id), zoneId: "" }) === JSON.stringify({ ...liveRules(book, standardId), zoneId: "" })) {
        viaStandardNames.push(zoneById(id)?.name ?? id);
        continue;
      }
      const built = dispatchDocumentOf(liveRules(book, id), id, current?.document ?? null);
      const document = current ? patchChanged(current.document, dispatchDocumentOf(liveRules(normalizeDispatchBook(prior), id), id, current.document), built) : built;
      // Checker #204: compared with what is LIVE, so a saved draft that already holds the change is still published.
      try {
        await savePublishLive(http, "dispatch", id, current, document, current ? await liveDocumentOf(http, "dispatch", id) : null);
      } catch (error) {
        // v0.18.204 (Fable live ETA step 3): a 400 invalid_document about the live pickup time names its field.
        const field = error instanceof Error ? livePickupEtaServerError(error.message) : null;
        if (field) throw new Error(tr("Live pickup time — {0}: {1}", [trx(LIVE_ETA_LABEL[field.field]), field.message]), { cause: error });
        throw error;
      }
      drafts.delete(key("dispatch", id));
      const owned = dispatchOwnedFor(!riderUnread.has(id));
      await publishAppParts(id, owned, state, id, before);
      pinKnown.add(id); // G2 follow-up: this publish wrote the zone's PIN, so the page now knows it.
      for (const zone of await followers(id, "dispatch")) await publishAppParts(zone, await longRideIsOn(zone) ? { ...owned, driver: owned.driver.filter((key) => key !== "longRide") } : owned, state, id, before);
    } catch (error) {
      const left = [...ordered.slice(index).map(scopeName), ...countryParts];
      throw left.length > 1 ? notSaved(error, left) : error;
    }
    if (countries.length) for (const { part, writes } of await countryChanges(priorBook, book, countries).catch((error: unknown) => { throw notSaved(error, countryParts); })) await writeAppChanges(writes, part);
    baseline.dispatch = book;
    if (viaStandardNames.length) return tr("Published. These zones use the Standard and got it through the Standard, with no copy of their own: {0}.", [viaStandardNames.join(", ")]);
    return "Published.";
  }

  /**
   * Owner 2026-10-27: only the zones chosen at the top get the change (the Standard when chosen). A chosen
   * zone that uses the Standard gets settings of its own; no other zone is touched.
   */
  async function publishSettings(value: unknown, targets: readonly string[]): Promise<string> {
    if (!targets.length) throw new Error("Choose the zones at the top first.");
    if (value) return publishFeatures(normalizeConfig(value as ConfigBook), targets);
    const state = stateWith({ config: value });
    // Per target: what this session last sent to it, else the book the page started from (Settings has no server read).
    // Owner 2026-11-16 "Stay on Standard (Rec.)": when a country's Standard is chosen too, a chosen zone whose app
    // document uses the Standard is not given a copy (per document: rider and driver apart); the Standard goes first.
    const viaStandardNames: string[] = [];
    for (const id of [...targets.filter((item) => countryOfStandard(item)), ...targets.filter((item) => !countryOfStandard(item))]) {
      const viaStandard = !countryOfStandard(id) && targets.includes(standardKey(marketOfZone(id)?.id ?? ""));
      if (viaStandard) {
        const apps = await Promise.all((["rider_app_config", "driver_app_config"] as const).map((doc) => draft(doc, id, true).catch(() => null)));
        if (apps.some((app) => app?.usesStandard === true)) viaStandardNames.push(zoneById(id)?.name ?? id);
      }
      // G2 follow-up: features.pin only when this zone's pickupPin.required is known (Dispatch read it); else left as is.
      await publishAppParts(id, pinKnown.has(id) ? { ...OWNED.settings, riderAlways: [...RIDER_ALWAYS] } : OWNED.settings, state, id, stateWith({ config: baseline.config.has(id) ? baseline.config.get(id) : baseline.configStart }), { viaStandard });
      baseline.config.set(id, structuredClone(value));
    }
    return settingsSaid(targets, viaStandardNames);
  }

  /** Settings › Features as the chosen zones are served them (null: could not be read, not shown and never sent). */
  async function readFeatures(ids: readonly string[]): Promise<FeatureReads> {
    const served = appReader(shown);
    const read = (doc: AppDoc, id: string) => served(doc, id).then(({ live }) => featuresOf(doc, live)).catch(() => null);
    return Object.fromEntries(await Promise.all(ids.map(async (id) => [id, { rider: await read("rider_app_config", id), driver: await read("driver_app_config", id) }] as const)));
  }

  /** MONEY (the rider's wallet): only the switches the admin set go out; everything is read and checked before the first write. */
  async function publishFeatures(book: ConfigBook, targets: readonly string[]): Promise<string> {
    const start = normalizeConfig(baseline.configStart as ConfigBook | undefined);
    const [lost] = notSent(start, book);
    if (lost) throw new Error(tr("This cannot be saved on the server yet: {0}. Put it back, then publish the rest.", [lost]));
    const chosen = chosenSwitches(start, book);
    const served = appReader(http);
    const writes: AppChange[] = [];
    const viaStandard = new Set<string>();
    for (const id of standardsFirst(targets)) {
      const pin = pinKnown.has(id) ? liveRules(normalizeDispatchBook(slices.get(DISPATCH_KEY) as DispatchBook | undefined), id).pickupPin.required : undefined;
      for (const doc of ["rider_app_config", "driver_app_config"] as const) {
        if (!FEATURE_IDS[doc].some((name) => name in chosen)) continue;
        const stop = (cause?: unknown) => new Error(`${scopeName(id)} · ${tr("Features")}: ${tr(UNREAD)}`, { cause });
        const found = await served(doc, id).catch((error: unknown) => { throw stop(error); });
        if (!featuresOf(doc, found.live)) throw stop();
        if (!countryOfStandard(id) && found.current.usesStandard && targets.includes(standardKey(marketOfZone(id)?.id ?? ""))) {
          viaStandard.add(zoneById(id)?.name ?? id);
          continue;
        }
        const change = changeOf(doc, id, found, (document) => patchFeatures(doc, document, chosen, pin));
        if (change) writes.push(change);
      }
    }
    await writeAppChanges(writes, tr("Features"));
    slices.set(CONFIG_KEY, sentBook(start, book));
    if (!writes.length) return "Nothing changed.";
    return settingsSaid(targets, [...viaStandard]);
  }

  async function settingsSaid(targets: readonly string[], viaStandardNames: readonly string[]): Promise<string> {
    // G3: say which zones of a chosen Standard keep their own app settings (their drivers do not get this change).
    const own: string[] = [];
    for (const standard of targets.filter((id) => countryOfStandard(id))) {
      for (const id of readScopes().filter((zone) => marketOfZone(zone)?.id === countryOfStandard(standard) && !countryOfStandard(zone) && !targets.includes(zone) && !unknownZones.has(zone))) {
        const app = await draft("driver_app_config", id).catch(() => null);
        if (app && app.usesStandard !== true) own.push(zoneById(id)?.name ?? id);
      }
    }
    const through = viaStandardNames.length ? ` ${tr("These zones use the Standard and got it through the Standard, with no copy of their own: {0}.", [viaStandardNames.join(", ")])}` : "";
    if (own.length) return `${tr("Published. These zones have their own driver app settings and did not get it: {0}. Choose them at the top and publish again, or set them back to the Standard.", [own.join(", ")])}${through}`;
    if (through) return `${tr("Published.")}${through}`;
    return "Published.";
  }

  /**
   * v0.8.1 (owner 2026-10-28): Tips & limits go only to the zones chosen at the top (the Standard when chosen); a
   * chosen zone that used the Standard gets its own. "All zones" at the top is every zone of the country.
   * Live 2026-11-16 (Rules audits/impact/country-undo.md): when the country's Standard is chosen too, a chosen zone
   * that uses the Standard is NOT given a copy: it gets the change by using the Standard and stays on it (the save of
   * the Standard beside "All zones" detached all 11 zones of Sweden). The Standard is written first. Every publish of
   * the save carries the save's id in its note, so Undo finds the documents one save published (live/tipsUndo.ts).
   */
  async function saveCountries(book: CountrySettingsBook, targets: readonly string[]): Promise<string> {
    if (!targets.length) throw new Error("Choose the zones at the top first.");
    const priorBook = baseline.countries ?? (await readCountries(null));
    const priorZones = baseline.zoneRules ?? (await readZoneRules());
    const prior: CountrySettingsBook = { ...priorBook, zones: { ...(priorBook as { zones?: Record<string, CountrySettings> }).zones, ...priorZones } } as CountrySettingsBook;
    const saveId = newSaveId(now());
    tipsSaves.clear();
    const viaStandardNames: string[] = [];
    for (const id of [...targets.filter((item) => countryOfStandard(item)), ...targets.filter((item) => !countryOfStandard(item))]) {
      const market = marketOfZone(id);
      if (!market) continue;
      const next = zoneSettingsOf(book, market.id as MarketId, id);
      const current = await draft("country_rules", id, true);
      const viaStandard = !countryOfStandard(id) && targets.includes(standardKey(market.id));
      const appState = [stateWith({ countrySettings: { ...book, countries: { ...book.countries, [market.id]: next } } }), stateWith({ countrySettings: { ...prior, countries: { ...prior.countries, [market.id]: zoneSettingsOf(prior, market.id as MarketId, id) } } })] as const;
      if (viaStandard && current?.usesStandard === true) {
        viaStandardNames.push(zoneById(id)?.name ?? id);
        // Its rider document, when it has one of its own, still needs the tip rules (the Standard's do not reach it).
        await publishAppParts(id, { rider: ["tipRules"], driver: [] }, appState[0], id, appState[1], { saveId, viaStandard });
        continue;
      }
      const facts = zoneFacts(id);
      const hardMax = driverBonusHardMax(market.id as MarketId);
      const doc = countryRulesOf(market.id, facts.currency, { tips: next.tips.filter((t) => t.enabled).map((t) => t.amount), raiseSteps: next.raiseSteps.filter((r) => r.enabled).map((r) => r.amount), driverBonus: { defaultLimit: next.driverBonusLimit, hardMax }, driverPayChangeMax: next.driverPayChangeMax, bonusCampaignMax: next.bonusCampaignMax, personLimits: next.personLimits, onTripMinDonePct: next.onTripMinDonePct, chainLateFreeCancelMin: next.chainLateFreeCancelMin, calls: next.calls, chat: next.chat, driverSound: next.driverSound, dontMatchAgain: next.dontMatchAgain, ...(id === standardKey(market.id) ? { walletCreditMax: next.walletCreditMax, maxRiderDebt: next.maxRiderDebt, driverOwesLimit: next.driverOwesLimit, riderFeeStripe: next.riderFeeStripe, driverPayRequest: next.driverPayRequest, emergencyNumbers: next.emergencyNumbers, sosContactsSms: next.sosContactsSms, staleFixMaxMinutes: next.staleFixMaxMinutes, smsSignIn: next.smsSignIn, ...(next.biometricSignIn !== undefined ? { biometricSignIn: next.biometricSignIn } : {}), ...(market.id === SMS_OTHER_HOME && next.smsSignInOther !== undefined && JSON.stringify(next.smsSignInOther) !== JSON.stringify(smsOtherOf((current?.document as { smsSignInOtherCountries?: unknown } | undefined)?.smsSignInOtherCountries)) ? { smsSignInOther: next.smsSignInOther } : {}) } : {}) }, current?.document ?? null, { standard: id === standardKey(market.id) });
      await savePublish(http, "country_rules", id, current, doc, saveNote(saveId, current?.usesStandard === true));
      drafts.delete(key("country_rules", id));
      standardMarks.set("country_rules", id, false);
      // v0.18.10 (G8): the tip rules (cash after the trip, typed amount + max) live in the rider app document.
      await publishAppParts(id, { rider: ["tipRules"], driver: [] }, appState[0], id, appState[1], { saveId, viaStandard });
    }
    slices.set(COUNTRY_SETTINGS_KEY, book);
    // What the server took is the next baseline; the zones' rules are read again by the page.
    baseline.countries = normalizeCountrySettingsBook(book);
    baseline.zoneRules = null;
    if (viaStandardNames.length) return tr("Saved. These zones use the Standard and got it through the Standard, with no copy of their own: {0}.", [viaStandardNames.join(", ")]);
    return "Saved for the chosen zones.";
  }

  /** The newest Tips & limits save of a country (its Standard and zones), with what Undo would do to each document. */
  const tipsSaveOf = (country: string) => lastTipsSave(http, readScopes().filter((id) => (countryOfStandard(id) ?? marketOfZone(id)?.id) === country && !unknownZones.has(id)));
  /**
   * Supervisor SF-A3: the tab shows what the last read found for a while (TIPS_SAVE_FOR_MS), not a new read of every
   * History each time it opens. Any command from this panel, another admin, and a read that could not finish forget
   * it; the Undo itself always reads again before it acts.
   */
  function shownTipsSave(country: string): Promise<TipsSave | null> {
    const kept = tipsSaves.get(country);
    if (kept && Date.now() - kept.at < TIPS_SAVE_FOR_MS) return kept.save;
    const save = tipsSaveOf(country);
    // MF-R3-2: a read begun while a command runs, or one a command started or ended during, may see half a save.
    if (commandsRunning > 0) return save;
    const epoch = commandEpoch;
    tipsSaves.set(country, { at: Date.now(), save });
    const drop = () => { if (tipsSaves.get(country)?.save === save) tipsSaves.delete(country); };
    save.then((found) => { if (epoch !== commandEpoch || (found && (found.unreadable.length || found.tooLong.length))) drop(); }, drop);
    return save;
  }

  /** Undo last Tips & limits save: every document of that save goes back; `saveId` is the save the admin was shown. */
  async function undoTips(saveId: string, country: string, shown: unknown): Promise<string> {
    tipsSaves.delete(country);
    const save = await tipsSaveOf(country);
    // Supervisor MF-A1: a document that could not be read may belong to the save; nothing is undone until it can be read.
    const blocked = undoBlocked(save);
    if (blocked) throw new Error(blocked);
    if (!save || !save.documents.some((item) => item.back.to !== "nothing")) throw new Error("Nothing to undo: no Tips & limits save that can go back was found.");
    if (save.saveId !== saveId) throw new Error("Another Tips & limits save was made meanwhile. Open Tips & limits again to see what Undo would do now.");
    // MF-R3-2: Undo names every document before it acts. What it reads now must be what the dialog listed.
    const now = shownDocuments(save);
    if (!Array.isArray(shown) || shown.length !== now.length || now.some((line, index) => shown[index] !== line)) throw new Error("The save changed since you looked. Open Tips & limits again.");
    let outcome: UndoOutcome;
    try {
      outcome = await undoTipsSave(http, save);
    } finally {
      // Whatever went back, nothing read before is current any more.
      tipsSaves.delete(country);
      for (const item of save.documents) drafts.delete(key(item.doc, item.id));
      baseline.countries = null;
      baseline.zoneRules = null;
    }
    for (const item of outcome.undone) if (item.back.to === "standard") standardMarks.set(item.doc, item.id, true);
    if (!outcome.undone.length) throw new Error("Nothing was undone: every document of that save was changed after it.");
    const done = tr("Undone: {0} document(s) of the last Tips & limits save are back as before.", [outcome.undone.length]);
    return outcome.skipped.length ? `${done} ${tr("Not undone: {0}", [outcome.skipped.map(savedLine).join(" ")])}` : done;
  }

  /**
   * v0.18.10 (G8 item 2): Settings › Payment methods per country go to the server: the rider and driver documents of the
   * country's Standard and of every open zone of the country (paymentMethods = the ticked ones; never Google Pay).
   */
  async function saveMethods(book: CountrySettingsBook): Promise<string> {
    // Live G8 fix 1: only the countries whose payment methods changed are published (a language-only save leaves every
    // zone's paymentMethods as it is); a mixed method that was set is made the same in the whole country.
    const before = normalizeCountrySettingsBook(baseline.countries ?? (await readCountries(null)));
    const methodsIn = new Set(MARKETS.filter((market) => methodsChanged(countrySettingsOf(before, market.id), countrySettingsOf(book, market.id))).map((market) => market.id));
    // Live G8 round 3 item 2: the default languages go to the zones' rider and driver documents (languages.default),
    // where the apps and this panel read them. A language-only save sent nothing before and still said "saved".
    const languagesIn = new Set(MARKETS.filter((market) => languagesChanged(countrySettingsOf(before, market.id), countrySettingsOf(book, market.id))).map((market) => market.id));
    const walletIn = new Set(MARKETS.filter((market) => walletFirstChanged(countrySettingsOf(before, market.id), countrySettingsOf(book, market.id))).map((market) => market.id));
    const changed = new Set([...methodsIn, ...languagesIn, ...walletIn]);
    if (!changed.size) throw new Error("Nothing to save: no payment method or language changed.");
    const scopes = readScopes().filter((id) => changed.has((countryOfStandard(id) ?? marketOfZone(id)?.id) as MarketId));
    // Live G8 fix 2: a country Movera is not open in (Tunisia) has no Standard or zones on the server, so nothing could be
    // written; it said "saved" and the box was ticked again after a reload. Nothing is sent, and the admin is told why.
    const unwritable = [...changed].filter((country) => !scopes.some((id) => (countryOfStandard(id) ?? marketOfZone(id)?.id) === country));
    if (unwritable.length) throw new Error(tr("Not saved: Movera is not open in {0} yet, so the server has no zones there to send payment methods to.", [unwritable.map((country) => trx(COUNTRY_LABEL[country])).join(", ")]));
    const partsOf = (id: string) => {
      const country = (countryOfStandard(id) ?? marketOfZone(id)?.id) as MarketId;
      const keys = [...(methodsIn.has(country) ? ["paymentMethods"] : []), ...(languagesIn.has(country) ? ["languages"] : [])];
      return { rider: [...keys, ...(walletIn.has(country) ? ["wallet"] : [])], driver: keys };
    };
    const state = stateWith({ countrySettings: book });
    const beforeState = stateWith({ countrySettings: before });
    // Live G8 6c: about 30 documents. One by one took over a minute and a reload in the middle left zones not updated.
    // Now a few at a time, the browser asks before the page is left while it runs, and the zones that failed are named;
    // Save stays on, and pressing it again sends only what is not live yet (the same document is skipped).
    const failed: string[] = [];
    const leaving = (event: Event) => {
      event.preventDefault();
      Reflect.set(event, "returnValue", "");
    };
    globalThis.addEventListener?.("beforeunload", leaving);
    try {
      await inBatches(scopes, METHODS_AT_ONCE, async (id) => {
        try {
          await publishAppParts(id, partsOf(id), state, id, beforeState);
        } catch (error) {
          if (error instanceof SettingsChanged) throw error;
          failed.push(id);
        }
      });
    } finally {
      globalThis.removeEventListener?.("beforeunload", leaving);
    }
    if (failed.length) {
      const standardName = (country: MarketId) => tr("Standard {0}", [trx(COUNTRY_LABEL[country])]);
      const names = scopes.filter((id) => failed.includes(id)).map((id) => (countryOfStandard(id) ? standardName(countryOfStandard(id) as MarketId) : (zoneById(id)?.name ?? id)));
      throw new Error(`${tr("Some zones were not updated.")} ${tr("Press Save again to update them.")} ${names.join(", ")}`);
    }
    slices.set(COUNTRY_SETTINGS_KEY, { ...book, countries: Object.fromEntries(Object.entries(book.countries).map(([country, settings]) => [country, methodsIn.has(country as MarketId) ? { ...settings, mixedMethods: undefined } : settings])) });
    baseline.countries = normalizeCountrySettingsBook(slices.get(COUNTRY_SETTINGS_KEY) ?? null);
    return methodsIn.size ? "Payment methods published to every zone." : "Languages published to every zone.";
  }

  /**
   * Contract v0.17.0 §25: the onboarding settings of each country (GET /admin/config/onboarding?country). A country
   * with nothing published answers the contract defaults (liveVersion 0); one the server cannot answer keeps them.
   */
  const onboardingCopies = pageCopies(http, "onboarding", (id) => readPublished(http, "onboarding", id));
  async function readOnboarding(fallback: unknown): Promise<SettingsBook> {
    const book = normalizeSettingsBook(fallback);
    const countries = { ...book.countries };
    // A closed country (TN) has nothing published and asks for no documents: it keeps its defaults, no call (owner G2 R10).
    await Promise.all(MARKETS.filter((market) => OPEN[market.id]).map(async (market) => {
      // Read directly: a country whose zone documents are missing still has onboarding settings (defaults at least).
      const found = await onboardingCopies.show(standardKey(market.id)).catch(() => null);
      if (!found) return;
      const document = found.document as unknown as SettingsDoc;
      countries[market.id] = { draftVersion: found.version, liveVersion: found.liveVersion, document };
      baseline.onboarding.set(market.id, structuredClone(found.document));
      registerCountryTypes(market.id, document);
    }));
    const next = normalizeSettingsBook({ ...book, countries });
    slices.set(ONBOARDING_SETTINGS_KEY, next);
    return next;
  }

  /** Publish one country's onboarding settings: PUT the draft (the server gives new types their id), then publish it. */
  async function publishOnboarding(value: unknown, country: string): Promise<string> {
    const market = MARKETS.find((item) => item.id === country);
    if (!market) throw new Error("Choose a country first.");
    // The page's own document as it is: a new type keeps its draftKey so the server makes its id.
    const staged = (value as SettingsBook | null)?.countries?.[market.id]?.document;
    if (!staged) throw new Error("Nothing to publish.");
    const id = standardKey(market.id);
    if (!baseline.onboarding.has(market.id)) await readOnboarding(null);
    const current = (await onboardingCopies.toPublish([id])).get(id) ?? null;
    const built = { ...wireDocument(staged), version: current?.document?.["version"] ?? staged.version, country: market.id } as unknown as Doc;
    const read = baseline.onboarding.get(market.id);
    // Live sweep 2026-11-02: only what the admin changed since the server read goes over the server's document.
    const document = current && read ? patchChanged(current.document, { ...wireDocument(read as unknown as typeof staged), version: built["version"], country: market.id } as unknown as Doc, built) : built;
    await savePublish(http, "onboarding", id, current, document);
    await readOnboarding(value);
    return "Published.";
  }

  /** G3: publishes what the server already holds as the zone's driver app draft (owner decides; nothing else changes). */
  async function publishAppDraft(zoneId: string): Promise<string> {
    if (countryOfStandard(zoneId) || !settingsScopes().includes(zoneId)) throw new Error("Choose a zone first.");
    const current = await readDraft(http, "driver_app_config", zoneId);
    if (!current || current.usesStandard) throw new Error("Nothing to publish.");
    try {
      await http.post("/admin/config/driver_app_config/publish", { expectedVersion: current.version, zoneId });
    } catch (error) {
      if ((error as { status?: number } | null)?.status === 409) throw new SettingsChanged();
      throw error;
    }
    drafts.delete(key("driver_app_config", zoneId));
    unpublishedMarks.set("driver_app_config", zoneId, []);
    return "Published. The drivers get it now.";
  }

  /** v0.18.233 (job 32): stops, before anything is written, when the server does not read the new Ride check values. */
  async function requireRideCheckServer(): Promise<void> {
    if (!contractAtLeast(await http.serverContract?.(), RIDE_CHECK_SINCE)) throw new Error(tr(RIDE_CHECK_SERVER_OLD));
  }

  /** Job 34 (contract v0.18.241, contract.json#dispatchReoffer): the same for "Coming back to a driver". No change = nothing is asked. */
  async function requireReofferServer(changes: readonly { before: ReofferRules; after: ReofferRules }[]): Promise<void> {
    if (changes.every((change) => sameReoffer(change.before, change.after))) return;
    if (!contractAtLeast(await http.serverContract?.(), REOFFER_SINCE)) throw new Error(tr(REOFFER_SERVER_OLD));
  }

  /**
   * Job 21 (contract v0.18.236, contract.json#longRide): stops a changed long ride before anything is written. Only a
   * Super admin, only a server that keeps it, never On in a country's Standard, and On only with the country's VAT rule
   * for the invoice line (and, in France, with the never asked categories filled in). No change = nothing is asked.
   */
  async function requireLongRide(changes: readonly { id: string; before: unknown; after: unknown }[]): Promise<void> {
    const changed = changes.filter((change) => !sameLongRide(change.before, change.after));
    longRideWriting = changed;
    if (!changed.length) return;
    if (http.adminRole?.() !== "super") throw new Error(tr(LONG_RIDE_SUPER_ONLY));
    if (!contractAtLeast(await http.serverContract?.(), LONG_RIDE_SINCE)) throw new Error(tr(LONG_RIDE_SERVER_OLD));
    // v0.18.245: an older server does not keep the never asked categories.
    if (changed.some((item) => !sameNeverCategories(item.before, item.after)) && !contractAtLeast(await http.serverContract?.(), NEVER_CATEGORIES_SINCE)) throw new Error(tr(LONG_RIDE_SERVER_OLD));
    if (changed.some((item) => longRideOf(item.after).mode === "on" && needsNeverCategories(longRideOf(item.after), item.id))) throw new Error(tr(LONG_RIDE_NO_CATEGORIES));
    for (const change of changed.filter((item) => turnsLongRideOn(item.before, item.after))) {
      if (countryOfStandard(change.id)) throw new Error(tr(LONG_RIDE_STANDARD_ON));
      if (!(await readVatRuleReady(http, marketOfZone(change.id)?.id ?? ""))) throw new Error(tr(LONG_RIDE_NO_VAT));
    }
  }

  /** B14 (row L-LONG-RIDE-ENGLISH): the long ride changes the running command writes, for a late refusal. */
  let longRideWriting: readonly { id: string; before: unknown; after: unknown }[] = [];
  /** Runs a command that may write the long ride; a late refusal of it is said with the page's own words. */
  async function writingLongRide(run: () => Promise<string>): Promise<string> {
    longRideWriting = [];
    try {
      return await run();
    } catch (error) {
      const changes = longRideWriting;
      longRideWriting = [];
      if (!(error instanceof ApiError) || !changes.length) throw error;
      const noVat = new Set<string>();
      if (error.status === 400 && error.reason === "invalid_document") {
        for (const change of changes.filter((item) => longRideOf(item.after).mode === "on")) {
          const ready = await readVatRuleReady(http, marketOfZone(change.id)?.id ?? "").catch(() => true);
          if (!ready) noVat.add(change.id);
        }
      }
      const words = longRideRefusal(error, changes, noVat);
      throw words ? new Error(tr(words), { cause: error }) : error;
    }
  }

  /** On is chosen zone by zone: a change of the Standard does not touch a zone that is On. */
  const longRideIsOn = async (id: string) => longRideOf((await draft("driver_app_config", id, true))?.document["longRide"]).mode === "on";

  /** The same for a whole driver document that other zones are about to get (copy, or back to the Standard). */
  async function requireServerFor(driver: Doc | null, id: string): Promise<void> {
    if (needsRideCheckServer(rideCheckDefault(), rulesOfDispatch({}, driver, zoneDefault(id)).rideCheck)) await requireRideCheckServer();
  }

  const publishedDocumentOf = (doc: ConfigDocName, id: string) => publishedOf(http, doc, id);

  /** "Copy to all zones" (live/copyAllZones.ts). */
  const copyDeps: CopyDeps = {
    http,
    targets: copyTargets,
    draft,
    isUnknown: (id) => unknownZones.has(id),
    published: publishedDocumentOf,
    requireServerFor,
    written(doc, id) {
      drafts.delete(key(doc, id));
      if (doc !== "dispatch") unpublishedMarks.set(doc, id, []);
      standardMarks.set(doc, id, false);
    },
  };
  const copyAppToZones = (sourceId: string) => copyToAllZones(copyDeps, sourceId);
  // K order 1: the question of "Copy to all zones" reads the other zones' waiting drafts (reads only).
  copyDrafts.register((sourceId) => waitingDrafts(copyDeps, sourceId));

  async function backToStandard(zoneId: string, docs: readonly ConfigDocName[]): Promise<string> {
    // Fable 2 follow-up A: the zone's app documents take the Standard's Card & Apple Pay: when that turns card ON here,
    // the Card & Apple Pay switch's question is asked first; No = nothing changes.
    const country = marketOfZone(zoneId)?.id;
    const changes: { before: unknown; after: unknown }[] = [];
    let longRideOn = false;
    for (const doc of (["rider_app_config", "driver_app_config"] as const).filter((name) => docs.includes(name))) {
      const own = await draft(doc, zoneId, true);
      if (!own || own.usesStandard || !country) continue;
      // E1: what riders are served (the live documents), never a draft: an unpublished draft is what nobody gets.
      const [zoneLive, standardLive] = await Promise.all([publishedDocumentOf(doc, zoneId), publishedDocumentOf(doc, standardKey(country))]).catch((error: unknown) => {
        throw new Error(tr("Not changed: the published settings could not be read. Try again."), { cause: error });
      });
      if (doc === "driver_app_config") {
        await requireServerFor(standardLive, zoneId);
        // A zone that never published its own document serves the Standard: nothing changes for it.
        const was = zoneLive ? zoneLive["longRide"] : standardLive?.["longRide"];
        await requireLongRide([{ id: zoneId, before: was, after: standardLive?.["longRide"] }]);
        longRideOn = turnsLongRideOn(was, standardLive?.["longRide"]);
      }
      const after = standardLive?.["cardPayments"];
      // A zone that never published its own document serves the Standard: going back changes nothing for its riders.
      changes.push({ before: zoneLive ? zoneLive["cardPayments"] : after, after });
    }
    if (!confirmCardChanges(changes, country, tr(CARD_ON_QUESTION))) throw new Error("Not changed: the zone keeps its own settings.");
    if (longRideOn && !confirmCardOn(tr(LONG_RIDE_ON_QUESTION))) throw new Error("Not changed: the zone keeps its own settings.");
    for (const doc of docs) {
      const current = await draft(doc, zoneId, true);
      if (!current || current.usesStandard) continue;
      await goBackToStandard(http, doc, zoneId, current);
      standardMarks.set(doc, zoneId, true);
    }
    return "The zone uses the Standard again. Its own settings are kept in History.";
  }

  return {
    forget,
    readSlice(sliceKey, fallback) {
      if (sliceKey === PRICING_KEY) return readPricing(fallback);
      if (sliceKey === DISPATCH_KEY) return readDispatch(fallback);
      if (sliceKey === COUNTRY_SETTINGS_KEY) return readCountries(fallback);
      if (sliceKey === ZONE_RULES_KEY) return readZoneRules();
      if (sliceKey.startsWith(`${TIPS_LAST_SAVE_KEY}:`)) return shownTipsSave(sliceKey.slice(TIPS_LAST_SAVE_KEY.length + 1));
      if (sliceKey === ONBOARDING_SETTINGS_KEY) return readOnboarding(fallback);
      // Settings' draft lives in this session until it is published (the server keeps the published documents).
      if (sliceKey.startsWith(FEATURES_KEY)) return readFeatures(sliceKey.slice(FEATURES_KEY.length).split(",").filter((id) => settingsScopes().includes(id)));
      if (sliceKey === CONFIG_KEY) {
        // G3-D9: which zones have driver app settings of their own, for the "Are you sure?" of a Standard publish.
        void Promise.all(readScopes().filter((id) => !countryOfStandard(id)).map((id) => draft("driver_app_config", id).catch(() => null)));
        if (baseline.configStart === undefined) baseline.configStart = structuredClone(fallback);
        return Promise.resolve(slices.get(CONFIG_KEY) ?? fallback);
      }
      return null;
    },
    command(action, input) {
      // Any publish from here may be one of a Tips & limits save's documents: the tab reads again (SF-A3), and a read
      // made while the command runs is not kept (MF-R3-2: it can see only part of the save).
      tipsSaves.clear();
      commandsRunning += 1;
      commandEpoch += 1;
      let out: Promise<string | SettingsAnswer> | null;
      try {
        out = route(action, input);
      } catch (error) {
        out = Promise.reject(error);
      }
      const ended = () => {
        commandsRunning -= 1;
        commandEpoch += 1;
        tipsSaves.clear();
      };
      if (!out) {
        ended();
        return out;
      }
      return out.catch(inOwnWords).finally(ended);
    },
  };

  function route(action: string, input: { targetId: string; value?: unknown; scope?: string }): Promise<string | SettingsAnswer> | null {
    if (action === "admin.onboarding.publishSettings") return publishOnboarding(input.value, input.targetId);
    if (action === "admin.pricing.publish") return publishPricing(normalizeStore(input.value));
    // v0.7.1: Manage categories, manual surge, History (v0.7.2: no Tell drivers, contract.json#surgeNoticeRemoved).
    if (action === "admin.pricing.createCategory") return saveCatalog(normalizeStore(input.value), "Added.");
    if (action === "admin.pricing.editCategory") return saveCatalog(normalizeStore(input.value), "Saved.");
    if (action === "admin.pricing.archiveCategory") return saveCatalog(normalizeStore(input.value), "Deleted. It can be restored for 30 days.");
    if (action === "admin.pricing.restoreCategory") return saveCatalog(normalizeStore(input.value), "Restored, switched off in every zone.");
    if (action === "admin.pricing.startSurge" || action === "admin.pricing.stopSurge" || action === "admin.pricing.stopAllSurges") return sendSurges(normalizeStore(input.value));
    if (action === "admin.pricing.restore") return restore(Number(/(\d+)$/.exec(input.targetId)?.[1] ?? NaN));
    if (action === "admin.pricing.undo") return undoLast();
    if (action === "admin.dispatch.publish") return writingLongRide(() => publishDispatch(normalizeDispatchBook(input.value)));
    if (action === "admin.dispatch.saveDraft") return saveDispatchDraft(normalizeDispatchBook(input.value), input.scope);
    if (action === "admin.dispatch.undo") return undoDispatch(input.targetId);
    // v0.18.6 (G4-F2..F4, F6): the dispatch tools are the server's.
    if (action === "admin.dispatch.preset") return saveTools(normalizeDispatchBook(input.value), "Preset saved.");
    if (action === "admin.dispatch.group") return saveTools(normalizeDispatchBook(input.value), "Group saved.");
    if (action === "admin.dispatch.radarZone") return saveTools(normalizeDispatchBook(input.value), "Radar zone saved.");
    if (action === "admin.dispatch.radarRule") return saveTools(normalizeDispatchBook(input.value), "Rule saved.");
    if (action === "admin.dispatch.event") return saveTools(normalizeDispatchBook(input.value), "Event saved.");
    if (action === "admin.config.save") {
      slices.set(CONFIG_KEY, input.value);
      return Promise.resolve("Draft saved in this session. Publish sends it to the chosen zones.");
    }
    if (action === "admin.config.publish") {
      return publishSettings(input.value, (input.scope ?? "").split(",").filter((id) => settingsScopes().includes(id)));
    }
    if (action === "admin.config.saveCountry") return saveMethods(input.value as CountrySettingsBook);
    if (action === "admin.tipsLimits.undo") return undoTips(input.targetId, input.scope ?? "", (input.value as { shown?: unknown } | undefined)?.shown);
    if (action === "admin.pricing.saveCountry") return saveCountries(input.value as CountrySettingsBook, (input.scope ?? "").split(",").filter((id) => settingsScopes().includes(id)));
    if (action === "admin.config.copyAppToZones") return copyAppToZones(input.targetId);
    if (action === "admin.config.publishAppDraft") return publishAppDraft(input.targetId);
    if (action === "admin.config.useStandard") return writingLongRide(() => backToStandard(input.targetId, ((input.value as { docs?: string[] } | undefined)?.docs ?? ["pricing"]) as ConfigDocName[]));
    return null;
  }
}

/** A long ride the server refuses comes in English: said in the admin's language. */
function inOwnWords(error: unknown): never {
  const text = longRideRefusalText(error);
  if (text) throw new Error(tr(text), { cause: error });
  throw error;
}

export { SettingsChanged };

/** v0.18.259: fees.cleaningClaims is written as one object when written at all (see publishPricing). */
export function wholeCleaningClaims(merged: Record<string, unknown>, built: Record<string, unknown>): void {
  const fees = merged["fees"] as Record<string, unknown> | undefined;
  const whole = (built["fees"] as Record<string, unknown> | undefined)?.["cleaningClaims"];
  if (fees && fees["cleaningClaims"] !== undefined && whole !== undefined) fees["cleaningClaims"] = structuredClone(whole);
}
