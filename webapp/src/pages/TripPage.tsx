import { NotConnected } from "../live/NotConnected";
import { guestLine } from "../dispatch/rules/guestBooking";
import { LiveTripChat } from "../live/LiveTripChat";
import { LiveBlockPair } from "../live/LiveBlockedPairs";
import { useLiveSessionMaybe } from "../live/LiveSessionContext";
import { auditActionText, auditActorName, auditResultText, fareLineLabel, parseMinor } from "../live/format";
import { Link, useNavigate, useParams } from "react-router";
import { useLiveRefund } from "../live/LiveRefund";
import { LiveTripMoney } from "../live/LiveTripMoney";
import { LiveTripTools } from "../live/LiveTripTools";
import { stoppedMinutes } from "../live/stopVisits";
import { useFreeDriverIds } from "../dispatch/RideProgress";
import { NotFoundRecord } from "../ui/NotFoundRecord";
import { tripPageState } from "../ui/recordState";
import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, Banknote, Car, Clock3, Coins, Eye, FileText, Flag, History, ListOrdered, Lock, MapPinned, MessagesSquare, Radar, Route as RouteIcon, ShieldCheck, Star, Users, Wrench } from "lucide-react";
import { useAdminApi } from "../api/AdminApiContext";
import { emptySafety, useAudit, useDrivers, useRecords, useSlice, useTrips, type SafetyBook } from "../api/hooks";
import { useSession } from "../auth/SessionContext";
import { can } from "../auth/permissions";
import { demoShift } from "../dashboard/scheduled";
import { formatMoney as formatTripMoney } from "../domain/money";
import { statusLabel } from "../domain/labels";
import { MapPanel } from "../dispatch/maps";
import { reasonText as cancelReasonLabel } from "../dispatch/offers";
import { DISPATCH_KEY, emptyDispatchBook, liveCountry, liveRules, normalizeDispatchBook, type DispatchBook } from "../dispatch/rules";
import { formatMoney, market, zoneById } from "../markets/markets";
import { emptyPricingStore, normalizeStore, zoneBook, SLICE_KEY as PRICING_KEY } from "../pricing/zonePricing";
import { readNumber } from "../pricing/numberInput";
import { useSentText } from "../ui/sentText";
import { Cards } from "../reports/ui";
import { INCIDENT_OPS_KEY, caseOf, emptyIncidentOps, normalizeIncidentOps, type IncidentOps } from "../safety/cases";
import { answerLabel, asRideChecks, followText, isRed, reasonText, shiftOf, shifted, triggerLabel } from "../safety/rideCheck";
import {
  TRIP_OPS_KEY,
  categoryLabel,
  callsOf,
  canSeePrivate,
  chatOf,
  countryOf,
  emptyTripOps,
  entriesFor,
  isFlagged,
  maskPhone,
  moneySplit,
  normalizeTripOps,
  routeOf,
  type TripOps,
} from "../trips/file";
import {
  adjustBlock,
  cancelBlock,
  cancelReason,
  cancelledBy,
  categoryOf,
  completeBlock,
  fareBreakdown,
  noShowBlock,
  offerBlock,
  offersFor,
  paymentOf,
  pinVerified,
  ratingLabel,
  refundBlock,
  reassignBlock,
  cancelAfterArrivedText,
  reassignHelp,
  reassignTarget,
  riderIdFor,
  startedAt,
  timelineOf,
  waitingBlock,
  waybill,
  zoneTimeLabel,
  bookedNowLive,
} from "../trips/present";
import { AdminActions, ChatCalls, Section, SplitView, entryLine } from "../trips/TripParts";
import { RouteMap } from "../trips/RouteMap";
import { traceLine } from "../trips/tripTrace";
import { useTripTrace } from "../trips/useTripTrace";
import { driverPayBox } from "../trips/driverPayBox";
import { cashFigures, isCashTrip } from "../trips/cash";
import { offerLog, timelineOffers } from "../trips/offerLog";
import { waitingMinutes } from "../trips/rules";
import { CommandButton } from "../ui/CommandButton";
import { ReverseNoShowButton } from "../trips/ReverseNoShow";
import { NO_DRIVER_SHARE } from "../live/noShowReversed";
import { DriverBonusBox, NearbyButton, OffersSection, useTripOffers } from "../dispatch/AssignPanel";
import { canAssign as canAssignTrip, isLocked } from "../dispatch/assign";
import { StatusDot } from "../ui/kit";
import { currentLanguage, tr, trn, uiLocale, trx, trSentences } from "../i18n";
import { isLiveData, liveTripOf } from "../live/realData";
import { RIDE_CHECKS_OF_TRIP_LIST } from "../live/listNames";
import { INCIDENTS_OF_TRIP_LIST } from "../live/incidents";
import { useOpenTrip } from "../live/useOpenTrip";
import { agedEtaSeconds, legOutOfDate, approachOf, canWaiveFee, driverPointOf, etaIsStale, etaLine, etaMinutes, feeKindOf, feeStatusOf, formatDistance, isLiveWithDriver, reasonLine, tripMoney } from "../live/tripLive";
import { LiveTripInvoice } from "../live/LiveTripInvoice"; // v0.18.226 P1b

type TimelineEvent = { at: string; text: string; tone: "status" | "good" | "muted" | "call" | "check" | "alert"; link?: { to: string; label: string } };

const SECTIONS = [
  ["timeline", "Timeline"],
  ["assign", "Assign"],
  ["route", "Route"],
  ["fare", "Money"],
  ["chat", "Chat and calls"],
  ["waybill", "Waybill"],
  ["actions", "Actions"],
  ["history", "Who did what"],
] as const;

/** A clock for the admin offer countdowns. */
function useNow(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);
  return now;
}

/** How often the trip page reads the audit again (ms). */
const TRIP_AUDIT_REFRESH_MS = 15_000;
/** The trip page shows this trip's newest 20 audit entries. */
const TRIP_AUDIT_ROWS = 20;

