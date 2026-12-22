import { Hourglass } from "lucide-react";
import { tr, trx, uiLocale } from "../i18n";
import { liveMoney } from "../live/format";
import { zoneTimeZone } from "../markets/markets";
import { longRideResult, longRideWhy } from "./longRideLive";

type Money = { amountMinor: number; currency: string };
/** openapi TripLongRide, the admin's view (contract.json#longRide.projection). */
export type TripLongRideView = { state: string; agreedPrice: Money; maxPrice: Money; askedAt: string; answeredAt?: string; reasons?: string[]; driverLeftRoute?: boolean };

/**
 * Job 21 (contract.json#longRide.admin.trip): the one question of a ride that got much longer than booked, on the trip page.
 * Read only. A ride that was never asked, or a state this panel does not know, shows nothing.
 */
export function TripLongRide({ value, zoneId }: { value: TripLongRideView | undefined; zoneId?: string }) {
  const result = value ? longRideResult({ mode: "on", state: value.state }) : null;
  if (!value || !result) return null;
  const why = longRideWhy(value.reasons ?? [], (key) => trx(key));
  const when = (iso: string) => <time dateTime={iso}>{new Intl.DateTimeFormat(uiLocale(), { timeZone: zoneTimeZone(zoneId), day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(iso))}</time>;
  return (
    <div className="op-action" data-testid="trip-long-ride">
      <h4><Hourglass size={15} aria-hidden="true" /> {tr("Long ride")}</h4>
      <ul className="cx-lines">
        <li>{tr("Rider asked")}: <b>{when(value.askedAt)}</b></li>
        {why ? <li>{tr("Why")}: <b>{why}</b></li> : null}
        <li>{tr("Agreed price")}: <b>{liveMoney(value.agreedPrice)}</b></li>
        <li>{tr("Highest price")}: <b>{liveMoney(value.maxPrice)}</b></li>
        <li>{tr("Answer")}: <b>{trx(result)}</b>{value.answeredAt ? <> · {when(value.answeredAt)}</> : null}</li>
        {value.driverLeftRoute === undefined ? null : <li>{tr("Left the route")}: <b>{value.driverLeftRoute ? tr("Yes") : tr("No")}</b></li>}
      </ul>
    </div>
  );
}
