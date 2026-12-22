import { useState } from "react";
import { Link } from "react-router";
import { useQuery } from "@tanstack/react-query";
import { Hourglass } from "lucide-react";
import { tr, trx, uiLocale } from "../i18n";
import { liveMoney, shortId } from "../live/format";
import { useLiveSessionMaybe } from "../live/LiveSessionContext";
import { ErrorLine } from "../live/ui";
import { market, type MarketId } from "../markets/markets";
import { confirmCardOn } from "./cardPayments";
import { Card, Choice, Num, Row } from "./fields";
import { LONG_RIDE_DEFAULTS, LONG_RIDE_MODE_WORDS, LONG_RIDE_ON_QUESTION, LONG_RIDE_RANGES, longRideOf, PERCENT_WHEN_ON, type LongRide, type LongRideMode } from "./longRide";
import { loadLongRides, longRideWhy, readVatRuleReady } from "./longRideLive";
import type { ZoneDispatch } from "./rules";

/** Dates and prices stay on one line; the table scrolls inside its own box on a phone. */
const ONE_LINE = { whiteSpace: "nowrap" } as const;

type Props = { zone: ZoneDispatch; onChange: (next: ZoneDispatch) => void; disabled: boolean; isSuper: boolean; country: MarketId };

/**
 * Job 21 (contract v0.18.236, contract.json#longRide): Dispatch › Rides & stops "Long ride", per zone, OFF by default.
 * Only a Super admin changes it. On asks first, needs the country's VAT rule for the invoice line, and is not offered on
 * a country's Standard. Under it, read only: the rides the server measured in the last 7 days.
 */
export function LongRideCard({ zone, onChange, disabled, isSuper, country }: Props) {
  const value = longRideOf(zone.longRide);
  // What is typed is kept as typed (also out of range: the publish check names it).
  const shown: LongRide = { ...value, ...zone.longRide };
  const locked = disabled || !isSuper;
  const standard = zone.zoneId.startsWith("standard-");
  const session = useLiveSessionMaybe();
  const vat = useQuery({ queryKey: ["live", "long-ride-vat", country], enabled: Boolean(session) && !standard, queryFn: () => readVatRuleReady(session!.client, country) });
  const noVat = Boolean(session) && !standard && vat.data !== true;
  const set = (patch: Partial<LongRide>) => onChange({ ...zone, longRide: { ...shown, ...patch } });
  const modes = (["off", "measure", "on"] as const).filter((mode) => !(standard && mode === "on"));
  const pick = (mode: LongRideMode) => {
    if (mode === "on" && !confirmCardOn(tr(LONG_RIDE_ON_QUESTION))) return;
    set({ mode });
  };
  const num = (field: Exclude<keyof LongRide, "mode">, label: string, unit: string) => (
    /* info-skip: the line around it has the i */ <Num label={label} value={shown[field] ?? 0} unit={unit} min={LONG_RIDE_RANGES[field][0]} max={LONG_RIDE_RANGES[field][1]} disabled={locked} onChange={(next) => set({ [field]: next })} />
  );
  const limit = (field: "extraMinutes" | "extraKm" | "extraPercent", start: number) => ({ on: shown[field] !== null, disabled: locked, onToggle: (on: boolean) => set({ [field]: on ? start : null }) });
  const confirmLater = tr("To be confirmed by the owner.");
  return (
    <Card title={tr("Long ride")} tone="orange" icon={<Hourglass size={18} />} help={tr("When a ride gets much longer than booked, the rider can be asked to pay more. Measure only: the server writes down when it would have asked; nobody is asked and no price changes.")}>
      {!isSuper ? <p className="dx-readonly" role="status">{tr("Only a Super admin can change this.")}</p> : null}
      <Row info="dispatch.longRide.mode" label={tr("Ask the rider")} help={standard ? tr("The Standard can be Off or Measure only. On is chosen zone by zone.") : tr("Never for rides booked ahead. In France also never for taxi categories and airport flat fares.")}>
        <Choice label={tr("Ask the rider")} value={shown.mode} disabled={locked} onChange={pick} options={modes.map((id) => ({ id, label: LONG_RIDE_MODE_WORDS[id], disabled: id === "on" && noVat && shown.mode !== "on" }))} />
      </Row>
      {noVat && !vat.isLoading ? (
        <p className="pl-warn" data-testid="long-ride-vat">
          {vat.error ? tr("On is locked: the VAT rules of this country could not be read.") : tr("On is locked: this country has no VAT rule for the invoice line Long ride.")} <Link to="/settings">{tr("Settings › Invoices")}</Link>
        </p>
      ) : null}
      <Row info="dispatch.longRide.extraMinutes" label={tr("Minutes longer")} help={tr("Counts when the ride is more than this many minutes longer than booked.")} {...limit("extraMinutes", LONG_RIDE_DEFAULTS.extraMinutes!)}>{num("extraMinutes", tr("Minutes longer"), "min")}</Row>
      <Row info="dispatch.longRide.extraKm" label={tr("Kilometres longer")} help={tr("Counts when the ride is more than this many km longer than booked.")} {...limit("extraKm", LONG_RIDE_DEFAULTS.extraKm!)}>{num("extraKm", tr("Kilometres longer"), "km")}</Row>
      <Row info="dispatch.longRide.extraPercent" label={tr("Percent longer")} help={tr("Counts when the ride takes more than this percent longer, and more than the minutes beside it.")} {...limit("extraPercent", PERCENT_WHEN_ON)}>
        {num("extraPercent", tr("Percent longer"), "%")}
        {num("minDelayMinutes", tr("Percent counts only above"), "min")}
      </Row>
      {shown.extraMinutes === null && shown.extraKm === null && shown.extraPercent === null ? <p className="pl-warn">{tr("All three limits are off: no ride is measured or asked.")}</p> : null}
      <Row info="dispatch.longRide.maxRaisePercent" label={tr("Highest raise")} help={tr("The most a rider can pay above the agreed price. Never more than 50 %.")}>{num("maxRaisePercent", tr("Highest raise"), "%")}</Row>
      <Row info="dispatch.longRide.reminderMinutes" label={tr("Reminder after")} help={tr("One reminder when the rider has not answered.")}>{num("reminderMinutes", tr("Reminder after"), "min")}</Row>
      <Row label={tr("The bank refuses the higher amount")} help={confirmLater}><small>{tr("The agreed price stays")}</small></Row>
      <Row label={tr("The ride has a promotion")} help={confirmLater}><small>{tr("Same discount amount")}</small></Row>
      <Row label={tr("Movera's commission")} help={confirmLater}><small>{tr("The zone's normal rule")}</small></Row>
      {session?.can("trips.read") && !standard ? <MeasuredRides zoneId={zone.zoneId} timeZone={market(country).timeZone} /> : null}
    </Card>
  );
}