export function TripPage() {
  const { tripId = "" } = useParams();
  const navigate = useNavigate();
  const { agent, agents } = useSession();
  const role = agent?.role ?? "viewer";
  const liveRefund = useLiveRefund(tripId);
  // Admin fix A1: this trip's changes reload after 1 s, not behind the 5 s busy gap.
  useOpenTrip(tripId);
  const trips = useTrips(null);
  const drivers = useDrivers(null);
  const vehicles = useRecords("vehicles", null);
  // G7 live fix: "Who did what" follows new admin work on the trip without a reload (actions here invalidate it too).
  // C5 (A15 N9): only this trip's newest entries (GET /admin/audit?targetId=…&limit=20), not the whole log.
  const audit = useAudit(TRIP_AUDIT_REFRESH_MS, { targetId: tripId, limit: TRIP_AUDIT_ROWS });
  const opsSlice = useSlice<TripOps>(TRIP_OPS_KEY, emptyTripOps(), { enabled: can(role, "trips.read") });
  const pricing = useSlice<unknown>(PRICING_KEY, emptyPricingStore());
  const dispatchSlice = useSlice<DispatchBook>(DISPATCH_KEY, emptyDispatchBook());
  const ops = normalizeTripOps(opsSlice.value);
  const api = useAdminApi();
  const canSafety = can(role, "incidents.read");
  // C4 (A15 N9/N15): live, only this trip's ride checks (GET /admin/ride-checks?tripId=).
  const rideCheckRows = useRecords(isLiveData() ? `${RIDE_CHECKS_OF_TRIP_LIST}${tripId}` : "rideChecks", null);
  // B1.26b: live, only this trip's cases (GET /admin/incidents?tripId=).
  const incidents = useRecords(isLiveData() ? `${INCIDENTS_OF_TRIP_LIST}${tripId}` : "incidents", null);
  const safety = useSlice<SafetyBook>("safetyOps", emptySafety(), { enabled: canSafety });
  const incidentOps = useSlice<IncidentOps>(INCIDENT_OPS_KEY, emptyIncidentOps(), { enabled: canSafety });
  const listed = trips.data?.find((item) => item.id === tripId);
  const liveSession = useLiveSessionMaybe();
  const live = Boolean(liveSession);
  // v0.18.7 (G5 deep-link bug): a trip that is not on the list's loaded pages (an older one, a link from the apps)
  // is read by id, so the page opens it instead of "Trip not found".
  const single = useQuery({
    queryKey: ["trip-record", tripId, agent?.id ?? "signed-out"],
    queryFn: () => (api.trip ? api.trip(tripId) : Promise.resolve(null)),
    // Launch fix 2026-11-20: a link read by id starts at once, so a wrong link does not wait on the whole list.
    enabled: Boolean(tripId) && !listed && Boolean(api.trip),
  });
  const trip = listed ?? (single.data as NonNullable<typeof trips.data>[number] | null | undefined) ?? undefined;
  const dispatchOffers = useTripOffers(tripId, can(role, "trips.read"));
  const clock = useNow();
  const [driverId, setDriverId] = useState("");
  const driverPaySent = useSentText("");
  const driverPayInput = driverPaySent.text;
  // null = not touched: the trip's own minutes.
  const waitingSent = useSentText<string | null>(null);
  const waitingInput = waitingSent.text;
  const [revealed, setRevealed] = useState(false);
  const [notice, setNotice] = useState("");

  // Only drivers who can take an offer now: the server refuses an exclusive offer to a busy driver.
  const free = useFreeDriverIds();
  const eligible = useMemo(
    () => (trip ? offersFor(trip, drivers.data ?? [], vehicles.data ?? []).filter((driver) => !free || free.has(driver.id)) : []),
    [drivers.data, trip, vehicles.data, free],
  );
  // Review round 2: the trip's road lines come from the page's own read of GET /admin/trips/{tripId} (list rows never
  // carry them), so the booked line shows for a trip opened from the list too.
  const pageLive = dispatchOffers.data?.live ?? null;
  const route = useMemo(() => (trip ? routeOf(pageLive ? ({ ...trip, liveTrip: pageLive } as typeof trip) : trip) : null), [trip, pageLive]);
  const trace = useTripTrace(tripId, trip?.status, live && Boolean(trip?.driverId) && can(role, "trips.read"));
  const chosen = driverId || eligible[0]?.id || "";
  // v0.18.7 (G5): the trip's live facts follow the page's own read of GET /admin/trips/{tripId} (ETA every 30 s,
  // the car's position, the rider summary, the terms and the cancel fee); the list's copy is the fallback.
  const facts = dispatchOffers.data?.live ?? (trip ? liveTripOf(trip) : null);
  // route-eta-2026-12-01 (review round 2): the list copy follows the live stream (its eta.legVersion); when it is newer
  // than the leg of the page's own read, the trip is read again at once for the new road line (not the 15 s poll).
  const listFacts = trip ? liveTripOf(trip) : null;
  const staleLeg = legOutOfDate({ etaLegVersion: listFacts?.etaLegVersion ?? 0, legLine: pageLive?.legLine ?? null }) ? listFacts?.etaLegVersion ?? 0 : 0;
  useEffect(() => {
    if (staleLeg > 0) void dispatchOffers.refetch();
  }, [staleLeg]); // eslint-disable-line react-hooks/exhaustive-deps

  // Launch fix 2026-11-20 (audit: /trips/trp_bogus stayed on "Loading trip."): the read by id saying "no such trip"
  // (or failing) shows "Trip not found"; the driver and car lists are only waited for when the trip is there.
  const tripState = tripPageState({ found: Boolean(trip), listed: Boolean(listed), trips, single, others: drivers.isLoading || vehicles.isLoading });
  if (tripState === "loading") return <p className="state-line">{tr("Loading trip.")}</p>;
  if (!trip || !route) {
    return <NotFoundRecord kind="Trip" id={tripId} list="/trips" back={tr("Back to trips")} />;
  }

  const country = countryOf(trip.zoneId);
  const place = market(country);
  const money = (minor: number) => formatMoney(minor, country);
  const tripCurrency = facts?.currency ?? place.currency;
  const liveMoney = (minor: number) => tripMoney(minor, tripCurrency);
  const eta = facts && isLiveWithDriver(trip.status, trip.driverId, facts?.kind) ? facts.eta : null;
  const etaStale = eta ? etaIsStale(eta, Date.now()) : false;
  const cancelFacts = facts?.cancellation ?? null;
  const feeKind = feeKindOf(cancelFacts);
  const feeStatus = feeStatusOf(cancelFacts);
  const feeKindText = feeKind === "no_show" ? tr("no-show fee") : feeKind === "cancel" ? tr("cancel fee") : "";
  const feeStatusText = feeStatus === "paid" ? tr("paid") : feeStatus === "owed" ? tr("owed, charged on the rider's next trip in this currency") : feeStatus === "waived" ? tr("waived") : "";
  const riderName = facts?.rider?.firstName || trip.name;
  const legacyMoney = (minor: number) => formatTripMoney({ amountMinor: minor, currency: (trip.liveTrip?.currency as typeof place.currency | undefined) ?? place.currency });
  const driver = drivers.data?.find((item) => item.id === trip.driverId);
  const vehicle = vehicles.data?.find((item) => item.driverId === trip.driverId);
  // A role without the lists of drivers and cars reads them on the ride itself; an assigned ride never says "None assigned".
  const own = trip.driverId ? facts?.driver : undefined;
  const driverText = driver?.name ?? (trip.driverId ? own?.firstName ?? trip.driverId : tr("None assigned"));
  const carText = vehicle ? `${vehicle.plate} · ${vehicle.make ?? ""} ${vehicle.model ?? ""}` : (trip.driverId && [facts?.driver?.plate, facts?.driver?.car].filter(Boolean).join(" · ")) || tr("None assigned");
  const fare = fareBreakdown(trip);
  const sheet = waybill(trip, driver?.name ?? (trip.driverId ? own?.firstName || `${tr("Driver")} ${trip.driverId}` : ""), vehicle?.plate ?? own?.plate ?? "", vehicle ? `${vehicle.make ?? ""} ${vehicle.model ?? ""}`.trim() : own?.car ?? "");
  const payment = paymentOf(trip);
  const cancelWhy = cancelBlock(trip.status);
  const offerWhy = offerBlock(trip.status) ?? (eligible.length === 0 ? "No eligible driver with an eligible matching vehicle is free for this category." : null);
  const reassignWhy = reassignBlock(trip.status);
  const noShowWhy = noShowBlock(trip.status, { kind: facts?.kind, pickupAt: trip.pickupAt, noShowAfterMin: facts?.terms?.noShowAfterMin, noShowAt: facts?.waiting?.noShowAt }, clock);
  const completeWhy = completeBlock(trip.status);
  // Admin cancel reasons: contract admin_* codes, texts from Dispatch › Cancel reasons (the one editor).
  const adminReasons = liveCountry(normalizeDispatchBook(dispatchSlice.value), country).cancelReasons.groups.admin;
  const waitingValue = waitingInput === null ? fare.waitingMin : readNumber(waitingInput, 0);
  const waitingAttempt = waitingMinutes(trip.status, waitingValue);
  const waitingWhy = waitingBlock(trip.status) ?? waitingAttempt.error ?? null;
  const refundWhy = refundBlock(payment, trip.status);
  const tripAudits = (audit.data ?? []).filter((item) => item.targetId === trip.id).slice(0, TRIP_AUDIT_ROWS);
  const tone = trip.status.includes("cancel") || trip.status === "failed" ? "red" : trip.status === "completed" ? "green" : "amber";
  const store = normalizeStore(pricing.value);
  const split = moneySplit(trip, zoneBook(store, trip.zoneId), ops.entries, liveRules(normalizeDispatchBook(dispatchSlice.value), trip.zoneId).riderCancel.fees, dispatchOffers.data?.bonusMinor ?? 0);
  // v0.18.82 S5 J6a (contract.json#moneyBase.adminFare; owner Q-M7 "it's only for the driver side", Q-S5-8 "Admin types
  // driver pay", "No, without tip", "32 DT, keep change"): the admin types the driver's new pay (without the tip); the
  // rider pays the booked price. The field shows the driver's pay now.
  const payNow = Number.isFinite(split.driverGets) ? split.driverGets - (Number.isFinite(split.tip) ? split.tip : 0) : null;
  const driverPayMinor = parseMinor(driverPayInput, tripCurrency);
  const adjustWhy = adjustBlock(trip.status) ?? (driverPayMinor === null ? tr("Type the driver's pay.") : null);
  // BQ-A28 (owner "screens must be simple"): the "Driver pay" box shows only while it can save (during the trip); after
  // the end the page shows "Change the driver's pay" (+/−, LiveTripMoney) instead, never both.
  const payBox = driverPayBox(trip.status, Boolean(trip.driverId));
  const chat = chatOf(trip);
  const calls = callsOf(trip);
  const offerSteps = offerLog(trip, (drivers.data ?? []).map((row) => ({ id: row.id, name: row.name, zoneId: row.zoneId })), dispatchOffers.data?.offers);
  const offers = timelineOffers(offerSteps);
  const driverName = (id: string) => drivers.data?.find((row) => row.id === id)?.name ?? (id === trip.driverId ? own?.firstName : undefined) ?? "A driver";
  const allowed = canSeePrivate(role, ops.settings);
  const entries = entriesFor(ops, trip.id);
  // G7 live fix 3: who did it by name, else "Admin" and a short id; never an e-mail address.
  // v0.18.16 (checker MED2): the first name set in Team; without one "Admin" and a short id, never the e-mail.
  const team = liveSession?.admin ? [...agents, { id: liveSession.admin.adminId, name: liveSession.admin.firstName ?? "" }] : agents;
  const flagged = isFlagged(ops, trip.id);
  const riderId = riderIdFor(trip);
  const zone = zoneById(trip.zoneId);
  const time = (iso: string) => new Intl.DateTimeFormat(uiLocale(), { timeZone: place.timeZone, timeStyle: "short" }).format(new Date(iso));
  const timeSec = (iso: string) => new Intl.DateTimeFormat(uiLocale(), { timeZone: place.timeZone, hour: "2-digit", minute: "2-digit", second: "2-digit" }).format(new Date(iso));
  const cashTrip = isCashTrip(trip, country);
  const cash = cashTrip ? cashFigures(split) : null;

  // Ride checks on this trip: when the card opened and what each person answered.
  const now = Date.now();
  const rideEvents: TimelineEvent[] = asRideChecks(rideCheckRows.data).filter((check) => check.tripId === trip.id).flatMap((check) => {
    const incident = check.incidentId ? incidents.data?.find((row) => row.id === check.incidentId) : undefined;
    const openedAt = incident ? caseOf(incident, safety.value, normalizeIncidentOps(incidentOps.value), now).openedAt : null;
    const shift = shiftOf(check, openedAt, demoShift(now, api.demo));
    const at = (iso: string) => new Date(shifted(iso, shift)).toISOString();
    const link = check.incidentId && canSafety ? { to: `/incidents?case=${check.incidentId}`, label: check.incidentId } : undefined;
    return [
      // G7 live fix 3: in the panel's language (the SV timeline read "Ride check, rider: no answer yet").
      { at: at(check.at), text: tr("Ride check: {0} · {1}", [triggerLabel(check.trigger), reasonText(check)]), tone: "check", link },
      ...(["driver", "rider"] as const).flatMap((who): TimelineEvent[] => {
        const answer = check[who];
        if (!answer) return [{ at: at(check.at), text: who === "driver" ? tr("Ride check, driver: no answer yet") : tr("Ride check, rider: no answer yet"), tone: "muted" }];
        const extra = [...(answer.follow ?? []).map(followText), ...(answer.text ? [`“${answer.text}”`] : [])];
        const said = `${answerLabel(who, answer)}${extra.length ? ` · ${extra.join(" · ")}` : ""}`;
        return [{ at: at(answer.at), text: who === "driver" ? tr("Ride check, driver: {0}", [said]) : tr("Ride check, rider: {0}", [said]), tone: isRed(answer) ? "alert" : answer.choice === "ok" ? "good" : "check" }];
      }),
    ];
  });

  const events: TimelineEvent[] = [
    ...rideEvents,
    ...timelineOf(trip).map((event) => ({ at: event.at, text: event.label, tone: "status" as const })),
    // G6 live fix: the offer answers and calls in the admin's language (they were English in French).
    ...offers.map((offer) => ({ at: offer.at, text: offer.answer === "accepted" ? tr("{0} said yes", [driverName(offer.driverId)]) : tr("Asked {0}: {1}", [driverName(offer.driverId), trx(offer.answer)]), tone: offer.answer === "accepted" ? "good" as const : "muted" as const })),
    ...(calls ?? []).map((call) => {
      const who = call.from === "driver" ? tr("The driver called the rider") : tr("The rider called the driver");
      return { at: call.at, text: call.answered ? who : tr("{0} (not answered)", [who]), tone: "call" as const };
    }),
  ].sort((a, b) => a.at.localeCompare(b.at));

  const reveal = ops.settings.reasonToShow ? (
    <CommandButton command="admin.trip.revealSensitive" className="dash-btn small" targetId={trip.id} scope={trip.zoneId} confirmTarget={false} before="hidden" after="shown" onDone={() => setRevealed(true)}>{trn("{0} Show numbers and messages", <Eye size={13} aria-hidden="true" />)}</CommandButton>
  ) : (
    <CommandButton command="admin.trip.revealSensitiveQuick" className="dash-btn small" targetId={trip.id} scope={trip.zoneId} confirmTarget={false} before="hidden" after="shown" onDone={() => setRevealed(true)}>{trn("{0} Show numbers and messages", <Eye size={13} aria-hidden="true" />)}</CommandButton>
  );
  const phone = (value: string) => (revealed ? value : maskPhone(value));

  return (
    <div className="dx-page op-page op-trip">
      <header className="dx-head">
        <button data-command="admin.trip.view" type="button" className="dash-btn ghost dx-back" onClick={() => (globalThis.history.length > 1 ? navigate(-1) : navigate("/trips"))}>{trn("{0} Back", <ArrowLeft size={16} aria-hidden="true" />)}</button>
        <div className="dx-head-text">
          <h2>{trn("Trip {0}", trip.id)}</h2>
          <p>
            <StatusDot tone={tone}>{statusLabel(trip.status)}</StatusDot>
            {bookedNowLive(trip.status, facts?.kind) ? <span className="op-status scheduled" data-testid="trip-booked-now-live">{tr("Booked ride · now live")}</span> : null}
            {" "}{trip.name} · {zone?.name ?? trip.zoneId} · {trx(categoryOf(trip.id).label)} · {zoneTimeLabel(startedAt(trip.id), trip.zoneId)}
            {flagged ? <span className="op-status problem">{trn("{0} Flagged", <Flag size={11} aria-hidden="true" />)}</span> : null}
          </p>
        </div>
        <Link className="dash-btn small ghost" to="/trips">{tr("All trips")}</Link>
      </header>

      <nav className="op-jump" aria-label={tr("Trip sections")}>
        {SECTIONS.map(([id, label]) => (
          <button key={id} data-command="admin.tabs.select" type="button" onClick={() => document.getElementById(id)?.scrollIntoView({ block: "start", behavior: "smooth" })}>{trx(label)}</button>
        ))}
      </nav>

      {notice ? <p className="dx-note" role="status">{trSentences(notice)}</p> : null}
      {/* BASE B14 (owner Q1 "One admin always"): no "waits for a second admin" Approve / Decline. */}

      <Cards
        compare={false}
        compareLabel=""
        fmt={(value, format) => (!Number.isFinite(value) ? tr("Not connected yet") : format === "money" ? money(value) : format === "min" ? `${value} min` : String(value))}
        cards={[
          { id: "paid", label: split.state === "estimate" ? tr("Rider pays (estimate)") : tr("Rider paid"), value: split.riderPaid, previous: null, format: "money", info: tr("The trip price, minus promotions and refunds, plus the tip.") },
          { id: "driver", label: tr("Driver gets"), value: split.driverGets, previous: null, format: "money", info: tr("The ride price minus Movera's commission, plus the tip.") },
          { id: "movera", label: tr("Movera keeps"), value: split.moveraKeeps, previous: null, format: "money", info: tr("Commission and app fee, minus promotions and refunds Movera paid.") },
          ...(eta
            ? [
              { id: "km", label: eta.target === "dropoff" ? tr("To the drop-off, km") : tr("To the pickup, km"), value: Math.floor(eta.distanceMeters / 100) / 10, previous: null, format: "count" as const, info: tr("Road distance from the car right now, from the server (every 30 s).") },
              { id: "min", label: eta.target === "dropoff" ? tr("Minutes to the drop-off") : tr("Minutes to the pickup"), value: etaMinutes(agedEtaSeconds(eta, clock)), previous: null, format: "min" as const, info: tr("The same ETA the rider and driver apps show.") },
            ]
            : [
              { id: "km", label: tr("Distance, km"), value: route.km, previous: null, format: "count" as const, info: tr("Distance charged, in km.") },
              { id: "min", label: tr("Ride time"), value: route.minutes, previous: null, format: "min" as const, info: tr("Minutes from pickup to drop-off.") },
            ]),
        ]}
      />

      <div className="op-trip-grid">
        <Section id="timeline" title={tr("Timeline")} icon={<Clock3 size={16} />} testId="trip-timeline">
          <ol className="op-timeline">
            {events.map((event, index) => (
              <li key={`${event.at}-${index}`} className={event.tone}><time>{time(event.at)}</time><i aria-hidden="true" /><span>{event.text}{event.link ? <> · <Link to={event.link.to}>{trx(event.link.label)}</Link></> : null}</span></li>
            ))}
          </ol>
          <p className="op-help" data-testid="trip-cancel-words">{trn("Who cancelled: {0}. Reason: {1}{2}.", cancelledBy(trip.status), trip.cancelReasonCode ? reasonLine(trip.cancelReasonCode, liveCountry(normalizeDispatchBook(dispatchSlice.value), country).cancelReasons, currentLanguage()) : cancelReason(trip), trip.cancelReasonCode && trip.notes ? ` — ${trip.notes}` : "")}</p>
          {cancelFacts && cancelFacts.feeMinor !== null ? (
            <p className="op-help" data-testid="trip-cancel-fee-line">{trn("Fee {0} ({1}) · {2}{3}", liveMoney(cancelFacts.feeMinor), feeKindText, feeStatusText, cancelFacts.driverShareMinor !== null ? tr(" · driver gets {0}", [liveMoney(cancelFacts.driverShareMinor)]) : "")}</p>
          ) : cancelFacts ? <p className="op-help" data-testid="trip-cancel-fee-line">{tr("No fee.")}</p> : null}
        </Section>

        <Section id="people" title={tr("People and car")} icon={<Users size={16} />} aside={live ? null : allowed && !revealed ? reveal : revealed ? <span className="dx-tag">{trn("{0} Shown, logged in Reports", <Eye size={11} aria-hidden="true" />)}</span> : null}>
          <div className="op-people">
            <div className="op-person rider">
              <small>{tr("Rider")}</small>
              <Link to={`/riders/${riderId}`}><b>{riderName}</b></Link>
              {/* v0.18.205 (contract.json#guestBooking): the guest beside the account holder (plain text). */}
              {trip.guestName ? <span className="dx-tag" data-testid="trip-guest">{guestLine(trip.guestName)}</span> : null}
              {/* v0.18.7 (G5 Q1): the rider's first name and rating as the driver sees them, from accept to the end. */}
              {facts?.rider?.rating != null ? <span className="dx-tag" data-testid="trip-rider-rating">{trn("{0} {1} rider rating", <Star size={11} aria-hidden="true" />, facts.rider.rating.toLocaleString(uiLocale(), { minimumFractionDigits: 1, maximumFractionDigits: 1 }))}</span> : null}
              {canAssignTrip(trip.status) && can(role, "trips.intervene") ? <NearbyButton tripId={trip.id} rider={trip.name} className="dash-btn small" /> : null}
              <span>{allowed ? phone(trip.phone) : <>{trn("{0} Number hidden", <Lock size={11} aria-hidden="true" />)}</>}</span>
            </div>
            <div className="op-person driver">
              <small>{tr("Driver")}</small>
              {driver ? <Link to={`/drivers/${driver.id}`}><b>{driver.name}</b></Link> : <b>{driverText}</b>}
              <span>{driver ? (allowed ? phone(driver.phone) : <>{trn("{0} Number hidden", <Lock size={11} aria-hidden="true" />)}</>) : "–"}</span>
            </div>
          </div>
          <div className="op-facts-list">
            <p>{trn("Driver {0}", driver ? <><Link to={`/drivers/${driver.id}`}>{driver.name}</Link> · {driver.id}</> : driverText)}</p>
            <p>{trn("{0} Vehicle {1}", <Car size={13} aria-hidden="true" />, carText)}</p>
            <p data-testid="trip-payment">{trn("{0} Payment {1} · {2}", <Banknote size={13} aria-hidden="true" />, statusLabel(payment), cashTrip ? tr("Cash") : tr("In the app"))}</p>
            <p data-testid="trip-rating">{trn("{0} Rating {1}", <Star size={13} aria-hidden="true" />, ratingLabel(trip))}</p>
            <p data-testid="trip-pin">{trn("PIN verified {0}", facts?.pin ? (facts.pin.verified ? tr("Yes") : tr("Not yet")) : live ? tr("No PIN for this trip") : pinVerified(trip.id))}</p>
          </div>
        </Section>
      </div>

      <Section id="offers" title={tr("Offer log")} icon={<Radar size={16} />} testId="trip-offer-log" wide>
        {offerSteps.length ? (
          <ol className="op-offer-log" aria-label={tr("Offer log")}>
            {offerSteps.map((step, index) => (
              <li key={`${step.at}-${index}`} className={step.kind}>
                <time>{timeSec(step.at)}</time>
                <b>{trx(step.title)}</b>
                <span>{trx(step.detail)}</span>
              </li>
            ))}
          </ol>
        ) : <p className="dx-calm">{tr("No offer was sent for this trip.")}</p>}
        <p className="op-help">{tr("One line per step: Scheduled rides, Home popup, Exclusive (to whom and the answer), Radar (how many saw it), who tried to take it, who won and who got “No longer available”.")}</p>
      </Section>

      <Section id="assign" title={tr("Assign a driver")} icon={<Radar size={16} />} testId="trip-assign" wide>
        {isLocked(trip.status) && dispatchOffers.data?.lockedTo ? (
          <p className="as-locked" role="status">{trn("{0} Assigned to {1}. The assignment is locked.", <Lock size={14} aria-hidden="true" />, <b>{dispatchOffers.data.lockedTo.driverName}</b>)}</p>
        ) : canAssignTrip(trip.status) ? (
          <p className="op-help">{trn("The rider sees “Searching”. See the active drivers near the pickup to send an exclusive offer to one, or a radar group of up to 10.{0}", can(role, "trips.intervene") ? <> <NearbyButton tripId={trip.id} rider={trip.name} /></> : null)}</p>
        ) : <p className="dx-calm">{tr("Assigning is open only while the trip is requested, searching or offered.")}</p>}
        {dispatchOffers.data && canAssignTrip(trip.status) ? <DriverBonusBox trip={{ id: trip.id, zoneId: trip.zoneId, status: trip.status }} view={dispatchOffers.data} canAct={can(role, "trips.intervene")} onDone={(text) => { setNotice(text); void dispatchOffers.refetch(); }} /> : null}
        {dispatchOffers.data?.offers.length ? <OffersSection view={dispatchOffers.data} now={clock} /> : null}
      </Section>

      <Section id="route" title={tr("Route")} icon={<RouteIcon size={16} />} testId="trip-route" wide>
        <div className="op-route-grid">
          <MapPanel title={tr("Map")} note={<span className="op-legend">{trn("{0} Ride {1} Driver to pickup {2} Pickup {3} Stop {4} Drop-off", <i className="ride" />, <i className="approach" />, <i className="pickup" />, <i className="stop" />, <i className="dropoff" />)}</span>}>
            <RouteMap stops={route.stops} path={route.path} approach={facts ? approachOf(facts) : trip.driverId ? route.approach : []} points={facts ? driverPointOf(facts, driver?.name ?? own?.firstName ?? tr("Driver")) : []} driven={trace?.line ?? []} label={tr("Route of trip {0}", [trip.id])} />
          </MapPanel>
          {/* BQ-A08 (owner "Road route + driven line"): the car's real driven line next to the planned route. */}
          {trace ? <p className="op-help" data-testid="trip-trace-state" data-trace={trace.state}><span className="op-legend">{trn("{0} Driven (GPS) {1} Planned", <i className="driven" />, <i className="ride" />)}</span> {traceLine(trace)}</p> : null}
          <div>
            <ol className="op-stops" data-testid="trip-stops">
              {route.stops.map((stop, index) => {
                // v0.18.108 (job C9b, contract.json#autoArrive.stops): the server's visit of this middle stop (route.stops
                // starts with the pickup, so stop i of the trip is index i + 1). Shown as sent, never worked out here.
                const visit = stop.kind === "stop" ? facts?.stopVisits?.[index - 1] ?? null : null;
                return (
                  <li key={`${stop.kind}-${index}`} className={stop.kind}><i aria-hidden="true" />{stop.kind === "pickup" ? tr("Pickup") : stop.kind === "dropoff" ? tr("Drop-off") : tr("Stop")} · {trx(stop.label)}
                    {visit ? (
                      <small className="op-stop-visit">
                        <span data-testid="trip-stop-arrived">{tr("Arrived {0}", [time(visit.arrivedAt)])}{visit.arrivedBy ? ` · ${visit.arrivedBy === "auto" ? tr("automatic") : tr("tapped")}` : ""}</span>
                        {visit.leftAt ? <> · <span data-testid="trip-stop-left">{tr("Left {0}", [time(visit.leftAt)])}</span></> : null}
                        {visit.awaySince ? <> · <span data-testid="trip-stop-away">{tr("Waiting stopped: driver away since {0}", [time(visit.awaySince)])}</span></> : null}
                        {visit.pauseCount ? <> · <span data-testid="trip-stop-paused">{tr("Stopped in all: {0} min ({1} times)", [stoppedMinutes(visit), visit.pauseCount])}</span></> : null}
                      </small>
                    ) : null}
                  </li>
                );
              })}
            </ol>
            <dl className="op-facts" data-testid="trip-route-facts">
              {eta ? (
                <>
                  <div><dt>{eta.target === "dropoff" ? tr("To the drop-off") : tr("To the pickup")}</dt><dd data-testid="trip-eta" className={etaStale ? "op-eta stale" : undefined}>{etaLine({ ...eta, etaSeconds: agedEtaSeconds(eta, clock) }, uiLocale())}{etaStale ? ` · ${tr("old position")}` : ""}{eta.source === "estimate" ? ` · ${tr("estimate")}` : ""}</dd></div>
                  <div><dt>{tr("Distance")}</dt><dd>{formatDistance(eta.distanceMeters, uiLocale())}</dd></div>
                </>
              ) : (
                <>
                  <div><dt>{tr("Distance")}</dt><dd>{Number.isFinite(route.km) ? trn("{0} km", route.km) : <NotConnected />}</dd></div>
                  <div><dt>{tr("Ride time")}</dt><dd>{Number.isFinite(route.minutes) ? trn("{0} min", route.minutes) : <NotConnected />}</dd></div>
                </>
              )}
              {facts && isLiveWithDriver(trip.status, trip.driverId, facts?.kind) && !facts.driverLocation ? <div><dt>{tr("Driver")}</dt><dd>{tr("No position yet")}</dd></div> : null}
              <div><dt>{tr("Stops")}</dt><dd>{route.stops.length - 2}</dd></div>
            </dl>
          </div>
        </div>
      </Section>

      <div className="op-trip-grid">
        <Section id="fare" title={tr("How the price was made · rule {0}", [trx(fare.ruleVersion)])} icon={<ListOrdered size={16} />} testId="trip-fare">
          {fare.live ? (
            <ul className="op-lines" data-testid="trip-fare-lines">
              {fare.lines.length ? fare.lines.map((line) => <li key={line.code}><span>{fareLineLabel(line.code)}</span><b>{legacyMoney(line.amountMinor)}</b></li>) : <li><span>{tr("Fare lines")}</span><b><NotConnected /></b></li>}
              <li className="total"><span>{trn("Charged {0}", legacyMoney(fare.chargedOre))}</span></li>
            </ul>
          ) : <ul className="op-lines">
            <li><span>{tr("Pickup")}</span><b>{legacyMoney(fare.pickupOre)}</b></li>
            <li><span>{trn("{0} km × {1}", fare.km, legacyMoney(fare.perKmOre))}</span><b>{legacyMoney(fare.km * fare.perKmOre)}</b></li>
            <li><span>{trn("{0} min × {1}", fare.minutes, legacyMoney(fare.perMinOre))}</span><b>{legacyMoney(fare.minutes * fare.perMinOre)}</b></li>
            <li><span>{trn("Waiting time charged: {0} min · {1}", fare.waitingMin, legacyMoney(fare.waitingOre))}</span></li>
            <li><span>{fare.appliedMin ? tr("Minimum {0} applied", [legacyMoney(fare.minimumOre)]) : tr("Minimum not applied")}</span></li>
            <li className="total"><span>{trn("Charged {0}", legacyMoney(fare.chargedOre))}</span></li>
          </ul>}
        </Section>
        <Section id="split" title={tr("Who gets what")} icon={<Banknote size={16} />}>
          <SplitView split={split} money={money} />
          {cancelFacts ? (
            <div className="op-cash" data-testid="trip-cancel-fee">
              <b>{trn("{0} Cancel fee", <Coins size={13} aria-hidden="true" />)}</b>
              {cancelFacts.feeMinor !== null ? (
                <dl className="op-split-lines">
                  <div><dt>{feeKind === "no_show" ? tr("No-show fee") : tr("Cancel fee")}</dt><dd>{liveMoney(cancelFacts.feeMinor)}</dd></div>
                  <div><dt>{tr("State")}</dt><dd data-testid="trip-fee-status">{cancelFacts.refundedToWallet ? tr("Refunded to the rider's wallet") : feeStatusText || <NotConnected />}</dd></div>
                  {cancelFacts.driverShareMinor !== null ? <div className="plus"><dt>{tr("Driver gets")}</dt><dd>{liveMoney(cancelFacts.driverShareMinor)}</dd></div> : null}
                </dl>
              ) : <p className="op-help">{tr("No fee.")}</p>}
              {cancelFacts.reversal ? (
                <p className="op-help" data-testid="trip-no-show-reversal">{tr("Reversed {0} by {1}: {2}", [time(cancelFacts.reversal.at), cancelFacts.reversal.by ?? "—", cancelFacts.reversal.reason ?? "—"])}{cancelFacts.reversal.driverShareTakenBack ? ` · ${tr("driver's share taken back")}` : ` · ${cancelFacts.driverShareMinor ? tr("driver keeps their share") : tr(NO_DRIVER_SHARE)}`}</p>
              ) : null}
              {live && trip.status === "no_show" && !cancelFacts.reversal && can(role, "trips.intervene") ? (
                <ReverseNoShowButton tripId={trip.id} zoneId={trip.zoneId} driverShareMinor={cancelFacts.driverShareMinor} onDone={(message) => { setNotice(message); void dispatchOffers.refetch(); void trips.refetch(); }} />
              ) : null}
              {live && canWaiveFee(cancelFacts) && can(role, "trips.intervene") ? (
                <CommandButton command="admin.trip.waiveFee" className="dash-btn small ghost" targetId={trip.id} scope={trip.zoneId} confirmTarget={false} before={feeStatus ?? "fee"} after="waived" onDone={() => { setNotice(tr("Fee waived. The rider owes nothing for this trip.")); void dispatchOffers.refetch(); void trips.refetch(); }}>{tr("Waive the fee")}</CommandButton>
              ) : null}
            </div>
          ) : null}
          {facts?.waiting ? (
            <dl className="op-split-lines" data-testid="trip-waiting-facts">
              <div><dt>{tr("Driver arrived")}</dt><dd>{time(facts.waiting.arrivedAt)}{facts.waiting.arrivedBy ? ` · ${facts.waiting.arrivedBy === "auto" ? tr("automatic") : tr("tapped")}` : ""}</dd></div>
              {facts.waiting.awaySince ? <div><dt>{tr("Waiting stopped")}</dt><dd data-testid="trip-wait-away">{tr("driver away since {0}", [time(facts.waiting.awaySince)])}</dd></div> : null}
              {facts.waiting.pauseCount ? <div><dt>{tr("Stopped in all")}</dt><dd data-testid="trip-wait-paused">{trn("{0} min ({1} times)", Math.ceil((facts.waiting.pausedSeconds ?? 0) / 60), facts.waiting.pauseCount)}</dd></div> : null}
              {facts.waiting.waitFrom ? <div><dt>{tr("Free waiting from")}</dt><dd data-testid="trip-wait-from">{time(facts.waiting.waitFrom)}</dd></div> : null}
              <div><dt>{tr("Free until")}</dt><dd>{time(facts.waiting.freeUntil)}</dd></div>
              {facts.waiting.chargedSoFarMinor !== null ? <div><dt>{tr("Waiting charged so far")}</dt><dd>{liveMoney(facts.waiting.chargedSoFarMinor)}</dd></div> : null}
              {facts.waiting.freeWaitMin !== null && facts.waiting.noShowAfterMin !== null ? <div><dt>{tr("Free wait, then no-show after")}</dt><dd>{trn("{0} min · {1} min", facts.waiting.freeWaitMin, facts.waiting.noShowAfterMin)}</dd></div> : null}
              {facts.waiting.rules.length ? <div><dt>{tr("Rule applied")}</dt><dd data-testid="trip-waiting-rules">{facts.waiting.rules.map(waitingRuleLabel).join(", ")}</dd></div> : null}
              {facts.waiting.paidMinutes !== null ? <div><dt>{tr("Paid waiting")}</dt><dd data-testid="trip-paid-minutes">{trn("{0} min", facts.waiting.paidMinutes)}</dd></div> : null}
              {facts.waiting.noShowFeeMinor !== null ? <div><dt>{tr("No-show fee")}</dt><dd>{liveMoney(facts.waiting.noShowFeeMinor)}{facts.waiting.noShowDriverShareMinor !== null ? ` · ${tr("driver gets {0}", [liveMoney(facts.waiting.noShowDriverShareMinor)])}` : ""}</dd></div> : null}
            </dl>
          ) : null}
          {facts?.upgrade ? (
            <div className="op-cash" data-testid="trip-upgrade-box">
              {/* v0.18.186 (contract.json#upgradeWhileSearching.admin): the rider upgraded while searching. */}
              <b>{tr("Upgraded while searching")}</b>
              <dl className="op-split-lines">
                <div><dt>{tr("From → to")}</dt><dd data-testid="trip-upgrade">{`${categoryLabel(facts.upgrade.fromCategoryId)} → ${categoryLabel(facts.upgrade.toCategoryId)}`}</dd></div>
                <div><dt>{tr("Time")}</dt><dd>{new Date(facts.upgrade.at).toLocaleString()}</dd></div>
              </dl>
            </div>
          ) : null}
          {facts?.pin ? (
            <div className="op-cash" data-testid="trip-pin-box">
              <b>{trn("{0} Rider PIN", <Lock size={13} aria-hidden="true" />)}</b>
              <dl className="op-split-lines">
                <div><dt>{tr("Code")}</dt><dd data-testid="trip-pin-code">{facts.pin.code ?? "—"}</dd></div>
                <div><dt>{tr("Entered by the driver")}</dt><dd>{facts.pin.verified ? tr("Yes") : tr("Not yet")}</dd></div>
                {/* v0.18.175 (contract.json#pinPerZone.pinSource): why this trip needs a PIN. */}
                <div><dt>{tr("Why")}</dt><dd data-testid="trip-pin-source">{facts.pin.source === "rider" ? tr("Rider's choice") : facts.pin.source === "both" ? tr("Both") : tr("Zone")}</dd></div>
                {facts.pin.attempts !== null ? <div><dt>{tr("Wrong tries")}</dt><dd>{facts.pin.attempts}</dd></div> : null}
                {facts.pin.blocked ? <div><dt>{tr("State")}</dt><dd data-testid="trip-pin-blocked">{tr("Blocked after too many wrong codes")}</dd></div> : null}
              </dl>
              {live && facts.pin.blocked && can(role, "trips.intervene") ? (
                <CommandButton command="admin.trip.pinUnlock" className="dash-btn small ghost" targetId={trip.id} scope={trip.zoneId} confirmTarget={false} entityState={trip.status} shown={liveTripOf(trip)?.shown} before="blocked" after="unlocked" onDone={(result) => { setNotice(result?.message ?? tr("PIN unlocked. The driver can enter the code again.")); void dispatchOffers.refetch(); void trips.refetch(); }}>{tr("Unlock PIN")}</CommandButton>
              ) : null}
              <p className="op-help">{tr("Read the code to the driver only when you have checked who is calling.")}</p>
            </div>
          ) : null}
          {facts?.terms ? (
            <div className="op-cash" data-testid="trip-terms">
              <b>{trn("{0} Rules this trip is charged by", <ListOrdered size={13} aria-hidden="true" />)}</b>
              <dl className="op-split-lines">
                {/* A1 (v0.18.85 waitingPriceShown, owner 2026-11-02 driver-g6.md:96): the rider's price incl. the app fee, and the driver's. */}
                <div><dt>{tr("Free wait, then per minute")}</dt><dd data-testid="trip-terms-wait">{facts.terms.waitPerMinShownMinor !== null ? trn("{0} min · {1}/min incl. app fee · driver gets {2}/min", facts.terms.freeWaitMin, liveMoney(facts.terms.waitPerMinShownMinor), liveMoney(facts.terms.waitPerMinMinor)) : trn("{0} min · {1}/min", facts.terms.freeWaitMin, liveMoney(facts.terms.waitPerMinMinor))}</dd></div>
                <div><dt>{tr("No-show")}</dt><dd>{trn("after {0} min · {1} (driver gets {2}%)", facts.terms.noShowAfterMin, liveMoney(facts.terms.noShowFeeMinor), facts.terms.noShowDriverSharePct)}</dd></div>
                <div><dt>{tr("Rider cancel")}</dt><dd>{facts.terms.cancelFreeMin !== null ? trn("free {0} min after accept · driver gets {1}% of a fee", facts.terms.cancelFreeMin, facts.terms.cancelDriverSharePct) : tr("no fee rule")}</dd></div>
                <div><dt>{tr("Cancel after the driver arrived")}</dt><dd data-testid="trip-terms-cancel-arrived">{cancelAfterArrivedText(facts.kind, facts.terms.cancelAfterArrivedIsNoShow)}</dd></div>
                <div><dt>{tr("Pickup move")}</dt><dd>{trn("up to {0} m", facts.terms.maxPickupMoveMeters)}</dd></div>
              </dl>
            </div>
          ) : null}
          {cashTrip ? (
            <div className="op-cash" data-testid="trip-cash">
              <b>{trn("{0} Cash trip", <Coins size={13} aria-hidden="true" />)}</b>
              {cash ? (
                <>
                  <dl className="op-split-lines">
                    {/* A29 round 2 (M1): live = finish.cashToCollect, what is LEFT to collect (contract priceDisplay.owedToMovera). */}
                    <div><dt>{split.live ? tr("Cash to collect") : tr("Cash collected by driver")}</dt><dd>{money(cash.collected)}</dd></div>
                    {/* BQ-A29: on live the driver's balance is the server's owedToMovera, shown once in "Who gets what" above
                        (split-driver-balance); the demo keeps its own line. */}
                    {split.live ? null : <div className="minus"><dt>{tr("Owed to Movera")}</dt><dd>{money(cash.owed)}</dd></div>}
                  </dl>
                  {split.live ? null : <p className="op-help">{trn("The owed amount is taken from the driver's next payout. {0}", <Link to="/payouts">{tr("Payouts")}</Link>)}</p>}
                </>
              ) : <p className="op-help">{tr("The driver collects the fare in cash at the drop-off.")}</p>}
            </div>
          ) : null}
        </Section>
      </div>

      <Section id="chat" title={tr("Chat and calls")} icon={<MessagesSquare size={16} />} wide>
        {/* v0.18.5 (owner G9): live, the trip's chat from the server (admins only; the apps keep no copy). */}
        {live ? <LiveTripChat tripId={trip.id} status={trip.status} hadDriver={Boolean(trip.driverId)} riderName={trip.name || tr("Rider")} driverName={driver?.name || own?.firstName || tr("Driver")} /> : <ChatCalls chat={chat} calls={calls} revealed={revealed} allowed={allowed} reveal={reveal} country={country} riderName={trip.name} driverName={driver?.name ?? "The driver"} />}
        {/* v0.18.43 §64 (fix job 10): never match this rider and driver again (Support only undoes). */}
        {live ? <LiveBlockPair tripId={trip.id} hasDriver={Boolean(trip.driverId)} /> : null}
      </Section>

      <Section id="waybill" title={tr("Waybill")} icon={<FileText size={16} />} testId="trip-waybill" wide>
        <dl className="waybill op-waybill">
          {Object.entries({
            "Trip": sheet.tripId,
            "Status": sheet.status,
            "Issued at": sheet.issuedAt,
            "Fare": sheet.fare,
            "Service": sheet.service,
            "Rider": sheet.riderName,
            "Pickup": sheet.pickup,
            "Drop-off": sheet.dropoff,
            "Source": trx(sheet.source),
            "Driver": sheet.driverName || tr("None assigned"),
            "Vehicle": sheet.vehicle || tr("None assigned"),
            "Licence plate": sheet.plate || tr("None assigned"),
            "Passenger capacity": sheet.seats,
          }).map(([label, value]) => (
            <div key={label}>
              <dt>{trx(label)}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
      </Section>

      <Section id="actions" title={tr("Actions")} icon={<Wrench size={16} />} wide>
        <h4 className="op-sub">{tr("Admin actions")}</h4>
        {live ? <LiveTripTools tripId={trip.id} facts={facts} hasDriver={Boolean(trip.driverId)} checks={asRideChecks(rideCheckRows.data)} /> : null}
        {live ? <LiveTripMoney tripId={trip.id} /> : null}
        {/* v0.18.226 P1b (contract.json#sellerDetails.invoice.status): the ride's invoice panel. */}
        {live ? <LiveTripInvoice tripId={trip.id} /> : null}
        <AdminActions trip={trip} ops={ops} split={split} money={money} country={country} riderId={riderId} onNotice={setNotice} />
        {ops.settings.actions.price || ops.settings.actions.refund ? (
          <div className="op-live">
            <h4 className="op-sub">{trn("Live trip controls {0}", <small>{tr("cancel, offer, reassign, no-show, complete, fare, waiting time and full refund")}</small>)}</h4>
            <div className="op-live-body" data-testid="trip-actions">

              <p data-testid="cancel-block">{cancelWhy ?? tr("Cancel is allowed in this state.")}</p>
              {cancelWhy ? (
                <button data-command="admin.trip.cancel" className="secondary-btn" type="button" disabled title={cancelWhy}>{tr("Cancel trip")}</button>
              ) : (
                // Q27: one dialog, the cancel reason code (none preselected, A-O1) and an optional note.
                <CommandButton
                  command="admin.trip.cancel"
                  className="secondary-btn"
                  targetId={trip.id}
                  confirmTarget={false}
                  entityState={trip.status}
                  shown={liveTripOf(trip)?.shown}
                  scope={trip.zoneId}
                  collection="trips"
                  before={trip.status}
                  after="cancelled_by_admin"
                  patch={{ status: "cancelled_by_admin", previousStatus: trip.status }}
                  reasonChoices={adminReasons.map((item) => ({ value: item.code, label: cancelReasonLabel(item.title, currentLanguage()) || cancelReasonLabel(item.title, "en") || item.code, audit: cancelReasonLabel(item.title, "en") || item.code }))}
                  reasonField="cancelReasonCode"
                  reasonLabel={tr("Cancel reason")}
                  storeReason
                >{tr("Cancel trip")}</CommandButton>
              )}

              <label>{trn("Eligible driver{0}", <select
                  aria-label={tr("Eligible driver")}
                  value={chosen}
                  onChange={(event) => setDriverId(event.target.value)}
                  disabled={eligible.length === 0 || !!offerWhy}
                >
                  {eligible.length === 0 ? <option value="">{tr("No eligible driver")}</option> : null}
                  {eligible.map((item) => (
                    <option key={item.id} value={item.id}>{item.name} · {item.id}</option>
                  ))}
                </select>)}</label>

              <p data-testid="offer-block">{offerWhy ?? tr("Offer is allowed in this state. The driver gets an Assigned by Movera offer and still has to accept.")}</p>
              {offerWhy ? (
                <button data-command="admin.trip.assign" className="secondary-btn" type="button" disabled title={offerWhy}>{tr("Offer to driver")}</button>
              ) : (
                // A real exclusive offer (the assign tool): an offer record with the money added for the driver and
                // its countdown, shown in the offers above; the trip gets its driver only when the driver accepts.
                <CommandButton
                  command="admin.trip.assign"
                  className="secondary-btn"
                  targetId={trip.id}
                  confirmTarget={false}
                  entityState={trip.status}
                  shown={liveTripOf(trip)?.shown}
                  scope={trip.zoneId}
                  collection="trips"
                  before={trip.status}
                  after={`exclusive offer to ${chosen}`}
                  patch={{ status: "offered" }}
                  value={{ driverId: chosen }}
                >{tr("Offer to driver")}</CommandButton>
              )}

              <p data-testid="reassign-block">{reassignHelp(trip.status, facts?.kind)}</p>
              {reassignWhy ? (
                <button data-command="admin.trip.reassign" className="secondary-btn" type="button" disabled title={reassignWhy}>{tr("Reassign")}</button>
              ) : (
                <CommandButton
                  command="admin.trip.reassign"
                  className="secondary-btn"
                  targetId={trip.id}
                  confirmTarget={false}
                  entityState={trip.status}
                  shown={liveTripOf(trip)?.shown}
                  scope={trip.zoneId}
                  collection="trips"
                  before={trip.driverId ?? "none"}
                  after={reassignTarget(trip.status, facts?.kind)}
                  patch={{ driverId: null, status: reassignTarget(trip.status, facts?.kind), previousStatus: trip.status }}
                >{tr("Reassign")}</CommandButton>
              )}

              <p data-testid="noshow-block">{noShowWhy ?? tr("No-show ends the trip as no_show. The no-show fee follows the zone's waiting rules.")}</p>
              {noShowWhy ? (
                <button data-command="admin.trip.noShow" className="secondary-btn" type="button" disabled title={noShowWhy}>{tr("Mark rider no-show")}</button>
              ) : (
                <CommandButton
                  command="admin.trip.noShow"
                  className="secondary-btn"
                  targetId={trip.id}
                  entityState={trip.status}
                  shown={liveTripOf(trip)?.shown}
                  scope={trip.zoneId}
                  collection="trips"
                  before={trip.status}
                  after="no_show"
                  patch={{ status: "no_show", previousStatus: trip.status, cancelReasonCode: "rider_no_show" }}
                  storeReason
                >{tr("Mark rider no-show")}</CommandButton>
              )}

              <p data-testid="complete-block">{completeWhy ?? tr("Complete ends a stuck trip as completed with the current fare.")}</p>
              {completeWhy ? (
                <button data-command="admin.trip.complete" className="secondary-btn" type="button" disabled title={completeWhy}>{tr("Complete trip")}</button>
              ) : (
                <CommandButton
                  command="admin.trip.complete"
                  className="secondary-btn"
                  targetId={trip.id}
                  entityState={trip.status}
                  shown={liveTripOf(trip)?.shown}
                  scope={trip.zoneId}
                  collection="trips"
                  before={trip.status}
                  after="completed"
                  patch={{ status: "completed", previousStatus: trip.status }}
                >{tr("Complete trip")}</CommandButton>
              )}

              <div className="field-grid">
                {payBox === "set" ? <label>{trn("Driver pay{0}", <input
                    aria-label={tr("Driver pay")}
                    inputMode="decimal"
                    placeholder={payNow !== null ? liveMoney(payNow) : "0"}
                    value={driverPayInput}
                    onInput={driverPaySent.touched}
                    onChange={(event) => driverPaySent.type(event.target.value)}
                  />)}</label> : null}
                <label>{trn("Waiting minutes{0}", <input
                    aria-label={tr("Waiting minutes")}
                    type="text"
                    inputMode="numeric"
                    value={waitingInput ?? (Number.isFinite(fare.waitingMin) ? String(fare.waitingMin) : "")}
                    onInput={waitingSent.touched}
                    onChange={(event) => waitingSent.type(event.target.value)}
                    onBlur={() => { if (waitingInput?.trim() === "") waitingSent.type(null); }}
                  />)}</label>
              </div>

              {payBox === "set" ? <>
              <p data-testid="adjust-block">
                {payNow !== null ? <>{tr("Driver's pay now: {0}", [liveMoney(payNow)])}. </> : null}
                {tr("The rider pays the same price as booked. The tip stays on top. Waiting or stops added later are added to this pay.")}
                {adjustWhy ? <> {adjustWhy}</> : null}
              </p>
              {adjustWhy ? (
                <button data-command="admin.trip.adjust" className="secondary-btn" type="button" disabled title={adjustWhy}>{tr("Save driver pay")}</button>
              ) : (
                <CommandButton
                  command="admin.trip.adjust"
                  className="secondary-btn"
                  targetId={trip.id}
                  confirmTarget={false}
                  entityState={trip.status}
                  shown={liveTripOf(trip)?.shown}
                  scope={trip.zoneId}
                  collection="trips"
                  before={payNow !== null ? liveMoney(payNow) : "—"}
                  after={liveMoney(driverPayMinor ?? 0)}
                  patch={{ driverPayMinor }}
                  // Only the text that was sent is taken away: what the admin types meanwhile stays whole.
                  onDone={driverPaySent.taken}
                >{tr("Save driver pay")}</CommandButton>
              )}
              </> : null}

              <p data-testid="waiting-block">{waitingWhy ?? tr("Waiting time can be corrected in this state.")}</p>
              {waitingWhy ? (
                <button data-command="admin.trip.waiting" className="secondary-btn" type="button" disabled title={waitingWhy}>{tr("Save waiting time")}</button>
              ) : (
                <CommandButton
                  command="admin.trip.waiting"
                  className="secondary-btn"
                  targetId={trip.id}
                  confirmTarget={false}
                  entityState={trip.status}
                  shown={liveTripOf(trip)?.shown}
                  scope={trip.zoneId}
                  collection="trips"
                  before={`${fare.waitingMin} min`}
                  after={`${waitingAttempt.minutes} min`}
                  patch={{ waitingMin: waitingAttempt.minutes }}
                  onDone={waitingSent.taken}
                >{tr("Save waiting time")}</CommandButton>
              )}

              <p data-testid="refund-block">{refundWhy ?? tr("Refund is allowed. The captured terminal payment can be returned.")}</p>
              {refundWhy ? (
                <button data-command="admin.trip.refund" className="secondary-btn" type="button" disabled title={refundWhy}>{tr("Refund")}</button>
              ) : liveRefund ? (
                <button data-command="admin.trip.refund" className="secondary-btn" type="button" disabled={!can(role, "payments.refund")} onClick={liveRefund.open}>{tr("Refund")}</button>
              ) : (
                <CommandButton
                  command="admin.trip.refund"
                  className="secondary-btn"
                  targetId={trip.id}
                  entityState={trip.status}
                  scope={trip.zoneId}
                  collection="trips"
                  before={payment}
                  after="refunded"
                  patch={{ kind: "refunded" }}
                  storeReason
                >{tr("Refund")}</CommandButton>
              )}
            </div>
          </div>
        ) : null}
        {liveRefund?.dialog}
      </Section>

      <Section id="history" title={tr("Who did what")} icon={<History size={16} />} wide>
        {entries.length ? (
          <ul className="op-history" aria-label={tr("Admin work on this trip")}>
            {entries.map((entry) => (
              <li key={entry.id}><time>{zoneTimeLabel(entry.at, trip.zoneId)}</time><b>{auditActorName(entry.actorId, team)}</b><span>{entryLine(entry, money)}</span></li>
            ))}
          </ul>
        ) : null}
        <h4 className="op-sub">{trn("{0} Intervention audit", <ShieldCheck size={13} aria-hidden="true" />)}</h4>
        {tripAudits.length === 0 ? (
          <p className="state-line">{tr("No audited admin intervention on this trip yet.")}</p>
        ) : (
          <ul aria-label={tr("Trip intervention audit")} className="op-history">
            {tripAudits.map((item) => (
              <li key={item.id}><time dateTime={item.at}>{zoneTimeLabel(item.at, trip.zoneId)}</time><b>{auditActorName(item.actorId, team)}</b><span>{auditActionText(item.action)} · {auditResultText(item.result)}{item.reason ? <> · {trx(item.reason)}</> : null}</span></li>
            ))}
          </ul>
        )}
        <p className="op-help">{trn("{0} Every action here is also in Reports → Admin work, with the admin's name.", <MapPinned size={12} aria-hidden="true" />)}</p>
      </Section>
    </div>
  );
}

/** v0.18.8 (G6, contract.json#arrivedWaiting.rules.texts): the applied waiting rule in the panel's language. */
function waitingRuleLabel(id: string): string {
  if (id === "airport") return tr("Airport pickup");
  if (id === "scheduled") return tr("Booked ride");
  if (id === "event") return tr("Event pickup");
  if (id === "far_pickup") return tr("Far pickup");
  return tr("Other rule");
}
