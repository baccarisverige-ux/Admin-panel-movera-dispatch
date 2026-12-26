import { useState, type ReactNode } from "react";
import { Link } from "react-router";
import { useQuery } from "@tanstack/react-query";
import { ChevronRight } from "lucide-react";
import { isTerminal } from "../../domain/contract";
import { statusLabel } from "../../domain/labels";
import { guestLine } from "../../dispatch/rules/guestBooking";
import { currentLanguage, formatNumber, tr, trx, uiLocale } from "../../i18n";
import { TICKET_CONTEXT_KEY } from "../../live/adminEvents";
import { readAllPages } from "../../live/allPages";
import { cardPaymentStateOf } from "../../live/cardMoney";
import { adminLabel, auditActionText, fareLineLabel } from "../../live/format";
import { caseKind } from "../../live/incidents";
import { panelState, type InvoiceStatus } from "../../live/invoiceAdmin";
import type { TripMessage } from "../../live/LiveChat";
import { LiveCardPaymentState } from "../../live/LiveCardPaymentState";
import { useLiveSession } from "../../live/LiveSessionContext";
import { moreNote } from "../../live/listMore";
import { MessageBody } from "../../live/MessageBody";
import { STATE_LABEL } from "../../live/cleaningClaims";
import { tripRecord } from "../../live/recordMappers";
import { payText, RideState, useTicketRide } from "../../live/TicketRide";
import { categoryLabel as topicLabel } from "../../live/ticketTopics";
import { readTripMessages } from "../../live/tripChat";
import { callLogLine, readTripCalls, type CallView } from "../../live/tripCalls";
import { feeKindOf, feeStatusOf, formatDistance, reasonLine, tripMoney } from "../../live/tripLive";
import type { AdminTripNote, AuditEntry, LiveMoney, Page, SupportTicket, Trip } from "../../live/types";
import { ErrorLine } from "../../live/ui";
import { KINDS } from "../../safety/cases";
import { categoryLabel, moneySplit, routeOf } from "../../trips/file";
import { cancelledBy, fareBreakdown, placeText, timelineOf } from "../../trips/present";
import { RouteMap } from "../../trips/RouteMap";
import { traceLine } from "../../trips/tripTrace";
import { SplitView } from "../../trips/TripParts";
import { BackButton, Beside, Fact, RowLine, readSays, saysText } from "./ChatLines";
import { PERSON_PAGES, PersonLines, PersonOne, personSum } from "./PersonPage";
import { inside, partSays, type TicketContext, type TicketReports } from "./rideContext";
import { useTripTrace } from "../../trips/useTripTrace";
import { zoneById } from "../../markets/markets";
import { clockText, ridePlace, rideTimeText, stageChip, starsText, type Place } from "./ticketState";

/**
 * Support › a conversation › "View ride" (owner's picture, 2026-12-25): twelve simple lines, a name and one short fact
 * each. A touch opens that part as its own page; on a computer the lines stay on the left. It only shows: the trip page's
 * own readers and money parts, no second price sum and no button that changes anything. A part the server refuses, one
 * that could not be read and one nobody can give yet each say so, never "none".
 */
const TRIP_AUDIT_ROWS = 20;
const SECOND_READ: readonly string[] = PERSON_PAGES.filter((page) => page !== "papers");
/** The words of Incidents for the kind of a case. */
const kindText = (kind: string) => trx(KINDS.find((one) => one.id === caseKind(kind))?.label ?? kind);
const NOT_YET = () => <span className="ride-muted">{tr("Not available yet")}</span>;

function Line({ label, children }: { label: string; children: ReactNode }) {
  return <div className="ride-line"><dt>{label}</dt><dd>{children}</dd></div>;
}

/** A list the server has more of says so, in the words of the other lists. */
function CutNote({ page }: { page: Parameters<typeof moreNote>[0] }) {
  const more = moreNote(page);
  return more ? <p className="ride-muted" role="status" data-testid="list-more-note">{trx(more.text, more.args)}</p> : null;
}

