import { useState, type ReactNode } from "react";
import { Link } from "react-router";
import { useQuery, type UseQueryResult } from "@tanstack/react-query";
import { ArrowLeft, ChevronRight } from "lucide-react";
import { ApiError } from "../../api/httpClient";
import { isTerminal } from "../../domain/contract";
import { statusLabel } from "../../domain/labels";
import { guestLine } from "../../dispatch/rules/guestBooking";
import { currentLanguage, tr, trx, uiLocale } from "../../i18n";
import { cardPaymentStateOf } from "../../live/cardMoney";
import { tripRefundsOf } from "../../live/cardRefunds";
import { adminLabel, auditActionText, fareLineLabel } from "../../live/format";
import { caseKind, type ServerIncident } from "../../live/incidents";
import { panelState, type InvoiceStatus } from "../../live/invoiceAdmin";
import type { TripMessage } from "../../live/LiveChat";
import { LiveCardPaymentState } from "../../live/LiveCardPaymentState";
import { useLiveSession } from "../../live/LiveSessionContext";
import { MessageBody } from "../../live/MessageBody";
import { tripRecord } from "../../live/recordMappers";
import { payText, RideState, useTicketRide } from "../../live/TicketRide";
import { categoryLabel as topicLabel } from "../../live/ticketTopics";
import { readTripMessages } from "../../live/tripChat";
import { callLogLine, readTripCalls, type CallView } from "../../live/tripCalls";
import { feeKindOf, feeStatusOf, formatDistance, reasonLine, tripMoney } from "../../live/tripLive";
import { TripRefunds } from "../../live/TripRefunds";
import type { AdminTripNote, AuditEntry, Page, RideCheckRow, SupportTicket, Trip } from "../../live/types";
import { ErrorLine } from "../../live/ui";
import { categoryLabel, moneySplit, routeOf } from "../../trips/file";
import { cancelledBy, fareBreakdown, placeText, timelineOf } from "../../trips/present";
import { RouteMap } from "../../trips/RouteMap";
import { traceLine } from "../../trips/tripTrace";
import { SplitView } from "../../trips/TripParts";
import { useTripTrace } from "../../trips/useTripTrace";
import { zoneById } from "../../markets/markets";
import { clockText, rideTimeText, stageChip } from "./ticketState";

/**
 * Support › a conversation › "View ride": everything the server gives about the ride, as lines (owner's approved picture,
 * 2026-12-25). It only shows: the trip page's own readers and money parts, no second price sum and no button that changes
 * anything. A part the server refuses, one that could not be read and one nobody can give yet each say so, never "none".
 */
const TRIP_AUDIT_ROWS = 20;
const NOT_YET = () => <span className="ride-muted">{tr("Not available yet")}</span>;

function Line({ label, children }: { label: string; children: ReactNode }) {
  return <div className="ride-line"><dt>{label}</dt><dd>{children}</dd></div>;
}
function Block({ title, children }: { title: string; children: ReactNode }) {
  return <section className="ride-block"><h4>{title}</h4>{children}</section>;
}
const isRefused = (error: unknown) => error instanceof ApiError && error.status === 403;

/** One part with its own read. `open` false = this role has no read for it yet: it is not asked for. */
function Part<T>({ id, label, open, read, none, children }: { id: string; label: string; open: boolean; read: UseQueryResult<T>; none: (data: T) => string | null; children: (data: T) => ReactNode }) {
  const empty = read.data === undefined ? null : none(read.data);
  return (
    <div className="ride-part" data-testid={id}>
      <b>{label}</b>
      {!open ? <NOT_YET />
        : read.data !== undefined ? (empty !== null ? <span className="ride-muted">{empty}</span> : children(read.data))
          : read.error ? (isRefused(read.error) ? <span className="ride-muted">{tr("You cannot see this.")}</span> : <><span>{tr("Could not be read.")}</span> <button type="button" data-command="admin.ticket.view" onClick={() => void read.refetch()}>{tr("Try again")}</button></>)
            : <span className="ride-muted">{tr("Loading.")}</span>}
    </div>
  );
}

