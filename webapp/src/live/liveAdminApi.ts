import { emptyReservationBook, type ReservationBook } from "../reservations/book.ts";
/**
 * The demo pages against the Movera server: an AdminApi that the demo screens read and write unchanged. The
 * collections the server already serves (drivers, fleets, fleet owners, vehicles, trips, trip offers) come from it,
 * mapped to the demo record shape; every other collection is empty and every other slice keeps the page's own
 * starting value, so the page looks as in the demo with a "Not connected yet" marker (src/live/connection.ts).
 * Commands the server has (driver status, vehicle review, full refund) go to it; any other command is refused.
 */
import { setDriverAddress, setDriverCountry } from "./driverCountry.ts";
import { latestReservations, reservationCall, reservationsPath, type ServerReservation } from "./reservations.ts";
import { catalogFor } from "../data/catalog.ts";
import { CURRENCY, TIME_ZONE } from "../domain/contract.ts";
import { isCurrency } from "../domain/money.ts";
import { MARKETS, marketOfZone } from "../markets/markets.ts";
import { NO_FILTER, zoneFilterOf, type ZoneFilter } from "./zoneFilter.ts";

/** v0.18.9 (G7): trip page commands and their server step (POST /admin/trips/{tripId}/{step}). */
const TRIP_STEPS: Record<string, string> = { "admin.trip.cancel": "cancel", "admin.trip.reassign": "reassign", "admin.trip.noShow": "no-show", "admin.trip.complete": "complete", "admin.trip.adjust": "adjust", "admin.trip.waiting": "adjust" };
const TRIP_STEP_DONE: Record<string, string> = { "admin.trip.cancel": "Trip cancelled.", "admin.trip.reassign": "The trip is looking for a new driver.", "admin.trip.noShow": "Marked as a no-show.", "admin.trip.complete": "Trip completed.", "admin.trip.adjust": "Driver pay saved. The rider pays the same.", "admin.trip.waiting": "Waiting time saved." };

export { zoneFilterOf, type ZoneFilter };
import type { AdminApi, AuditQuery, CommandInput, CommandResult } from "../api/create.ts";
import type { TripOffersView } from "../api/dispatchSim.ts";
import { ApiError } from "../api/httpClient.ts";
import { biometricCommand } from "./biometricCommands.ts";
import { radarRepeatOf, toolRefusal, type RadarZoneSend } from "./dispatchTools.ts";
import { rememberSendTarget, sendTarget, setActiveRadarSend } from "../dispatch/radarSends.ts";
import type { ApprovalRow, DemoRecord, ZoneScope } from "../api/seed.ts";
import type { LiveClient } from "./session.ts";
import { ZONED_LISTS, createCarZoneReads } from "./carZones.ts";
import { LIST_PAGE, PAGE_LIMIT, all, paged, readUncounted, type ListCounting } from "./listPages.ts";
export { LIST_PAGE };
import { DUE_PAYOUTS_LIST, LIVE_PAGE, createListReaders } from "./listReaders.ts";
export { DUE_PAYOUTS_LIST, LIVE_PAGE };
import { PAYOUT_BY_ID_LIST } from "./payoutById.ts";
import { LIVE_CARD_LIST } from "../dashboard/liveCard.ts";
import { ridersOnlineRecords } from "../dashboard/riders.ts";
import { zoneSupplyRecords } from "../dashboard/insights.ts";
import type { AdminRating, TripTrace, SupportTicket, Approval, AuditEntry, Driver, Fleet, LiveDriverList, LiveDriverRow, LiveMoney, NearbyDriver, Page, Payment, RefundPayout, RideCheckRow, Rider, Trip, TripOffer, Vehicle } from "./types.ts";

/** route-eta-2026-12-01: GET /admin/trips/{id} road lines (contract 0.18.194; the copied Trip type predates them). */
import { alertCall, bookFromServer, shownCountry, type AlertBookState } from "./liveAlerts.ts";
import { ALERTS_KEY, normalizeAlertBook } from "../alerts/engine.ts";
import { INCIDENT_OPS_KEY, emptyIncidentOps } from "../safety/cases.ts";
import { REVIEW_OPS_KEY, emptyReviewOps, type ReviewOps } from "../growth/reviews.ts";
import { INCIDENT_BY_ID_LIST, INCIDENTS_OF_DRIVER_LIST, INCIDENTS_OF_RIDER_LIST, INCIDENTS_OF_TRIP_LIST, OPEN_INCIDENTS_LIST, OPEN_INCIDENT_STATUSES, bookFrom, incidentRecord, isIncidentList, nudgeIncidentFeed, type ServerIncident } from "./incidents.ts";
export { ALL_INCIDENTS_LIST, INCIDENT_BY_ID_LIST, INCIDENTS_OF_TRIP_LIST, OPEN_INCIDENTS_LIST } from "./incidents.ts";
import { readPersonIncidents, type PersonFilterMemo } from "./incidentsByPerson.ts";
import { readWaitingTrips, type ScheduledBeforeMemo } from "./waitingTrips.ts";
import type { SafetyBook } from "../safety/ops.ts";
import { controlBody, controlValueOf, dispatchControlPath, isPendingApproval, parseControl } from "./dispatchControl.ts";
import { isRefundReason } from "./refundReasons.ts"; // v0.18.226 P1 step 5
import { remember, setLiveData } from "./realData.ts";
import { bonusByKind, commissionBeforeBonus, liveBonusLimits } from "./tripLive.ts";
import { errorText } from "./format.ts";
import { DRIVER_BY_ID_LIST, OPEN_TICKETS_LIST, RIDE_CHECK_ALERTS_LIST, RIDE_CHECKS_OF_TRIP_LIST, WAITING_TRIPS_LIST } from "./listNames.ts";
import { expectedOf, freshRunCard, runChangedText } from "./payoutRunGuard.ts";
import { tr } from "../i18n/index.ts";
import { revealPath, type Revealed } from "./masking.ts";
import { UNLOCK_SIGN_IN_PATH, fullPhone, unlockMessage } from "./unlockSignIn.ts";
import { rideCheckRecords } from "./rideChecks.ts";
import { readServerContract } from "../dispatch/rideCheckServer.ts";
import { FALLBACK_POLL_MS, liveStreamState, tripChangedSince, tripChangeMark } from "./adminEvents.ts";
import { SettingsChanged, createLiveSettings } from "./liveSettings.ts";
import { readDraft, savePublish, standardKey } from "./configDocs.ts";
import { driverPayAdjustBody } from "./moneyGuard.ts";
import { offerTimers, pickupPayOn } from "./offerTimers.ts";

/** Rule 25 (file size): the record mappers and the send notices live in their own files; every name is still exported here. */
export * from "./recordMappers.ts";
export * from "./sendNotices.ts";
import { NOT_CONNECTED, approvalRow, auditRow, driverRecord, fleetRecord, fullName, liveEmptyBook, nearbyRow, ownerRecord, paymentRecord, presenceRecord, ratingRecord, refundPayoutRecord, reservationRecord, riderRecord, ticketRecord, tripFacts, tripRecord, vehicleRecord } from "./recordMappers.ts";
import { clashNotice, moneySendNotice, refreshedNotice, switchedOffNotice, type MoneySendAnswer } from "./sendNotices.ts";
import { moneyOpen, moneyPost, postMaybeMoney } from "./moneyKey.ts";
import { orRideChanged, rideChanged, sameRide, shownTrip } from "./tripShown.ts";
import { noShowReversedText } from "./noShowReversed.ts";
/** Poll cost: an alert trip's both-sides read is kept at most this long, even with no event for it (the stream's fallback pace). */
const ALERT_TRIP_MAX_AGE_MS = FALLBACK_POLL_MS;
/** No-answer checks older than this belong to trips long over (the map shows checks of trips going on now). */
const OPEN_CHECK_WINDOW_MS = 6 * 3_600_000;

const STATUS_COMMANDS: Record<string, string> = {
  "admin.driver.activate": "active",
  "admin.driver.reactivate": "active",
  "admin.driver.onHold": "on_hold",
  "admin.driver.suspend": "suspended",
};

const FLEET_COMMANDS: Record<string, "approved" | "blocked"> = { "admin.fleetOwner.activate": "approved", "admin.fleetOwner.onHold": "blocked" };

const VEHICLE_COMMANDS: Record<string, string> = { "admin.vehicle.activate": "approved", "admin.vehicle.hold": "blocked" };

/** Incidents page commands the server has (contract v0.7.0 §15): Take, Solved, False alarm. */
const INCIDENT_COMMANDS: Record<string, "take" | "resolve" | "dismiss"> = { "admin.safety.take": "take", "admin.safety.resolve": "resolve", "admin.safety.dismiss": "dismiss" };

