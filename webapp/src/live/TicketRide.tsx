import { useQuery } from "@tanstack/react-query";
import { ChevronRight } from "lucide-react";
import { tr } from "../i18n";
import { isTerminal } from "../domain/contract";
import { statusLabel } from "../domain/labels";
import { appMethodName } from "../config/appPaymentMethods";
import { placeText } from "../trips/present";
import { ridePlace, rideTimeText, type Place } from "../support/chatDock/ticketState";
import { useLiveSession } from "./LiveSessionContext";
import { methodText } from "./paymentDefaults";
import { tripMoney } from "./tripLive";
import type { Trip } from "./types";
import { ErrorLine } from "./ui";

/** The ride of a ticket, from the trip page's own read (GET /admin/trips/{tripId}, trips.read). `enabled` false: not asked for. */
export function useTicketRide(tripId: string, enabled = true) {
  const { client } = useLiveSession();
  return useQuery({
    queryKey: ["live", "ticket-ride", tripId],
    enabled,
    queryFn: () => client.json<Trip>(`/admin/trips/${encodeURIComponent(tripId)}`),
    // A ride still going on is read again, so its status and driver follow.
    refetchInterval: (query) => (query.state.data && !isTerminal(query.state.data.status) ? 30_000 : false),
  });
}

export const payText = (method: string): string => appMethodName(method) ?? methodText(method);

export function RideState({ status }: { status: string }) {
  const tone = status === "completed" ? "good" : isTerminal(status) ? "bad" : "warn";
  return <span className={`sp-chip ${tone}`}>{statusLabel(status)}</span>;
}

/** Support › a conversation: the ride it is about. The parent shows it only to an admin with trips.read. */
export function TicketRide({ tripId, place, onView }: { tripId: string; place: Place; onView: () => void }) {
  const ride = useTicketRide(tripId);
  const trip = ride.data;
  return (
    <section className="chat-ride" data-testid="ticket-ride" aria-label={tr("Movera ride")}>
      <div><b>{tr("Movera ride")}</b>{trip ? <RideState status={trip.status} /> : null}</div>
      {trip ? (
        <>
          <small>{rideTimeText(trip.scheduledAt ?? trip.createdAt, ridePlace(trip, place))}</small>
          <p className="from">{placeText(trip.pickup)}</p>
          <p className="to">{placeText(trip.dropoff)}</p>
        </>
      ) : ride.error ? <ErrorLine error={ride.error} onRetry={() => void ride.refetch()} /> : <p className="state-line">{tr("Loading.")}</p>}
      <div>
        <small>{trip ? `${tripMoney(trip.fare.amountMinor, trip.fare.currency)} · ${payText(trip.paymentMethod)}` : null}</small>
        <button type="button" data-command="admin.ticket.view" onClick={onView}>{tr("View ride")} <ChevronRight size={15} aria-hidden="true" /></button>
      </div>
    </section>
  );
}