/** Read only: how many rides were measured in the last 7 days, and the newest 20. */
function MeasuredRides({ zoneId, timeZone }: { zoneId: string; timeZone: string }) {
  const session = useLiveSessionMaybe();
  const [now] = useState(() => Date.now());
  const list = useQuery({ queryKey: ["live", "long-rides", zoneId], enabled: Boolean(session), queryFn: () => loadLongRides(session!.client, zoneId, now) });
  if (list.error) return <ErrorLine error={list.error} onRetry={() => void list.refetch()} />;
  if (list.isLoading) return <p className="pl-help">{tr("Loading…")}</p>;
  if (!list.data) return <p className="pl-help" data-testid="long-rides-old">{tr("The list of measured rides needs a newer server. The settings above work without it.")}</p>;
  const { total, rows } = list.data;
  const when = (iso: string) => new Intl.DateTimeFormat(uiLocale(), { timeZone, day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(iso));
  const longer = (extra: number | undefined, unit: string) => (extra === undefined ? tr("Not known") : `+${new Intl.NumberFormat(uiLocale(), { maximumFractionDigits: 1 }).format(extra)}\u00a0${unit}`);
  return (
    <>
      <p className="pl-help"><b>{tr("Measured rides, last 7 days: {0}", [total])}</b></p>
      {rows.length ? (
        <div className="rp-table-wrap">
          <table className="dx-wait-table" aria-label={tr("Measured rides")}>
            <thead><tr><th scope="col">{tr("When")}</th><th scope="col">{tr("Trip")}</th><th scope="col">{tr("Why")}</th><th scope="col">{tr("Time")}</th><th scope="col">{tr("Distance")}</th><th scope="col">{tr("Left the route")}</th><th scope="col">{tr("Agreed price")}</th><th scope="col">{tr("Highest price")}</th></tr></thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.tripId}>
                  <td style={ONE_LINE}><time dateTime={row.dueAt}>{when(row.dueAt)}</time></td>
                  <td><Link to={`/trips/${encodeURIComponent(row.tripId)}`} title={row.tripId} aria-label={row.tripId}>{shortId(row.tripId)}</Link></td>
                  <td>{longRideWhy(row.reasons, (key) => trx(key))}</td>
                  <td>{longer(row.extraMinutes, "min")}</td>
                  <td>{longer(row.extraKm, "km")}</td>
                  <td>{row.driverLeftRoute ? tr("Yes") : tr("No")}</td>
                  <td style={ONE_LINE}>{liveMoney(row.agreedPrice)}</td>
                  <td style={ONE_LINE}>{liveMoney(row.maxPrice)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
    </>
  );
}
