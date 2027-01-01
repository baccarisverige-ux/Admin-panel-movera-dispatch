import { useEffect, useMemo, useState } from "react";
import { OPEN_INCIDENTS_LIST } from "../live/incidents";
import { isLiveData } from "../live/realData";
import { useLiveSessionMaybe } from "../live/LiveSessionContext";
import { StandardBar, UsesStandardChip } from "../live/StandardBar";
import { liveSurgeRows, smartChangesLastHour } from "../live/liveSurge";
import { useLiveSurge } from "../live/useLiveSurge";
import { useNavigate, useSearchParams } from "react-router";
import {
  AlertTriangle,
  BadgePercent,
  Calculator,
  CircleDollarSign,
  Copy,
  HandCoins,
  HandHeart,
  History,
  Plane,
  Receipt,
  Save,
  Square,
  Tags,
  Undo2,
  Zap,
} from "lucide-react";
import { useRecords, useSlice } from "../api/hooks";
import { can, canUseZone } from "../auth/permissions";
import { useSession } from "../auth/SessionContext";
import { useSupply } from "../dashboard/useSupply";
import { liveDrivers } from "../dashboard/live";
import { rideRequests } from "../dashboard/riders";
import { CATEGORIES } from "../domain/contract";
import { isClosedZone, standardZone, standardZoneId, zoneById, type MarketId } from "../markets/markets";
import { publishTargets } from "../markets/scope";
import { useMarketScope } from "../markets/useMarketScope";
import { CategoryManager } from "../pricing/CategoryManager";
import { CommissionPanel } from "../pricing/CommissionPanel";
import { CopyZones } from "../pricing/CopyZones";
import { CountryExtrasPanel } from "../pricing/CountryExtrasPanel";
import { FeesPanel, FixedRoutes } from "../pricing/FeesPanel";
import { HistoryPanel } from "../pricing/HistoryPanel";
import { PickupPayPanel } from "../pricing/PickupPayPanel";
import { PriceTable } from "../pricing/PriceTable";
import { alertsFor, surgeRows } from "../pricing/rows";
import { LEVEL_COLOR } from "../pricing/surge";
import { SurgePanel } from "../pricing/SurgePanel";
import { TestRide } from "../pricing/TestRide";
import { DISPATCH_KEY, emptyDispatchBook, liveCountry, liveRules, normalizeDispatchBook, type DispatchBook } from "../dispatch/rules";
import { useSurgePref } from "../pricing/useSurgePref";
import {
  SLICE_KEY,
  activeCategories,
  copyInto,
  currencyOf,
  emptyPricingStore,
  largePriceChanges,
  normalizeStore,
  patchCategoryPrice,
  publishZones,
  stopManualSurges,
  undoLastPublish,
  largeStoreChanges,
  validateZoneBook,
  zoneBook,
  zoneLive,
  type CategoryPrice,
  type CategoryUsage,
  type CopyPart,
  type ZoneBook,
} from "../pricing/zonePricing";
import { CommandButton } from "../ui/CommandButton";
import { PutBackScope, usePutBackMemory } from "../pricing/usePutBack";
import { FieldErrorScope, useFieldErrors } from "../ui/fieldErrors";
import { Flag } from "../ui/Flag";
import { useDirtyWarning } from "../ui/useDirtyWarning";
import { tr, trn, uiLocale, trx, trSentences } from "../i18n";
import { PRICING_WHO, pricingWhere } from "../ui/confirmInfo";

const TABS = [
  { id: "prices", get label() { return tr("Prices"); }, icon: CircleDollarSign },
  { id: "fees", get label() { return tr("Fees"); }, icon: Receipt },
  { id: "surge", get label() { return tr("Surge"); }, icon: Zap },
  { id: "commission", get label() { return tr("Commission"); }, icon: BadgePercent },
  { id: "pickup", get label() { return tr("Pickup pay"); }, icon: HandCoins },
  { id: "extras", get label() { return tr("Tips & limits"); }, icon: HandHeart },
  { id: "history", get label() { return tr("History"); }, icon: History },
] as const;
type Tab = (typeof TABS)[number]["id"];

