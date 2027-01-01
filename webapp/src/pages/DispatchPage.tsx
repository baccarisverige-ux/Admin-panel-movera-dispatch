import { NotConnected } from "../live/NotConnected";
import { isLiveData } from "../live/realData";
import { OPEN_INCIDENTS_LIST } from "../live/incidents";
import { logExport } from "../reports/activityLog";
import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate, useSearchParams } from "react-router";
import { AlertTriangle, ArrowLeft, CalendarDays, Download, FlaskConical, HandHeart, History, Hourglass, ListX, Radio, Save, Scale, ListTree, ScrollText, Send, Undo2, UserRoundCheck } from "lucide-react";
import { useRecords, useSlice } from "../api/hooks";
import { can } from "../auth/permissions";
import { useSession } from "../auth/SessionContext";
import { liveDrivers } from "../dashboard/live";
import { reservationFareMinor } from "../dashboard/scheduled";
import { activeCategories, emptyPricingStore, money as formatMajor, normalizeStore, SLICE_KEY as PRICING_KEY, zoneBook, type PricingStore } from "../pricing/zonePricing";
import { candidatesFor, rideRequests, type RideRequest } from "../dashboard/riders";
import { CATEGORIES } from "../domain/contract";
import { driverOps, emptyDriverOpsBook, type DriverOpsBook } from "../drivers/ops";
import { marketOfZone, standardZone, standardZoneId, zoneById, type MarketId } from "../markets/markets";
import { useLiveSessionMaybe } from "../live/LiveSessionContext";
import { StandardBar } from "../live/StandardBar";
import { countryAllowed, zoneAllowed } from "../markets/scope";
import { rememberCountry } from "../markets/useMarketScope";
import { useMarketScope } from "../markets/useMarketScope";
import { ruleOf } from "../pricing/commissionSteps";
import { CommandButton } from "../ui/CommandButton";
import { FieldErrorScope, useFieldErrors } from "../ui/fieldErrors";
import { useAlertsMaybe } from "../alerts/AlertsContext";
import { useRideCheckRows } from "../alerts/useOnDemand";
import { DispatchAlerts } from "../alerts/DispatchAlerts";
import { cancelRecords, driverFacts, onlyFinishingNearby } from "../dispatch/demo";
import { CancelView } from "../dispatch/CancelView";
import { ActivityView } from "../dispatch/ActivityView";
import { AllFeaturesView } from "../dispatch/AllFeaturesView";
import { largeCancelFeeChanges } from "../dispatch/cancelFees";
import { CancelReasonsView } from "../dispatch/CancelReasonsView";
import { EventsView } from "../dispatch/EventsView";
import { HistoryView } from "../dispatch/HistoryView";
import { LiveView } from "../dispatch/LiveView";
import { RulesView } from "../dispatch/RulesView";
import { TestView } from "../dispatch/TestView";
import { useRideCheckSettings } from "../safety/RideCheckSettingsCard";
import { RIDE_CHECK_SETTINGS_KEY } from "../safety/rideCheckSettings";
import { appConfigFileName, appConfigState, driverAppConfig, riderAppConfig } from "../config/appConfigs";
import { DRIVER_TEXTS_KEY } from "../content/driverTexts";
import { COUNTRY_SETTINGS_KEY } from "../config/countrySettings";
import { largeWaitChanges } from "../dispatch/offers";
import { DRIVER_NOTICES_KEY } from "../messages/driverNotices";
import {
  countryLines, DISPATCH_KEY, draftCountry, draftRules, emptyDispatchBook, liveCountry, liveRules, normalizeDispatchBook, OFFER_TABS, pendingChanges, publish, rulesFile, saveDraft, TABS,
  type CountryDispatch, type DispatchBook, type TabId, type ZoneDispatch,
} from "../dispatch/rules";
import { DriverGroupsCard } from "../dispatch/DriverGroupsCard";
import { RadarZoneRulesCard, RadarZonesCard } from "../dispatch/RadarZones";
import { offersLink } from "../dispatch/MovedCard";
import { applyPatch, makePatch, rebasePatch, resolveConflict, useWorkingDraft, withEntry, type Patch } from "../dispatch/workingDraft";
import { dispatchHref } from "../dispatch/section";
import { tr, trn, trx, uiLocale, trSentences } from "../i18n";
// Owner 2026-11-04 (contract v0.18.21 §45): the real driver facts, loaded only on live Dispatch › Live.
const DriverFactsPanel = lazy(() => import("../dispatch/DriverFactsPanel").then((module) => ({ default: module.DriverFactsPanel })));
const LongRidesView = lazy(() => import("../dispatch/LongRidesView").then((module) => ({ default: module.LongRidesView })));

const VIEWS = [
  { id: "rules", get label() { return tr("Rules"); }, icon: ScrollText },
  { id: "live", get label() { return tr("Live"); }, icon: Radio },
  { id: "test", get label() { return tr("Test a ride"); }, icon: FlaskConical },
  { id: "events", get label() { return tr("Events & groups"); }, icon: CalendarDays },
  { id: "cancels", get label() { return tr("Cancel checks"); }, icon: Scale },
  { id: "reasons", get label() { return tr("Cancel reasons"); }, icon: ListX },
  { id: "longrides", get label() { return tr("Long rides"); }, icon: Hourglass },
  { id: "history", get label() { return tr("History"); }, icon: History },
] as const;

/**
 * G4-F5 (owner "Later, with new rule"): cancel checks are built with group 5, so on live that tab is not offered (no
 * demo data, no "Not connected yet"). Events and driver groups are the server's since v0.18.6 (G4-F3, F6).
 */