export function RideDetails({ tripId, ticket, onBack }: { tripId: string; ticket: SupportTicket; onBack: () => void }) {
  const ride = useTicketRide(tripId);
  const trip = ride.data;
  /** The part that is open, and for a person the page inside it: ["rider", "reports"]. */
  const [path, setPath] = useState<string[]>([]);
  return (
    <div className={path.length ? "ride-details opened" : "ride-details"} data-testid="ride-details">
      <header>
        <BackButton onClick={() => (path.length ? setPath(path.slice(0, -1)) : onBack())} />
        <div className="chat-who"><h3>{trip ? tr("Ride · {0}", [rideTimeText(trip.scheduledAt ?? trip.createdAt, ridePlace(trip, ticket))]) : tr("Trip details")}</h3></div>
        {trip ? <RideState status={trip.status} /> : null}
      </header>
      {trip ? <Facts trip={trip} ticketId={ticket.ticketId} place={ridePlace(trip, ticket)} path={path} setPath={setPath} /> : <div className="ride-scroll">{ride.error ? <ErrorLine error={ride.error} onRetry={() => void ride.refetch()} /> : <p className="state-line">{tr("Loading.")}</p>}</div>}
      <footer><Link className="ride-open" to={`/trips/${encodeURIComponent(tripId)}`}>{tr("Open the trip page")}</Link></footer>
    </div>
  );
}