export function createLiveAdminApi(client: LiveClient): AdminApi {
  setLiveData(true);
  const drivers = new Map<string, Driver>();
  const riders = new Map<string, Rider>();
  const presence = new Map<string, LiveDriverRow>();
  const vehicles = new Map<string, Vehicle>();
  const trips = new Map<string, Trip>();
  const incidents = new Map<string, ServerIncident>();
  const settings = createLiveSettings({ json: (path) => client.json(path), put: (path, body) => client.put(path, body), post: (path, body) => client.post(path, body), del: (path) => client.del(path), serverContract: () => readServerContract(client.baseUrl), adminRole: () => client.admin()?.role ?? null });
  // The api outlives a session (it is made once per client): what was read for one admin is forgotten when they
  // sign out or another admin signs in, so the next admin's first read is the server's, never the last one's lists.
  let settingsAdmin = client.admin()?.adminId ?? null;
  client.subscribe((state) => {
    const adminId = state?.admin.adminId ?? null;
    if (adminId === settingsAdmin) return;
    settingsAdmin = adminId;
    settings.forget();
    bonusRules.clear();
  });
  /**
   * Live test 2026-11-01 (FR showed 20 € / 95 € while the server refused above 18 €): the driver bonus limits come from
   * the document the server enforces them with — the zone's LIVE driver_app_config.driverBonus, else (a zone on its
   * country's standard) the standard's, as GET /admin/config/driver_app_config?zoneId=… gives it with usesStandard.
   * country_rules is not read here any more (its 404 made the panel fall back to the contract defaults silently).
   * Per zone, kept 5 minutes (the trip page re-reads its offers every second). A refusal (403 without settings.read)
   * is kept for the session. Cleared on sign-out / another admin and after any settings publish.
   */
  const bonusRules = new Map<string, { at: number; document: unknown; refused: boolean }>();
  const BONUS_RULES_TTL_MS = 5 * 60_000;
  const bonusRulesReading = new Map<string, Promise<unknown>>();
  function bonusRulesOf(zoneId: string): Promise<unknown> {
    const kept = bonusRules.get(zoneId);
    if (kept && (kept.refused || Date.now() - kept.at < BONUS_RULES_TTL_MS)) return Promise.resolve(kept.document);
    // One read at a time per zone (the offers are re-read every second, the read takes two calls).
    const reading = bonusRulesReading.get(zoneId) ?? readBonusRules(zoneId).finally(() => bonusRulesReading.delete(zoneId));
    bonusRulesReading.set(zoneId, reading);
    return reading;
  }
  async function readBonusRules(zoneId: string): Promise<unknown> {
    try {
      const zone = encodeURIComponent(zoneId);
      // Checker: a zone back on its country's standard keeps old history rows (useStandard deletes only the live
      // document), so ask first whether the zone uses the standard; read its own history only when it does not.
      const draft = await client.json<{ document?: unknown; usesStandard?: boolean; liveVersion?: number }>(`/admin/config/driver_app_config?zoneId=${zone}`).catch((error: unknown) => {
        if (error instanceof ApiError && error.status === 404) return null;
        throw error;
      });
      let document: unknown = null;
      if (draft?.usesStandard === true) {
        document = draft.document ?? null;
      } else if ((draft?.liveVersion ?? 0) > 0) {
        const page = await client.json<{ items?: { document?: unknown }[] }>(`/admin/config/driver_app_config/history?zoneId=${zone}&limit=1`);
        document = page?.items?.[0]?.document ?? null;
      }
      bonusRules.set(zoneId, { at: Date.now(), document, refused: false });
      return document;
    } catch (error) {
      const refused = error instanceof ApiError && error.status === 403;
      bonusRules.set(zoneId, { at: Date.now(), document: null, refused });
      return null;
    }
  }
  // Owner live test 2026-11-01: the drawer said "0 s to accept" — the live view had no timers. Read the zone's live
  // driver and dispatch documents (cached like the bonus rules) and never show 0.
  const zoneDocs = new Map<string, { at: number; document: unknown }>();
  async function zoneDocOf(doc: "driver_app_config" | "dispatch", zoneId: string): Promise<unknown> {
    const key = `${doc}:${zoneId}`;
    const kept = zoneDocs.get(key);
    if (kept && Date.now() - kept.at < BONUS_RULES_TTL_MS) return kept.document;
    // The LIVE document (newest published), what the server sends offers with, not the draft.
    const document = await client.json<{ items?: { document?: unknown }[] }>(`/admin/config/${doc}/history?zoneId=${encodeURIComponent(zoneId)}&limit=1`).then((page) => page?.items?.[0]?.document ?? null, () => null);
    zoneDocs.set(key, { at: Date.now(), document });
    return document;
  }
  async function timersOf(trip: Trip): Promise<{ timers: { exclusiveSeconds: number; radarSeconds: number }; pickupPayOn: { assigned: boolean; radar: boolean } }> {
    const [driverDoc, dispatchDoc] = await Promise.all([zoneDocOf("driver_app_config", trip.zoneId), zoneDocOf("dispatch", trip.zoneId)]);
    // Checker M3: a running radar-zone send counts down its rule's own seconds.
    const send = radarRepeatOf(trip);
    return { timers: offerTimers(driverDoc, dispatchDoc, send?.seconds), pickupPayOn: pickupPayOn(driverDoc, trip.categoryId) };
  }
  let currency: string = CURRENCY;

  const { readDrivers, readRiders, readPresence, readLivePages, readPayouts } = createListReaders(client, drivers, riders, presence);

  // v0.18.161 (adminListFilters.carZones): the vehicles / fleets reads with the zone pick, and the older-server rule (carZones.ts).
  const { scoped, oldCarRows } = createCarZoneReads(client);

  async function readFleets(counting: ListCounting = "keep", filter: ZoneFilter = NO_FILTER): Promise<Fleet[]> {
    return scoped<Fleet>("fleets", "/admin/fleets", filter, counting);
  }

  /** v0.18.161: the fleet's zone is the server's Fleet.zoneId; only an older server's rows fall back to the owner's first zone. */
  async function fleetZones(fleets: Fleet[]): Promise<Map<string, string>> {
    if (fleets.some((fleet) => fleet.zoneId === undefined) && !drivers.size) await readDrivers().catch(() => []);
    return new Map(fleets.map((fleet) => [fleet.fleetId, fleet.zoneId ?? drivers.get(fleet.ownerDriverId)?.zoneIds[0] ?? ""]));
  }

  /** C8 (A15 N10): riders the full riders read did not find (beyond its pages); not read again for them. */
  const riderScanMissed = new Set<string>();

  /** L78-A: whether this server has the incidents driverId / riderId filter (false after one 400 unknown_filter). */
  const personFilter: PersonFilterMemo = {};

  /** A2 (v0.18.83): whether this server has GET /admin/trips scheduledBefore (false after one 400 unknown_filter). */
  const scheduledBeforeFilter: ScheduledBeforeMemo = {};

  /** B1.26b: the server's incidents behind one of the incident lists (see list()). */
  async function readIncidents(name: string, filter: ZoneFilter, signal?: AbortSignal): Promise<ServerIncident[]> {
    if (name === OPEN_INCIDENTS_LIST) return all<ServerIncident>(client, "/admin/incidents", filter, OPEN_INCIDENT_STATUSES.map((status) => ["status", status] as [string, string]));
    if (name === "incidents") return paged<ServerIncident>(client, "incidents", "/admin/incidents", filter, signal);
    if (name.startsWith(INCIDENTS_OF_TRIP_LIST)) {
      const tripId = name.slice(INCIDENTS_OF_TRIP_LIST.length);
      return tripId ? all<ServerIncident>(client, "/admin/incidents", filter, { tripId }) : [];
    }
    // L78-A (v0.18.78): a driver's / rider's cases through the server's person filter (old server: every case, once).
    if (name.startsWith(INCIDENTS_OF_DRIVER_LIST)) return readPersonIncidents(client, "driverId", name.slice(INCIDENTS_OF_DRIVER_LIST.length), filter, personFilter);
    if (name.startsWith(INCIDENTS_OF_RIDER_LIST)) return readPersonIncidents(client, "riderId", name.slice(INCIDENTS_OF_RIDER_LIST.length), filter, personFilter);
    if (name.startsWith(INCIDENT_BY_ID_LIST)) {
      const incidentId = name.slice(INCIDENT_BY_ID_LIST.length);
      if (!incidentId) return [];
      const row = await client.json<ServerIncident>(`/admin/incidents/${encodeURIComponent(incidentId)}`).catch((error: unknown) => {
        if (error instanceof ApiError && error.status === 404) return null;
        throw error;
      });
      return row?.incidentId ? [row] : [];
    }
    return all<ServerIncident>(client, "/admin/incidents", filter);
  }

  /** C4 (A15 N15): the ride-check rows behind one of the three ride-check lists. */
  async function readRideChecks(name: string, filter: ZoneFilter): Promise<RideCheckRow[]> {
    if (name.startsWith(RIDE_CHECKS_OF_TRIP_LIST)) {
      const tripId = name.slice(RIDE_CHECKS_OF_TRIP_LIST.length);
      return tripId ? all<RideCheckRow>(client, "/admin/ride-checks", filter, { tripId }) : [];
    }
    if (name !== RIDE_CHECK_ALERTS_LIST) return all<RideCheckRow>(client, "/admin/ride-checks", filter);
    // need_help opens the alert (any age); waiting / no_answer are the map's amber checks of trips going on now.
    const since = new Date(Date.now() - OPEN_CHECK_WINDOW_MS).toISOString();
    const found = await Promise.all([
      all<RideCheckRow>(client, "/admin/ride-checks", filter, { answer: "need_help" }),
      all<RideCheckRow>(client, "/admin/ride-checks", filter, { answer: "waiting" }),
      all<RideCheckRow>(client, "/admin/ride-checks", filter, { answer: "no_answer", from: since }),
    ]);
    const tripIds = [...new Set(found.flat().map((row) => row.tripId))];
    // Both sides of each alert check (the other side's answer and follow-ups), one small read per trip.
    // Poll cost (Rules audits/impact/admin-poll-cost.md): this list reloads ~1 s after EVERY trip.changed of any trip
    // (a FAST_KEY, never held), so it read every alert trip again each second. A trip's both-sides read is now kept
    // while (1) the stream is open, (2) no event said that trip changed, (3) its rows in the three filtered reads above
    // are exactly as at the kept read (any answer of a need_help / waiting / no_answer side that moves changes them),
    // and (4) it is younger than ALERT_TRIP_MAX_AGE_MS. Otherwise it is read again, as before.
    const scope = `${JSON.stringify(filter)}|`;
    const seen = new Map<string, string[]>();
    for (const row of found.flat()) seen.set(row.tripId, [...(seen.get(row.tripId) ?? []), JSON.stringify(row)]);
    const wanted = new Set(tripIds.map((tripId) => scope + tripId));
    for (const key of alertTrips.keys()) if (key.startsWith(scope) && !wanted.has(key)) alertTrips.delete(key);
    return (await Promise.all(tripIds.map((tripId) => alertTripChecks(tripId, filter, scope + tripId, (seen.get(tripId) ?? []).sort().join("\n"))))).flat();
  }

  /** One alert trip's checks: the kept read (a running one too) while nothing says it changed; else a new read. */
  const alertTrips = new Map<string, { mark: number; at: number; seen: string; rows: Promise<RideCheckRow[]> }>();
  function alertTripChecks(tripId: string, filter: ZoneFilter, key: string, seen: string): Promise<RideCheckRow[]> {
    const kept = alertTrips.get(key);
    const at = Date.now();
    if (kept && liveStreamState() === "open" && kept.seen === seen && !tripChangedSince(tripId, kept.mark) && at - kept.at < ALERT_TRIP_MAX_AGE_MS) return kept.rows;
    const mark = tripChangeMark();
    const rows = all<RideCheckRow>(client, "/admin/ride-checks", filter, { tripId });
    alertTrips.set(key, { mark, at, seen, rows });
    rows.catch(() => {
      if (alertTrips.get(key)?.rows === rows) alertTrips.delete(key);
    });
    return rows;
  }

  /** One small live read for the zone counts (they always cover every driver, v0.18.34 §65). */
  // C11 (A15 N20): ridersOnline and zoneSupply need the same answer; one read in flight serves both (the signal is
  // not passed on, so one caller leaving does not cancel the other's read).
  const countsInFlight = new Map<string, Promise<LiveDriverList>>();
  function liveCounts(filter: ZoneFilter): Promise<LiveDriverList> {
    const params = new URLSearchParams([...filter.params, ["limit", "1"]]).toString();
    const running = countsInFlight.get(params);
    if (running) return running;
    const read = client.json<LiveDriverList>(`/admin/live/drivers?${params}`).finally(() => countsInFlight.delete(params));
    countsInFlight.set(params, read);
    return read;
  }

  /** v0.17.2: a list of the zones picked in the top bar; the server filters, the rows are checked again here. */
  async function list(name: string, scope?: ZoneScope, signal?: AbortSignal): Promise<DemoRecord[]> {
    // One case read by its id is no list: the server's answer is shown (it keeps to the admin's own zones), whatever is
    // picked in the top bar. An SOS of another of the admin's countries opens from the alarm. A payout by its id too.
    const filter = name === "zones" || name.startsWith(INCIDENT_BY_ID_LIST) || name.startsWith(PAYOUT_BY_ID_LIST) ? NO_FILTER : zoneFilterOf(scope);
    if (filter.denied) return [];
    const read = await listRaw(name, filter, signal);
    const zones = filter.zones;
    // A row without a zone (a rider, a refund without its trip) is the server's answer for those zones. v0.18.161
    // (adminListFilters.carZones): not a car or a fleet: one with no zone is in no zone, left out once a filter is given.
    const zoneless = !ZONED_LISTS.has(name) || oldCarRows(name);
    const rows = zones ? read.filter((row) => (zoneless && !row.zoneId) || (row.zoneId !== "" && zones.has(row.zoneId))) : read;
    remember(rows);
    return rows;
  }

  /** Live search (top bar): trips, drivers and riders of the picked zones whose id, name or phone matches. */
  async function search(text: string, scope?: ZoneScope): Promise<{ kind: string; id: string; label: string; path: string }[]> {
    const needle = text.trim();
    const filter = zoneFilterOf(scope);
    if (needle.length < 2 || filter.denied) return [];
    const params = new URLSearchParams([["q", needle], ["limit", "5"], ...filter.params]).toString();
    const quiet = <T,>(path: string) => readUncounted<Page<T>>(client, `${path}?${params}`).then((page) => page.items).catch(() => [] as T[]);
    const [tripRows, driverRows, riderRows] = await Promise.all([quiet<Trip>("/admin/trips"), quiet<Driver>("/admin/drivers"), quiet<Rider>("/admin/riders")]);
    return [
      ...tripRows.map((row) => ({ kind: "trip", id: row.tripId, label: row.tripId, path: `/trips/${row.tripId}` })),
      ...driverRows.map((row) => ({ kind: "driver", id: row.driverId, label: fullName(row.firstName, row.lastName) || row.driverId, path: `/drivers/${row.driverId}` })),
      ...riderRows.map((row) => ({ kind: "rider", id: row.riderId, label: row.firstName || row.riderId, path: `/riders/${row.riderId}` })),
    ].slice(0, 8);
  }

  async function listRaw(name: string, filter: ZoneFilter, signal?: AbortSignal): Promise<DemoRecord[]> {
    // v0.18.34 §65 (A8/A10, proven cause): the Dashboard's live card, map and online tile: every live page, nothing else.
    if (name === LIVE_CARD_LIST) return (await readLivePages(filter, signal)).map((row) => presenceRecord(row, drivers.get(row.driverId)));
    if (name === "drivers") {
      const rows = await readDrivers(true, filter, signal);
      // A failed live read is an error, never "everyone offline" (A10: it was swallowed into 0).
      await readPresence(filter, signal);
      return rows.map((row) => driverRecord(row, presence.get(row.driverId)));
    }
    if (name === "riders") return (await readRiders(true, filter)).map(riderRecord);
    // G3-R4 (v0.18.4): real riders online per zone of the admin (the server counts open apps and open requests).
    if (name === "ridersOnline") return ridersOnlineRecords(await liveCounts(filter));
    // G3-D5 (v0.18.4): the server's supply and demand per zone (every online driver counted, position or not).
    if (name === "zoneSupply") return zoneSupplyRecords(await liveCounts(filter));
    if (name === "payments") {
      const rows = await paged<Payment>(client, "payments", "/admin/payments", filter);
      return rows.map((row) => paymentRecord(row, trips.get(row.tripId)?.zoneId ?? ""));
    }
    if (name === "ratings") return (await all<AdminRating>(client, "/admin/ratings", filter)).map(ratingRecord);
    if (name === "tickets") return (await all<SupportTicket>(client, "/admin/tickets", filter)).map(ticketRecord);
    if (name === OPEN_TICKETS_LIST) return (await all<SupportTicket>(client, "/admin/tickets", filter, { status: "open" })).map(ticketRecord);
    if (name === "refunds") {
      const rows = await all<{ refundId: string; tripId?: string; amount: LiveMoney; reason: string; status: string; createdAt?: string }>(client, "/admin/refunds", filter);
      return rows.map((row) => ({ id: row.refundId, name: row.tripId ? `pay_${row.tripId}` : "", phone: "", zoneId: row.tripId ? trips.get(row.tripId)?.zoneId ?? "" : "", status: row.status === "done" ? "refunded" : row.status, ...(row.tripId ? { tripId: row.tripId } : {}), fareOre: row.amount.amountMinor, ...(row.createdAt ? { createdAt: row.createdAt } : {}), notes: row.reason, live: true }));
    }
    if (name === "payouts" || name === DUE_PAYOUTS_LIST || name.startsWith(PAYOUT_BY_ID_LIST)) return readPayouts(name, filter);
    if (name === "refundPayouts") {
      const answer = await client.json<Page<RefundPayout>>("/admin/refunds/payouts?payoutStatus=pending");
      return answer.items.map(refundPayoutRecord);
    }
    if (name === "vehicles") {
      const rows = await scoped<Vehicle>("vehicles", "/admin/vehicles", filter, "page");
      rows.forEach((row) => vehicles.set(row.vehicleId, row));
      if (!drivers.size) await readDrivers().catch(() => []);
      return rows.map((row) => vehicleRecord(row, drivers));
    }
    if (name === "fleets" || name === "fleetOwners") {
      const fleets = await readFleets("page", filter);
      const zones = await fleetZones(fleets);
      return fleets.map((fleet) => (name === "fleets" ? fleetRecord : ownerRecord)(fleet, zones.get(fleet.fleetId) ?? ""));
    }
    // v0.18.7 (G5 Q3): the rider page's own trips (GET /admin/trips?riderId=…, every page), so the owed fees are all there.
    if (name.startsWith("tripsOfRider:")) {
      const riderId = name.slice("tripsOfRider:".length);
      if (!riderId) return [];
      const rows = await all<Trip>(client, "/admin/trips", filter, { riderId });
      rows.forEach((row) => trips.set(row.tripId, row));
      // C8 (A15 N10): the contract has no GET /admin/riders/{riderId}; a rider outside the newest riders is looked
      // for once, never again on every 30 s refresh.
      if (!riders.has(riderId) && !riderScanMissed.has(riderId)) {
        await readRiders().catch(() => []);
        if (!riders.has(riderId)) riderScanMissed.add(riderId);
      }
      return rows.map((row) => tripRecord(row, riders.get(row.riderId)));
    }
    // Step 39 (plan 0.28a, audit A15 N5): the Dashboard's ride requests are every waiting trip the server has
    // (GET /admin/trips?status=requested&status=searching&status=offered, all pages), never the first list page.
    // A2 (v0.18.83, owner 2026-11-13 "Exact contract filter"): + scheduledBefore=<now>, so booked rides not due are
    // never read; an older server (400 unknown_filter) gets the read above for the rest of the session.
    if (name === WAITING_TRIPS_LIST) {
      const rows = await readWaitingTrips(client, filter, scheduledBeforeFilter);
      rows.forEach((row) => trips.set(row.tripId, row));
      if (!riders.size) await readRiders().catch(() => []);
      return rows.map((row) => tripRecord(row, riders.get(row.riderId)));
    }
    // Step 39 (audit A15 N7): one driver by id (GET /admin/drivers/{driverId}), for a driver beyond the loaded pages.
    if (name.startsWith(DRIVER_BY_ID_LIST)) {
      const driverId = name.slice(DRIVER_BY_ID_LIST.length);
      if (!driverId) return [];
      const row = await client.json<Driver>(`/admin/drivers/${encodeURIComponent(driverId)}`).catch((error: unknown) => {
        if (error instanceof ApiError && error.status === 404) return null;
        throw error;
      });
      if (!row) return [];
      drivers.set(row.driverId, row);
      return [driverRecord(row, presence.get(row.driverId))];
    }
    if (name === "trips") {
      const rows = await paged<Trip>(client, "trips", "/admin/trips", filter);
      rows.forEach((row) => trips.set(row.tripId, row));
      if (rows[0] && isCurrency(rows[0].fare.currency)) currency = rows[0].fare.currency;
      if (!riders.size) await readRiders().catch(() => []);
      return rows.map((row) => tripRecord(row, riders.get(row.riderId)));
    }
    // Dashboard › Work: the booked rides of Admin › Reservations, through that page's own read.
    if (name === "reservations") {
      const { items } = await latestReservations(client, reservationsPath(filter));
      if (!riders.size) await readRiders().catch(() => []);
      return items.filter((row) => row.kind === "scheduled").map((row) => reservationRecord(row as unknown as Trip, riders.get(row.riderId ?? "")));
    }
    // v0.18.9 (G7): Incidents › Ride checks from the server (GET /admin/ride-checks), both sides of a check on one row.
    // C4 (audit A15 N15): the ride checks of one trip (?tripId=) and the alert checks (need_help, then both sides of
    // each of those trips) use the server's filters instead of every page of every check.
    if (name === "rideChecks" || name === RIDE_CHECK_ALERTS_LIST || name.startsWith(RIDE_CHECKS_OF_TRIP_LIST)) {
      const rows = await readRideChecks(name, filter);
      return rideCheckRecords(rows, (tripId) => {
        const trip = trips.get(tripId);
        return trip ? { riderId: trip.riderId, ...(trip.driverId ? { driverId: trip.driverId } : {}), ...(riders.get(trip.riderId)?.firstName ? { riderName: riders.get(trip.riderId)!.firstName } : {}) } : undefined;
      }) as unknown as DemoRecord[];
    }
    // B1.26b (server B1.26): the pollers read only the open cases (one small read on the server's open-case index);
    // the Incidents page's history is pages of 50 with "Load more" (owner item 109); a trip and a case address read
    // their own cases; L78-A: a driver's / rider's cases use the server's driverId / riderId filter (v0.18.78). Only
    // Reports › Care still reads every case (it counts by zone and period).
    if (isIncidentList(name)) {
      const rows = await readIncidents(name, filter, signal);
      rows.forEach((row) => incidents.set(row.incidentId, row));
      return rows.map(incidentRecord);
    }
    if (name === "zones") return MARKETS.flatMap((market) => market.zones.map((zone) => ({ id: zone.id, name: zone.name, phone: "", zoneId: zone.id, status: "active" })));
    return [];
  }

  /** v0.18.15: the server's review rules of every country (contract.json#reviewRules); the tags stay the contract's. */
  // v0.18.19: the server's reservation policy as the panel's book (its rev is what the next save expects).
  let policyRev = 1;
  async function livePolicyBook(): Promise<ReservationBook> {
    const saved = await client.json<{ includedWaitingMinutes: number; rev: number }>("/admin/reservations/policy");
    policyRev = saved.rev;
    const book = emptyReservationBook();
    return { ...book, draftRev: saved.rev, currentPolicy: { ...book.currentPolicy, version: `res-server-${saved.rev}`, includedWaitingMinutes: saved.includedWaitingMinutes } };
  }

  async function liveReviewOps(): Promise<ReviewOps> {
    const base = emptyReviewOps();
    for (const country of Object.keys(base.rules) as (keyof ReviewOps["rules"])[]) {
      const saved = await client.json<Partial<ReviewOps["rules"]["SE"]>>(`/admin/reviews/rules?country=${country}`);
      base.rules[country] = { ...base.rules[country], warn: saved.warn ?? base.rules[country].warn, review: saved.review ?? base.rules[country].review, block: { ...base.rules[country].block, on: false }, minReviews: saved.minReviews ?? base.rules[country].minReviews, badWords: saved.badWords ?? base.rules[country].badWords, ...(saved.warningText ? { warningText: saved.warningText } : {}) };
    }
    return base;
  }
  /** v0.18.15: the top bar's country for the per-country alert and incident settings; not known = a plain error. */
  const here = () => {
    const country = shownCountry(client.admin());
    if (!country) throw new ApiError(409, tr("This is not possible right now. Reload the page to see what is true now."), { code: "conflict", retryable: false });
    return country;
  };
  /** The per-country books read this session: a country whose book was not read yet is never saved over. */
  const readFor = new Set<string>();
  const hereRead = (key: string) => {
    const country = here();
    if (!readFor.has(`${key}|${country}`)) throw new ApiError(409, tr("This is not possible right now. Reload the page to see what is true now."), { code: "conflict", retryable: false });
    return country;
  };
  async function command(input: CommandInput): Promise<CommandResult> {
    const done = (message: string, status: CommandResult["status"] = "committed"): CommandResult => ({ message, operationId: input.idempotencyKey ?? input.action, status, rev: 0 });
    const explained = (error: unknown): never => {
      if (error instanceof ApiError) throw new ApiError(error.status, errorText(error), { code: error.code, reason: error.reason ?? undefined, details: [...error.details], requestId: error.requestId ?? undefined, retryable: false });
      throw error;
    };
    /** A step on a ride: the server's "changed" in the last moment says the same as the comparison before it. */
    const stepRefused = (error: unknown): never => {
      const said = orRideChanged(error);
      if (said !== error) throw said;
      return explained(error);
    };
    const changedOnly = (error: unknown): never => { throw orRideChanged(error); };
    /** The step is for the ride its dialog showed (live/tripShown.ts); an open money request is decided by its own key. */
    const asShown = (press: CommandInput, trip: Trip, path = "", body: unknown = undefined): void => {
      if (moneyOpen(path, body) || sameRide(trip, press.shown, press.entityState)) return;
      trips.set(trip.tripId, trip);
      throw rideChanged();
    };
    const toStatus = STATUS_COMMANDS[input.action];
    if (toStatus) {
      const driver = drivers.get(input.targetId) ?? (await client.json<Driver>(`/admin/drivers/${encodeURIComponent(input.targetId)}`));
      const next = await client.post<Driver>(`/admin/drivers/${encodeURIComponent(driver.driverId)}/status`, { expectedVersion: driver.version, accountStatus: toStatus, note: input.reason }).catch((error: unknown) => {
        // v0.10.1: the page lists the missing documents (details); the line under the button says why in short.
        if (error instanceof ApiError && error.status === 409 && error.code === "documents_not_approved") {
          throw new ApiError(409, "Not all required documents are approved.", { code: error.code, reason: error.reason ?? undefined, details: [...error.details], requestId: error.requestId ?? undefined, retryable: false });
        }
        if (error instanceof ApiError && error.reason === "email_not_verified") explained(error); // v0.18.76 G30: the country needs a verified e-mail
        throw error;
      });
      if (next?.driverId) drivers.set(next.driverId, next);
      return done("Saved.");
    }
    // Fix job 0 (owner A2-2 "Only mark and detect from next trip"): Mark as paid on an owed fee, with the reason. No
    // "Ask rider to pay": a fee left owed is added by the server to the rider's next trip.
    if (input.action === "admin.rider.feeMarkPaid") {
      const riderId = (input.value as { riderId?: unknown } | undefined)?.riderId;
      const reason = (input.reason ?? "").trim();
      if (!reason) throw new ApiError(400, tr("Write a reason."), { code: "invalid_request", reason: "reason_required", retryable: false });
      if (typeof riderId !== "string" || !riderId) throw new ApiError(400, NOT_CONNECTED, { code: "invalid_request", retryable: false });
      const next = await moneyPost<Rider>(client, `fee-mark-paid:${riderId}:${input.targetId}`, `/admin/riders/${encodeURIComponent(riderId)}/fees/${encodeURIComponent(input.targetId)}/mark-paid`, { reason: reason.slice(0, 300) }).catch(explained);
      if (next?.riderId) riders.set(next.riderId, next);
      return done("Marked as paid.");
    }
    // v0.18.29 A2 (fix job 0) (owner G12 Q5, build-spec Q2): Add money to wallet, in the rider's currency, with the reason.
    if (input.action === "admin.rider.walletCredit") {
      const amount = (input.value as { amount?: { amountMinor?: unknown; currency?: unknown } } | undefined)?.amount;
      const reason = input.reason?.trim();
      if (!reason) throw new ApiError(400, tr("Write a reason."), { code: "invalid_request", retryable: false });
      if (!amount || typeof amount.amountMinor !== "number" || !(amount.amountMinor > 0) || typeof amount.currency !== "string") throw new ApiError(400, tr("Enter an amount above 0."), { code: "invalid_request", retryable: false });
      // v0.18.82 S5 J4a (moneyBase.versionGuard, owner 106): the rider version the page shows, else the one last read;
      // a stale one (a second click) gets 409 version_mismatch: keep the server's fresh rider and say it was reloaded.
      const shown = (input.value as { expectedVersion?: unknown } | undefined)?.expectedVersion;
      const known = typeof shown === "number" && shown >= 1 ? shown : riders.get(input.targetId)?.version
        ?? (await readUncounted<{ items: Rider[] }>(client, `/admin/riders?q=${encodeURIComponent(input.targetId)}`)).items.find((row) => row.riderId === input.targetId)?.version;
      if (typeof known !== "number") throw new ApiError(404, "No such rider.", { code: "not_found" });
      const next = await moneyPost<Rider>(client, `wallet-credit:${input.targetId}`, `/admin/riders/${encodeURIComponent(input.targetId)}/wallet-credit`, { expectedVersion: known, amount: { amountMinor: amount.amountMinor, currency: amount.currency }, reason: reason.slice(0, 300), approvalAware: true }).catch((error: unknown) => {
        const fresh = error instanceof ApiError ? (error.projection as Rider | undefined) : undefined;
        if (fresh?.riderId) riders.set(fresh.riderId, fresh);
        return explained(error);
      });
      // v0.18.226 Part B (contract.json#adminApproval.partB): over the maximum it waits for a second admin.
      if (isPendingApproval(next)) return done("Waiting for a second admin to approve.", "pending_approval");
      if (next?.riderId) riders.set(next.riderId, next);
      return done("Saved.");
    }
    // v0.18.29 A2 (fix job 0) (owner build-spec Q4, contract.json#payoutMode): one admin approves a manual country's run.
    if (input.action === "admin.payout.approveRun") {
      const { country, periodEnd } = (input.value ?? {}) as { country?: string; periodEnd?: string };
      if (!country || !periodEnd) throw new ApiError(400, NOT_CONNECTED, { code: "invalid_request", retryable: false });
      // Fix job 0 (owner A2-3 "Yes, reason required"): the admin's own reason, kept in the server's audit.
      const reason = (input.reason ?? "").trim();
      if (!reason) throw new ApiError(400, tr("Write a reason."), { code: "invalid_request", reason: "reason_required", retryable: false });
      // BQ-V38 (contract v0.18.102 payoutMode.approveGuard, owner 105 "Refresh, approve again"): what the admin saw goes
      // with it; a run that changed meanwhile is refused (409 run_changed) with the server's fresh card, shown here.
      const expected = expectedOf(input.value);
      if (!expected) throw new ApiError(400, NOT_CONNECTED, { code: "invalid_request", reason: "expected_total_required", retryable: false });
      const ran = await moneyPost(client, `payout-run:${country}:${periodEnd}`, "/admin/payouts/runs/approve", { country, periodEnd, ...expected, reason: reason.slice(0, 300), approvalAware: true }).catch((error: unknown) => {
        const card = freshRunCard(error);
        if (card && error instanceof ApiError) throw new ApiError(409, runChangedText(card), { code: error.code, reason: "run_changed", projection: card, requestId: error.requestId ?? undefined, retryable: false });
        return explained(error);
      });
      if (isPendingApproval(ran)) return done("Waiting for a second admin to approve.", "pending_approval"); // v0.18.226 Part B: one approval for the run
      return done("Run approved: the payouts can be paid.");
    }
    // v0.18.29 A2 (fix job 0) (owner Q4 + G10-2): the country's payout mode and schedule, in its Standard's CountryRules (kept otherwise).
    if (input.action === "admin.payout.settings") {
      const { country, mode, schedule } = (input.value ?? {}) as { country?: string; mode?: string; schedule?: unknown };
      if (!country || (mode !== "automatic" && mode !== "manual") || !schedule) throw new ApiError(400, NOT_CONNECTED, { code: "invalid_request", retryable: false });
      const http = { json: <T,>(path: string) => client.json<T>(path), put: <T,>(path: string, body: unknown) => client.put<T>(path, body), post: <T,>(path: string, body: unknown) => client.post<T>(path, body), del: <T,>(path: string) => client.del<T>(path) };
      const key = standardKey(country);
      const draft = await readDraft(http, "country_rules", key).catch(explained);
      await savePublish(http, "country_rules", key, draft, { ...(draft?.document ?? {}), country, payoutMode: mode, payoutSchedule: schedule }).catch(explained);
      return done("Payout settings published.");
    }
    // Owner 2026-11-11 (AUDIT-A16 §7): lift a rider's / driver's wrong-code sign-in lock. The Driver record carries no
    // phone and a masked rider phone cannot be sent, so then the number is revealed first (§76, audited with this reason).
    if (input.action === "admin.auth.unlockSignIn") {
      const { kind, phone } = (input.value ?? {}) as { kind?: "rider" | "driver"; phone?: string | null };
      const reason = (input.reason ?? "").trim();
      let number = fullPhone(phone);
      if (!number) {
        if ((kind !== "rider" && kind !== "driver") || reason.length < 3) throw new ApiError(400, tr("Write a reason."), { code: "invalid_request", retryable: false });
        const revealed = await client.post<Revealed>(revealPath(kind, input.targetId), { reason: reason.slice(0, 200) }).catch(explained);
        number = fullPhone(revealed?.phone);
      }
      if (!number) throw new ApiError(404, tr("There is no phone number on this account."), { code: "not_found", retryable: false });
      const answer = await client.post<unknown>(UNLOCK_SIGN_IN_PATH, { phone: number }).catch(explained);
      return done(unlockMessage(answer));
    }
    // v0.18.29 A2 (fix job 0) (owner Q4): pause / release one driver's payouts from his profile, with the reason.
    if (input.action === "admin.driver.payoutHold") {
      const held = (input.value as { held?: unknown } | undefined)?.held === true;
      const reason = input.reason?.trim();
      if (!reason) throw new ApiError(400, tr("Write a reason."), { code: "invalid_request", retryable: false });
      const next = await client.post<Driver>(`/admin/drivers/${encodeURIComponent(input.targetId)}/payout-hold`, { held, reason: reason.slice(0, 300) }).catch(explained);
      if (next?.driverId) drivers.set(next.driverId, next);
      return done("Saved.");
    }
    // v0.18.149 (owner G12 Q6 "Real, riders + drivers", contract.json#adminSessions): sign one phone ({ sessionId }) or
    // every phone ({ all: true }) of a rider / driver out, with the admin's reason (live/LiveSessions.tsx).
    if (input.action === "admin.rider.signOut" || input.action === "admin.driver.signOut") {
      const { sessionId, all } = (input.value ?? {}) as { sessionId?: unknown; all?: unknown };
      const reason = (input.reason ?? "").trim();
      if (!reason) throw new ApiError(400, tr("Write a reason."), { code: "invalid_request", reason: "reason_required", retryable: false });
      const one = typeof sessionId === "string" && sessionId ? sessionId : undefined;
      if (!one && all !== true) throw new ApiError(400, NOT_CONNECTED, { code: "invalid_request", reason: "session_or_all", retryable: false });
      const list = input.action === "admin.rider.signOut" ? "riders" : "drivers";
      await client.post(`/admin/${list}/${encodeURIComponent(input.targetId)}/sessions/sign-out`, { ...(one ? { sessionId: one } : { all: true }), reason: reason.slice(0, 500) }).catch(explained);
      return done("Saved.");
    }
    // v0.18.195 Face ID: revoke a phone / Send now (live/biometricCommands.ts; Rule 25 split).
    const biometric = await biometricCommand(client, input, { done, explained, notConnected: NOT_CONNECTED });
    if (biometric) return biometric;
    // v0.18.29 A2 (fix job 0) (owner G16 Q16-2): Warn → Pause → Ban with the admin's reason; level none clears it.
    if (input.action === "admin.rider.moderate") {
      const { level, pauseDays } = (input.value ?? {}) as { level?: string; pauseDays?: number };
      const reason = input.reason?.trim();
      if (!level || !reason) throw new ApiError(400, tr("Write a reason."), { code: "invalid_request", retryable: false });
      const rider = riders.get(input.targetId) ?? (await readUncounted<{ items: Rider[] }>(client, `/admin/riders?q=${encodeURIComponent(input.targetId)}`)).items.find((row) => row.riderId === input.targetId);
      if (!rider) throw new ApiError(404, "No such rider.", { code: "not_found" });
      const next = await client.post<Rider>(`/admin/riders/${encodeURIComponent(rider.riderId)}/moderation`, { expectedVersion: rider.version, level, reason: reason.slice(0, 300), ...(level === "paused" ? { pauseDays } : {}) }).catch(explained);
      if (next?.riderId) riders.set(next.riderId, next);
      return done("Saved.");
    }
    const decision = VEHICLE_COMMANDS[input.action];
    if (decision) {
      const vehicle = vehicles.get(input.targetId);
      if (!vehicle) throw new ApiError(404, "No such vehicle.", { code: "not_found" });
      // v0.18.5 (owner G2-D5.3): the admin gives the categories on approval (only fitCategories, ≥ 1 ride category);
      // G2-D5.7: a block always carries the admin's reason as the note.
      const picked = (input.value as { categoryIds?: unknown } | undefined)?.categoryIds;
      const categoryIds = decision === "approved" && Array.isArray(picked) ? picked.filter((id): id is string => typeof id === "string") : undefined;
      const note = input.reason?.trim();
      const next = await client.post<Vehicle>(`/admin/vehicles/${encodeURIComponent(vehicle.vehicleId)}/review`, { expectedVersion: vehicle.version, decision, ...(note ? { note: note.slice(0, 1000) } : {}), ...(categoryIds ? { categoryIds } : {}) }).catch(explained);
      if (next?.vehicleId) vehicles.set(next.vehicleId, next);
      return done("Saved.");
    }
    // Owner 2026-10-29 (group 2, live audit): Fleet owners Activate / Put on hold review the owner's fleet
    // (POST /admin/fleets/{fleetId}/review: approved, blocked) like a new fleet; targetId is the owner's driver id.
    const fleetDecision = FLEET_COMMANDS[input.action];
    if (fleetDecision) {
      const fleets = await readFleets();
      const fleet = fleets.find((item) => item.ownerDriverId === input.targetId || item.fleetId === input.targetId);
      if (!fleet) throw new ApiError(404, "No such fleet.", { code: "not_found" });
      await client.post<Fleet>(`/admin/fleets/${encodeURIComponent(fleet.fleetId)}/review`, { expectedVersion: fleet.version, decision: fleetDecision, ...(input.reason ? { note: input.reason.slice(0, 1000) } : {}) }).catch((error: unknown) => {
        // v0.18.159 (contract.json#fleetNeedsCar.refusal): no approval while the fleet has no car; the line says why.
        if (error instanceof ApiError && (error.reason === "fleet_has_no_car" || error.reason === "fleet_address_missing" || error.reason === "fleet_vat_missing")) explained(error);
        throw error;
      });
      return done("Saved.");
    }
    // Contract v0.18.0 (owner 2026-10-29, live audit): car details, the car's driver, the driver's categories and the
    // bank review go to the server; its refusals are explained (errorText) in the admin's language.
    if (input.action === "admin.vehicle.update" || input.action === "admin.vehicle.link") {
      const vehicle = vehicles.get(input.targetId) ?? (await paged<Vehicle>(client, "vehicles", "/admin/vehicles", NO_FILTER, undefined, "keep")).find((row) => row.vehicleId === input.targetId);
      if (!vehicle) throw new ApiError(404, "No such vehicle.", { code: "not_found" });
      const value = (input.value ?? {}) as Record<string, unknown>;
      const next = input.action === "admin.vehicle.update"
        ? await client.patch<Vehicle>(`/admin/vehicles/${encodeURIComponent(vehicle.vehicleId)}`, { expectedVersion: vehicle.version, ...value }).catch(explained)
        : await client.post<Vehicle>(`/admin/vehicles/${encodeURIComponent(vehicle.vehicleId)}/driver`, { expectedVersion: vehicle.version, driverId: (value["driverId"] as string | null | undefined) ?? null }).catch((error: unknown) => {
          // 409 documents_not_approved here is about the car's documents.
          if (error instanceof ApiError && error.code === "documents_not_approved") throw new ApiError(409, tr("The car's documents are not approved yet."), { code: error.code, retryable: false });
          return explained(error);
        });
      if (next?.vehicleId) vehicles.set(next.vehicleId, next);
      return done("Saved.");
    }
    if (input.action === "admin.driver.category") {
      const driver = await client.json<Driver>(`/admin/drivers/${encodeURIComponent(input.targetId)}`);
      const { categoryId, on } = (input.value ?? {}) as { categoryId?: string; on?: boolean };
      if (!categoryId) throw new ApiError(400, NOT_CONNECTED, { code: "invalid_request", retryable: false });
      const ids = new Set(driver.categoryIds ?? []);
      if (on) ids.add(categoryId);
      else ids.delete(categoryId);
      if (!ids.size) throw new ApiError(400, tr("Keep at least one category on."), { code: "invalid_request", retryable: false });
      const next = await client.put<Driver>(`/admin/drivers/${encodeURIComponent(driver.driverId)}/categories`, { expectedVersion: driver.version, categoryIds: [...ids] }).catch(explained);
      if (next?.driverId) drivers.set(next.driverId, next);
      return done("Saved.");
    }
    // v0.18.162 (contract.json#driverCountryFirst.adminSet): live/driverCountry.ts.
    if (input.action === "admin.driver.country" || input.action === "admin.driver.address") { const next = await (input.action === "admin.driver.address" ? setDriverAddress : setDriverCountry)(client, input, explained); if (next?.driverId) drivers.set(next.driverId, next); return done("Saved."); }
    if (input.action === "admin.incident.level") {
      // v0.18.9 (G7, contract.json#onTrip.adminTrip.new.incidentLevel): the case level on the server (incident_updated).
      const severity = input.after === "critical" || input.after === "high" || input.after === "medium" || input.after === "low" ? input.after : null;
      if (!severity) throw new ApiError(400, tr("Choose a level."), { code: "invalid_request", retryable: false });
      const incident = await client.json<ServerIncident>(`/admin/incidents/${encodeURIComponent(input.targetId)}`);
      const note = (input.reason ?? "").trim();
      const next = await client.post<ServerIncident>(`/admin/incidents/${encodeURIComponent(incident.incidentId)}/level`, { expectedVersion: incident.version ?? 1, severity, ...(note ? { note: note.slice(0, 1000) } : {}) }).catch(explained);
      if (next?.incidentId) incidents.set(next.incidentId, next);
      nudgeIncidentFeed();
      return done("Level changed.");
    }
    const step = INCIDENT_COMMANDS[input.action];
    if (step) {
      const incident = incidents.get(input.targetId) ?? (await client.json<ServerIncident>(`/admin/incidents/${encodeURIComponent(input.targetId)}`));
      // The note is the last line the page wrote in its safety book (the outcome box), else the reason.
      const book = input.value as SafetyBook | undefined;
      const note = step === "take" ? undefined : book?.incidents[input.targetId]?.events.at(-1)?.text ?? input.reason;
      const next = await client.post<ServerIncident>(`/admin/incidents/${encodeURIComponent(incident.incidentId)}/${step}`, { expectedVersion: incident.version ?? 1, ...(note ? { note } : {}) });
      if (next?.incidentId) incidents.set(next.incidentId, next);
      nudgeIncidentFeed();
      return done(step === "take" ? "Taken." : step === "resolve" ? "Solved." : "Marked as a false alarm.");
    }
    if (input.action === "admin.trip.refund") {
      // v0.18.226 P1 step 5 (contract.json#finish.refund.reasons, Fable Q3): who carries the money is always a person's
      // pick. Without a reasonCode nothing is sent; the admin does it with the trip page's refund control.
      const reasonCode = (input.patch as { reasonCode?: unknown } | undefined)?.reasonCode;
      if (!isRefundReason(reasonCode)) throw new ApiError(400, tr("Pick who carries the refund on the trip page."), { code: "invalid_request", reason: "reason_required" });
      const trip = await client.json<Trip>(`/admin/trips/${encodeURIComponent(input.targetId)}`);
      const path = `/admin/trips/${encodeURIComponent(trip.tripId)}/refund`;
      const body = { expectedVersion: trip.version, amount: trip.fare, reason: input.reason, reasonCode, approvalAware: true };
      asShown(input, trip, path, body);
      // v0.18.226 P1 step 4 (contract.json#adminApproval): over the maximum the refund waits for a second admin (202):
      // "pending_approval", never "Refunded."; the only admin approves it on the trip page with their own code.
      const answer = await moneyPost(client, `refund:${trip.tripId}`, path, body).catch(changedOnly);
      return isPendingApproval(answer) ? done("Waiting for a second admin to approve.", "pending_approval") : done("Refunded.");
    }
    if (input.action === "admin.trip.waiveFee") {
      // v0.18.7 (G5 Q2/Q3): an owed cancel or no-show fee is waived on the trip (POST /admin/trips/{tripId}/adjust
      // waiveCancelFee); the rider's outstanding amount in that currency drops at once.
      // Checker round 1: the admin's own reason, never a default; refused before any send.
      const reason = (input.reason ?? "").trim();
      if (!reason) throw new ApiError(400, tr("Write why the fee is waived."), { code: "invalid_request", reason: "reason_required", retryable: false });
      const trip = await client.json<Trip>(`/admin/trips/${encodeURIComponent(input.targetId)}`);
      // A retry after a lost answer finds the fee already waived: that is done, not "changed".
      if (trip.cancellation?.feeStatus === "waived") {
        trips.set(trip.tripId, trip);
        return done("This fee is already waived.");
      }
      // The command's own Idempotency-Key, so a resend of the same click is the same operation on the server.
      const next = await moneyPost<Trip>(client, `adjust:${trip.tripId}`, `/admin/trips/${encodeURIComponent(trip.tripId)}/adjust`, { expectedVersion: trip.version, waiveCancelFee: true, reason: reason.slice(0, 1000), approvalAware: true });
      trips.set(trip.tripId, next?.tripId ? next : { ...trip, cancellation: trip.cancellation ? { ...trip.cancellation, feeStatus: "waived" } : trip.cancellation });
      return done("Fee waived. The rider owes nothing for this trip.");
    }
    if (input.action === "admin.trip.pinUnlock") {
      // v0.18.8 round 1 (contract.json#arrivedWaiting.pin.admin): clears the lock, the block and the counts; the PIN stays.
      const reason = (input.reason ?? "").trim();
      if (!reason) throw new ApiError(400, tr("Write a reason."), { code: "invalid_request", reason: "reason_required", retryable: false });
      const trip = await client.json<Trip>(`/admin/trips/${encodeURIComponent(input.targetId)}`);
      asShown(input, trip);
      if (!trip.pinBlocked && !trip.pinAttempts) {
        trips.set(trip.tripId, trip);
        return done("The PIN is not locked.");
      }
      const next = await client.json<Trip>(`/admin/trips/${encodeURIComponent(trip.tripId)}/pin/unlock`, { method: "POST", body: JSON.stringify({ expectedVersion: trip.version, reason: reason.slice(0, 1000) }), ...(input.idempotencyKey ? { idempotencyKey: input.idempotencyKey } : {}) }).catch(changedOnly);
      if (next?.tripId) trips.set(next.tripId, next);
      return done("PIN unlocked. The driver can enter the code again.");
    }
    if (input.action === "admin.trip.reverseNoShow") {
      // v0.18.8 (G6, contract.json#arrivedWaiting.reverseNoShow): POST /admin/trips/{tripId}/reverse-no-show with the
      // admin's reason and the "take back the driver's share" tick (default off). Idempotent on the server.
      const reason = (input.reason ?? "").trim();
      if (!reason) throw new ApiError(400, tr("Write why the no-show is reversed."), { code: "invalid_request", reason: "reason_required", retryable: false });
      const takeBack = Boolean((input.value as { takeBackDriverShare?: boolean } | undefined)?.takeBackDriverShare);
      const trip = await client.json<Trip>(`/admin/trips/${encodeURIComponent(input.targetId)}`);
      if (trip.cancellation?.reversal) {
        trips.set(trip.tripId, trip);
        return done("This no-show is already reversed.");
      }
      const next = await moneyPost<Trip>(client, `reverse-no-show:${trip.tripId}`, `/admin/trips/${encodeURIComponent(trip.tripId)}/reverse-no-show`, { expectedVersion: trip.version, reason: reason.slice(0, 1000), takeBackDriverShare: takeBack, approvalAware: true });
      if (isPendingApproval(next)) return done("Waiting for a second admin to approve.", "pending_approval"); // v0.18.226 Part B: the fee given back waits
      if (next?.tripId) trips.set(next.tripId, next);
      return done(noShowReversedText(next, takeBack));
    }
    if (input.action === "admin.dispatch.control") {
      // Dispatch › Live: pause, force a mode, resume or back to the rules (PUT /admin/zones/{zoneId}/dispatch-control).
      const value = controlValueOf(input.after);
      if (!value) throw new ApiError(400, NOT_CONNECTED, { code: "invalid_request", retryable: false });
      const path = dispatchControlPath(input.targetId);
      const current = parseControl(await client.json<unknown>(path));
      const answer = await client.put<unknown>(path, controlBody(current, value, input.reason));
      // v0.7.2: one admin is enough. A server that still files an approval answers 202 PendingApproval.
      if (isPendingApproval(answer)) return done("Waiting for a second admin to approve.", "pending_approval");
      return done("Saved.");
    }
    // v0.18.17 Book later (contract.json#bookLater.admin): a booked ride's buttons go to the server, with the trip's version.
    const reservationAction = ({ "admin.reservation.dispatchNow": "dispatchNow", "admin.reservation.unassign": "unassign", "admin.reservation.assign": "assign", "admin.reservation.cancel": "cancel", "admin.reservation.offer": "offer", "admin.reservation.raise": "raise", "admin.reservation.noShow": "noShow", "admin.reservation.contact": "contact" } as const)[input.action as "admin.reservation.cancel"];
    if (reservationAction) {
      const trip = await client.json<ServerReservation>(`/admin/trips/${encodeURIComponent(input.targetId)}`);
      const call = reservationCall(reservationAction, trip, { reason: input.reason, driverId: (input.value as { driverId?: string } | undefined)?.driverId ?? "", amountMinor: (input.value as { amountMinor?: number } | undefined)?.amountMinor ?? 0 });
      if (input.action !== "admin.reservation.contact" && !moneyOpen(call.path, call.body) && !sameRide(trip, input.shown, input.entityState)) throw rideChanged();
      await postMaybeMoney(client, `reservation:${call.path}`, call.path, call.body).catch(stepRefused);
      return done("Saved.");
    }
    // v0.18.15 review rules (contract.json#reviewRules): the lines and bad words of one country go to the server.
    if (input.action === "admin.review.rules") {
      const next = input.value as ReviewOps;
      const country = input.targetId as keyof ReviewOps["rules"];
      const rules = next.rules[country];
      if (!rules) throw new ApiError(400, tr("Nothing changed."), { code: "invalid_request", retryable: false });
      await client.json("/admin/reviews/rules", { method: "PUT", body: JSON.stringify({ country, warn: rules.warn, review: rules.review, minReviews: rules.minReviews, badWords: rules.badWords, ...(rules.warningText ? { warningText: rules.warningText } : {}) }), ...(input.idempotencyKey ? { idempotencyKey: input.idempotencyKey } : {}) }).catch(explained);
      return { ...done("Saved."), slice: { key: REVIEW_OPS_KEY, value: await liveReviewOps() } };
    }
    // v0.18.19 (owner): the all-zones reservation policy (included waiting) is saved on the server.
    if (input.action === "admin.reservation.savePolicy") {
      const next = input.value as ReservationBook;
      await client.json("/admin/reservations/policy", { method: "PUT", body: JSON.stringify({ expectedRev: policyRev, includedWaitingMinutes: next.currentPolicy.includedWaitingMinutes }), ...(input.idempotencyKey ? { idempotencyKey: input.idempotencyKey } : {}) }).catch(explained);
      return { ...done("Saved."), slice: { key: "reservationOps", value: await livePolicyBook() } };
    }
    // v0.18.15 incidents (contract.json#incidentDesk): the shared settings, and an audit line for each case report.
    if (input.action === "admin.incident.settings") {
      const next = input.value as { draftRev: number; settings: Record<string, unknown> };
      const country = hereRead(INCIDENT_OPS_KEY);
      const saved = await client.json<{ rev: number; settings: Record<string, unknown> }>("/admin/incidents/settings", { method: "PUT", body: JSON.stringify({ country, expectedRev: next.draftRev - 1, settings: next.settings }), ...(input.idempotencyKey ? { idempotencyKey: input.idempotencyKey } : {}) }).catch(explained);
      return { ...done("Saved."), slice: { key: INCIDENT_OPS_KEY, country, value: { ...emptyIncidentOps(), draftRev: saved.rev, settings: { ...emptyIncidentOps().settings, ...saved.settings } } } };
    }
    if (input.action === "admin.incident.report") {
      await client.post(`/admin/incidents/${encodeURIComponent(input.targetId)}/report`, {}).catch(explained);
      return done("Saved.");
    }
    // v0.18.15 alerts full flow (contract.json#alertDesk, owner Q5): take, done, snooze, pass, mute, quiet hours, settings, rules.
    if (["admin.alerts.take", "admin.alerts.done", "admin.alerts.snooze", "admin.alerts.pass", "admin.alerts.mute", "admin.alerts.quiet", "admin.alerts.settings", "admin.alerts.rule"].includes(input.action)) {
      const me = client.admin()?.adminId ?? "";
      const country = hereRead(ALERTS_KEY);
      const call = alertCall(input.action, input.targetId, normalizeAlertBook(input.value), me, Date.now(), country);
      if (!call) throw new ApiError(400, tr("Nothing changed."), { code: "invalid_request", retryable: false });
      const state = await client.json<AlertBookState>(call.path, { method: call.method, ...(call.body ? { body: JSON.stringify(call.body) } : {}), ...(input.idempotencyKey ? { idempotencyKey: input.idempotencyKey } : {}) }).catch(explained);
      return { ...done("Saved."), slice: { key: ALERTS_KEY, country, value: bookFromServer(state, me) } };
    }
    // Pricing, Dispatch, Settings and Tips & limits publish to the server's config documents (contract v0.8.0).
    const settingsCall = settings.command(input.action, { targetId: input.targetId, value: input.value, ...(input.scope ? { scope: input.scope } : {}) });
    if (settingsCall) {
      try {
        const answer = await settingsCall;
        bonusRules.clear();
        zoneDocs.clear();
        return typeof answer === "string" ? done(answer) : { ...done(answer.message), slice: answer.slice };
      } catch (error) {
        if (error instanceof SettingsChanged) throw new ApiError(409, error.message, { code: "version_mismatch", retryable: false });
        throw error;
      }
    }
    // v0.18.9 (G7, contract.json#onTrip.adminTrip.existing): the trip page's cancel, reassign, no-show, complete, price
    // adjust and waiting go to the server (they said "Not connected yet." on live). Refusals in the admin's language.
    const tripStep = TRIP_STEPS[input.action];
    if (tripStep) {
      const trip = await client.json<Trip>(`/admin/trips/${encodeURIComponent(input.targetId)}`);
      const patch = input.patch ?? {};
      const note = (input.reason ?? "").trim().slice(0, 1000) || tr("Done by an admin");
      const path = `/admin/trips/${encodeURIComponent(trip.tripId)}/${tripStep}`;
      let body: Record<string, unknown> = { expectedVersion: trip.version };
      if (input.action === "admin.trip.cancel") body = { ...body, reasonCode: typeof patch["cancelReasonCode"] === "string" && patch["cancelReasonCode"] ? patch["cancelReasonCode"] : "admin_other", note, approvalAware: true };
      else if (input.action === "admin.trip.reassign") body = { ...body, reasonCode: "admin_operational", note, approvalAware: true };
      else if (input.action === "admin.trip.noShow" || input.action === "admin.trip.complete") body = { ...body, note };
      else if (input.action === "admin.trip.adjust") {
        // v0.18.82 S5 J6a (contract.json#moneyBase.adminFare, owner Q-M7 / Q-S5-8): the admin types the driver's new pay;
        // the rider pays the booked price. The old fare is never sent (the server refuses it: fare_is_driver_pay).
        // Only a typed number: nothing typed must never become a pay of 0.
        const typed = patch["driverPayMinor"];
        const minor = typeof typed === "number" ? typed : NaN;
        if (!Number.isInteger(minor) || minor < 0) throw new ApiError(400, tr("Type the driver's pay."), { code: "invalid_request", retryable: false });
        body = driverPayAdjustBody(trip, minor, note);
      } else if (input.action === "admin.trip.waiting") {
        const minutes = Number(patch["waitingMin"]);
        if (!Number.isFinite(minutes) || minutes < 0) throw new ApiError(400, tr("Type the waiting minutes."), { code: "invalid_request", retryable: false });
        body = { ...body, waitingSeconds: Math.round(minutes * 60), reason: note };
      }
      asShown(input, trip, path, body);
      // Supervisor's NO on 2e842038: a fare change (adjust) is a money command: one kept key until the server answers.
      const next = await postMaybeMoney<Trip>(client, `trip-step:${trip.tripId}:${tripStep}`, path, body).catch(stepRefused);
      if (next?.tripId) trips.set(next.tripId, next);
      // Contract 0.18.298 adminApproval.partB.bonusInside: the step ran; a bonus inside it may still wait.
      const bonusWaits = isPendingApproval((next as { bonusApproval?: unknown } | undefined)?.bonusApproval);
      const done = (message: string): CommandResult => ({ message: bonusWaits ? `${message} Over the limit: waiting for a second admin.` : message, operationId: input.idempotencyKey ?? input.action, status: bonusWaits ? "pending_approval" : "committed", rev: 0 });
      // v0.18.50 §72 (L6): the server put a held booked ride back in the Scheduled rides list (requested), not in a search.
      if (input.action === "admin.trip.reassign" && next?.status === "requested") return done("The booked ride is back in the Scheduled rides list; the driver may take it again.");
      return done(TRIP_STEP_DONE[input.action] ?? "Saved.");
    }
    if (input.action === "admin.trip.driverBonus") {
      // Owner live test 2026-11-01: "Add money" had no live call ("Not connected yet"). POST /admin/trips/{id}/driver-bonus:
      // Movera pays it, open offers show the new money at once (offer_updated).
      const trip = await client.json<Trip>(`/admin/trips/${encodeURIComponent(input.targetId)}`);
      const params = (input.value ?? {}) as { amountMinor?: number; priority?: boolean; bonusScope?: "exclusive" | "radar" | "both" };
      if (!params.amountMinor || params.amountMinor <= 0) throw new ApiError(400, "Type an amount above 0.", { code: "invalid_request", retryable: false });
      const path = `/admin/trips/${encodeURIComponent(trip.tripId)}/driver-bonus`;
      const body = { expectedVersion: trip.version, amount: { amountMinor: params.amountMinor, currency: trip.fare.currency }, ...(params.priority !== undefined ? { priority: params.priority } : {}), ...(params.bonusScope ? { applyTo: params.bonusScope } : {}), ...(input.reason ? { note: input.reason } : {}), approvalAware: true };
      asShown(input, trip, path, body);
      const next = await moneyPost<Trip>(client, `driver-bonus:${trip.tripId}`, path, body).catch(stepRefused);
      if (isPendingApproval(next)) return done("Waiting for a second admin to approve.", "pending_approval"); // v0.18.226 Part B: the bonus waits
      if (next?.tripId) trips.set(next.tripId, next);
      // Owner bug 2026-11-01 ("Exclusif" arrived as Radar): applyTo sends the chosen kind; the server keeps the money per
      // kind and (owner decision) sends it at once: exclusive to the nearest, radar to the others (moneySend).
      const send = (next as { moneySend?: MoneySendAnswer } | undefined)?.moneySend;
      const notice = send && params.bonusScope ? moneySendNotice(send, params.bonusScope) : null;
      // Live fix 2026-11-02: never "added for the driver" when the server sent nobody a new offer.
      const nobody = send && !send.exclusiveTo && send.radarTo.length === 0;
      return { ...done(nobody ? "Money added. No driver got a new offer yet." : "Money added for the driver."), ...(notice ? { notice } : {}) };
    }
    if (input.action === "admin.trip.assign" || input.action === "admin.trip.radarGroup") {
      // Exclusive offer or radar group (contract §9 /admin/trips/{id}/assign and /radar-group), with the trip's version.
      const trip = await client.json<Trip>(`/admin/trips/${encodeURIComponent(input.targetId)}`);
      trips.set(trip.tripId, trip);
      const params = (input.value ?? {}) as { driverId?: string; driverIds?: string[]; groupId?: string; radarZoneId?: string; ruleId?: string; target?: string; radarZoneName?: string; driverBonusMinor?: number; priority?: boolean; bonusScope?: "exclusive" | "radar" | "both"; secondFactor?: unknown };
      // applyTo: "Both" also raises the other kind of offer; without it the server uses this send's kind.
      const bonus = params.driverBonusMinor ? { driverBonus: { amountMinor: params.driverBonusMinor, currency: trip.fare.currency }, ...(params.bonusScope ? { applyTo: params.bonusScope } : {}) } : {};
      const common = { expectedVersion: trip.version, ...(input.reason ? { note: input.reason } : {}), ...bonus, ...(params.priority ? { priority: true } : {}), approvalAware: true, ...(params.secondFactor ? { secondFactor: params.secondFactor } : {}) };
      // v0.18.6 (G4-F3, F4): a driver group or a radar zone with its rule; the server picks the free drivers.
      const target = input.action === "admin.trip.assign" ? { driverId: params.driverId } : params.groupId ? { groupId: params.groupId } : params.radarZoneId && params.ruleId ? { radarZoneId: params.radarZoneId, ruleId: params.ruleId } : { driverIds: params.driverIds ?? [] };
      const path = `/admin/trips/${encodeURIComponent(trip.tripId)}/${input.action === "admin.trip.assign" ? "assign" : "radar-group"}`;
      const body = { ...common, ...target };
      asShown(input, trip, path, body);
      // Contract 0.18.298 bonusInside: the send ran at once; its bonus may wait for a second admin (then nothing was raised).
      let bonusWaits = false;
      const readBonus = <T,>(answer: T): T => { bonusWaits = isPendingApproval((answer as { bonusApproval?: unknown } | undefined)?.bonusApproval); return answer; };
      const done = (message: string): CommandResult => ({ message: bonusWaits ? `${message} Over the limit: waiting for a second admin.` : message, operationId: input.idempotencyKey ?? input.action, status: bonusWaits ? "pending_approval" : "committed", rev: 0 });
      const refused = (error: unknown): never => {
        const text = toolRefusal(error);
        if (text && error instanceof ApiError) throw new ApiError(error.status, text, { code: error.code, reason: error.reason ?? undefined, retryable: false });
        if (params.driverBonusMinor) explained(error); // a refused bonus reads (and asks for the code) as on the Driver bonus button
        throw error;
      };
      if (input.action === "admin.trip.assign") {
        await postMaybeMoney(client, `offer:${trip.tripId}`, path, body).then(readBonus, refused);
        return done("Exclusive offer sent.");
      }
      const answer = await postMaybeMoney<{ groupId?: string; offers?: Array<{ groupId?: string | null }>; skipped?: Array<{ driverId: string; reason: string }>; radarZoneSend?: RadarZoneSend }>(client, `offer:${trip.tripId}`, path, body).then(readBonus, refused);
      // A driver who already saw the ride keeps that offer, now with the raise: the server lists it outside the new group.
      const offers = answer?.offers ?? [];
      const refreshed = offers.filter((offer) => offer.groupId !== answer?.groupId).length;
      const switchedOff = (answer?.skipped ?? []).filter((s) => s.reason === "category_switched_off").length;
      const clashing = (answer?.skipped ?? []).filter((s) => s.reason === "reservation_clash").length;
      const notice = [refreshedNotice(refreshed, offers.length - refreshed, !bonusWaits && Boolean(params.driverBonusMinor || params.priority), (answer?.skipped?.length ?? 0) - switchedOff - clashing), switchedOffNotice(switchedOff), clashNotice(clashing)].filter(Boolean).join(" ") || null;
      if (answer?.groupId && params.target) rememberSendTarget(answer.groupId, params.target);
      const send = answer?.radarZoneSend;
      setActiveRadarSend(send?.active ? { tripId: trip.tripId, sendId: send.sendId, radarZoneName: params.radarZoneName ?? params.target ?? "", seconds: send.seconds, maxDrivers: send.maxDrivers, rounds: send.rounds, startedAt: send.startedAt } : null, trip.tripId);
      if (send?.active && !offers.length) return done("Nobody is free inside yet. The radar goes out again by itself.");
      return { ...done(send?.active ? "Sent. The radar goes out again by itself until a driver accepts." : "Sent to the radar group."), ...(notice ? { notice } : {}) };
    }
    if (input.action === "admin.trip.radarZoneStop") {
      // v0.18.6 (G4-F4): stop a radar zone send that goes out again by itself.
      try {
        await client.post(`/admin/trips/${encodeURIComponent(input.targetId)}/radar-zone/stop`, input.reason ? { note: input.reason } : {});
      } catch (error) {
        setActiveRadarSend(null, input.targetId);
        const text = toolRefusal(error);
        if (text && error instanceof ApiError) throw new ApiError(error.status, text, { code: error.code, reason: error.reason ?? undefined, retryable: false });
        throw error;
      }
      setActiveRadarSend(null, input.targetId);
      return done("Stopped. The radar does not go out again.");
    }
    if (input.action === "admin.growthOps.moderate") {
      // Admin › Reviews: hide or show again (POST /admin/ratings/{tripId}/{from}/hide|restore). targetId is tripId~from.
      const [tripId, from] = input.targetId.split("~");
      if (!tripId || (from !== "rider" && from !== "driver")) throw new ApiError(400, NOT_CONNECTED, { code: "invalid_request", retryable: false });
      const verb = input.after === "shown" ? "restore" : "hide";
      await client.post(`/admin/ratings/${encodeURIComponent(tripId)}/${from}/${verb}`, { reason: input.reason || (verb === "hide" ? tr("Hidden by an admin") : tr("Shown again by an admin")) });
      return done(verb === "hide" ? "Hidden." : "Shown again.");
    }
    if (input.action === "admin.approval.approve" || input.action === "admin.approval.reject") {
      const decision = input.action.endsWith("approve") ? "approve" : "reject";
      await moneyPost(client, `approval:${input.targetId}`, `/admin/approvals/${encodeURIComponent(input.targetId)}/${decision}`, { note: input.reason });
      return done(decision === "approve" ? "Approved." : "Rejected.");
    }
    if (input.action === "admin.refund.markPaid") {
      // v0.18.226 P1 step 4 (contract.json#adminApproval): a held answer is "pending_approval", never "Marked as paid.".
      const answer = await moneyPost(client, `refund-paid:${input.targetId}`, `/admin/refunds/${encodeURIComponent(input.targetId)}/paid`, { ...(input.reason ? { note: input.reason } : {}), approvalAware: true });
      return isPendingApproval(answer) ? done("Waiting for a second admin to approve.", "pending_approval") : done("Marked as paid.");
    }
    if (input.action === "admin.studio.publish" || input.action === "admin.studio.rollback") {
      // Content (contract v0.10.0 §19): one admin publishes to the zones chosen at the top; rollback per zone.
      const slot = encodeURIComponent(input.targetId);
      if (input.action === "admin.studio.publish") {
        const body = (input.value ?? {}) as { zoneIds?: string[] };
        if (!body.zoneIds?.length) throw new ApiError(400, "Choose the zones first.", { code: "invalid_request", retryable: false });
        await client.post(`/admin/content/${slot}/publish`, body);
        return done("Published.");
      }
      await client.post(`/admin/content/${slot}/rollback`, input.value ?? {});
      return done("Rolled back.");
    }
    if (input.action === "admin.zone.create" || input.action === "admin.zone.update" || input.action === "admin.zone.open" || input.action === "admin.zone.close") {
      // Zones (contract v0.11.0 §21): one admin with zones.edit; never deleted, only closed. A stale expectedVersion
      // is 409 version_mismatch: the page reloads the list and says so.
      const zone = encodeURIComponent(input.targetId);
      try {
        if (input.action === "admin.zone.create") {
          await client.post("/admin/zones", input.value);
          return done("Zone created.");
        }
        if (input.action === "admin.zone.update") {
          await client.put(`/admin/zones/${zone}`, input.value);
          return done("Zone saved.");
        }
        const verb = input.action === "admin.zone.open" ? "open" : "close";
        const body = (input.value ?? {}) as { expectedVersion?: number };
        await client.post(`/admin/zones/${zone}/${verb}`, { expectedVersion: body.expectedVersion, ...(input.reason ? { note: input.reason.slice(0, 1000) } : {}) });
        return done(verb === "open" ? "Zone opened." : "Zone closed.");
      } catch (error) {
        if (error instanceof ApiError && error.status === 409 && error.code === "version_mismatch") throw new ApiError(409, "The zone changed since you last saw it. The newest version was loaded; check it and try again.", { code: "version_mismatch", retryable: false });
        if (error instanceof ApiError && error.status === 409 && error.reason === "zone_exists") throw new ApiError(409, "A zone with this id exists.", { code: "conflict", retryable: false });
        if (error instanceof ApiError && error.status === 403 && error.reason === "zone_out_of_scope") throw new ApiError(403, "This zone is outside your scope.", { code: "forbidden", retryable: false });
        throw error;
      }
    }
    throw new ApiError(400, NOT_CONNECTED, { code: "invalid_request", retryable: false });
  }

  function nameOf(driverId: string): string {
    const driver = drivers.get(driverId);
    return driver ? fullName(driver.firstName, driver.lastName) : driverId;
  }

  /** The radar sends of a trip from its offers: one per groupId, numbered in order, named when this session sent it. */
  function radarGroupsOf(offers: ReadonlyArray<TripOffer & { groupId?: string; driverId?: string; expiresAt: string }>, tripId: string) {
    const byGroup = new Map<string, { driverIds: string[]; expiresAt: string }>();
    for (const offer of offers) {
      if (offer.kind !== "radar" || !offer.groupId) continue;
      const entry = byGroup.get(offer.groupId) ?? { driverIds: [], expiresAt: offer.expiresAt };
      if (offer.driverId) entry.driverIds.push(offer.driverId);
      if (offer.expiresAt > entry.expiresAt) entry.expiresAt = offer.expiresAt;
      byGroup.set(offer.groupId, entry);
    }
    return [...byGroup.entries()].reverse().map(([groupId, entry], index) => {
      const named = sendTarget(groupId);
      return { groupId, tripId, number: index + 1, driverIds: entry.driverIds, sentAt: entry.expiresAt, expiresAt: entry.expiresAt, by: "", ...(named ? { target: named.target, ...(named.maxDrivers ? { maxDrivers: named.maxDrivers } : {}) } : {}) };
    });
  }

  async function tripOffers(tripId: string): Promise<TripOffersView> {
    // The trip is read each time (not the list's copy): its radarZoneSend says whether a repeat still runs (G4-F4).
    const trip = await client.json<Trip>(`/admin/trips/${encodeURIComponent(tripId)}`).catch((error: unknown) => {
      const cached = trips.get(tripId);
      if (cached) return cached;
      throw error;
    });
    trips.set(trip.tripId, trip);
    const page = await client.json<Page<TripOffer & { version?: number }>>(`/admin/trips/${encodeURIComponent(tripId)}/offers?limit=50`);
    const tripCurrency = isCurrency(trip.fare.currency) ? trip.fare.currency : CURRENCY;
    // The driver bonus limits the server enforces (driver_app_config.driverBonus of the trip's zone, live; else the
    // contract default, as the server), not 0. An admin without settings.read gets the default.
    // M2: the country from the zone, else from the trip's currency (each market has its own); unknown → no limits shown.
    const limitCountry = marketOfZone(trip.zoneId)?.id ?? MARKETS.find((item) => item.currency === trip.fare.currency)?.id ?? null;
    const limits = limitCountry ? liveBonusLimits(await bonusRulesOf(trip.zoneId), limitCountry) : null;
    const byKind = bonusByKind(trip as Parameters<typeof bonusByKind>[0]);
    return {
      tripId,
      status: trip.status,
      shown: shownTrip(trip),
      currency: tripCurrency,
      offers: page.items.map((offer) => ({
        offerId: offer.offerId,
        tripId,
        driverId: offer.driverId ?? "",
        driverName: offer.driverId ? nameOf(offer.driverId) : "",
        kind: offer.kind === "radar" ? "radar" : "assigned",
        status: offer.status,
        source: "admin",
        version: offer.version ?? 1,
        sentAt: offer.expiresAt,
        expiresAt: offer.expiresAt,
        currency: tripCurrency,
        fareMinor: offer.fare.amountMinor,
        // What the driver app shows as his share: earnings (bonus included) + the pickup pay of this offer.
        driverEarningsMinor: (offer.driverEarnings?.amountMinor ?? 0) + (offer.pickupPay?.amountMinor ?? 0),
        driverBonusMinor: offer.driverBonus?.amountMinor ?? 0,
        priority: Boolean(offer.priority),
        ...(offer.groupId ? { groupId: offer.groupId } : {}),
        by: offer.source ?? "",
      })),
      // v0.18.6 (G4-F3, F4): radar offers grouped by their send, named after the driver group or radar zone when this
      // session sent it ("group Night drivers", "radar Södermalm").
      groups: radarGroupsOf(page.items, tripId),
      bonusMinor: trip.driverBonus?.amountMinor ?? 0,
      // Owner bug 2026-11-01: the server keeps the money per kind of offer (driverBonusByKind); an older server, one for both.
      bonusExclusiveMinor: byKind.exclusiveMinor,
      bonusRadarMinor: byKind.radarMinor,
      priority: Boolean((trip as { priority?: boolean }).priority),
      lockedTo: null,
      events: [],
      ...(await timersOf(trip)),
      limits: limits ?? { limitMinor: Number.MAX_SAFE_INTEGER, hardMaxMinor: Number.MAX_SAFE_INTEGER },
      limitsKnown: limits !== null,
      fareMinor: trip.fare.amountMinor,
      driverNetMinor: trip.driverEarnings?.amountMinor ?? 0,
      // The server's commission already has the bonus taken off; the box takes it off itself, so it gets the commission
      // before any bonus (owner photo 2026-11-01: "Movera paie 353,80 kr de plus" counted the 200 kr twice).
      commissionMinor: commissionBeforeBonus(trip),
      accepted: null,
      radarRepeat: radarRepeatOf(trip),
      // v0.18.7 (G5): the trip page follows this read (ETA every 30 s, the car's position, the cancel fee).
      live: tripFacts(trip),
    } as unknown as TripOffersView;
  }

  return {
    kind: "http",
    demo: false,
    ready: async () => ({ currency: isCurrency(currency) ? currency : CURRENCY, timeZone: TIME_ZONE, demo: false }),
    page: async (pageId) => catalogFor(pageId),
    list: async (name, scope, signal) => list(name, scope, signal),
    search: async (query, scope) => search(query, scope),
    command,
    revision: async () => 0,
    // C5/C6 (A15 N9, §1): one page of `limit` rows, filtered by the server (GET /admin/audit?targetId=&limit=).
    audit: async (options?: AuditQuery) => {
      if (!options?.targetId && !options?.limit) return (await all<AuditEntry>(client, "/admin/audit")).map(auditRow);
      const params = new URLSearchParams({ limit: String(options.limit ?? PAGE_LIMIT), ...(options.targetId ? { targetId: options.targetId } : {}) });
      return (await client.json<Page<AuditEntry>>(`/admin/audit?${params.toString()}`)).items.map(auditRow);
    },
    approvals: async () => (await all<Approval>(client, "/admin/approvals")).map(approvalRow).filter((row): row is ApprovalRow => row !== null),
    operation: async () => null,
    reset: async () => { throw new ApiError(400, NOT_CONNECTED, { code: "invalid_request", retryable: false }); },
    getFault: async () => "none",
    setFault: async () => undefined,
    inbox: async () => [],
    freshness: async () => new Date().toISOString(),
    // The Incidents page's safety book (owner and steps of each case) comes from the server's incidents.
    readSlice: async (key, fallback) => {
      const fromSettings = settings.readSlice(key, fallback);
      if (fromSettings) return (await fromSettings) as typeof fallback;
      // Live clean-up 1 (rule 1): a book the server does not keep yet is empty on live, never the demo seed.
      if (key === REVIEW_OPS_KEY) return (await liveReviewOps()) as typeof fallback;
      if (key === INCIDENT_OPS_KEY) {
        const country = here();
        const saved = await client.json<{ rev: number; settings: Record<string, unknown> }>(`/admin/incidents/settings?country=${country}`);
        readFor.add(`${key}|${country}`);
        return { ...emptyIncidentOps(), draftRev: saved.rev, settings: { ...emptyIncidentOps().settings, ...saved.settings } } as typeof fallback;
      }
      // v0.18.19 (owner: ONE included waiting for every zone): the reservation policy is the server's.
      if (key === "reservationOps") return (await livePolicyBook()) as typeof fallback;
      if (key === ALERTS_KEY) {
        const country = here();
        const state = await client.json<AlertBookState>(`/admin/alerts/book?country=${country}`);
        readFor.add(`${key}|${country}`);
        return bookFromServer(state, client.admin()?.adminId ?? null) as typeof fallback;
      }
      if (key !== "safetyOps") return liveEmptyBook(fallback);
      // B1.26b: the open cases (one small read); the Incidents page's history pages add theirs as they load.
      if (!incidents.size) await list(OPEN_INCIDENTS_LIST).catch(() => []);
      return bookFrom(incidents.values()) as typeof fallback;
    },
    tripOffers,
    // BQ-A08 (owner "Road route + driven line"): the driven line of the trip page.
    tripTrace: (tripId) => client.json<TripTrace>(`/admin/trips/${encodeURIComponent(tripId)}/trace`),
    trip: async (tripId) => {
      const found = await client.json<Trip>(`/admin/trips/${encodeURIComponent(tripId)}`).catch((error: unknown) => {
        if (error instanceof ApiError && error.status === 404) return null;
        throw error;
      });
      if (!found) return null;
      trips.set(found.tripId, found);
      if (!riders.has(found.riderId)) await readRiders().catch(() => []);
      const record = tripRecord(found, riders.get(found.riderId));
      remember([record]);
      return record;
    },
    nearbyDrivers: async (tripId, query) => {
      const params = new URLSearchParams({ scope: query.scope, ...(query.radiusKm !== undefined ? { radiusKm: String(query.radiusKm) } : {}) });
      const answer = await client.json<{ items: NearbyDriver[]; scope: typeof query.scope; radiusKm?: number }>(`/admin/trips/${encodeURIComponent(tripId)}/nearby-drivers?${params.toString()}`);
      const trip = trips.get(tripId);
      return { scope: answer.scope, ...(answer.radiusKm !== undefined ? { radiusKm: answer.radiusKm } : {}), items: answer.items.map((row) => nearbyRow(row, trip?.categoryId ?? "", drivers.get(row.driverId)?.rating ?? null)) };
    },
    // GET /admin/dispatch/stream as a JSON page (contract §4 AdminDispatchEvent).
    dispatchEvents: async (after) => {
      const page = await client.json<Page<{ eventId: string; sequence: number; kind: string; tripId: string; groupId?: string; offer?: { offerId: string; driverId?: string; driverBonus?: LiveMoney }; projection?: { driverBonus?: LiveMoney }; occurredAt: string }>>(`/admin/dispatch/stream?after=${after}&limit=200`);
      const items = page.items.map((event) => ({
        eventId: event.eventId,
        sequence: event.sequence,
        kind: event.kind,
        tripId: event.tripId,
        ...(event.groupId ? { groupId: event.groupId } : {}),
        ...(event.offer ? { offerId: event.offer.offerId } : {}),
        ...(event.offer?.driverId ? { driverId: event.offer.driverId, driverName: nameOf(event.offer.driverId) } : {}),
        ...(event.kind === "driver_bonus_added" && event.projection?.driverBonus ? { amountMinor: event.projection.driverBonus.amountMinor } : {}),
        occurredAt: event.occurredAt,
      })) as Awaited<ReturnType<AdminApi["dispatchEvents"]>>["items"];
      return { items, last: items.length ? items[items.length - 1]!.sequence : after };
    },
  };
}