const ACTIVE_TRIP = new Set(["requested", "searching", "offered", "accepted", "driver_to_pickup", "arrived", "rider_onboard", "in_trip", "approaching_dropoff"]);
const OPEN_RESERVATION = new Set(["waiting", "booked", "assigned"]);

function hash(text: string): number {
  let value = 2166136261;
  for (const char of text) value = Math.imul(value ^ char.charCodeAt(0), 16777619);
  return value >>> 0;
}

function useNow(stepMs: number): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), stepMs);
    return () => window.clearInterval(timer);
  }, [stepMs]);
  return now;
}

/** The zone's live Dispatch switches that go to the apps with the quote (a Standard reads its country's rules). */
function testTerms(book: DispatchBook, zoneId: string, country: MarketId): { cancelAfterArrivedIsNoShow: boolean; maxPickupMoveMeters: number; noShowDriverSharePct: number } {
  const rules = liveRules(book, zoneId);
  return { cancelAfterArrivedIsNoShow: rules.pickupWait.cancelAfterArrivedIsNoShow, maxPickupMoveMeters: rules.pickupMove.maxMeters, noShowDriverSharePct: liveCountry(book, country).noShowDriverSharePct };
}

export function PricingPage() {
  const { agent } = useSession();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const topScope = useMarketScope();
  const { market, country, zones: scopedZones } = topScope;
  const role = agent?.role ?? "viewer";
  const canPublish = can(role, "settings.publish");
  const slice = useSlice<unknown>(SLICE_KEY, emptyPricingStore());
  const store = useMemo(() => normalizeStore(slice.value), [slice.value]);
  // v0.18.7 (G5): Test a ride also shows the Dispatch switches the apps get with these prices.
  const dispatchSlice = useSlice<DispatchBook>(DISPATCH_KEY, emptyDispatchBook());
  const [drafts, setDrafts] = useState<Record<string, ZoneBook>>({});
  /** The published version each zone's edit was started from: the page may read a newer one while the edit is open. */
  const [draftSeen, setDraftSeen] = useState<Record<string, number>>({});
  const startedFrom = (ids: readonly string[]) => setDraftSeen((current) => ({ ...Object.fromEntries(ids.flatMap((id) => (store.seen?.[id] === undefined ? [] : [[id, store.seen[id]]]))), ...current }));
  const clearDrafts = () => { setDrafts({}); setDraftSeen({}); };
  const [notice, setNotice] = useState("");
  const [testOpen, setTestOpen] = useState(false);
  const [copyOpen, setCopyOpen] = useState<false | CopyPart[]>(false);
  const [catsOpen, setCatsOpen] = useState(false);
  // Discard remounts the editors, so text still marked invalid in a box goes back to the published value too.
  // The boxes of a zone are keyed by it for the same reason: a refused text never stands in another zone's box.
  const [editorKey, setEditorKey] = useState(0);
  // Tips & limits (one per country) save on their own; leaving with unsaved ones asks too.
  const [extrasDirty, setExtrasDirty] = useState(false);
  const surgeMap = useSurgePref("pricing", { shown: true, style: "zones" });
  const now = useNow(15_000);
  const minute = Math.floor(now / 60_000) * 60_000;

  // v0.8.0 (owner 2026-10-27): the live panel edits each country's Standard like a zone.
  const liveSession = useLiveSessionMaybe();
  const ownZones = market.zones.filter((zone) => !agent || canUseZone(agent, zone.id));
  // Owner 2026-10-27: in the live panel only the zones chosen at the top (and the Standard when chosen).
  const targets = new Set(publishTargets(topScope));
  const zones = liveSession
    ? [...(targets.has(standardZoneId(country)) ? [standardZone(country)] : []), ...ownZones.filter((zone) => targets.has(zone.id))]
    : ownZones;
  const requested = params.get("zone");
  const zoneId = zones.find((zone) => zone.id === requested)?.id ?? (scopedZones.length === 1 && zones.some((zone) => zone.id === scopedZones[0]) ? scopedZones[0] : (zones.find((item) => !isClosedZone(item.id)) ?? zones[0])?.id ?? "Z001");
  const zone = zones.find((item) => item.id === zoneId);
  const tab: Tab = TABS.find((item) => item.id === params.get("tab"))?.id ?? "prices";
  const currency = currencyOf(zoneId);

  function go(next: { zone?: string; tab?: Tab }) {
    const search = new URLSearchParams(params);
    if (next.zone) search.set("zone", next.zone);
    if (next.tab) search.set("tab", next.tab);
    setParams(search, { replace: !next.tab });
  }

  const categories = activeCategories(store);
  const published = zoneBook(store, zoneId);
  const book = drafts[zoneId] ?? published;
  const problems = validateZoneBook(book, store.categories, published);
  const dirty = Object.values(drafts).filter((draft) => JSON.stringify(draft) !== JSON.stringify(zoneBook(store, draft.zoneId)));
  const dirtyProblems = dirty.flatMap((draft) => validateZoneBook(draft, store.categories, zoneBook(store, draft.zoneId)).map((problem) => ({ ...problem, zoneId: draft.zoneId })));
  // A price moving more than 50 % from its published value asks "Are you sure?" in the publish dialog (A-O3).
  const largeChanges = dirty.flatMap((draft) => largePriceChanges(zoneBook(store, draft.zoneId), draft, store.categories, zoneById(draft.zoneId)?.name ?? draft.zoneId));
  // Typed values that are not numbers or are over a field's maximum stay in their box until fixed (UI-05, UI-10).
  const fieldErrors = useFieldErrors();
  const putBack = usePutBackMemory(zoneId, dirty.length === 0);
  // Leaving Pricing with unpublished changes asks first, like Content, Messages and Team (UI-09).
  useDirtyWarning(dirty.length > 0 || extrasDirty);
  const at = new Date(now).toISOString();
  const publish = agent ? publishZones(store, drafts, agent.id, "Pricing update", at) : { store, error: "Sign in again.", changes: [] };
  const undo = agent ? undoLastPublish(store, agent.id, at) : { store, error: "Sign in again." };
  const countryZoneIds = ownZones.map((item) => item.id);
  const stopAll = agent ? stopManualSurges(store, countryZoneIds, agent.id, "Stop all surges", at) : { store, error: "Sign in again.", stopped: [] };
  const lastRevision = store.history.find((item) => item.zoneIds.includes(zoneId));

  function update(change: (draft: ZoneBook) => void) {
    if (!canPublish) return;
    startedFrom([zoneId]);
    setDrafts((current) => {
      const next = structuredClone(current[zoneId] ?? published);
      change(next);
      return { ...current, [zoneId]: next };
    });
  }

  // Live counts feed the surge view: riders waiting and free drivers per zone.
  const drivers = useRecords("drivers", undefined, { refetchMs: 30_000 });
  const trips = useRecords("trips", undefined, { refetchMs: 30_000 });
  const riders = useRecords("riders");
  const vehicles = useRecords("vehicles");
  // B1.26b: live, the open cases only (a driver on an open SOS is not free).
  const incidents = useRecords(isLiveData() ? OPEN_INCIDENTS_LIST : "incidents", undefined, { refetchMs: 30_000 });
  const reservations = useRecords("reservations");
  const live = useMemo(() => liveDrivers(drivers.data ?? [], vehicles.data ?? [], trips.data ?? [], incidents.data ?? [], 0), [drivers.data, vehicles.data, trips.data, incidents.data]);
  const online = useMemo(() => new Set(live.map((driver) => driver.id)), [live]);
  const requests = useMemo(() => rideRequests(trips.data ?? [], riders.data ?? [], (id) => online.has(id)), [trips.data, riders.data, online]);
  const supply = useSupply(country, [], requests, live);
  const counts = useMemo(() => new Map(supply.map((row) => [row.zoneId, { waiting: row.waiting, free: row.free }])), [supply]);
  const zoneKey = countryZoneIds.join(",");
  // Contract v0.7.2 (owner 2026-10-28, contract.json#surgeLive): the live panel shows the server's surge only
  // (GET /admin/surge/now, the chosen zone's GET …/surge/history on the Surge tab); the demo keeps its model.
  const liveSurge = useLiveSurge(liveSession ? countryZoneIds : [], zoneId, tab === "surge");
  const demoRows = useMemo(() => (liveSession ? [] : surgeRows(store, zoneKey.split(","), counts, minute)), [liveSession, store, zoneKey, counts, minute]);
  const liveNow = liveSurge?.now ?? null;
  const liveRows = useMemo(() => liveSurgeRows(store, zoneKey.split(","), liveNow, minute), [liveNow, store, zoneKey, minute]);
  const rows = liveSurge ? liveRows : demoRows;
  const liveHistory = liveSurge?.history ?? null;
  const alerts = liveSurge
    ? liveSurge.nowState === "ok" ? alertsFor(rows, minute, (item) => (liveHistory && item.zoneId === liveHistory.zoneId ? smartChangesLastHour(liveHistory, minute) : null)) : []
    : alertsFor(rows, minute);
  const surgeOf = (id: string) => rows.find((row) => row.surge.zoneId === id)?.surge;

  function usageOf(categoryId: string): CategoryUsage {
    const fallback = (id: string) => CATEGORIES[hash(id) % CATEGORIES.length].id;
    return {
      activeRides: (trips.data ?? []).filter((row) => ACTIVE_TRIP.has(row.status) && (row.category ?? fallback(row.id)) === categoryId).length,
      reservations: (reservations.data ?? []).filter((row) => OPEN_RESERVATION.has(row.status) && row.category === categoryId).length,
      vehicles: (vehicles.data ?? []).filter((row) => row.category === categoryId).length,
    };
  }

  if (slice.loading) return <p className="state-line">{tr("Loading pricing.")}</p>;

  const changedCount = dirty.length;
  const currentSurge = surgeOf(zoneId);

  return (
    <FieldErrorScope value={fieldErrors.report}>
    <PutBackScope value={putBack}>
    <div className="pricing">
      <header className="pricing-hero">
        <div className="pricing-title">
          <h2>{tr("Pricing")}</h2>
          <p>{trn("{0} {1} · prices in {2}, VAT included · revision {3}", <Flag id={country} />, trx(market.name), market.currency, store.draftRev)}</p>
        </div>
        <div className="pricing-zone-now">
          <span className="eyebrow">{tr("Editing zone")}</span>
          <strong>{zone?.kind === "airport" ? <Plane size={16} aria-hidden="true" /> : null}{zone?.name ?? zoneId}</strong>
          <small>{lastRevision ? tr("v{0} · published {1} by {2}", [published.version, new Intl.DateTimeFormat(uiLocale(), { dateStyle: "medium", timeStyle: "short", timeZone: market.timeZone }).format(Date.parse(lastRevision.at)), lastRevision.actorId]) : tr("v1 · Movera default prices")}</small>
        </div>
        {currentSurge ? (
          <button data-command="admin.pricing.tab" type="button" className={`hero-surge lvl-${currentSurge.level}`} onClick={() => go({ tab: "surge" })}>
            <Zap size={15} aria-hidden="true" />
            <b>×{currentSurge.multiplier.toFixed(1)}</b>
            <span>{currentSurge.source === "off" ? tr("No surge") : tr("{0} surge", [currentSurge.source])}</span>
          </button>
        ) : null}
      </header>

      <nav className="zone-rail" aria-label={tr("Zones")}>
        {zones.map((item) => {
          const surge = surgeOf(item.id);
          const hasDraft = dirty.some((draft) => draft.zoneId === item.id);
          return (
            <button data-command="admin.pricing.zone" key={item.id} type="button" aria-pressed={item.id === zoneId} className={item.id === zoneId ? "zone-pill active" : "zone-pill"} onClick={() => go({ zone: item.id })}>
              {item.kind === "airport" ? <Plane size={13} aria-hidden="true" /> : <i style={{ background: surge || !liveSession ? LEVEL_COLOR[surge?.level ?? "none"] : "var(--line, #d9dde3)" }} aria-hidden="true" />}
              <span>{item.name}</span>
              {surge && surge.multiplier > 1 ? <b>×{surge.multiplier.toFixed(1)}</b> : null}
              {hasDraft ? <em title={tr("Unpublished changes")}>{tr("edited")}</em> : null}
              {liveSession ? <UsesStandardChip doc="pricing" zoneId={item.id} /> : null}
            </button>
          );
        })}
      </nav>

      {liveSession ? <StandardBar doc={tab === "extras" ? "country_rules" : "pricing"} docs={tab === "extras" ? ["country_rules"] : ["pricing"]} zoneId={zoneId} zoneName={zone?.name ?? zoneId} country={country} countryName={market.name} canEdit={canPublish} /> : null}

      <section className="pricing-actions" aria-label={tr("Quick actions")}>
        <button data-command="admin.pricing.startSurge" type="button" className="quick-tile surge" disabled={!canPublish} onClick={() => { go({ tab: "surge" }); window.setTimeout(() => document.getElementById("manual-title")?.scrollIntoView({ behavior: "smooth", block: "center" }), 80); }}>
          <Zap size={18} aria-hidden="true" /><span><b>{tr("Start surge")}</b><small>{trn("Manual, in {0}", zone?.name)}</small></span>
        </button>
        <CommandButton command="admin.pricing.stopAllSurges" className="quick-tile stop" targetId={market.id} confirmTarget={false} scope="all" before={`${stopAll.stopped.length} manual surges`} after="none" expectedSliceRev={store.draftRev} sliceKey={SLICE_KEY} value={stopAll.store} disabled={!canPublish || Boolean(stopAll.error)} title={stopAll.error} onDone={() => setNotice(tr("Stopped {0} manual surge{1} in {2}.", [stopAll.stopped.length, stopAll.stopped.length === 1 ? "" : "s", market.name]))}>
          <Square size={18} aria-hidden="true" /><span><b>{tr("Stop all surges")}</b><small>{stopAll.stopped.length ? tr("{0} manual running", [stopAll.stopped.length]) : tr("None running")}</small></span>
        </CommandButton>
        <button data-command="admin.pricing.copyZones" type="button" className="quick-tile" disabled={!canPublish} onClick={() => setCopyOpen(["prices", "fees"])}>
          <Copy size={18} aria-hidden="true" /><span><b>{tr("Copy to zones")}</b><small>{tr("As drafts to review")}</small></span>
        </button>
        <button data-command="admin.pricing.testRide" type="button" className="quick-tile" onClick={() => setTestOpen((open) => !open)}>
          <Calculator size={18} aria-hidden="true" /><span><b>{tr("Test a ride")}</b><small>{tr("See the price")}</small></span>
        </button>
        <button data-command="admin.pricing.addCategory" type="button" className="quick-tile" onClick={() => setCatsOpen(true)}>
          <Tags size={18} aria-hidden="true" /><span><b>{tr("Categories")}</b><small>{trn("{0} active", categories.length)}</small></span>
        </button>
        <CommandButton command="admin.pricing.undo" className="quick-tile" targetId={`pricing-rev-${store.history[0]?.rev ?? 0}`} confirmTarget={false} scope="all" before={`pricing rev ${store.draftRev}`} after="undo last publish" expectedSliceRev={store.draftRev} sliceKey={SLICE_KEY} value={undo.store} disabled={slice.loading || !canPublish || Boolean(undo.error)} title={undo.error} largeChanges={undo.error ? undefined : largeStoreChanges(store, undo.store)} info={{ where: pricingWhere(store.history[0]?.zoneIds ?? []), who: tr(PRICING_WHO) }} onDone={() => setNotice(tr("Revision {0} undone.", [store.history[0]?.rev]))}>
          <Undo2 size={18} aria-hidden="true" />{/* Live 2026-11-16: this tile undoes the newest pricing publish only (never Tips & limits); it says so and names the zone and version. */}
          <span><b>{tr("Undo last pricing publish")}</b><small>{store.history[0] ? `${tr("Revision {0}", [store.history[0].rev])}${store.history[0].changes[0] ? ` · ${store.history[0].changes[0]}` : ""}` : tr("Nothing yet")}</small></span>
        </CommandButton>
      </section>

      {alerts.length ? (
        <button data-command="admin.pricing.tab" type="button" className="pricing-alert-bar" onClick={() => go({ tab: "surge" })}>
          <AlertTriangle size={16} aria-hidden="true" />
          <b>{trn("{0} surge alert{1}", alerts.length, alerts.length === 1 ? "" : tr("s"))}</b>
          <span>{trx(alerts[0].title)}{alerts.length > 1 ? tr(" and {0} more", [alerts.length - 1]) : ""}</span>
        </button>
      ) : null}

      {notice || slice.message ? <p className="pricing-notice" role="status">{trSentences(notice)} {trSentences(slice.message)}</p> : null}
      {!canPublish ? <p className="pricing-notice readonly" role="note">{tr("Your role is read-only for pricing. You can look and test rides, not change prices.")}</p> : null}

      <div className="dash-tabs pricing-tabs" role="tablist" aria-label={tr("Pricing sections")}>
        {TABS.map((item) => {
          const Icon = item.icon;
          return (
            <button data-command="admin.pricing.tab" key={item.id} type="button" role="tab" aria-selected={tab === item.id} className={tab === item.id ? "active" : undefined} onClick={() => go({ tab: item.id })}>
              <Icon size={15} aria-hidden="true" />
              {trx(item.label)}
              {item.id === "surge" && alerts.length ? <span className="tab-count">{alerts.length}</span> : null}
            </button>
          );
        })}
      </div>

      <div className={testOpen ? "pricing-body with-test" : "pricing-body"}>
        <div className="pricing-main" key={editorKey}>
          {tab === "prices" ? (
            <>
              <section className="dash-card" aria-labelledby="prices-title">
                <div className="card-head">
                  <h3 id="prices-title">{trn("{0} Prices · {1}", <CircleDollarSign size={16} aria-hidden="true" />, zone?.name)}</h3>
                  <span className="card-head-tools">
                    <span className="legend-chip changed">{tr("Changed, not published")}</span>
                    <button data-command="admin.pricing.addCategory" type="button" className="link-action" onClick={() => setCatsOpen(true)}>{tr("Manage categories")}</button>
                  </span>
                </div>
                <PriceTable
                  key={zoneId}
                  zoneName={zone?.name ?? zoneId}
                  currency={currency}
                  categories={categories}
                  book={book}
                  published={published}
                  problems={problems}
                  canEdit={canPublish}
                  onChange={(categoryId, patch: Partial<CategoryPrice>) => update((draft) => patchCategoryPrice(draft, categoryId, patch))}
                  onOpenCancelFees={can(role, "trips.read") ? () => {
                    if (dirty.length && !window.confirm("Your price changes are not published and will be lost. Open Rider cancel fees in Dispatch?")) return;
                    navigate(`/dispatch?zone=${encodeURIComponent(zoneId)}&tab=rides#dx-rider-cancel-fees`);
                  } : undefined}
                />
              </section>
              <FixedRoutes key={zoneId} currency={currency} categories={categories} routes={book.routes} published={published.routes} problems={problems} canEdit={canPublish} zoneId={zoneId} onChange={(routes) => update((draft) => { draft.routes = routes; })} />
            </>
          ) : null}

          {tab === "fees" ? (
            <section className="dash-card" aria-labelledby="fees-title">
              <div className="card-head">
                <h3 id="fees-title">{trn("{0} Fees · {1}", <Receipt size={16} aria-hidden="true" />, zone?.name)}</h3>
                <span className="fine-print">{tr("Same for every category")}</span>
              </div>
              <FeesPanel key={zoneId} zoneName={zone?.name ?? zoneId} zoneId={zoneId} airport={zone?.kind === "airport"} currency={currency} book={book} published={published} problems={problems} canEdit={canPublish} onChange={(patch) => update((draft) => { draft.fees = { ...draft.fees, ...patch }; })} />
            </section>
          ) : null}

          {tab === "surge" ? (
            <SurgePanel
              market={market}
              zoneId={zoneId}
              zoneName={zone?.name ?? zoneId}
              rows={rows}
              alerts={alerts}
              book={book}
              published={published}
              live={zoneLive(store, zoneId)}
              store={store}
              problems={problems}
              agentId={agent?.id ?? null}
              canEdit={canPublish}
              now={minute}
              map={surgeMap}
              onSmart={(patch) => update((draft) => { draft.smart = { ...draft.smart, ...patch }; })}
              onScheduled={(list) => update((draft) => { draft.scheduled = list; })}
              onSelectZone={(id) => go({ zone: id })}
              onNotice={setNotice}
              liveData={liveSurge}
            />
          ) : null}

          {tab === "commission" ? (
            <section className="dash-card" aria-labelledby="commission-title">
              <div className="card-head">
                <h3 id="commission-title">{trn("{0} Commission · {1}", <BadgePercent size={16} aria-hidden="true" />, zone?.name)}</h3>
                <span className="fine-print">{tr("What Movera keeps from the trip price")}</span>
              </div>
              <CommissionPanel key={zoneId} currency={currency} categories={categories} book={book} published={published} problems={problems} canEdit={canPublish} onCommission={(id, value) => update((draft) => { draft.commission[id] = value; })} onAppFee={(id, value) => update((draft) => patchCategoryPrice(draft, id, { appFeePct: value }))} onSteps={(id, steps) => update((draft) => { draft.commissionSteps = { ...draft.commissionSteps, [id]: steps }; })} />
            </section>
          ) : null}

          {tab === "pickup" ? (
            <PickupPayPanel
              key={zoneId}
              zoneName={zone?.name ?? zoneId}
              currency={currency}
              categories={categories}
              book={book}
              published={published}
              problems={problems}
              canEdit={canPublish}
              onChange={(pickupPay) => update((draft) => { draft.pickupPay = pickupPay; })}
              onCopy={() => setCopyOpen(["pickup"])}
              onUseInAllZones={() => {
                if (!canPublish) return;
                const targets = zones.filter((item) => item.id !== zoneId).map((item) => item.id);
                startedFrom([zoneId, ...targets]);
                setDrafts((current) => {
                  const next = { ...current, [zoneId]: book };
                  for (const target of targets) next[target] = copyInto(book, current[target] ?? zoneBook(store, target), ["pickup"]);
                  return next;
                });
                setNotice(tr("Pickup pay from {0} copied to all {1} other zones in {2} as drafts. Review and publish.", [zone?.name, targets.length, market.name]));
              }}
            />
          ) : null}

          {tab === "extras" ? <CountryExtrasPanel key={liveSession ? `${country}:${[...targets].join(",")}` : country} country={country} canEdit={canPublish} section={params.get("section")} focus={params.get("focus")} onDirty={setExtrasDirty} onNotice={setNotice} {...(liveSession ? { targets: [...targets], zoneId } : {})} /> : null}

          {tab === "history" ? (
            <section className="dash-card" aria-labelledby="history-title">
              <div className="card-head">
                <h3 id="history-title">{trn("{0} History", <History size={16} aria-hidden="true" />)}</h3>
                <span className="fine-print">{tr("Every publish, newest first")}</span>
              </div>
              <HistoryPanel store={store} zoneId={zoneId} agentId={agent?.id ?? null} canEdit={canPublish} locale={market.locale} timeZone={market.timeZone} onRestored={(message) => { clearDrafts(); setNotice(message); }} />
            </section>
          ) : null}
        </div>
        {testOpen ? <TestRide zoneName={zone?.name ?? zoneId} currency={currency} categories={categories} book={book} liveSurge={currentSurge?.multiplier ?? 1} draft={dirty.some((draft) => draft.zoneId === zoneId)} onClose={() => setTestOpen(false)} terms={testTerms(normalizeDispatchBook(dispatchSlice.value), zoneId, country)} /> : null}
      </div>

      {changedCount ? (
        <div className="draft-bar" role="region" aria-label={tr("Unpublished changes")}>
          <span className="draft-dot" aria-hidden="true" />
          <div className="draft-text">
            <strong>{trn("Unpublished changes in {0}", dirty.map((draft) => zoneById(draft.zoneId)?.name ?? draft.zoneId).join(", "))}</strong>
            <small>{fieldErrors.first ?? (dirtyProblems.length ? dirtyProblems[0].message : tr("{0} change{1} · riders see them after you publish", [publish.changes.length, publish.changes.length === 1 ? "" : "s"]))}</small>
          </div>
          <button data-command="admin.pricing.discard" type="button" className="dash-btn ghost" onClick={() => { clearDrafts(); setEditorKey((key) => key + 1); setNotice(tr("Changes discarded.")); }}>{tr("Discard")}</button>
          <CommandButton command="admin.pricing.publish" where={liveSession ? { zoneIds: dirty.map((draft) => draft.zoneId), doc: "pricing", keepFollowers: false } : undefined} className="dash-btn publish" targetId={`pricing-rev-${store.draftRev + 1}`} confirmTarget={false} scope="all" before={`pricing rev ${store.draftRev}`} after={`pricing rev ${store.draftRev + 1}: ${publish.changes.slice(0, 3).join("; ")}`} expectedSliceRev={store.draftRev} sliceKey={SLICE_KEY} value={publish.store.seen ? { ...publish.store, seen: { ...publish.store.seen, ...draftSeen } } : publish.store} disabled={slice.loading || !canPublish || Boolean(publish.error) || dirtyProblems.length > 0 || fieldErrors.count > 0} title={fieldErrors.first ?? publish.error ?? dirtyProblems[0]?.message} largeChanges={largeChanges} onDone={() => { clearDrafts(); setNotice(tr("Published as pricing revision {0}.", [publish.store.draftRev])); }}>{trn("{0} Publish changes", <Save size={15} aria-hidden="true" />)}</CommandButton>
        </div>
      ) : null}

      {copyOpen ? (
        <CopyZones
          fromZoneId={zoneId}
          fromName={zone?.name ?? zoneId}
          initialParts={copyOpen}
          allowed={(id) => !agent || canUseZone(agent, id)}
          onClose={() => setCopyOpen(false)}
          onCopy={(targets, parts) => {
            startedFrom(targets);
            setDrafts((current) => {
              const next = { ...current };
              for (const target of targets) next[target] = copyInto(book, current[target] ?? zoneBook(store, target), parts);
              return next;
            });
            setCopyOpen(false);
            setNotice(tr("Copied {0} to {1} zone{2} as drafts. Review and publish.", [zone?.name, targets.length, targets.length === 1 ? "" : "s"]));
          }}
        />
      ) : null}
      {catsOpen ? <CategoryManager store={store} usageOf={usageOf} agentId={agent?.id ?? null} canEdit={canPublish} locale={market.locale} onClose={() => setCatsOpen(false)} onNotice={setNotice} /> : null}
    </div>
    </PutBackScope>
    </FieldErrorScope>
  );
}
