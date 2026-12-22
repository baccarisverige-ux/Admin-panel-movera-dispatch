import { useState } from "react";
import { Link } from "react-router";
import { useInfiniteQuery } from "@tanstack/react-query";
import { addLocalDays, localDay } from "../dashboard/time";
import { tr, trx, uiLocale } from "../i18n";
import { liveMoney, shortId } from "../live/format";
import { useLiveSessionMaybe } from "../live/LiveSessionContext";
import { ErrorLine } from "../live/ui";
import { zoneById, zoneTimeZone, type Market, type MarketZone } from "../markets/markets";
import { DateInput } from "../ui/DateInput";
import { LIST_DAYS, loadLongRides, longRideResult, longRideWhy, type LongRideFilter } from "./longRideLive";

/** Whole words, ids and prices on one line: the table scrolls inside its own box on a phone. */
const ONE_LINE = { whiteSpace: "nowrap" } as const;

/**
 * Job 21 (contract v0.18.236, contract.json#longRide.admin.list): Dispatch › Long rides, read only: the rides that got
 * much longer than booked, measured or asked, newest first. The styles are the Ride checks list's (safety/RideCheckLog.tsx).
 */
export function LongRidesView({ market, zones, zoneId }: { market: Market; zones: readonly MarketZone[]; zoneId: string }) {
  const session = useLiveSessionMaybe();
  const [filter, setFilter] = useState<LongRideFilter>(() => ({ zoneId, mode: "", from: addLocalDays(localDay(Date.now(), market.timeZone), 1 - LIST_DAYS), to: "", timeZone: market.timeZone }));
  const set = (patch: Partial<LongRideFilter>) => setFilter((current) => ({ ...current, ...patch }));
  const list = useInfiniteQuery({
    queryKey: ["live", "long-rides", filter],
    enabled: Boolean(session),
    initialPageParam: "",
    queryFn: ({ pageParam }) => loadLongRides(session!.client, filter, pageParam || undefined),
    getNextPageParam: (last) => last?.next ?? undefined,
  });
  const pages = list.data?.pages ?? [];
  const old = pages.some((page) => page === null);
  const rows = pages.flatMap((page) => page?.rows ?? []);
  const when = (iso: string, zone: string) => new Intl.DateTimeFormat(uiLocale(), { timeZone: zoneTimeZone(zone, market.id), day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(iso));
  const longer = (extra: number | undefined, unit: string) => (extra === undefined ? tr("Not known") : `+${new Intl.NumberFormat(uiLocale(), { maximumFractionDigits: 1 }).format(extra)} ${unit}`);

  return (
    <section className="panel" aria-label={tr("Long rides")}>
      <h3>{tr("Long rides")}</h3>
      <p className="pl-help">{tr("Rides that got much longer than booked, newest first. Only measured: nobody was asked and no price was changed.")}</p>
      <div className="rc-log">
        <div className="rc-filters" role="group" aria-label={tr("Filter the long rides")}>
          <select aria-label={tr("Zone")} value={filter.zoneId} onChange={(event) => set({ zoneId: event.target.value })}>
            <option value="">{tr("All your zones")}</option>
            {zones.map((zone) => <option key={zone.id} value={zone.id}>{zone.name}</option>)}
          </select>
          <select aria-label={tr("Measured or asked")} value={filter.mode} onChange={(event) => set({ mode: event.target.value as LongRideFilter["mode"] })}>
            <option value="">{tr("Measured and asked")}</option>
            <option value="measure">{tr("Only measured")}</option>
            <option value="on">{tr("Asked")}</option>
          </select>
          <label className="rc-date"><span>{tr("From")}</span><DateInput aria-label={tr("From date")} value={filter.from} onChange={(event) => set({ from: event.target.value })} /></label>
          <label className="rc-date"><span>{tr("To")}</span><DateInput aria-label={tr("To date")} value={filter.to} onChange={(event) => set({ to: event.target.value })} /></label>
        </div>
        {list.error ? <ErrorLine error={list.error} onRetry={() => void list.refetch()} /> : null}
        {list.isLoading ? <p className="pl-help">{tr("Loading…")}</p> : old ? <p className="pl-warn">{tr("The server must be updated before this list can be shown.")}</p> : pages.length ? (
          <>
            <p className="pl-help"><b>{tr("Rides in this list: {0}", [pages[0]!.total])}</b></p>
            <div className="rp-table-wrap rc-table-wrap">
              <table className="rp-table rc-table" aria-label={tr("Long rides")}>
                <thead>
                  <tr><th scope="col">{tr("When")}</th><th scope="col">{tr("Trip")}</th><th scope="col">{tr("Zone")}</th><th scope="col">{tr("Why")}</th><th scope="col">{tr("Time")}</th><th scope="col">{tr("Distance")}</th><th scope="col">{tr("Agreed price")}</th><th scope="col">{tr("Highest price")}</th><th scope="col">{tr("Left the route")}</th><th scope="col">{tr("Result")}</th></tr>
                </thead>
                <tbody>
                  {rows.map((row) => {
                    const result = longRideResult(row);
                    return (
                      <tr key={row.tripId} className="rc-row">
                        <td style={ONE_LINE}><time dateTime={row.dueAt}>{when(row.dueAt, row.zoneId)}</time></td>
                        <td style={ONE_LINE}><Link to={`/trips/${encodeURIComponent(row.tripId)}`} title={row.tripId}>{shortId(row.tripId)}</Link></td>
                        <td style={ONE_LINE}>{zoneById(row.zoneId)?.name ?? row.zoneId}</td>
                        <td style={ONE_LINE}><b>{longRideWhy(row.reasons, (key) => trx(key))}</b></td>
                        <td style={ONE_LINE}>{longer(row.extraMinutes, "min")}</td>
                        <td style={ONE_LINE}>{longer(row.extraKm, "km")}</td>
                        <td style={ONE_LINE}>{liveMoney(row.agreedPrice)}</td>
                        <td style={ONE_LINE}>{liveMoney(row.maxPrice)}</td>
                        <td style={ONE_LINE}>{row.driverLeftRoute ? tr("Yes") : tr("No")}</td>
                        <td style={ONE_LINE}>{result ? trx(result) : "—"}{row.finalPrice ? <small>{tr("Final price: {0}", [liveMoney(row.finalPrice)])}</small> : null}</td>
                      </tr>
                    );
                  })}
                  {rows.length === 0 ? <tr><td colSpan={10} className="rp-empty">{tr("No long ride matches these filters.")}</td></tr> : null}
                </tbody>
              </table>
            </div>
            {list.hasNextPage ? <button data-command="admin.dispatch.view" type="button" className="dash-btn small ghost" disabled={list.isFetchingNextPage} onClick={() => void list.fetchNextPage()}>{tr("Load more")}</button> : null}
          </>
        ) : null}
        <p className="op-help rc-foot"><span>{tr("The limits are set per zone in")} <Link to={`/dispatch?${filter.zoneId ? `zone=${encodeURIComponent(filter.zoneId)}&` : ""}tab=rides`}>{tr("Dispatch → Rules → Rides & stops")}</Link>.</span></p>
      </div>
    </section>
  );
}