function Facts({ trip, ticketId, place, path, setPath }: { trip: Trip; ticketId: string; place: Place; path: string[]; setPath: (path: string[]) => void }) {
  const { client, can } = useLiveSession();
  const [shown, setShown] = useState(false);
  const id = trip.tripId;
  const base = `/admin/trips/${encodeURIComponent(id)}`;
  const q = encodeURIComponent(id);
  const ended = isTerminal(trip.status);
  const hadDriver = Boolean(trip.driverId);
  const auditOn = can("audit.read");
  const chatOn = can("support.reply");

  const beside = useQuery({ queryKey: [...TICKET_CONTEXT_KEY, ticketId], retry: false, staleTime: 60_000, queryFn: () => client.json<TicketContext>(`/admin/tickets/${encodeURIComponent(ticketId)}/context`) });
  const near = beside.data?.ride;
  const second = useQuery({ queryKey: [...TICKET_CONTEXT_KEY, ticketId, "reports"], enabled: SECOND_READ.includes(path[1] ?? ""), retry: false, staleTime: 60_000, queryFn: () => client.json<TicketReports>(`/admin/tickets/${encodeURIComponent(ticketId)}/context/reports`) });
  const calls = useQuery({ queryKey: ["live", "trip-calls", id], enabled: hadDriver, retry: false, queryFn: () => readTripCalls((url) => client.json<{ items: CallView[] }>(url), id) });
  const messages = useQuery({ queryKey: ["live", "trip-chat", id], enabled: shown && chatOn && hadDriver, retry: false, queryFn: () => readTripMessages((url) => client.json<Page<TripMessage>>(url), id) });
  const notes = useQuery({ queryKey: ["live", "trip-notes", id], retry: false, queryFn: () => client.json<Page<AdminTripNote>>(`${base}/notes`) });
  const tickets = useQuery({ queryKey: ["live", "tickets", "ride", id], retry: false, queryFn: () => readAllPages<SupportTicket>(client, `/admin/tickets?limit=50&tripId=${q}`) });
  const invoice = useQuery({ queryKey: ["live", "trip-invoice-status", id], retry: false, queryFn: () => client.json<InvoiceStatus>(`${base}/invoice/status`) });
  const audit = useQuery({ queryKey: ["live", "ride-audit", id], enabled: auditOn, retry: false, queryFn: () => client.json<Page<AuditEntry>>(`/admin/audit?targetId=${q}&limit=${TRIP_AUDIT_ROWS}`) });
  const trace = useTripTrace(id, trip.status, hadDriver);

  const record = tripRecord(trip);
  const facts = record.liveTrip!;
  const money = (minor: number) => tripMoney(minor, trip.fare.currency);
  const time = (iso: string) => clockText(iso, place);
  const dateTime = (iso: string) => rideTimeText(iso, place);
  const fare = fareBreakdown(record);
  const route = routeOf(record);
  const card = cardPaymentStateOf((trip as { cardPayment?: unknown }).cardPayment);
  const cancel = facts.cancellation;
  const feeStatus = feeStatusOf(cancel);
  const riderName = trip.rider?.firstName || tr("Rider");
  const driverName = trip.driver?.firstName || tr("Driver");
  const car = trip.driver?.vehicle;
  const carText = [`${car?.make ?? ""} ${car?.model ?? ""}`.trim(), car?.plate].filter(Boolean).join(" · ");
  const side = (who: "rider" | "driver") => (who === "rider" ? tr("Rider") : tr("Driver"));
  const sum = (value: LiveMoney) => tripMoney(value.amountMinor, value.currency);
  // Every address change; an older server gives the newest one on the ride itself.
  const changes = near?.routeChanges ?? (facts.routeChange && !beside.isPending ? { state: "present" as const, items: [{ ...facts.routeChange, changeId: "latest", difference: undefined }] } : undefined);
  const others = (rows: SupportTicket[]) => rows.filter((row) => row.tripId === id && row.ticketId !== ticketId);

  const besides = (part: Parameters<typeof partSays>[0]) => partSays(inside(near, part), beside.error, beside.isPending);
  const steps = timelineOf(record);
  const callsSay = hadDriver ? readSays(calls, true, (rows) => !rows.length) : "none";
  const ticketsSay = readSays(tickets, true, (page) => !others(page.items).length);
  const notesSay = readSays(notes, true, (page) => !page.items.length);
  const auditRead = readSays(audit, true, (page) => !page.items.length);
  const auditSay = !auditOn || auditRead === "no_right" ? "role" : auditRead;

  /** Several parts on one line: what is there; else what could not be shown; "none" only when each of them says none. */
  const joined = (parts: { name: string; says: ReturnType<typeof partSays>; text?: string }[], none: string): string => {
    const words = parts.filter((one) => one.says !== "none").map((one) => (one.says === "show" ? one.text ?? one.name : saysText(one.says)));
    if (!words.length) return none;
    return new Set(words).size === 1 ? words[0]! : parts.filter((one) => one.says !== "none").map((one) => (one.says === "show" ? one.text ?? one.name : tr("{0}: {1}", [one.name, saysText(one.says)]))).join(" · ");
  };
  const count = (name: string, rows: readonly unknown[] | undefined) => tr("{0}: {1}", [name, formatNumber(rows?.length ?? 0)]);
  const driven = near?.driven;
  const drivenSays = besides(driven);
  const minutes = driven?.minutes === undefined ? "" : tr("{0} min", [String(Math.round(driven.minutes))]);
  const last = steps.at(-1);
  const paid = trip.paymentStatus ? statusLabel(trip.paymentStatus, "paymentStatus") : tr("Not available yet");

  const parts: { id: string; name: string; sum: string; body: () => ReactNode }[] = [
    { id: "safety", name: tr("Safety"), sum: joined([
      { name: tr("Safety cases"), says: besides(near?.safetyCases), text: count(tr("Safety cases"), near?.safetyCases?.items) },
      { name: tr("Ride Check"), says: besides(near?.rideChecks), text: count(tr("Ride Check"), near?.rideChecks?.items) },
      { name: tr("Cleaning fee claims"), says: besides(near?.cleaningClaim), text: count(tr("Cleaning fee claims"), [1]) },
    ], tr("None")), body: () => <>
        <Beside id="ride-incidents" label={tr("Safety cases")} part={near?.safetyCases} from={beside}>
          {(part) => <ul>{part.items?.map((row) => <li key={row.incidentId}>{can("incidents.read") ? <Link to={`/incidents?case=${encodeURIComponent(row.incidentId)}`}>{kindText(row.kind)} <ChevronRight size={14} aria-hidden="true" /></Link> : kindText(row.kind)}<small>{dateTime(row.at)} · {statusLabel(row.status)}{row.raisedBy === "system" ? "" : ` · ${side(row.raisedBy)}`}</small></li>)}</ul>}
        </Beside>
        <Beside id="ride-checks" label={tr("Ride Check")} part={near?.rideChecks} from={beside}>
          {(part) => <ul>{part.items?.map((row) => <li key={`${row.checkId}-${row.side}`}>{row.answer === "ok" ? tr("Everything is fine") : row.answer === "need_help" ? tr("Asked for help") : row.answer === "waiting" ? tr("Waiting") : tr("No answer")}<small>{side(row.side)} · {dateTime(row.at)}</small></li>)}</ul>}
        </Beside>
        <Beside id="ride-cleaning" label={tr("Cleaning fee claims")} part={near?.cleaningClaim} from={beside}>
          {(part) => <span>{[part.claimState ? STATE_LABEL[part.claimState] ?? "" : "", part.askedAmount ? `${tr("Asked")}: ${sum(part.askedAmount)}` : "", part.approvedAmount ? `${tr("Approved")}: ${sum(part.approvedAmount)}` : "", part.at ? dateTime(part.at) : ""].filter(Boolean).join(" · ")}</span>}
        </Beside>
      </> },
    { id: "route", name: tr("Route and map"), sum: drivenSays === "show" ? [driven?.km === undefined ? "" : formatDistance(driven.km * 1000, uiLocale()), minutes].filter(Boolean).join(" · ") : [saysText(drivenSays), minutes].filter(Boolean).join(" · "), body: () => <>
        <ol className="ride-places">
          {route.stops.map((stop, at) => {
            const visit = stop.kind === "stop" ? facts.stopVisits?.[at - 1] : null;
            return <li key={`${stop.kind}-${at}`} className={stop.kind}>{stop.label}{visit ? <small>{tr("Arrived {0}", [time(visit.arrivedAt)])}{visit.leftAt ? ` · ${tr("Left {0}", [time(visit.leftAt)])}` : ""}</small> : null}</li>;
          })}
        </ol>
        <RouteMap stops={route.stops} path={route.path} driven={trace?.line ?? []} label={tr("Route of trip {0}", [id])} />
        {trace ? <p className="ride-muted">{traceLine(trace)}</p> : null}
        <dl>
          <Line label={tr("Trip")}>{id}</Line>
          <Line label={tr("State")}>{statusLabel(trip.status)}</Line>
          {cancel || trip.status.startsWith("cancelled") ? <Line label={tr("Cancelled by")}>{cancelledBy(trip.status)}</Line> : null}
          {cancel ? <Line label={tr("Reason")}>{reasonLine(cancel.reasonCode, null, currentLanguage()) || <NOT_YET />}</Line> : null}
          <Line label={tr("Kind")}>{trip.kind === "scheduled" ? tr("Booked ride") : tr("Ride now")}</Line>
          <Line label={tr("Category")}>{trx(categoryLabel(trip.categoryId))}</Line>
          <Line label={tr("Zone")}>{zoneById(trip.zoneId)?.name ?? trip.zoneId}</Line>
          {facts.pin ? <Line label={tr("PIN verified {0}", [""]).trim()}>{facts.pin.verified ? tr("Yes") : tr("Not yet")}</Line> : null}
          <Line label={tr("Distance planned")}><NOT_YET /></Line>
          {facts.eta && !ended ? <Line label={facts.eta.target === "dropoff" ? tr("To the drop-off") : tr("To the pickup")}>{formatDistance(facts.eta.distanceMeters, uiLocale())} · {tr("{0} min", [String(Math.max(1, Math.round(facts.eta.etaSeconds / 60)))])}</Line> : null}
        </dl>
        <Beside id="ride-driven" label={tr("Distance")} part={near?.driven?.minutes === undefined ? near?.driven : { ...near.driven, state: "present" }} from={beside}>
          {(part) => <span>{part.km === undefined ? tr("No longer available") : formatDistance(part.km * 1000, uiLocale())}{part.minutes === undefined ? "" : ` · ${tr("{0} min", [String(Math.round(part.minutes))])}`}</span>}
        </Beside>
        <Beside id="ride-route-changes" label={tr("Address change")} part={changes} from={beside}>
          {(part) => <ul>{part.items?.map((row) => <li key={row.changeId}>{placeText(row.dropoff)}<small>{time(row.askedAt)} · {row.status === "accepted" ? tr("Accepted") : row.status === "refused" ? tr("Refused") : row.status === "pending" ? tr("Waiting") : row.status === "withdrawn" ? tr("Withdrawn") : tr("Expired")}{row.difference ? ` · ${sum(row.difference)}` : ""}</small></li>)}</ul>}
        </Beside>
      </> },
    { id: "chat", name: tr("Rider and driver conversation"), sum: !hadDriver ? tr("None") : !chatOn ? tr("You cannot see this.") : shown ? saysText(readSays(messages, true, (rows) => !rows.length)).replace(saysText("not_yet"), formatNumber(messages.data?.length ?? 0)) : tr("Private: shown on a touch"), body: () => (
        !shown ? <div className="ride-fact" data-testid="ride-messages">
          {!hadDriver ? <span className="ride-muted">{tr("No driver was assigned, so there was no chat.")}</span> : chatOn ? <><p>{tr("Messages are private. Show them only when you need them, for example for a complaint.")}</p><button type="button" data-command="admin.server.tripChat" onClick={() => setShown(true)}>{tr("Show messages")}</button></> : <span className="ride-muted">{tr("You cannot see this.")}</span>}
        </div> : <Fact id="ride-messages" says={readSays(messages, chatOn, (rows) => !rows.length)} none={tr("No messages on this trip.")} retry={() => messages.refetch()}>
          {() => ((rows) => <ul>{rows.map((row) => <li key={row.messageId}><MessageBody message={row} /><small>{row.from === "rider" ? riderName : row.from === "driver" ? driverName : tr("Support")} · {time(row.at)}</small></li>)}</ul>)(messages.data!)}
        </Fact>
      ) },
    { id: "times", name: tr("Times"), sum: last && ended ? `${time(trip.createdAt)} – ${time(last.at)}` : `${tr("Ordered")} ${time(trip.createdAt)}`, body: () => <>
        <dl data-testid="ride-times">
          {trip.scheduledAt ? <Line label={tr("Scheduled for")}>{dateTime(trip.scheduledAt)}</Line> : null}
          <Line label={tr("Ordered")}>{dateTime(trip.createdAt)}</Line>
          {timelineOf(record).filter((step) => step.code !== "requested").map((step) => <Line key={step.code} label={step.label}>{time(step.at)}</Line>)}
          {facts.waiting ? <Line label={tr("Driver arrived")}>{time(facts.waiting.arrivedAt)}</Line> : null}
          {facts.waiting?.paidMinutes != null ? <Line label={tr("Paid waiting")}>{tr("{0} min", [String(facts.waiting.paidMinutes)])}</Line> : null}
          <Line label={tr("Departure")}><NOT_YET /></Line>
        </dl>
      </> },
    { id: "rider", name: tr("Rider"), sum: personSum("rider", riderName, beside), body: () => <>
        {trip.guestName ? <p>{guestLine(trip.guestName)}</p> : null}
        <PersonLines side="rider" from={beside} reports={second} place={place} here={path[1] ?? ""} open={(page) => setPath(["rider", page])} />
      </> },
    { id: "driver", name: tr("Driver and car"), sum: hadDriver ? personSum("driver", driverName, beside, carText) : tr("None assigned"), body: () => <>
        {hadDriver ? <PersonLines side="driver" from={beside} reports={second} place={place} here={path[1] ?? ""} open={(page) => setPath(["driver", page])} /> : <p className="ride-muted">{tr("None assigned")}</p>}
        <Beside id="ride-earlier-drivers" label={tr("Earlier drivers")} part={near?.earlierDrivers} from={beside}>
          {(part) => <ul>{part.items?.map((row, at) => <li key={`${row.driverId}-${at}`}>{row.erased ? tr("Account erased") : <Link to={`/drivers/${encodeURIComponent(row.driverId)}`}>{row.firstName || tr("Driver")}</Link>}<small>{[row.tookAt ? time(row.tookAt) : "", row.leftAt ? time(row.leftAt) : ""].filter(Boolean).join(" – ")}{row.leftReason ? ` · ${reasonLine(row.leftReason, null, currentLanguage())}` : ""}</small></li>)}</ul>}
        </Beside>
      </> },
    { id: "price", name: tr("Price"), sum: `${money(fare.chargedOre)} · ${payText(trip.paymentMethod)}`, body: () => <>
        <dl data-testid="ride-price">
          {fare.lines.map((line) => <Line key={line.code} label={fareLineLabel(line.code)}>{money(line.amountMinor)}</Line>)}
          <Line label={tr("Total")}>{money(fare.chargedOre)}</Line>
          <Line label={tr("Payment")}>{payText(trip.paymentMethod)}{trip.paymentStatus ? ` · ${statusLabel(trip.paymentStatus, "paymentStatus")}` : ""}</Line>
        </dl>
        <SplitView split={moneySplit(record, null, [])} money={money} />
        {cancel ? (
          <dl>
            <Line label={feeKindOf(cancel) === "no_show" ? tr("No-show fee") : tr("Cancel fee")}>{cancel.feeMinor === null ? tr("No fee.") : `${money(cancel.feeMinor)}${feeStatus ? ` · ${feeStatus === "paid" ? tr("paid") : feeStatus === "waived" ? tr("waived") : tr("To pay")}` : ""}`}</Line>
            {cancel.driverShareMinor !== null ? <Line label={tr("Driver gets")}>{money(cancel.driverShareMinor)}</Line> : null}
          </dl>
        ) : null}
      </> },
    { id: "payment", name: tr("Payment and refunds"), sum: [paid, joined([{ name: tr("Refunds"), says: besides(near?.refunds), text: count(tr("Refunds"), near?.refunds?.items) }], `${tr("Refunds")}: ${tr("None")}`)].join(" · "), body: () => <>
        <dl><Line label={tr("Payment")}>{payText(trip.paymentMethod)} · {paid}</Line></dl>
        {card ? <LiveCardPaymentState state={card} title={tr("Card payment")} testId="ride-card-payment" /> : null}
        <Beside id="ride-refunds" label={tr("Refunds")} part={near?.refunds} from={beside}>
          {(part) => <ul>{part.items?.map((row) => <li key={row.refundId}>{sum(row.amount)}<small>{row.status === "done" ? tr("Done") : statusLabel(row.status)} · {dateTime(row.at)}</small></li>)}</ul>}
        </Beside>
        <Fact id="ride-invoice" label={tr("Invoice")} says={readSays(invoice, true, () => false)} retry={() => invoice.refetch()}>
          {() => ((status) => { const state = panelState(status); return <span>{state.kind === "exists" ? `${status.number ?? "—"}${status.issuedAt ? ` · ${dateTime(status.issuedAt)}` : ""} · ${tr("Credit notes: {0}", [status.creditNotes])}` : state.kind === "create" ? tr("None") : trx(state.text)}</span>; })(invoice.data!)}
        </Fact>
      </> },
    { id: "calls", name: tr("Calls"), sum: callsSay === "show" ? formatNumber(calls.data!.length) : saysText(callsSay), body: () => (
        <Fact id="ride-calls" says={callsSay} none={hadDriver ? tr("No calls on this trip.") : tr("No driver was assigned, so there were no calls.")} retry={() => calls.refetch()}>
          {() => ((rows) => <ul>{rows.map((row) => { const line = callLogLine(row, riderName, driverName); return <li key={row.callId}>{line.who}<small>{time(row.startedAt)} · {line.detail}</small></li>; })}</ul>)(calls.data!)}
        </Fact>
      ) },
    { id: "tickets", name: tr("Other tickets"), sum: ticketsSay === "show" ? formatNumber(others(tickets.data!.items).length) : saysText(ticketsSay), body: () => (
        <Fact id="ride-tickets" says={ticketsSay} retry={() => tickets.refetch()}>
          {() => ((page) => <><ul>{others(page.items).map((row) => <li key={row.ticketId}>{topicLabel(row.category)}<small>{dateTime(row.createdAt)}{stageChip(row.stage) ? ` · ${stageChip(row.stage)!.text}` : ""}</small></li>)}</ul><CutNote page={{ items: page.items, nextCursor: page.cut ? "more" : null }} /></>)(tickets.data!)}
        </Fact>
      ) },
    { id: "reviews", name: tr("Reviews and notes"), sum: joined([
      { name: tr("Reviews"), says: besides(near?.reviews), text: (near?.reviews?.items ?? []).map((row) => starsText(row.stars)).join(" · ") },
      { name: tr("Notes"), says: notesSay, text: count(tr("Notes"), notes.data?.items) },
      { name: tr("Flag"), says: facts.adminFlag?.flagged ? "show" : "none", text: tr("Flagged") },
    ], tr("None")), body: () => <>
        <Beside id="ride-reviews" label={tr("Reviews")} part={near?.reviews} from={beside}>
          {(part) => <ul>{part.items?.map((row) => <li key={row.from}>{starsText(row.stars)}{row.comment ? ` ${row.comment}` : ""}<small>{side(row.from)} · {dateTime(row.at)}{row.hidden ? ` · ${tr("Hidden")}` : ""}</small></li>)}</ul>}
        </Beside>
        <div className="ride-fact" data-testid="ride-flag"><b>{tr("Flag")}</b><span>{facts.adminFlag?.flagged ? [tr("Flagged"), facts.adminFlag.reason].filter(Boolean).join(" · ") : tr("No")}</span></div>
        <Fact id="ride-notes" label={tr("Notes")} says={notesSay} retry={() => notes.refetch()}>
          {() => ((page) => <ul>{page.items.map((note) => <li key={note.noteId}>{note.text}<small>{adminLabel(note.adminName)} · {dateTime(note.at)}</small></li>)}</ul>)(notes.data!)}
        </Fact>
      </> },
    { id: "history", name: tr("History"), sum: auditSay === "show" ? auditActionText(audit.data!.items[0]!.action) : saysText(auditSay), body: () => (
        <Fact id="ride-history" says={auditSay} retry={() => audit.refetch()}>
          {() => ((page) => <><ul>{page.items.map((row) => <li key={row.auditId}>{auditActionText(row.action)}<small>{dateTime(row.at)}</small></li>)}</ul><CutNote page={page} /></>)(audit.data!)}
        </Fact>
      ) },
  ];
  const open = parts.find((one) => one.id === path[0]);
  const page = path[1];
  const pageName = page === "reports" ? tr("Reports about them") : page === "warnings" ? tr("Warnings") : page === "rating" ? tr("Rating") : tr("Documents");

  return (
    <div className="ride-scroll">
      <div className="rr-list ride-lines">
        {parts.map((one) => <RowLine key={one.id} testId={`ride-line-${one.id}`} name={one.name} sum={one.sum} on={open?.id === one.id} open={() => setPath([one.id])} />)}
      </div>
      {open ? (
        <section className="ride-part" data-testid="ride-part" key={path.join("/")}>
          <h4>{page ? `${open.id === "rider" ? riderName : driverName} · ${pageName}` : open.name}</h4>
          {page && (open.id === "rider" || open.id === "driver") ? <PersonOne page={page} side={open.id} from={beside} reports={second} place={place} /> : open.body()}
        </section>
      ) : null}
    </div>
  );
}