const LIVE_HIDDEN_VIEWS: ReadonlySet<string> = new Set(["cancels"]);

/** Job 21: the long rides are the server's own list (trips.read); there is none without the live server. */
const viewOffered = (id: string, readTrips: boolean) => (id === "longrides" ? isLiveData() && readTrips : !(isLiveData() && LIVE_HIDDEN_VIEWS.has(id)));

/** Views opened from a header button rather than a tab. */
const EXTRA_VIEWS = ["activity", "features"] as const;

type View = (typeof VIEWS)[number]["id"] | (typeof EXTRA_VIEWS)[number];

const SYMBOL = { SE: "kr", FR: "€", TN: "DT" } as const;

/**
 * Two sections share this page and the same rule book: Dispatch (the rules views) and Radar · Exclusive · Reservations
 * (three tabs: Radar, Exclusive, Reservations, plus radar zones, their rules and driver groups). Each setting lives in one of them.
 */
export function DispatchPage({ section = "dispatch" }: { section?: "dispatch" | "offers" | "bookings" } = {}) {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  // Radar · Exclusive and Bookings are the offer tabs of the Dispatch section; Rules is the rest.
  const offers = section !== "dispatch";
  const bookings = section === "bookings";
  const tabs = section === "offers" ? OFFER_TABS.filter((item) => item.id !== "reservations") : bookings ? OFFER_TABS.filter((item) => item.id === "reservations") : TABS;
  const defaultTab: TabId = section === "offers" ? "radar" : bookings ? "reservations" : "modes";
  const { agent } = useSession();
  const scope = useMarketScope();
  const market = scope.market;
  const country = scope.country;
  const readTrips = Boolean(agent && can(agent.role, "trips.read"));
  const viewIn = (search: URLSearchParams): View => {
    const asked = search.get("view") ?? "";
    return !offers && viewOffered(asked, readTrips) && (VIEWS.some((item) => item.id === asked) || (EXTRA_VIEWS as readonly string[]).includes(asked)) ? (asked as View) : "rules";
  };
  const view = viewIn(params);
  const tab: TabId = tabs.some((item) => item.id === params.get("tab")) ? (params.get("tab") as TabId) : defaultTab;
  // The reservation tab moved to Radar · Exclusive · Reservations: an old Dispatch link lands there, same zone.
  useEffect(() => {
    if (offers) return;
    const wanted = params.get("tab");
    if (wanted === "reservations" || wanted === "radar" || wanted === "exclusive") navigate(offersLink(wanted, params.get("zone") ?? undefined, params.get("card") ?? undefined), { replace: true });
  }, [offers, params, navigate]);
  const slice = useSlice<DispatchBook>(DISPATCH_KEY, emptyDispatchBook());
  const rideCheck = useRideCheckSettings();
  const book = useMemo(() => normalizeDispatchBook(slice.value), [slice.value]);
  const driverStore = useSlice<DriverOpsBook>("driverOps", emptyDriverOpsBook());
  const pricingSlice = useSlice<PricingStore>(PRICING_KEY, emptyPricingStore());
  const pricing = useMemo(() => normalizeStore(pricingSlice.value), [pricingSlice.value]);
  const drivers = useRecords("drivers", undefined, { refetchMs: 10_000 });
  const trips = useRecords("trips", undefined, { refetchMs: 10_000 });
  const vehicles = useRecords("vehicles");
  // The app config documents read these too; until all are loaded the download waits, so it never exports defaults by mistake.
  const appSources = {
    config: useSlice<unknown>("config", null),
    finance: useSlice<unknown>("finance", null),
    reservations: useSlice<unknown>("reservationOps", null),
    driverTexts: useSlice<unknown>(DRIVER_TEXTS_KEY, null),
    driverNotices: useSlice<unknown>(DRIVER_NOTICES_KEY, null),
    rideCheck: useSlice<unknown>(RIDE_CHECK_SETTINGS_KEY, null),
    countrySettings: useSlice<unknown>(COUNTRY_SETTINGS_KEY, null),
  };
  const appSourcesReady = !slice.loading && !pricingSlice.loading && !slice.error && !pricingSlice.error && Object.values(appSources).every((source) => !source.loading && !source.error);
  // B1.26b: live, the open cases only (driver states: a driver on an open SOS).
  const incidents = useRecords(isLiveData() ? OPEN_INCIDENTS_LIST : "incidents");
  const riders = useRecords("riders");
  // Live fix 2026-11-02: unpublished edits survive moving between the section's sub-pages (one publish covers all).
  // Checker fix (PR #200): only the changed fields are kept, with the revision they were made against (see workingDraft.ts).
  const { patches, setPatches, countryPatches, setCountryPatches } = useWorkingDraft(agent?.id ?? "");
  const fieldErrors = useFieldErrors();
  // Discard remounts the boxes, as on Pricing: a text still marked invalid goes back too.
  const [editorKey, setEditorKey] = useState(0);
  const [notice, setNotice] = useState("");
  const [note, setNote] = useState("");
  const [showChanges, setShowChanges] = useState(false);
  const [tick, setTick] = useState(0);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => { setTick((value) => value + 1); setNow(Date.now()); }, 5000);
    return () => window.clearInterval(timer);
  }, []);

  // "All features" links name a card (Q40): once the rules are drawn, scroll to it and flash it.
  const card = params.get("card");
  useEffect(() => {
    if (!card || slice.loading) return;
    const node = [...document.querySelectorAll<HTMLElement>("section.dx-card")].find((item) => item.getAttribute("aria-label") === trx(card));
    if (!node) return;
    node.scrollIntoView({ block: "start" });
    node.classList.add("pl-flash");
    const timer = window.setTimeout(() => node.classList.remove("pl-flash"), 1600);
    return () => window.clearTimeout(timer);
  }, [card, slice.loading, params]);

  const access = agent?.scope ?? { zones: "all" as const };
  const zones = market.zones.filter((zone) => zoneAllowed(access, zone.id) && (!scope.zones.length || scope.zones.includes(zone.id)));
  // v0.8.0 (owner 2026-10-27): the live panel edits each country's Standard like a zone; no second admin.
  const liveSession = useLiveSessionMaybe();
  // Owner 2026-10-27: only what is chosen at the top; the Standard only when it is chosen there.
  const ruleZones = liveSession && scope.zones.includes(standardZoneId(country)) ? [standardZone(country), ...zones] : zones;
  const zoneParam = params.get("zone");
  // Live sweep 2026-11-02 M1: one zone chosen at the top opens its rules straight away (no second zone pick).
  const headerZone = !zoneParam && scope.zones.length === 1 && ruleZones.some((zone) => zone.id === scope.zones[0]) ? scope.zones[0] : "";
  const zoneId = zoneParam && ruleZones.some((zone) => zone.id === zoneParam) ? zoneParam : headerZone;
  // Live fix 2026-11-02 (audit: ?zone=FR-PC with Sverige chosen silently opened Arlanda): a link to a zone of another
  // country switches the country at the top; a zone that cannot be opened here says so and never falls back to another.
  const zoneCountry = zoneParam && !zoneId ? marketOfZone(zoneParam)?.id : undefined;
  const switchCountry = Boolean(zoneCountry && zoneCountry !== country && zoneAllowed(access, zoneParam!) && countryAllowed(access, zoneCountry!));
  const zoneMissing = Boolean(zoneParam && !zoneId && !switchCountry && !scope.denied);
  useEffect(() => {
    if (!switchCountry || !zoneCountry) return;
    const next = new URLSearchParams(params);
    next.set("country", zoneCountry);
    next.delete("scope");
    rememberCountry(agent?.id, zoneCountry);
    setParams(next, { replace: true });
  }, [switchCountry, zoneCountry, params, setParams, agent?.id]);
  // Radar · Exclusive · Reservations opens on the first zone, straight into its three tabs.
  useEffect(() => {
    if (!offers || zoneId || zoneParam || !zones.length) return;
    const next = new URLSearchParams(params);
    next.set("zone", zones[0].id);
    setParams(next, { replace: true });
  }, [offers, zoneId, zoneParam, zones, params, setParams]);
  const canEditRole = Boolean(agent && can(agent.role, "dispatch.edit"));
  const canControl = Boolean(agent && can(agent.role, "trips.intervene"));
  const canEdit = useCallback((id: string) => canEditRole && Boolean(agent && (agent.scope.zones === "all" || agent.scope.zones.includes(id))), [canEditRole, agent]);
  const symbol = SYMBOL[country];
  // GM item 13: always the currency's own decimals ("5,50 kr", "0,55 €", "0.550 DT"), with the one formatter (C-23).
  const money = (value: number) => formatMajor(value, country);
  const hhmm = new Intl.DateTimeFormat(uiLocale(), { timeZone: market.timeZone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(now));

  // Another admin published meanwhile: re-apply my changes on the new book; a field we both changed is a conflict.
  const rebased = useMemo(() => Object.fromEntries(Object.entries(patches).map(([id, patch]) => [id, rebasePatch(patch, draftRules(book, id), book.draftRev)]).filter((entry): entry is [string, Patch] => Boolean(entry[1]))), [patches, book]);
  const rebasedCountry = useMemo(() => Object.fromEntries(Object.entries(countryPatches).map(([id, patch]) => [id, rebasePatch(patch, draftCountry(book, id as MarketId), book.draftRev)]).filter((entry): entry is [string, Patch] => Boolean(entry[1]))), [countryPatches, book]);
  useEffect(() => {
    const moved = (a: Record<string, Patch>, b: Record<string, Patch>) => Object.keys(a).length !== Object.keys(b).length || Object.keys(a).some((id) => a[id] !== b[id]);
    if (moved(patches, rebased)) setPatches(rebased);
    if (moved(countryPatches, rebasedCountry)) setCountryPatches(rebasedCountry);
  }, [patches, rebased, countryPatches, rebasedCountry, setPatches, setCountryPatches]);
  const working = useMemo<Record<string, ZoneDispatch>>(() => Object.fromEntries(Object.entries(rebased).map(([id, patch]) => [id, applyPatch(draftRules(book, id), patch)])), [rebased, book]);
  const workingCountry = useMemo<Record<string, CountryDispatch>>(() => Object.fromEntries(Object.entries(rebasedCountry).map(([id, patch]) => [id, applyPatch(draftCountry(book, id as MarketId), patch)])), [rebasedCountry, book]);
  const editZone = (id: string, next: ZoneDispatch) => setPatches((current) => withEntry(current, id, makePatch(draftRules(book, id), next, book.draftRev, rebased[id])));
  const editCountry = (next: CountryDispatch) => setCountryPatches((current) => withEntry(current, country, makePatch(draftCountry(book, country), next, book.draftRev, rebasedCountry[country])));
  const conflicts = [
    ...Object.entries(rebased).flatMap(([id, patch]) => Object.entries(patch.conflicts).map(([path, c]) => ({ kind: "zone" as const, id, path, ...c }))),
    ...Object.entries(rebasedCountry).filter(([id]) => id === country).flatMap(([id, patch]) => Object.entries(patch.conflicts).map(([path, c]) => ({ kind: "country" as const, id, path, ...c }))),
  ];
  const resolve = (item: (typeof conflicts)[number], choice: "mine" | "theirs") => {
    if (item.kind === "zone") setPatches((current) => withEntry(current, item.id, current[item.id] && resolveConflict(rebased[item.id] ?? current[item.id], item.path, choice)));
    else setCountryPatches((current) => withEntry(current, item.id, current[item.id] && resolveConflict(rebasedCountry[item.id] ?? current[item.id], item.path, choice)));
  };
  // The revision my edits are based on (after a re-apply that is the latest; publish waits while a conflict is open).
  const baseRev = Math.min(book.draftRev, ...Object.values(rebased).map((patch) => patch.baseRev), ...Object.values(rebasedCountry).map((patch) => patch.baseRev));
  const forgetPublished = () => {
    setPatches((current) => Object.fromEntries(Object.entries(current).filter(([id]) => !zoneIds.includes(id))));
    setCountryPatches((current) => withEntry(current, country, undefined));
  };
  const rulesOf = useCallback((id: string) => working[id] ?? draftRules(book, id), [working, book]);
  const liveOf = useCallback((id: string) => liveRules(book, id), [book]);
  const countryRules = workingCountry[country] ?? draftCountry(book, country);
  const zoneIds = ruleZones.map((zone) => zone.id);
  const allRules = Object.fromEntries(zoneIds.map((id) => [id, rulesOf(id)]));
  const changes = pendingChanges(book, allRules, zoneIds);
  const shownChanges = showChanges ? pendingChanges(book, allRules, zoneIds, true) : changes;
  const countryChanged = countryLines(liveCountry(book, country), countryRules);
  const changed = new Set(changes.map((change) => change.zoneId));
  const unsaved = Object.keys(working).some((id) => JSON.stringify(working[id]) !== JSON.stringify(draftRules(book, id))) || Boolean(workingCountry[country] && JSON.stringify(workingCountry[country]) !== JSON.stringify(draftCountry(book, country)));
  // Live fix 2026-11-02: leaving the browser page with edits not saved or published asks first.
  useEffect(() => {
    if (!unsaved) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ""; };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [unsaved]);
  const lineCount = changes.reduce((sum, change) => sum + change.lines.length, 0) + countryChanged.length;
  const at = new Date(now).toISOString();
  const countries = { ...(book.countries[country] ? { [country]: draftCountry(book, country) } : {}), ...(workingCountry[country] ? { [country]: countryRules } : {}) };
  const published = agent ? publish(book, allRules, countries, zoneIds, agent.id, at, note.trim(), { direct: true }) : { book, live: [], waiting: [], error: "Sign in again." };
  // A box whose text was refused keeps its last good value: nothing is published or saved while it stands there, as on Pricing.
  const stop = fieldErrors.first ?? published.error;
  const drafted = saveDraft(book, working, workingCountry);

  const live = useMemo(() => liveDrivers(drivers.data ?? [], vehicles.data ?? [], trips.data ?? [], incidents.data ?? [], tick), [drivers.data, vehicles.data, trips.data, incidents.data, tick]);
  const onlineIds = useMemo(() => new Set(live.map((driver) => driver.id)), [live]);
  const requests = useMemo(() => rideRequests(trips.data ?? [], riders.data ?? [], (id) => onlineIds.has(id)), [trips.data, riders.data, onlineIds]);
  const statsOf = useCallback((id: string) => {
    const record = (drivers.data ?? []).find((row) => row.id === id);
    if (!record) return { rating: 4.7, acceptancePct: 85, cancelPct: 5, categories: ["economy"] };
    const ops = driverOps(driverStore.value, { id: record.id, name: record.name, fleetId: record.fleetId, status: record.status, kind: record.kind });
    return { rating: ops.ratings.stars, acceptancePct: ops.ratings.acceptancePct, cancelPct: ops.ratings.cancellationPct, categories: CATEGORIES.filter((category) => ops.categories[category.id]).map((category) => category.id) };
  }, [drivers.data, driverStore.value]);
  const candidatesOf = (request: RideRequest) => candidatesFor(request, live, (id) => statsOf(id).categories);
  const busyOf = (id: string) => {
    const free = live.filter((driver) => driver.zoneId === id && driver.state === "free").length;
    const waiting = requests.filter((request) => request.zoneId === id).length;
    return Math.round((waiting / Math.max(1, free)) * 10) / 10;
  };
  const countryLive = useMemo(() => live.filter((driver) => market.zones.some((zone) => zone.id === driver.zoneId)), [live, market]);
  // v0.18.6 (G4-F3): a group takes any driver of the country (online or not); the server refuses drivers of another country.
  const groupDrivers = useMemo(() => (drivers.data ?? []).filter((row) => market.zones.some((zone) => zone.id === row.zoneId)).map((row) => ({ id: row.id, name: row.name, zoneName: market.zones.find((zone) => zone.id === row.zoneId)?.name ?? row.zoneId })), [drivers.data, market]);
  // Owner 2026-11-04 (real driver facts): the made-up facts are for the demo test view only; on live they are never
  // computed (the live facts come from the server, DriverFactsPanel).
  const factsFor = useCallback((pickup: [number, number]) => (isLiveData() ? [] : onlyFinishingNearby(driverFacts(countryLive, statsOf, pickup))), [countryLive, statsOf]);
  const [loadedAt] = useState(() => Date.now());
  const sharedAlerts = useAlertsMaybe();
  // Ride checks still open on a live trip, pinned to the car on the live map (safety team and dispatchers).
  const canRideCheck = Boolean(agent && (can(agent.role, "incidents.read") || can(agent.role, "trips.intervene")));
  // Q132: the map reads its own ride checks on Live only (the alert bar reads them only behind a ride-check alert).
  const { checks: liveMapChecks } = useRideCheckRows(canRideCheck && view === "live");
  const mapRideChecks = canRideCheck && sharedAlerts ? { checks: liveMapChecks, demoShift: sharedAlerts.rideCheck.demoShift, now: sharedAlerts.now } : null;
  const ownAlerts = sharedAlerts ? sharedAlerts.book.settings.legacy.dispatchAlerts : true;
  const records = useMemo(() => cancelRecords(country, zones.map((zone) => ({ id: zone.id, name: zone.name, center: zone.center })), (drivers.data ?? []).map((row) => ({ id: row.id, name: row.name, zoneId: row.zoneId })), loadedAt), [country, zones.map((zone) => zone.id).join(","), drivers.data, loadedAt]);

  function go(patch: Record<string, string | null>) {
    // From the address as it is now: it changes at once, the page (`params`) is drawn a moment later.
    const next = new URLSearchParams(window.location.search);
    for (const [key, value] of Object.entries(patch)) {
      if (value === null) next.delete(key);
      else next.set(key, value);
    }
    setParams(next, { replace: true });
  }

  function back() {
    // What is open is read from the address too: a second quick press comes before the page is drawn again, and would
    // else close the same thing once more, so that nothing happens.
    const now = new URLSearchParams(window.location.search);
    if (viewIn(now) !== "rules") go({ view: null });
    else if (now.get("zone")) go({ zone: null });
    else if (window.history.length > 1) navigate(-1);
    else navigate("/");
  }

  function downloadJson(name: string, value: unknown) {
    const blob = new Blob([JSON.stringify(value, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = name;
    document.body.append(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function downloadRules() {
    const file = rulesFile(book, country, new Date().toISOString(), rideCheck.settings, activeCategories(pricing).map(({ id, label }) => ({ id, label })));
    downloadJson(`movera-dispatch-rules-${country}-rev${book.draftRev}.json`, file);
    logExport(agent?.id, `Dispatch rules file ${country}`);
    setNotice(tr("Rules file downloaded: every zone in {0}, revision {1}.", [market.name, book.draftRev]));
  }

  /** RiderAppConfig / DriverAppConfig (contract §6) for the open zone, from the live (published) settings. */
  function downloadAppConfig(app: "rider" | "driver") {
    if (!zoneId) return;
    const state = appConfigState({
      now: new Date().toISOString(),
      dispatch: slice.value,
      pricing: pricingSlice.value,
      ...Object.fromEntries(Object.entries(appSources).map(([key, source]) => [key, source.value])),
    });
    const doc = app === "rider" ? riderAppConfig(zoneId, state) : driverAppConfig(zoneId, state);
    downloadJson(appConfigFileName(app, doc), doc);
    const name = zoneById(zoneId)?.name ?? zoneId;
    logExport(agent?.id, `${app === "rider" ? "Rider" : "Driver"} app config ${zoneId}`);
    setNotice(tr("{0} downloaded for {1}, version {2}. Live settings only; drafts are not in it.", [app === "rider" ? "RiderAppConfig" : "DriverAppConfig", name, doc.version]));
  }

  const say = (text: string) => setNotice(text);
  // J5b: the economy car type's commission rule (% and steps) for the previews.
  const commissionOf = (id: string) => ruleOf(zoneBook(pricing, id), "economy");
  const sampleFareOf = (id: string) => reservationFareMinor({ zoneId: id, category: "economy" }).minor / market.minorUnits;
  /** The car types Pricing offers in a zone (not deleted, switched on there), the same list as waiting at pickup. */
  const feeCategoriesOf = (id: string) => {
    const prices = zoneBook(pricing, id).prices;
    return activeCategories(pricing).filter((category) => prices[category.id]?.enabled).map(({ id: categoryId, label }) => ({ id: categoryId, label: trx(label) }));
  };
  // A cancel fee moving more than 50 % from its published value asks "Are you sure?" on Save and Publish (A-O3).
  const largeChangesIn = (ids: readonly string[]) => ids.flatMap((id) => {
    const before = liveRules(book, id);
    const after = allRules[id];
    const name = zoneById(id)?.name ?? id;
    return [
      ...largeCancelFeeChanges(before.riderCancel.fees, after.riderCancel.fees, feeCategoriesOf(id), `${name} · Rider cancels`, symbol),
      ...largeCancelFeeChanges(before.reservation.riderFees, after.reservation.riderFees, feeCategoriesOf(id), `${name} · Reservations`, symbol),
      ...largeWaitChanges(before.pickupWait, after.pickupWait, `${name} · Waiting at pickup`, symbol),
    ];
  });
  const largeChanges = largeChangesIn(zoneIds);
  const largeDraftChanges = largeChangesIn(zoneIds.filter((id) => id in working));
  const waitBasesOf = (id: string) => {
    const prices = zoneBook(pricing, id).prices;
    return activeCategories(pricing).filter((category) => prices[category.id]?.enabled).map((category) => ({ id: category.id, label: category.label, base: { freeWaitMin: prices[category.id].freeWaitMin, perMin: prices[category.id].waitPerMin, noShowFee: prices[category.id].noShowFee }, stopPerMin: prices[category.id].stopWaitPerMin, appFeePct: prices[category.id].appFeePct, minorUnits: marketOfZone(id)?.minorUnits }));
  };
  const scopeLabel = (ids: string[]) => (ids.length === 1 ? ids[0] : "all");

  return (
    <div className="dx-page">
      <header className="dx-head">
        <button data-command="admin.dispatch.view" type="button" className="dash-btn ghost dx-back" onClick={back} aria-label={tr("Go back")}>{trn("{0} Back", <ArrowLeft size={16} aria-hidden="true" />)}</button>
        <div className="dx-head-text">
          <h2>{bookings ? trn("Bookings in {0}", trx(market.name)) : offers ? trn("Radar · Exclusive in {0}", trx(market.name)) : trn("Dispatch rules in {0}", trx(market.name))}</h2>
          <p>{bookings ? tr("Rules for booked rides in every zone: who gets the offer, when it goes out, and the cancel fees.") : offers ? tr("Radar and its radar zones, Exclusive offers and driver groups, for every zone.") : tr("How ride requests find a driver, with rules for every zone. Radar, Exclusive and bookings have their own tabs.")}</p>
        </div>
        {!offers ? <button data-command="admin.dispatch.view" type="button" className={view === "features" ? "dash-btn ghost active" : "dash-btn ghost"} aria-pressed={view === "features"} onClick={() => go({ view: view === "features" ? null : "features" })} title={tr("Every setting and feature, with a search")}>{trn("{0} All features", <ListTree size={15} aria-hidden="true" />)}</button> : null}
        {!offers ? <button data-command="admin.dispatch.view" type="button" className="dash-btn ghost" onClick={() => navigate("/pricing?tab=extras&section=tips")} title={tr("Tips and raise-offer quick steps per country, in Pricing")}>{trn("{0} Tips & raise steps", <HandHeart size={15} aria-hidden="true" />)}</button> : null}
        {!offers ? <button data-command="admin.dispatch.view" type="button" className={view === "activity" ? "dash-btn ghost active" : "dash-btn ghost"} aria-pressed={view === "activity"} onClick={() => go({ view: view === "activity" ? null : "activity" })} title={tr("Everything you did, this session and earlier, with done or failed")}>{trn("{0} My activity", <UserRoundCheck size={15} aria-hidden="true" />)}</button> : null}
        <button data-command="admin.dispatch.rulesFile" type="button" className="dash-btn ghost" onClick={downloadRules} title={tr("All live rules in one file for the backend team")}>{trn("{0} Rules file", <Download size={15} aria-hidden="true" />)}</button>
        {zoneId ? (
          <>
            <button data-command="admin.dispatch.appConfig" type="button" className="dash-btn ghost" onClick={() => downloadAppConfig("rider")} disabled={!appSourcesReady} title={appSourcesReady ? tr("RiderAppConfig JSON for this zone, as the rider app reads it") : tr("Loading the settings the rider app config is made from")}>{trn("{0} Rider app config", <Download size={15} aria-hidden="true" />)}</button>
            <button data-command="admin.dispatch.appConfig" type="button" className="dash-btn ghost" onClick={() => downloadAppConfig("driver")} disabled={!appSourcesReady} title={appSourcesReady ? tr("DriverAppConfig JSON for this zone, as the driver app reads it") : tr("Loading the settings the driver app config is made from")}>{trn("{0} Driver app config", <Download size={15} aria-hidden="true" />)}</button>
          </>
        ) : null}
      </header>

      {offers ? null : <div className="dash-tabs dx-views" role="tablist" aria-label={tr("Dispatch sections")}>
        {VIEWS.filter((item) => viewOffered(item.id, readTrips)).map((item) => {
          const Icon = item.icon;
          return (
            <button data-command="admin.dispatch.view" key={item.id} type="button" role="tab" aria-selected={view === item.id} className={view === item.id ? "active" : undefined} onClick={() => go({ view: item.id === "rules" ? null : item.id })}>
              <Icon size={15} aria-hidden="true" /> {trx(item.label)}
            </button>
          );
        })}
      </div>}


      {conflicts.length ? (
        <section className="dx-conflicts state-line" role="alert" aria-label={tr("Changed by another admin")}>
          <b>{tr("Another admin published while you were editing. These fields were changed by both of you — choose which value to keep. Everything else you changed is kept.")}</b>
          <ul>
            {conflicts.map((item) => (
              <li key={`${item.kind}-${item.id}-${item.path}`} data-conflict={`${item.id}:${item.path.split("\u0001").join(".")}`}>
                <span>{item.kind === "zone" ? zoneById(item.id)?.name ?? item.id : market.name} · {item.path.split("\u0001").join(" › ")}: {trn("yours {0}, theirs {1}", JSON.stringify(item.mine), JSON.stringify(item.theirs))}</span>{" "}
                <button data-command="admin.dispatch.edit" type="button" className="dash-btn small" onClick={() => resolve(item, "mine")}>{tr("Keep mine")}</button>{" "}
                <button data-command="admin.dispatch.edit" type="button" className="dash-btn small ghost" onClick={() => resolve(item, "theirs")}>{tr("Take theirs")}</button>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {view === "rules" || view === "test" || view === "reasons" ? (
        <section className={changes.length || countryChanged.length ? "dx-publish has-changes" : "dx-publish"} aria-label={tr("Publish")}>
          <div className="dx-publish-text">
            {changes.length || countryChanged.length ? (
              <>
                <b>{trn("{0} change{1} not live yet", lineCount, lineCount === 1 ? "" : tr("s"))}</b>
                <small>{[...changes.map((change) => zoneById(change.zoneId)?.name ?? change.zoneId), ...(countryChanged.length ? [`${market.name} rules`] : [])].join(", ")}{unsaved ? tr(" · not saved") : tr(" · saved as a draft")}</small>
              </>
            ) : (
              <>
                <b>{tr("Everything is live")}</b>
                <small>{tr("Change a rule, then publish it now or save it as a draft and test it first.")}</small>
              </>
            )}
          </div>
          {changes.length || countryChanged.length ? (
            <div className="dx-publish-actions">
              <button data-command="admin.dispatch.view" type="button" className="dash-btn small ghost" aria-expanded={showChanges} onClick={() => setShowChanges((value) => !value)}>{showChanges ? tr("Hide changes") : tr("See changes")}</button>
              {unsaved ? <button data-command="admin.dispatch.edit" type="button" className="dash-btn small ghost" onClick={() => { forgetPublished(); setEditorKey((key) => key + 1); setNotice(tr("Unsaved changes were thrown away.")); }}>{trn("{0} Discard", <Undo2 size={13} aria-hidden="true" />)}</button> : null}
              {unsaved ? (
                <CommandButton command="admin.dispatch.saveDraft" className="dash-btn small ghost" targetId="dispatch draft" confirmTarget={false} scope={scopeLabel([...changed])} before={`draft ${book.draftRev}`} after={`draft ${drafted.draftRev}`} expectedSliceRev={baseRev} sliceKey={DISPATCH_KEY} value={drafted} disabled={slice.loading || !canEditRole || conflicts.length > 0 || fieldErrors.count > 0} title={fieldErrors.first ?? undefined} largeChanges={largeDraftChanges} onDone={() => { forgetPublished(); setNotice(tr("Draft saved. Nothing is live yet. Test it in Test a ride, then publish.")); }}>{trn("{0} Save draft", <Save size={13} aria-hidden="true" />)}</CommandButton>
              ) : null}
              {view !== "test" ? <button data-command="admin.dispatch.view" type="button" className="dash-btn small ghost" onClick={() => go({ view: "test" })}>{trn("{0} Test it", <FlaskConical size={13} aria-hidden="true" />)}</button> : null}
              <CommandButton command="admin.dispatch.publish" className="dash-btn small publish" targetId="dispatch rules" confirmTarget={false} {...(liveSession && countryChanged.length ? { info: { where: [tr("All of {0}: its Standard and every zone with settings of its own.", [trx(market.name)]), [...changed].map((id) => zoneById(id)?.name ?? id).join(", ")].filter(Boolean).join(" ") } } : {})} where={liveSession && changed.size ? { zoneIds: [...changed], doc: "dispatch", keepFollowers: (id) => JSON.stringify({ ...rulesOf(id), zoneId: "" }) === JSON.stringify({ ...rulesOf(standardZoneId(country)), zoneId: "" }) } : undefined} scope={scopeLabel([...changed])} before={`rev ${book.draftRev}`} after={`rev ${published.book.draftRev}`} expectedSliceRev={baseRev} sliceKey={DISPATCH_KEY} value={published.book} disabled={slice.loading || !canEditRole || Boolean(stop) || conflicts.length > 0} title={stop} largeChanges={largeChanges} onDone={() => {
                const liveNames = published.live.map((id) => zoneById(id)?.name ?? id);
                const waitNames = published.waiting.map((id) => zoneById(id)?.name ?? id);
                forgetPublished();
                setNote("");
                setShowChanges(false);
                // G7 live fix 3: in the panel's language (FR and SV read "Live now: …").
                setNotice([liveNames.length || countryChanged.length ? (liveNames.length ? tr("Live now: {0}.", [liveNames.join(", ")]) : tr("Live now in {0}.", [market.name])) : "", waitNames.length ? tr("Waiting for a second admin: {0}.", [waitNames.join(", ")]) : ""].filter(Boolean).join(" "));
              }}>{trn("{0} Publish now", <Send size={13} aria-hidden="true" />)}</CommandButton>
            </div>
          ) : null}
          {showChanges && (changes.length || countryChanged.length) ? (
            <div className="dx-changes">
              <ul aria-label={tr("Changes not live yet")}>
                {shownChanges.map((change) => (
                  <li key={change.zoneId}>
                    <b>{zoneById(change.zoneId)?.name ?? change.zoneId}</b>
                    <ul>{change.lines.map((line) => <li key={line}>{line}</li>)}</ul>
                  </li>
                ))}
                {countryChanged.length ? <li><b>{trx(market.name)}</b><ul>{countryChanged.map((line) => <li key={line}>{line}</li>)}</ul></li> : null}
              </ul>
              <label className="field">{trn("Note for the history (optional){0}", /* info-skip: note for the history of one publish, not a setting */ <input aria-label={tr("Publish note")} maxLength={120} value={note} onChange={(event) => setNote(event.target.value)} placeholder={tr("For example More drivers on the radar for Friday nights")} />)}</label>
            </div>
          ) : null}
          {stop && (changes.length || countryChanged.length) ? <p className="dx-publish-error" role="alert"><AlertTriangle size={13} aria-hidden="true" /> {trSentences(stop)}</p> : null}
        </section>
      ) : null}

      {zoneMissing ? <p className="pricing-notice" role="alert" data-testid="zone-not-here">{trSentences(tr("Zone {0} cannot be opened here. Choose it at the top, or pick a zone below.", [zoneById(zoneParam!)?.name ?? zoneParam!]))}</p> : null}
      {notice || slice.message ? <p className="pricing-notice" role="status">{trSentences(notice)} {trSentences(slice.message)}</p> : null}
      {slice.loading ? <p className="state-line">{tr("Loading dispatch rules.")}</p> : null}

      {!slice.loading && view === "rules" ? (
        <>
        {liveSession && zoneId ? <StandardBar doc="dispatch" docs={["dispatch", "driver_app_config", "rider_app_config"]} zoneId={zoneId} zoneName={ruleZones.find((zone) => zone.id === zoneId)?.name ?? zoneId} country={country} countryName={market.name} canEdit={canEdit(zoneId) || (zoneId.startsWith("standard-") && canEditRole)} /> : null}
        <FieldErrorScope key={editorKey} value={fieldErrors.report}>
        <RulesView
          book={book}
          market={market}
          zones={ruleZones}
          zoneId={zoneId}
          onZone={(id) => go({ zone: id })}
          tab={tab}
          tabs={tabs}
          onTab={(next) => {
            // A tab of the other section (Rider cancel fees from Reservations, and back): open it there, same zone.
            if (!tabs.some((item) => item.id === next)) {
              if (next === "radar" || next === "exclusive" || next === "reservations") navigate(offersLink(next, zoneId || undefined));
              else navigate(dispatchHref(`/dispatch?${new URLSearchParams({ ...Object.fromEntries(["country", "scope"].flatMap((key) => (params.get(key) ? [[key, params.get(key)!]] : []))), ...(zoneId ? { zone: zoneId } : {}), tab: next })}`));
              return;
            }
            go({ tab: next === defaultTab ? null : next });
          }}
          below={offers ? (id, open) => (open === "radar" ? (
            <div className="dx-cards dx-radar-extra">
              <RadarZonesCard book={book} market={market} zone={zones.find((zone) => zone.id === id) ?? zones[0]} drivers={countryLive} canEdit={canEdit(id)} onNotice={say} />
              <RadarZoneRulesCard book={book} market={market} canEdit={canEditRole} onNotice={say} />
              <DriverGroupsCard book={book} market={market} drivers={groupDrivers} canEdit={canEditRole} onNotice={say} />
            </div>
          ) : null) : undefined}
          rulesOf={rulesOf}
          onRules={(id, next) => editZone(id, next)}
          country={countryRules}
          onCountry={(next) => editCountry(next)}
          changed={changed}
          canEdit={canEdit}
          busyOf={busyOf}
          hhmm={hhmm}
          money={money}
          symbol={symbol}
          agentId={agent?.id ?? ""}
          isSuper={agent?.role === "super"}
          onNotice={say}
          commissionOf={commissionOf}
          sampleFareOf={sampleFareOf}
          waitBasesOf={waitBasesOf}
          feeCategoriesOf={feeCategoriesOf}
        />
        </FieldErrorScope>
        </>
      ) : null}
      {!slice.loading && view === "live" ? <LiveView book={book} market={market} zones={zones} drivers={live.filter((driver) => zones.some((zone) => zone.id === driver.zoneId))} requests={requests} candidatesOf={candidatesOf} rulesOf={liveOf} busyOf={busyOf} hhmm={hhmm} canControl={canControl} agentId={agent?.id ?? ""} withScope={(path) => path} onNotice={say} sharedAlerts={ownAlerts ? undefined : <DispatchAlerts zoneIds={zones.map((zone) => zone.id)} />} rideChecks={mapRideChecks} /> : null}
      {!slice.loading && view === "live" && isLiveData() ? <Suspense fallback={null}><DriverFactsPanel zoneIds={zones.map((zone) => zone.id)} nameOf={(id) => (drivers.data ?? []).find((row) => row.id === id)?.name ?? id} /></Suspense> : null}
      {!slice.loading && view === "test" && isLiveData() ? <NotConnected block /> : null}
      {!slice.loading && view === "test" && !isLiveData() ? <TestView market={market} zones={zones} zoneId={zoneId || zones[0]?.id || ""} onZone={(id) => go({ zone: id })} draftOf={rulesOf} liveOf={liveOf} countryDraft={countryRules} countryLive={liveCountry(book, country)} controlOf={(id) => book.control[id]} factsFor={factsFor} busyOf={busyOf} hhmm={hhmm} hasChanges={changes.length > 0 || countryChanged.length > 0} events={book.events.filter((event) => event.country === country)} /> : null}
      {!slice.loading && view === "events" ? <EventsView book={book} market={market} canEdit={canEditRole} canBonus={Boolean(agent && can(agent.role, "drivers.bonuses"))} onNotice={say} /> : null}
      {!slice.loading && view === "reasons" ? <CancelReasonsView market={market} country={countryRules} onCountry={(next) => editCountry(next)} canEdit={canEditRole} /> : null}
      {!slice.loading && view === "cancels" ? <CancelView book={book} market={market} records={records} categories={activeCategories(pricing)} rulesOf={liveOf} canDecide={canControl} agentId={agent?.id ?? ""} money={money} onNotice={say} /> : null}
      {view === "longrides" ? <Suspense fallback={null}><LongRidesView key={market.id} market={market} zones={zones} zoneId={zones.some((zone) => zone.id === zoneId) ? zoneId : ""} /></Suspense> : null}
      {view === "activity" ? <ActivityView timeZone={market.timeZone} /> : null}
      {view === "features" ? <AllFeaturesView zoneId={zoneId || zones[0]?.id || ""} /> : null}
      {!slice.loading && view === "history" ? <HistoryView book={book} market={market} agentId={agent?.id ?? ""} canEdit={canEditRole} rulesOf={liveOf} onNotice={say} /> : null}
    </div>
  );
}