export function RideDetails({ tripId, ticketId, onBack }: { tripId: string; ticketId: string; onBack: () => void }) {
  const ride = useTicketRide(tripId);
  const trip = ride.data;
  return (
    <div className="ride-details" data-testid="ride-details">
      <header>
        <button type="button" data-command="admin.ticket.view" aria-label={tr("Back")} title={tr("Back")} onClick={onBack}><ArrowLeft size={20} aria-hidden="true" /></button>
        <div className="chat-who"><h3>{trip ? tr("Ride · {0}", [rideTimeText(trip.scheduledAt ?? trip.createdAt, trip.zoneId)]) : tr("Ride details")}</h3></div>
        {trip ? <RideState status={trip.status} /> : null}
      </header>
      <div className="ride-scroll">
        {trip ? <Facts trip={trip} ticketId={ticketId} /> : ride.error ? <ErrorLine error={ride.error} onRetry={() => void ride.refetch()} /> : <p className="state-line">{tr("Loading.")}</p>}
      </div>
      <footer><Link className="ride-open" to={`/trips/${encodeURIComponent(tripId)}`}>{tr("Open the trip page")}</Link></footer>
    </div>
  );
}

function Facts({ trip, ticketId }: { trip: Trip; ticketId: string }) {
  const { client, can } = useLiveSession();
  const [shown, setShown] = useState(false);
  const id = trip.tripId;
  const path = `/admin/trips/${encodeURIComponent(id)}`;
  const q = encodeURIComponent(id);
  const list = <T,>(url: string) => client.json<Page<T>>(url).then((page) => page.items);
  const ended = isTerminal(trip.status);
  const hadDriver = Boolean(trip.driverId);
  const safetyOn = can("incidents.read");
  const auditOn = can("audit.read");
  const refundsOn = can("finance.read");
  const chatOn = can("support.reply");

  const incidents = useQuery({ queryKey: ["live", "ride-incidents", id], enabled: safetyOn, retry: false, queryFn: () => list<ServerIncident>(`/admin/incidents?tripId=${q}`) });
  const checks = useQuery({ queryKey: ["live", "ride-checks", id], enabled: safetyOn, retry: false, queryFn: () => list<RideCheckRow>(`/admin/ride-checks?tripId=${q}`) });
  const calls = useQuery({ queryKey: ["live", "trip-calls", id], enabled: hadDriver, retry: false, queryFn: () => readTripCalls((url) => client.json<{ items: CallView[] }>(url), id) });
  const messages = useQuery({ queryKey: ["live", "trip-chat", id], enabled: shown && chatOn && hadDriver, retry: false, queryFn: () => readTripMessages((url) => client.json<Page<TripMessage>>(url), id) });
  const notes = useQuery({ queryKey: ["live", "trip-notes", id], retry: false, queryFn: () => client.json<Page<AdminTripNote>>(`${path}/notes`) });
  const tickets = useQuery({ queryKey: ["live", "tickets", "ride", id], retry: false, queryFn: () => list<SupportTicket>(`/admin/tickets?limit=50&tripId=${q}`) });
  const refunds = useQuery({ queryKey: ["live", "trip-refunds", id], enabled: refundsOn, retry: false, queryFn: async () => tripRefundsOf(await client.json<unknown>(`/admin/refunds?tripId=${q}&limit=50`)) });
  const invoice = useQuery({ queryKey: ["live", "trip-invoice-status", id], retry: false, queryFn: () => client.json<InvoiceStatus>(`${path}/invoice/status`) });
  const audit = useQuery({ queryKey: ["live", "ride-audit", id], enabled: auditOn, retry: false, queryFn: () => list<AuditEntry>(`/admin/audit?targetId=${q}&limit=${TRIP_AUDIT_ROWS}`) });
  const trace = useTripTrace(id, trip.status, hadDriver);

  const record = tripRecord(trip);
  const facts = record.liveTrip!;
  const money = (minor: number) => tripMoney(minor, trip.fare.currency);
  const time = (iso: string) => clockText(iso, trip.zoneId);
  const dateTime = (iso: string) => rideTimeText(iso, trip.zoneId);
  const fare = fareBreakdown(record);
  const route = routeOf(record);
  const card = cardPaymentStateOf((trip as { cardPayment?: unknown }).cardPayment);
  const cancel = facts.cancellation;
  const feeStatus = feeStatusOf(cancel);
  const riderName = trip.rider?.firstName || tr("Rider");
  const driverName = trip.driver?.firstName || tr("Driver");
  const car = trip.driver?.vehicle;
  const carText = [`${car?.make ?? ""} ${car?.model ?? ""}`.trim(), car?.plate].filter(Boolean).join(" · ");
  const change = facts.routeChange;
  const others = (rows: SupportTicket[]) => rows.filter((row) => row.tripId === id && row.ticketId !== ticketId);

  return (
    <>
      <Block title={tr("Safety")}>
        <Part id="ride-incidents" label={tr("Safety cases")} open={safetyOn} read={incidents} none={(rows) => (rows.length ? null : tr("None"))}>
          {(rows) => <ul>{rows.map((row) => <li key={row.incidentId}><Link to={`/incidents?case=${encodeURIComponent(row.incidentId)}`}>{trx(caseKind(row.kind))} <ChevronRight size={14} aria-hidden="true" /></Link><small>{dateTime(row.openedAt)} · {statusLabel(row.status)}</small></li>)}</ul>}
        </Part>
        <Part id="ride-checks" label={tr("Ride Check")} open={safetyOn} read={checks} none={(rows) => (rows.length ? null : tr("None"))}>
          {(rows) => <ul>{rows.map((row) => <li key={`${row.checkId}-${row.side}`}>{row.side === "rider" ? tr("Rider") : tr("Driver")}<small>{row.answer === "ok" ? tr("Everything is fine") : row.answer === "need_help" ? tr("Needs help") : tr("No answer")}{row.answeredAt ? ` · ${time(row.answeredAt)}` : ""}</small></li>)}</ul>}
        </Part>
        <div className="ride-part" data-testid="ride-cleaning"><b>{tr("Cleaning claims")}</b><NOT_YET /></div>
      </Block>

      <Block title={tr("Route")}>
        <ol className="ride-places">
          {route.stops.map((stop, at) => {
            const visit = stop.kind === "stop" ? facts.stopVisits?.[at - 1] : null;
            return <li key={`${stop.kind}-${at}`} className={stop.kind}>{stop.label}{visit ? <small>{tr("Arrived {0}", [time(visit.arrivedAt)])}{visit.leftAt ? ` · ${tr("Left {0}", [time(visit.leftAt)])}` : ""}</small> : null}</li>;
          })}
        </ol>
        <RouteMap stops={route.stops} path={route.path} driven={trace?.line ?? []} label={tr("Route of trip {0}", [id])} />
        {trace ? <p className="ride-muted">{traceLine(trace)}</p> : null}
        <dl>
          {change ? <Line label={tr("Address change")}>{placeText(change.dropoff)} · {change.status === "accepted" ? tr("Accepted") : change.status === "refused" ? tr("Refused") : change.status === "pending" ? tr("Waiting") : change.status === "withdrawn" ? tr("Withdrawn") : tr("Expired")} · {time(change.askedAt)}</Line> : null}
          <Line label={tr("Distance planned")}><NOT_YET /></Line>
          <Line label={tr("Distance driven")}><NOT_YET /></Line>
          {facts.eta && !ended ? <Line label={facts.eta.target === "dropoff" ? tr("To the drop-off") : tr("To the pickup")}>{formatDistance(facts.eta.distanceMeters, uiLocale())} · {tr("{0} min", [String(Math.max(1, Math.round(facts.eta.etaSeconds / 60)))])}</Line> : null}
        </dl>
      </Block>

      <Block title={tr("Ride details")}>
        <dl>
          <Line label={tr("Ride number")}>{id}</Line>
          <Line label={tr("State")}>{statusLabel(trip.status)}</Line>
          {cancel || trip.status.startsWith("cancelled") ? <Line label={tr("Cancelled by")}>{cancelledBy(trip.status)}</Line> : null}
          {cancel ? <Line label={tr("Reason")}>{reasonLine(cancel.reasonCode, null, currentLanguage()) || <NOT_YET />}</Line> : null}
          <Line label={tr("Kind")}>{trip.kind === "scheduled" ? tr("Booked ride") : tr("Ride now")}</Line>
          <Line label={tr("Category")}>{trx(categoryLabel(trip.categoryId))}</Line>
          <Line label={tr("Zone")}>{zoneById(trip.zoneId)?.name ?? trip.zoneId}</Line>
          {facts.pin ? <Line label={tr("PIN entered by the driver")}>{facts.pin.verified ? tr("Yes") : tr("Not yet")}</Line> : null}
        </dl>
      </Block>

      <Block title={tr("People")}>
        <dl>
          <Line label={tr("Rider")}><Link to={`/riders/${encodeURIComponent(trip.riderId)}`}>{riderName} <ChevronRight size={14} aria-hidden="true" /></Link></Line>
          {trip.guestName ? <Line label={tr("Guest")}>{guestLine(trip.guestName)}</Line> : null}
          <Line label={tr("Driver")}>{trip.driverId ? <Link to={`/drivers/${encodeURIComponent(trip.driverId)}`}>{driverName} <ChevronRight size={14} aria-hidden="true" /></Link> : tr("None assigned")}</Line>
          <Line label={tr("Car")}>{carText || (hadDriver ? <NOT_YET /> : tr("None assigned"))}</Line>
        </dl>
        <div className="ride-part" data-testid="ride-earlier-drivers"><b>{tr("Earlier drivers")}</b><NOT_YET /></div>
      </Block>

      <Block title={tr("Price")}>
        <dl data-testid="ride-price">
          {fare.lines.map((line) => <Line key={line.code} label={fareLineLabel(line.code)}>{money(line.amountMinor)}</Line>)}
          <Line label={tr("Total")}>{money(fare.chargedOre)}</Line>
          <Line label={tr("Payment")}>{payText(trip.paymentMethod)}{trip.paymentStatus ? ` · ${statusLabel(trip.paymentStatus, "paymentStatus")}` : ""}</Line>
        </dl>
        <SplitView split={moneySplit(record, null, [])} money={money} />
        {cancel ? (
          <dl>
            <Line label={feeKindOf(cancel) === "no_show" ? tr("No-show fee") : tr("Cancel fee")}>{cancel.feeMinor === null ? tr("No fee.") : `${money(cancel.feeMinor)}${feeStatus ? ` · ${feeStatus === "paid" ? tr("paid") : feeStatus === "waived" ? tr("waived") : tr("owed")}` : ""}`}</Line>
            {cancel.driverShareMinor !== null ? <Line label={tr("Driver gets")}>{money(cancel.driverShareMinor)}</Line> : null}
          </dl>
        ) : null}
        {card ? <LiveCardPaymentState state={card} title={tr("Card payment")} testId="ride-card-payment" /> : null}
        <Part id="ride-refunds" label={tr("Refunds")} open={refundsOn} read={refunds} none={(rows) => (rows.length ? null : tr("None"))}>
          {() => <TripRefunds tripId={id} paidWith={trip.paymentMethod} />}
        </Part>
        <Part id="ride-invoice" label={tr("Invoice")} open read={invoice} none={() => null}>
          {(status) => { const state = panelState(status); return <span>{state.kind === "exists" ? `${status.number ?? "—"}${status.issuedAt ? ` · ${dateTime(status.issuedAt)}` : ""} · ${tr("Credit notes: {0}", [status.creditNotes])}` : state.kind === "create" ? tr("None") : trx(state.text)}</span>; }}
        </Part>
      </Block>

      <Block title={tr("Times")}>
        <dl data-testid="ride-times">
          {trip.scheduledAt ? <Line label={tr("Booked for")}>{dateTime(trip.scheduledAt)}</Line> : null}
          <Line label={tr("Ordered")}>{dateTime(trip.createdAt)}</Line>
          {timelineOf(record).filter((step) => step.code !== "requested").map((step) => <Line key={step.code} label={step.label}>{time(step.at)}</Line>)}
          {facts.waiting ? <Line label={tr("Driver arrived")}>{time(facts.waiting.arrivedAt)}</Line> : null}
          {facts.waiting?.paidMinutes != null ? <Line label={tr("Paid waiting")}>{tr("{0} min", [String(facts.waiting.paidMinutes)])}</Line> : null}
          <Line label={tr("Departure")}><NOT_YET /></Line>
        </dl>
      </Block>

      <Block title={tr("Other things on this ride")}>
        {shown ? (
          <Part id="ride-messages" label={tr("Messages between rider and driver")} open={chatOn} read={messages} none={(rows) => (rows.length ? null : tr("No messages on this trip."))}>
            {(rows) => <ul>{rows.map((row) => <li key={row.messageId}><MessageBody message={row} /><small>{row.from === "rider" ? riderName : row.from === "driver" ? driverName : tr("Support")} · {time(row.at)}</small></li>)}</ul>}
          </Part>
        ) : (
          <div className="ride-part" data-testid="ride-messages">
            <b>{tr("Messages between rider and driver")}</b>
            {!hadDriver ? <span className="ride-muted">{tr("No driver was assigned, so there was no chat.")}</span> : chatOn ? <button type="button" data-command="admin.server.tripChat" onClick={() => setShown(true)}>{tr("Show messages")}</button> : <NOT_YET />}
          </div>
        )}
        {hadDriver ? (
          <Part id="ride-calls" label={tr("Calls")} open read={calls} none={(rows) => (rows.length ? null : tr("No calls on this trip."))}>
            {(rows) => <ul>{rows.map((row) => { const line = callLogLine(row, riderName, driverName); return <li key={row.callId}>{line.who}<small>{time(row.startedAt)} · {line.detail}</small></li>; })}</ul>}
          </Part>
        ) : null}
        <Part id="ride-tickets" label={tr("Other tickets")} open read={tickets} none={(rows) => (others(rows).length ? null : tr("None"))}>
          {(rows) => <ul>{others(rows).map((row) => <li key={row.ticketId}>{topicLabel(row.category)}<small>{dateTime(row.createdAt)}{stageChip(row.stage) ? ` · ${stageChip(row.stage)!.text}` : ""}</small></li>)}</ul>}
        </Part>
        <div className="ride-part" data-testid="ride-reviews"><b>{tr("Reviews")}</b><NOT_YET /></div>
        <div className="ride-part" data-testid="ride-flag"><b>{tr("Flag")}</b><span>{facts.adminFlag?.flagged ? [tr("Flagged"), facts.adminFlag.reason].filter(Boolean).join(" · ") : tr("Not flagged")}</span></div>
        <Part id="ride-notes" label={tr("Notes")} open read={notes} none={(page) => (page.items.length ? null : tr("None"))}>
          {(page) => <ul>{page.items.map((note) => <li key={note.noteId}>{note.text}<small>{adminLabel(note.adminName)} · {dateTime(note.at)}</small></li>)}</ul>}
        </Part>
        <Part id="ride-history" label={tr("Who did what")} open={auditOn} read={audit} none={(rows) => (rows.length ? null : tr("None"))}>
          {(rows) => <ul>{rows.map((row) => <li key={row.auditId}>{auditActionText(row.action)}<small>{dateTime(row.at)}</small></li>)}</ul>}
        </Part>
      </Block>
    </>
  );
}
