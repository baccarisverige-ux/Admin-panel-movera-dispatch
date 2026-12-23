import { Link, useSearchParams } from "react-router";
import { useQuery } from "@tanstack/react-query";
import { Hourglass } from "lucide-react";
import { tr } from "../i18n";
import { useLiveSessionMaybe } from "../live/LiveSessionContext";
import { confirmCardOn } from "./cardPayments";
import type { FeeCategory } from "./cancelFees";
import { Card, Check, Choice, Num, Row } from "./fields";
import { LONG_RIDE_DEFAULTS, LONG_RIDE_MODE_WORDS, LONG_RIDE_ON_QUESTION, LONG_RIDE_RANGES, LONG_RIDE_SERVER_LOCKED, longRideModeLocked, longRideOf, longRideServerReady, needsNeverCategories, PERCENT_WHEN_ON, type LongRide, type LongRideMode } from "./longRide";
import { longRideListThere, readVatRuleReady } from "./longRideLive";
import { readServerContract } from "./rideCheckServer";
import type { ZoneDispatch } from "./rules";

type Props = { zone: ZoneDispatch; onChange: (next: ZoneDispatch) => void; disabled: boolean; isSuper: boolean; country: string; categories: readonly FeeCategory[] };

/**
 * Job 21 (contract v0.18.236, contract.json#longRide): Dispatch › Rides & stops "Long ride", per zone, OFF by default.
 * Only a Super admin changes it. On asks first, needs the country's VAT rule for the invoice line, and is not offered on
 * a country's Standard. The rides the server measured or asked are in the own view "Long rides" (LongRidesView.tsx).
 */
export function LongRideCard({ zone, onChange, disabled, isSuper, country, categories }: Props) {
  const value = longRideOf(zone.longRide);
  // What is typed is kept as typed (also out of range: the publish check names it).
  const shown: LongRide = { ...value, ...zone.longRide };
  const locked = disabled || !isSuper;
  const standard = zone.zoneId.startsWith("standard-");
  const session = useLiveSessionMaybe();
  const [params] = useSearchParams();
  const listSearch = new URLSearchParams(params);
  listSearch.delete("tab");
  listSearch.set("zone", zone.zoneId);
  listSearch.set("view", "longrides");
  const vat = useQuery({ queryKey: ["live", "long-ride-vat", country], enabled: Boolean(session) && !standard, queryFn: () => readVatRuleReady(session!.client, country) });
  const noVat = Boolean(session) && !standard && vat.data !== true;
  // B10b (row L-LONG-RIDE-CARD-REFUSED, ANSWERS-B 21:05): locked when the server's number is below 0.18.236 (the publish
  // check's signal, requireLongRide in live/liveSettings.ts) OR its long-ride list answers 404 (a newer number without it).
  const server = useQuery({ queryKey: ["live", "long-ride-server"], enabled: Boolean(session), queryFn: () => readServerContract(session!.client.baseUrl) });
  const list = useQuery({ queryKey: ["live", "long-ride-list-there"], enabled: Boolean(session), queryFn: () => longRideListThere(session!.client) });
  const noServer = Boolean(session) && ((server.isSuccess && !longRideServerReady(server.data)) || list.data === false);
  const never = shown.neverCategories;
  const noCategories = needsNeverCategories(shown, zone.zoneId);
  // The zone's car types; a chosen one the zone does not offer now is still shown, so it can be taken away.
  const types = [...categories, ...(never ?? []).filter((id) => !categories.some((item) => item.id === id)).map((id) => ({ id, label: tr("{0} (not offered in this zone)", [id]) }))];
  const set = (patch: Partial<LongRide>) => onChange({ ...zone, longRide: { ...shown, ...patch } });
  const modes = (["off", "measure", "on"] as const).filter((mode) => !(standard && mode === "on"));
  const pick = (mode: LongRideMode) => {
    if (mode === "on" && !confirmCardOn(tr(LONG_RIDE_ON_QUESTION))) return;
    set({ mode });
  };
  const num = (field: Exclude<keyof LongRide, "mode" | "neverCategories">, label: string, unit: string) => (
    /* info-skip: the line around it has the i */ <Num label={label} value={shown[field] ?? 0} unit={unit} min={LONG_RIDE_RANGES[field][0]} max={LONG_RIDE_RANGES[field][1]} disabled={locked} onChange={(next) => set({ [field]: next })} />
  );
  const limit = (field: "extraMinutes" | "extraKm" | "extraPercent", start: number) => ({ on: shown[field] !== null, disabled: locked, onToggle: (on: boolean) => set({ [field]: on ? start : null }) });
  const confirmLater = tr("To be confirmed by the owner.");
  return (
    <Card title={tr("Long ride")} tone="orange" icon={<Hourglass size={18} />} help={tr("When a ride gets much longer than booked, the rider can be asked to pay more. Measure only: the server writes down when it would have asked; nobody is asked and no price changes.")}>
      {!isSuper ? <p className="dx-readonly" role="status">{tr("Only a Super admin can change this.")}</p> : null}
      <Row info="dispatch.longRide.mode" label={tr("Ask the rider")} help={standard ? tr("The Standard can be Off or Measure only. On is chosen zone by zone.") : tr("Never for rides booked ahead. In France also never for taxi categories and airport flat fares.")}>
        <Choice label={tr("Ask the rider")} value={shown.mode} disabled={locked} onChange={pick} options={modes.map((id) => ({ id, label: LONG_RIDE_MODE_WORDS[id], disabled: longRideModeLocked(id, shown.mode, { noServer, noVat }) || (id === "on" && noCategories && shown.mode !== "on") }))} />
      </Row>
      {noServer ? <p className="pl-warn" data-testid="long-ride-server">{tr(LONG_RIDE_SERVER_LOCKED)}</p> : null}
      {noVat && !noServer && !vat.isLoading ? (
        <p className="pl-warn" data-testid="long-ride-vat">
          {vat.error ? tr("On is locked: the VAT rules of this country could not be read.") : tr("On is locked: this country has no VAT rule for the invoice line Long ride.")} <Link to="/settings">{tr("Settings › Invoices")}</Link>
        </p>
      ) : null}
      <Row info="dispatch.longRide.neverCategories" label={tr("Never asked for")} help={tr("Rides in these categories are never asked. In France: choose the taxi categories here, or No category.")}>
        <span className="check-chips" role="group" aria-label={tr("Never asked for")}>
          {/* info-skip: the line around it has the i */ <Check label={tr("No category")} on={never?.length === 0} disabled={locked} onChange={() => set({ neverCategories: [] })} />}
          {types.map((item) => /* info-skip: the line around it has the i */ <Check key={item.id} label={item.label} on={Boolean(never?.includes(item.id))} disabled={locked} onChange={(on) => set({ neverCategories: on ? [...(never ?? []), item.id] : (never ?? []).filter((id) => id !== item.id) })} />)}
        </span>
      </Row>
      {noCategories && !noServer ? <p className="pl-warn" data-testid="long-ride-categories">{tr("On is locked: choose the categories that are never asked, or No category.")}</p> : null}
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
      {session?.can("trips.read") && !standard ? <p className="pl-help"><Link to={{ search: listSearch.toString() }}>{tr("See the long rides")}</Link></p> : null}
    </Card>
  );
}
