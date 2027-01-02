import { ConfirmInfo } from "../ui/ConfirmInfo";
import { useMemo, useState } from "react";
import { Link } from "react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, CalendarClock, CreditCard } from "lucide-react";
import { formatNumber, tr, trx } from "../i18n";
import { marketOfZone, market } from "../markets/markets";
import { useLiveRefetch, zonedLabel } from "../api/hooks";
import { cardRenewalLine, cardRenewalOf } from "./cardRenewal";
import { useLiveSession } from "./LiveSessionContext";
import { LIST_CUT_WORDS, readAllPages } from "./allPages";
import { ErrorLine } from "./ui";
import { useMarketScope } from "../markets/useMarketScope";
import { zoneFilterOf } from "./zoneFilter";
import { atRisk, inView, raiseAmountMinor, isOverdue, needsAttention, notStarted, readReservations, reservationActions, reservationCall, reservationStateLabel, reservationsPath, sortReservations, type ReservationAction, type ServerReservation, type View } from "./reservations";
import { pendingOf } from "./secondApproval"; // v0.18.226 Part B
import { moneyOpen, postMaybeMoney } from "./moneyKey";
import { orRideChanged, rideChanged, RideChanged, sameRide, shownTrip, type ShownTrip } from "./tripShown";

const VIEWS: { id: View; label: string }[] = [
  { id: "all", label: "All" },
  { id: "waiting", label: "Waiting" },
  { id: "assigned", label: "Assigned" },
  { id: "warning", label: "Needs attention" },
  { id: "cancelled", label: "Cancelled" },
  { id: "failed", label: "Failed" },
  { id: "no_show", label: "No-show" },
];

const timeZoneOf = (zoneId: string) => (marketOfZone(zoneId) ?? market("SE")).timeZone;
type Act = Exclude<ReservationAction, "open">;
type ButtonProps = { disabled: boolean; onClick: () => void; children: string };
/** One button per action, each with its own registered command (src/commands/registry.ts). */
function ActButton({ action, ...props }: ButtonProps & { action: Act }) {
  if (action === "dispatchNow") return <button type="button" className="dash-btn small" data-command="admin.reservation.dispatchNow" disabled={props.disabled} onClick={props.onClick}>{props.children}</button>;
  if (action === "unassign") return <button type="button" className="dash-btn small" data-command="admin.reservation.unassign" disabled={props.disabled} onClick={props.onClick}>{props.children}</button>;
  if (action === "assign") return <button type="button" className="dash-btn small" data-command="admin.reservation.assign" disabled={props.disabled} onClick={props.onClick}>{props.children}</button>;
  if (action === "offer") return <button type="button" className="dash-btn small" data-command="admin.reservation.offer" disabled={props.disabled} onClick={props.onClick}>{props.children}</button>;
  if (action === "raise") return <button type="button" className="dash-btn small" data-command="admin.reservation.raise" disabled={props.disabled} onClick={props.onClick}>{props.children}</button>;
  if (action === "noShow") return <button type="button" className="dash-btn small" data-command="admin.reservation.noShow" disabled={props.disabled} onClick={props.onClick}>{props.children}</button>;
  if (action === "contact") return <button type="button" className="dash-btn small" data-command="admin.reservation.contact" disabled={props.disabled} onClick={props.onClick}>{props.children}</button>;
  return <button type="button" className="dash-btn small" data-command="admin.reservation.cancel" disabled={props.disabled} onClick={props.onClick}>{props.children}</button>;
}
const BUTTON: Record<Exclude<ReservationAction, "open">, string> = { dispatchNow: "Send to drivers now", unassign: "Take the driver off", assign: "Give to a driver", offer: "Offer to drivers", raise: "Raise the driver's fare", noShow: "Mark no-show", contact: "Log a contact", cancel: "Cancel the ride" };

