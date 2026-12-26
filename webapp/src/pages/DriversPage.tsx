import { lazy, Suspense, useMemo, useState, type ReactNode } from "react";
import { DriverNoCountryError } from "../live/LiveDriverCountry";
import { useCommandHidden } from "../live/useCommandHidden";
import { statusLabel } from "../domain/labels";
import { useBanksTab } from "../live/useBanks";
import { LiveListBar } from "../live/LiveListBar";
import { useNavigate, useSearchParams } from "react-router";
import { can } from "../auth/permissions";
import { BonusesView } from "../drivers/BonusesView";
import type { BonusDriver } from "../drivers/BonusBuilder";
import { AlertTriangle, CalendarClock, Car, Flame, HandCoins, Landmark, PauseCircle, UserCheck, Users } from "lucide-react";
import { useRecords, useSlice } from "../api/hooks";
import { useSession } from "../auth/SessionContext";
import { periodWindow } from "../dashboard/period";
import { DRIVER_DOCUMENTS } from "../drivers/gate";
import { driverOps, emptyDriverOpsBook, type DriverOpsBook } from "../drivers/ops";
import { countHealth } from "../fleet/documents";
import { useDocWarnDays } from "../drivers/useDocWarnDays";
import { driverPerformance } from "../fleet/performance";
import { liveDrivers } from "../dashboard/live";
import { driverCode } from "../fleet/codes";
import { ContactActions, DocSummary, OnlinePill, type Presence } from "../fleet/ui";
import { CATEGORIES } from "../domain/contract";
import { formatMoney, marketOfZone, zoneById } from "../markets/markets";
import { useMarketScope } from "../markets/useMarketScope";
import { DataTable } from "../ui/DataTable";
import { tr, trn, trx, uiLocale } from "../i18n";
import { isLiveData, liveDriverOf } from "../live/realData";
import { OPEN_INCIDENTS_LIST } from "../live/incidents";
import { liveDriverMonth, liveJoinedDays, orDash } from "../live/driverFacts";
import { liveDriverDocs } from "../fleet/liveOwner";
import { categoryName } from "../riders/profile";
import { useLiveSessionMaybe } from "../live/LiveSessionContext";

// S5 J9 (v0.18.84 debtModel.driverOwes, owner Q-S5-1a "Both"): the list of drivers who owe Movera, loaded only when its tab opens.
const LiveBanks = lazy(() => import("../live/LiveBanks").then((module) => ({ default: module.LiveBanks })));
const LiveOwingDrivers = lazy(() => import("../live/LiveOwingDrivers").then((module) => ({ default: module.LiveOwingDrivers })));
import { CAMPAIGN_COMMANDS } from "../drivers/campaigns";

// BQ-V44 (contract 0.18.110): the server's bonus campaigns on live, loaded only when the tab opens.
const LiveBonusCampaigns = lazy(() => import("../live/LiveBonusCampaigns").then((module) => ({ default: module.LiveBonusCampaigns })));

const VIEWS = [
  { id: "all", get label() { return tr("All"); } },
  { id: "online", get label() { return tr("Online now"); } },
  { id: "active", get label() { return statusLabel("active", "driverAccountStatus"); } },
  { id: "on_hold", get label() { return statusLabel("on_hold", "driverAccountStatus"); } },
  { id: "pending", get label() { return statusLabel("pending", "driverAccountStatus"); } },
  { id: "suspended", get label() { return statusLabel("suspended", "driverAccountStatus"); } },
  { id: "expiring", get label() { return tr("Documents expiring"); } },
  { id: "invalid", get label() { return tr("Documents missing"); } },
] as const;

type View = (typeof VIEWS)[number]["id"];

