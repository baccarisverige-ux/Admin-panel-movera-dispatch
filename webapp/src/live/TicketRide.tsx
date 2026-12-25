import { Link } from "react-router";
import { useQuery } from "@tanstack/react-query";
import { tr } from "../i18n";
import { isTerminal } from "../domain/contract";
import { statusLabel } from "../domain/labels";
import { tripMoney } from "./tripLive";
import { placeText, zoneTimeLabel } from "../trips/present";
import { useLiveSession } from "./LiveSessionContext";
import { isRiderTicket } from "./supportInbox";
import type { SupportTicket, Trip } from "./types";
import { ErrorLine } from "./ui";

/**
 * Admin › Support: the ride a ticket is about, from the trip page's own read (GET /admin/trips/{tripId}, trips.read):
 * when, from, to, price, status and the first name of the other person on the ride. Nothing the trip page does not show
 * this admin; no phone and no last name. The parent shows it only to an admin with trips.read.
 */
export function TicketRide({ ticket, tripId }: { ticket: SupportTicket; tripId: string }) {
  const { client } = useLiveSession();
  const ride = useQuery({
    queryKey: ["live", "ticket-ride", tripId],
    queryFn: () => client.json<Trip>(`/admin/trips/${encodeURIComponent(tripId)}`),
    // A ride still going on is read again, so its status and driver follow.
    refetchInterval: (query) => (query.state.data && !isTerminal(query.state.data.status) ? 30_000 : false),
  });
  const trip = ride.data;
  const riders = isRiderTicket(ticket);
  const rows: [string, string][] = trip ? [
    [tr("Date"), zoneTimeLabel(trip.scheduledAt ?? trip.createdAt, trip.zoneId)],
    [tr("From"), placeText(trip.pickup)],
    [tr("To"), placeText(trip.dropoff)],
    [tr("Price"), tripMoney(trip.fare.amountMinor, trip.fare.currency)],
    [tr("Status"), statusLabel(trip.status)],
    riders ? [tr("Driver"), trip.driver?.firstName || tr("No driver")] : [tr("Rider"), trip.rider?.firstName || "–"],
  ] : [];
  return (
    <section className="sp-compose" data-testid="ticket-ride" aria-label={tr("Ride")}>
      <b>{tr("Ride")} <Link className="link-action" to={`/trips/${tripId}`}>{tripId}</Link></b>
      {trip ? <dl className="waybill-rows">{rows.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
        : ride.error ? <ErrorLine error={ride.error} onRetry={() => void ride.refetch()} /> : <p className="state-line">{tr("Loading.")}</p>}
    </section>
  );
}