/** v0.18.17 Book later: Admin › Reservations on live — the server's booked rides and real buttons (contract.json#bookLater.admin). */
export function LiveReservations() {
  const { client, can } = useLiveSession();
  const queryClient = useQueryClient();
  // Live test MED 7: the admin picks drivers by name (the zone's drivers from the server), never a raw id.
  const drivers = useQuery({ queryKey: ["live", "reservationDrivers"], queryFn: () => readAllPages<{ driverId: string; firstName?: string; lastName?: string; onlineStatus?: string; zoneIds?: string[] }>(client, "/admin/drivers?accountStatus=active&limit=200"), staleTime: 60_000 });
  const refetchInterval = useLiveRefetch("reservations", 30_000);
  // Q132 round 3: the page reads its own booked rides of the country and zones in the top bar (the alert bar no longer
  // reads trips on live). The key keeps the ["live", "reservations"] prefix, so saves and live events still reload it.
  const scope = useMarketScope();
  const path = reservationsPath(zoneFilterOf(scope.effective));
  const list = useQuery({ queryKey: ["live", "reservations", path], queryFn: () => readReservations(client, path), refetchInterval });
  const [view, setView] = useState<View>("all");
  const [open, setOpen] = useState<{ tripId: string; action: Exclude<ReservationAction, "open">; /** The ride as it stood when the admin chose the step. */ shown: ShownTrip } | null>(null);
  const [reason, setReason] = useState("");
  const [driverId, setDriverId] = useState("");
  const [amount, setAmount] = useState("");
  const [typedFor, setTypedFor] = useState(""); // the ride the boxes were opened for
  const clear = () => { setReason(""); setDriverId(""); setAmount(""); };
  /** What was typed for one ride never stands in another ride's boxes. */
  const openFor = (trip: ServerReservation, action: Exclude<ReservationAction, "open">) => {
    if (trip.tripId !== typedFor) clear();
    setTypedFor(trip.tripId);
    setOpen({ tripId: trip.tripId, action, shown: shownTrip(trip) });
  };
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [notice, setNotice] = useState("");
  const rows = useMemo(() => sortReservations((list.data?.items ?? []).filter((trip) => trip.kind === "scheduled" && inView(trip, view))), [list.data, view]);
  const canAct = can("trips.intervene");

  async function run(tripId: string, action: Exclude<ReservationAction, "open">, shown: ShownTrip) {
    setBusy(true);
    setError(null);
    try {
      // The ride is read again and the step goes only when it is still the one the admin saw (live/tripShown.ts).
      const trip = await client.json<ServerReservation>(`/admin/trips/${encodeURIComponent(tripId)}`);
      const call = reservationCall(action, trip, tripId === typedFor ? { reason, driverId, amountMinor: raiseAmountMinor(amount, trip) ?? 0 } : {});
      if (action !== "contact" && !moneyOpen(call.path, call.body) && !sameRide(trip, shown)) throw rideChanged();
      const answer = await postMaybeMoney<unknown>(client, `reservation:${call.path}`, call.path, call.body);
      // v0.18.226 Part B (contract.json#adminApproval.partB): a raise over the maximum waits for a second admin.
      setNotice(pendingOf(answer) ? tr("Over the limit: waiting for a second admin.") : tr("Done: {0}.", [trx(BUTTON[action])]));
      setOpen(null);
      clear();
      void queryClient.invalidateQueries({ queryKey: ["live", "reservations"] });
    } catch (failure) {
      const said = orRideChanged(failure);
      setError(said);
      if (said !== failure || failure instanceof RideChanged) setOpen(null);
      // The text says the page shows the newest ride: so it does.
      void queryClient.invalidateQueries({ queryKey: ["live", "reservations"] });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div data-testid="live-reservations">
      <div className="actions" aria-label={tr("Reservation views")}>
        {VIEWS.map((item) => (
          <button key={item.id} data-command="admin.table.filter" type="button" className={view === item.id ? "primary-btn" : "secondary-btn"} onClick={() => setView(item.id)}>{trx(item.label)}</button>
        ))}
      </div>
      {notice ? <p className="dx-note" role="status">{notice}</p> : null}
      {error instanceof RideChanged ? <p className="state-line live-error" role="alert">{error.message}</p> : error ? <ErrorLine error={error} onRetry={() => setError(null)} /> : null}
      {list.data?.cut ? <p className="dx-note warn" role="status" data-testid="reservations-list-cut">{tr("Only the first {0} are shown. There are more on the server.", [formatNumber(list.data.items.length)])}</p> : null}
      {list.isLoading ? <p className="state-line">{tr("Loading reservations.")}</p> : list.error ? <ErrorLine error={list.error} onRetry={() => void list.refetch()} /> : rows.length === 0 ? <p className="state-line">{tr("No booked rides in this view.")}</p> : (
        <table className="data-table">
          <thead>
            <tr><th>{tr("Pickup")}</th><th>{tr("Route")}</th><th>{tr("Category")}</th><th>{tr("Driver")}</th><th>{tr("Status")}</th><th>{tr("Zone")}</th><th>{tr("Actions")}</th></tr>
          </thead>
          <tbody>
            {rows.map((trip) => (
              <tr key={trip.tripId} data-testid={`resv-${trip.tripId}`}>
                <td><CalendarClock size={13} aria-hidden="true" /> {trip.scheduledAt ? zonedLabel(trip.scheduledAt, timeZoneOf(trip.zoneId)) : "—"}</td>
                <td>{trip.pickup?.address ?? "—"} → {trip.dropoff?.address ?? "—"}</td>
                <td>{trip.categoryId}</td>
                <td>{trip.driver ? <Link to={`/drivers/${trip.driver.driverId}`}>{trip.driver.firstName || trip.driver.driverId}</Link> : tr("No driver yet")}</td>
                <td>
                  {reservationStateLabel(trip)}
                  {atRisk(trip) && !notStarted(trip) ? <span className="dx-note warn"> <AlertTriangle size={12} aria-hidden="true" /> {tr("Driver may be late for this booked ride")}</span> : null}
                  {notStarted(trip) ? <span className="dx-note warn"> <AlertTriangle size={12} aria-hidden="true" /> {tr("Pickup time, driver has not started: handle it")}</span> : null}
                  {(() => {
                    const renewal = cardRenewalOf(trip.cardRenewal);
                    return renewal ? <span className={renewal.state === "moved_to_pay_in_car" ? "dx-note" : "dx-note warn"} data-testid="resv-card-renewal"> <CreditCard size={12} aria-hidden="true" /> {cardRenewalLine(renewal, zonedLabel(renewal.payInCarAt, timeZoneOf(trip.zoneId)))}</span> : null;
                  })()}
                  {isOverdue(trip) ? <span className="dx-note warn"> <AlertTriangle size={12} aria-hidden="true" /> {tr("Pickup time passed, no driver: handle it")}</span> : null}
                  {needsAttention(trip) && !isOverdue(trip) ? <span className="dx-note warn"> <AlertTriangle size={12} aria-hidden="true" /> {tr("Booked ride soon with no driver")}</span> : null}
                </td>
                <td>{trip.zoneId}</td>
                <td>
                  <span className="op-inline">
                    <Link className="dash-btn small ghost" to={`/trips/${trip.tripId}`}>{tr("Open")}</Link>
                    {canAct ? reservationActions(trip).filter((a): a is Exclude<ReservationAction, "open"> => a !== "open").map((action) => (
                      <ActButton key={action} action={action} disabled={busy} onClick={() => (action === "dispatchNow" ? void run(trip.tripId, action, shownTrip(trip)) : openFor(trip, action))}>{trx(BUTTON[action])}</ActButton>
                    )) : null}
                  </span>
                  {open?.tripId === trip.tripId ? (
                    <span className="op-inline">
                      {open.action === "assign" || open.action === "offer" ? (
                        <select aria-label={tr("Driver")} multiple={open.action === "offer"} value={open.action === "offer" ? driverId.split(",").filter(Boolean) : driverId} onChange={(event) => setDriverId(open.action === "offer" ? Array.from(event.target.selectedOptions).map((o) => o.value).slice(0, 10).join(",") : event.target.value)}>
                          {open.action === "assign" ? <option value="">{tr("Pick a driver")}</option> : null}
                          {(drivers.data?.items ?? []).filter((d) => !d.zoneIds || d.zoneIds.includes(trip.zoneId)).map((d) => (
                            <option key={d.driverId} value={d.driverId}>{[d.firstName, d.lastName].filter(Boolean).join(" ") || d.driverId}{d.onlineStatus === "online" ? "" : ` · ${tr("offline")}`}</option>
                          ))}
                        </select>
                      ) : null}
                      {(open.action === "assign" || open.action === "offer") && drivers.data?.cut ? <span className="op-help" data-testid="drivers-list-cut">{tr(LIST_CUT_WORDS, [String(drivers.data.items.length)])}</span> : null}
                      {open.action === "raise" ? <input aria-label={tr("Amount to add")} inputMode="decimal" value={amount} maxLength={10} onChange={(event) => setAmount(event.target.value)} /> : null}
                      <input aria-label={tr("Reason")} value={reason} maxLength={500} placeholder={open.action === "assign" || open.action === "offer" || open.action === "raise" ? tr("Note (optional)") : tr("Reason")} onChange={(event) => setReason(event.target.value)} />
                      <ConfirmInfo what={trx(BUTTON[open.action])} where={tr("Trip {0} only.", [trip.tripId])} command={`admin.reservation.${open.action}`} />
                      <ActButton action={open.action} disabled={busy || (["unassign", "cancel", "noShow", "contact"].includes(open.action) && !reason.trim()) || ((open.action === "assign" || open.action === "offer") && !driverId.trim()) || (open.action === "raise" && raiseAmountMinor(amount, trip) === null)} onClick={() => void run(open.tripId, open.action, open.shown)}>{tr("Confirm")}</ActButton>
                      <button type="button" className="dash-btn small ghost" data-command="admin.table.filter" onClick={() => setOpen(null)}>{tr("Close")}</button>
                    </span>
                  ) : null}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