export function DriversPage() {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  // C10 (A16 D1) hid the tab on live while the demo builder had no server. BQ-V44: on live the tab shows the server's
  // bonus campaigns (/admin/bonuses); the demo builder stays demo-only (Rule 21).
  const live = isLiveData();
  const bonusesHidden = useCommandHidden(live ? CAMPAIGN_COMMANDS.create : "admin.drivers.bonusCreate");
  // S5 J9: live, an admin with finance.read also sees "Owe Movera".
  const session = useLiveSessionMaybe();
  const owingShown = Boolean(session?.can("finance.read"));
  const banks = useBanksTab();
  const tab = params.get("view") === "bonuses" && !bonusesHidden ? "bonuses" : params.get("view") === "owing" && owingShown ? "owing" : params.get("view") === "banks" && banks.possible ? "banks" : "drivers";
  const { agent } = useSession();
  const scope = useMarketScope();
  const drivers = useRecords("drivers", null);
  const vehicles = useRecords("vehicles", null);
  const fleets = useRecords("fleets", null);
  const trips = useRecords("trips", null);
  // B1.26b: live, the open cases only (driver states: a driver on an open SOS).
  const incidents = useRecords(isLiveData() ? OPEN_INCIDENTS_LIST : "incidents", null);
  const store = useSlice<DriverOpsBook>("driverOps", emptyDriverOpsBook());
  const warnDaysFor = useDocWarnDays();
  const [view, setView] = useState<View>("all");
  const [type, setType] = useState("all");
  const [now] = useState(() => Date.now());
  const month = useMemo(() => periodWindow({ kind: "month" }, now, scope.market.timeZone, uiLocale()), [now, scope.market]);

  const presence = useMemo(() => new Map(liveDrivers(drivers.data ?? [], vehicles.data ?? [], trips.data ?? [], incidents.data ?? [], 0).map((row) => [row.id, row.state as Presence])), [drivers.data, vehicles.data, trips.data, incidents.data]);

  const enriched = useMemo(() => (drivers.data ?? [])
    .filter((driver) => !agent?.scope.fleetPartnerId || driver.fleetId === agent.scope.fleetPartnerId)
    .map((driver) => {
      const ops = driverOps(store.value, { id: driver.id, name: driver.name, fleetId: driver.fleetId, status: driver.status, kind: driver.kind });
      const car = (vehicles.data ?? []).find((row) => row.driverId === driver.id);
      const fleet = (fleets.data ?? []).find((row) => row.id === driver.fleetId);
      const online = presence.get(driver.id) ?? ("offline" as Presence);
      if (live) {
        // Owner G2c: only the server's facts. Documents and categories as the server has them; rating = Driver.rating;
        // trips, cancel rate and earnings are not sent per driver, so "—". Nothing from the id.
        const docs = liveDriverDocs(driver.liveAccount, now, warnDaysFor(driver.zoneId));
        const cats = (driver.liveAccount?.categoryIds ?? []).map((id) => categoryName(id));
        return { driver, counts: docs?.counts ?? { valid: 0, expiring: 0, invalid: 0, review: 0 }, total: docs?.total ?? 0, perf: liveDriverMonth(liveDriverOf(driver)), car, fleet, cats, code: driverCode(driver), online };
      }
      const docs = DRIVER_DOCUMENTS.filter((id) => !(driver.fleetId && id === "company_registration")).map((id) => ops.documents[id]);
      const counts = countHealth(docs, now, warnDaysFor(driver.zoneId));
      const demo = driverPerformance({ id: driver.id, zoneId: driver.zoneId, status: driver.status, stars: ops.ratings.stars, acceptancePct: ops.ratings.acceptancePct, cancellationPct: ops.ratings.cancellationPct }, month, false).current;
      const perf = { rating: demo.rating || null, trips: demo.trips, cancellationPct: demo.trips ? demo.cancellationPct : null, netMinor: demo.netMinor || null };
      const cats = CATEGORIES.filter((category) => ops.categories[category.id]).map((category) => trx(category.label));
      return { driver, counts, total: docs.length, perf, car, fleet, cats, code: driverCode(driver), online };
    }), [drivers.data, vehicles.data, fleets.data, store.value, agent, now, month, presence, warnDaysFor, live]);

  const counts = {
    all: enriched.length,
    online: enriched.filter((row) => row.online !== "offline").length,
    active: enriched.filter((row) => row.driver.status === "active").length,
    on_hold: enriched.filter((row) => row.driver.status === "on_hold").length,
    pending: enriched.filter((row) => row.driver.status === "pending").length,
    suspended: enriched.filter((row) => row.driver.status === "suspended").length,
    expiring: enriched.filter((row) => row.counts.expiring > 0).length,
    invalid: enriched.filter((row) => row.counts.invalid > 0).length,
  };
  const fleetOptions = Array.from(new Map(enriched.filter((row) => row.fleet).map((row) => [row.fleet!.id, row.fleet!.name])));

  const rows = enriched.filter((row) => {
    if (type === "independent" && row.driver.fleetId) return false;
    if (type === "fleet" && !row.driver.fleetId) return false;
    if (type.startsWith("F") && row.driver.fleetId !== type) return false;
    if (view === "online") return row.online !== "offline";
    if (view === "expiring") return row.counts.expiring > 0;
    if (view === "invalid") return row.counts.invalid > 0;
    return view === "all" || row.driver.status === view;
  });
  const money = (minor: number) => formatMoney(minor, scope.country, { compact: true });
  const bonusDrivers: BonusDriver[] = useMemo(() => enriched
    .filter((row) => marketOfZone(row.driver.zoneId)?.id === scope.country)
    .map((row) => {
      const ops = driverOps(store.value, { id: row.driver.id, name: row.driver.name, fleetId: row.driver.fleetId, status: row.driver.status, kind: row.driver.kind });
      let seed = 0;
      for (const char of row.driver.id) seed = (seed * 31 + char.charCodeAt(0)) >>> 0;
      return {
        // Live: the server's rating and sign-up date only; a driver without them is in no "top" or "new" audience.
        facts: live
          ? { id: row.driver.id, fleetId: row.driver.fleetId ?? null, status: row.driver.status, rating: row.perf.rating ?? 0, joinedDays: liveJoinedDays(row.driver.liveAccount, now) ?? Number.MAX_SAFE_INTEGER }
          : { id: row.driver.id, fleetId: row.driver.fleetId ?? null, status: row.driver.status, rating: ops.ratings.stars, joinedDays: seed % 400 },
        name: row.driver.name,
        code: row.code,
        zoneId: row.driver.zoneId,
        home: zoneById(row.driver.zoneId)?.center ?? scope.market.center,
      };
    }), [enriched, store.value, scope.country, scope.market.center, live, now]);

  function go(next: "drivers" | "bonuses" | "owing" | "banks") {
    const copy = new URLSearchParams(params);
    if (next !== "drivers") copy.set("view", next);
    else copy.delete("view");
    setParams(copy, { replace: true });
  }

  const tabs = (
    <div className="dash-tabs" role="tablist" aria-label={tr("Drivers sections")}>
      <button data-command="admin.drivers.view" type="button" role="tab" aria-selected={tab === "drivers"} className={tab === "drivers" ? "active" : undefined} onClick={() => go("drivers")}>{trn("{0} Drivers", <Users size={15} aria-hidden="true" />)}</button>
      {bonusesHidden ? null : <button data-command="admin.drivers.view" type="button" role="tab" aria-selected={tab === "bonuses"} className={tab === "bonuses" ? "active" : undefined} onClick={() => go("bonuses")}>{trn("{0} Bonuses", <Flame size={15} aria-hidden="true" />)}</button>}
      {owingShown ? <button data-command="admin.drivers.view" type="button" role="tab" aria-selected={tab === "owing"} className={tab === "owing" ? "active" : undefined} onClick={() => go("owing")}>{trn("{0} Owe Movera", <HandCoins size={15} aria-hidden="true" />)}</button> : null}
      {banks.shown || tab === "banks" ? <button data-command="admin.drivers.view" type="button" role="tab" aria-selected={tab === "banks"} className={tab === "banks" ? "active" : undefined} onClick={() => go("banks")}>{trn("{0} Banks", <Landmark size={15} aria-hidden="true" />)}{banks.waiting === null ? null : <span className="tab-count">{banks.waiting}</span>}</button> : null}
    </div>
  );

  if (tab === "owing") {
    return (
      <div className="fd-page">
        <div className="fd-head">
          <div>
            <h2>{tr("Drivers")}</h2>
            <p>{tr("Drivers who owe Movera, largest first, in the zones picked at the top.")}</p>
          </div>
        </div>
        {tabs}
        <Suspense fallback={<p className="state-line">{tr("Loading.")}</p>}>
          <LiveOwingDrivers />
        </Suspense>
      </div>
    );
  }

  if (tab === "banks") {
    return (
      <div className="fd-page">
        <div className="fd-head"><div><h2>{tr("Drivers")}</h2></div></div>
        {tabs}
        <Suspense fallback={<p className="state-line">{tr("Loading.")}</p>}>
          <LiveBanks />
        </Suspense>
      </div>
    );
  }

  if (tab === "bonuses") {
    return (
      <div className="fd-page">
        <div className="fd-head">
          <div>
            <h2>{tr("Drivers")}</h2>
            <p>{live ? trn("Bonus campaigns drivers see in the driver app: reach the target inside the area and the dates, earn the amount once with the next payout, in {0}.", trx(scope.market.name)) : trn("Bonuses drivers see in the driver app: ride bonuses and area bonuses on the map, in {0}.", trx(scope.market.name))}</p>
          </div>
        </div>
        {tabs}
        {live ? <Suspense fallback={<p className="state-line">{tr("Loading bonuses.")}</p>}><LiveBonusCampaigns country={scope.country} /></Suspense> : <BonusesView country={scope.country} drivers={bonusDrivers} fleets={Array.from(new Map((fleets.data ?? []).map((fleet) => [fleet.id, { id: fleet.id, name: fleet.name }])).values())} agentId={agent?.id ?? null} canEdit={Boolean(agent && can(agent.role, "drivers.bonuses"))} />}
      </div>
    );
  }
  const keep = params.get("country") || params.get("scope") ? `?${params.toString()}` : "";

  return (
    <div className="fd-page">
      <div className="fd-head">
        <div>
          <h2>{tr("Drivers")}</h2>
          <p>{trn("{0} Open a driver to see every detail, document, performance and earnings. Numbers are for {1}.", drivers.isLoading ? tr("Loading drivers.") : tr("{0} in {1}.", [rows.length, trx(VIEWS.find((item) => item.id === view)?.label)]), trx(month.label))}</p>
        </div>
      </div>

      {tabs}

      <section className="fd-cards" aria-label={tr("Driver summary")}>
        <SummaryCard icon={<Users size={18} />} tone="blue" label={tr("All drivers")} value={counts.all} />
        <SummaryCard icon={<UserCheck size={18} />} tone="green" label={statusLabel("active", "driverAccountStatus")} value={counts.active} hint={tr("{0} online now", [counts.online])} />
        <SummaryCard icon={<PauseCircle size={18} />} tone="amber" label={statusLabel("on_hold", "driverAccountStatus")} value={counts.on_hold} />
        <SummaryCard icon={<CalendarClock size={18} />} tone="violet" label={statusLabel("pending", "driverAccountStatus")} value={counts.pending} />
        <SummaryCard icon={<AlertTriangle size={18} />} tone="orange" label={tr("Documents expiring")} value={counts.expiring} />
        <SummaryCard icon={<Car size={18} />} tone="red" label={tr("Documents missing or wrong")} value={counts.invalid} />
      </section>

      <div className="fd-toolbar">
        <div className="fd-views" role="group" aria-label={tr("Driver views")}>
          {VIEWS.map((item) => (
            <button key={item.id} type="button" data-command="admin.table.filter" className={view === item.id ? "fd-view active" : "fd-view"} aria-pressed={view === item.id} aria-label={trx(item.label)} onClick={() => setView(item.id)}>
              {trx(item.label)}<span>{counts[item.id]}</span>
            </button>
          ))}
        </div>
        <label className="fd-select">
          <span>{tr("Type")}</span>
          <select value={type} onChange={(event) => setType(event.target.value)}>
            <option value="all">{tr("All drivers")}</option>
            <option value="independent">{tr("Independent")}</option>
            <option value="fleet">{tr("In a fleet")}</option>
            {fleetOptions.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
          </select>
        </label>
      </div>

      <LiveListBar list="drivers" />
      <DataTable
          serverSearch="drivers"
        className="fd-table"
        head={[tr("Code"), tr("Name"), tr("Online"), tr("Type"), tr("Status"), tr("Zone"), tr("Vehicle"), tr("Categories"), tr("Documents"), tr("Rating"), tr("Trips"), tr("Cancel %"), tr("Earnings"), tr("Contact")]}
        rowIds={rows.map((row) => row.driver.id)}
        rows={rows.map(({ driver, counts: docCounts, total, perf, car, fleet, cats, code, online }) => [
          code,
          driver.name,
          <OnlinePill key={`${driver.id}-online`} presence={online} />,
          fleet ? fleet.name : tr("Independent"),
          driver.status,
          // v0.18.162 (driverCountryFirst.noCountryError): a live driver with no country is a red error with Set country.
          driver.live && driver.liveAccount && !driver.liveAccount.country ? <DriverNoCountryError key={`${driver.id}-nc`} driverId={driver.id} compact /> : zoneById(driver.zoneId)?.name ?? driver.zoneId,
          car ? `${car.make ?? ""} ${car.model ?? ""} · ${car.plate ?? car.id}`.trim() : tr("No vehicle"),
          cats.join(", ") || tr("None"),
          <DocSummary key={`${driver.id}-docs`} counts={docCounts} total={total} />,
          orDash(perf.rating, (value) => value.toFixed(2)),
          orDash(perf.trips),
          orDash(perf.cancellationPct, (value) => `${value}%`),
          orDash(perf.netMinor, money),
          <ContactActions
            key={`${driver.id}-contact`}
            kind="driver"
            compact
            id={driver.id}
            name={driver.name}
            phone={driver.phone}
            zoneId={driver.zoneId}
            messageTo={`/drivers/${driver.id}?tab=messages`}
            mapTo={online === "offline" ? null : `/?country=${marketOfZone(driver.zoneId)?.id ?? "SE"}&focus=${driver.id}`}
          />,
        ])}
        state={drivers.isLoading ? "loading" : drivers.isError ? "error" : "ready"}
        onRetry={() => void drivers.refetch()}
        onRow={(index) => {
          const id = rows[index]?.driver.id;
          if (id) navigate({ pathname: `/drivers/${id}`, search: keep });
        }}
      />
    </div>
  );
}

function SummaryCard({ icon, tone, label, value, hint }: { icon: ReactNode; tone: string; label: string; value: number; hint?: string }) {
  return (
    <article className={`fd-card tone-${tone}`}>
      <span className="fd-card-icon" aria-hidden="true">{icon}</span>
      <span className="fd-card-label">{trx(label)}</span>
      <strong>{value}</strong>
      {hint ? <small className="fd-card-hint">{trx(hint)}</small> : null}
    </article>
  );
}
