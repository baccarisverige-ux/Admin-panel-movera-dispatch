import { decodePolyline } from "./tripLive.ts";
import { signUpDetailsOf } from "./driverCountry.ts";
import type { ApprovalRow, AuditRow, DemoRecord, LiveTripFacts } from "../api/seed.ts";
import type { AdminRating, SupportTicket, Approval, AuditEntry, Driver, Fleet, LiveDriverRow, LiveMoney, NearbyDriver, Payment, RefundPayout, Rider, Trip, Vehicle } from "./types.ts";
import { stopVisitsOf } from "./stopVisits.ts";
import type { NearbyDriver as AssignNearbyDriver } from "../dispatch/assign.ts";
import { zoneById } from "../markets/markets.ts";
import { vehicleMissing } from "./activation.ts";
import { requiredForVehicle } from "./format.ts";
import { inView, type ServerReservation, type View } from "./reservations.ts";
import { isAppLanguage, type AppLanguage } from "../i18n/languages.ts";
import { docState, performanceFacts } from "./docState.ts";
/**
 * The server-record to demo-record mappers of the live admin API (drivers, cars, fleets, trips, riders, payments,
 * ratings, tickets, audit, approvals). Moved out of liveAdminApi.ts unchanged (file size, Rule 25); liveAdminApi.ts
 * re-exports every name, so imports from there keep working.
 */
/** route-eta-2026-12-01: GET /admin/trips/{id} road lines (contract 0.18.194; the copied Trip type predates them). */
type Roads = { routePolyline?: string; legRoute?: { target: string; polyline: string }; leg?: { target: string; polyline: string; version: number } };
export const roads = (trip: Trip): Roads => trip as Trip & Roads;

export const NOT_CONNECTED = "Not connected yet.";

/**
 * The live stand-in for a settings book the server does not keep yet: the demo default with every list emptied, so no
 * demo record (bonuses, vouchers, promotions, campaigns…) shows on live. Plain settings values (switches, limits) keep
 * their defaults, since pages such as Alerts work them out from the server's data.
 */
export function liveEmptyBook<T>(fallback: T): T {
  const strip = (value: unknown): unknown => {
    if (Array.isArray(value)) return [];
    if (value && typeof value === "object") return Object.fromEntries(Object.entries(value as Record<string, unknown>).map(([key, item]) => [key, strip(item)]));
    return value;
  };
  return strip(fallback) as T;
}

export function fullName(first: string, last?: string): string {
  return [first, last].filter(Boolean).join(" ");
}

export { docState, performanceFacts } from "./docState.ts";
export { offerTimers, pickupPayOn } from "./offerTimers.ts";

export function driverRecord(driver: Driver, live?: LiveDriverRow): DemoRecord {
  const location = live?.location ?? driver.location;
  return {
    id: driver.driverId,
    name: fullName(driver.firstName, driver.lastName),
    phone: "",
    zoneId: live?.zoneId ?? driver.zoneIds[0] ?? "",
    status: driver.accountStatus,
    kind: docState(driver.documents, driver.requiredDocuments),
    fleetId: driver.fleet?.fleetId ?? null,
    ...(driver.email ? { email: driver.email } : {}),
    ...(driver.emailVerifiedAt ? { emailVerifiedAt: driver.emailVerifiedAt } : {}),
    ...(driver.sensitiveMasked ? { liveSensitiveMasked: true } : {}),
    live: true,
    liveAccount: {
      accountStatus: driver.accountStatus,
      ...(driver.firstName ? { firstName: driver.firstName } : {}),
      documents: driver.documents ?? [],
      ...(driver.accountType ? { accountType: driver.accountType } : {}),
      ...(driver.country ? { country: driver.country } : {}),
      ...(driver.fleet ? { fleetRole: driver.fleet.role } : {}),
      ...(driver.vehicleId ? { vehicleId: driver.vehicleId } : {}),
      ...(driver.requiredDocuments ? { requiredDocuments: driver.requiredDocuments } : {}),
      ...(driver.requiredFleetDocuments ? { requiredFleetDocuments: driver.requiredFleetDocuments } : {}),
      ...(driver.categoryIds ? { categoryIds: [...driver.categoryIds] } : {}),
      ...(driver.createdAt ? { createdAt: driver.createdAt } : {}),
      ...(driver.termsAcceptedAt ? { termsAcceptedAt: driver.termsAcceptedAt } : {}),
      ...(driver.dateOfBirth ? { dateOfBirth: driver.dateOfBirth } : {}), ...signUpDetailsOf(driver), // v0.18.166 signupV2: live/driverAddress.ts
    },
    liveDriver: {
      payoutHold: driver.payoutHold ? { reason: driver.payoutHold.reason, at: driver.payoutHold.at } : null,
      onlineStatus: live?.onlineStatus ?? driver.onlineStatus,
      rating: typeof driver.rating === "number" ? driver.rating : null,
      location: location ? { lat: location.lat, lng: location.lng, measuredAt: location.measuredAt } : null,
      lastFixAt: live?.lastFixAt ?? driver.lastFixAt ?? null,
      stale: live ? live.stale : null,
      // v0.18.218 (contract.json#staleFix.admin): "Old position · measured X min ago" (only what the server sent).
      ...(live?.oldPosition === true && typeof live.positionAgeSeconds === "number" ? { oldPosition: true, positionAgeSeconds: live.positionAgeSeconds } : {}),
      activeTripId: live?.activeTripId ?? null,
      // v0.18.37 §61: "Going offline after trips".
      ...((live?.offlineAfterTrip ?? driver.offlineAfterTrip) ? { offlineAfterTrip: true } : {}),
      // v0.18.65 §86: "Next trips off".
      ...((live?.nextTripsOff ?? driver.nextTripsOff) ? { nextTripsOff: true } : {}),
      // BQ-A07: why the server set him offline (only while offline; the live row wins when it says he is back).
      ...((live?.onlineStatus ?? driver.onlineStatus) === "offline" && driver.offlineReason ? { offlineReason: driver.offlineReason, ...(driver.offlineNote ? { offlineNote: driver.offlineNote } : {}), ...(driver.offlineAt ? { offlineAt: driver.offlineAt } : {}) } : {}),
      ...(driver.performance ? { performance: performanceFacts(driver.performance) } : {}),
      // v0.18.17 (owner BL-Q4): the home area the driver set; v0.18.172 (preferredAreas.driverView): his favourite areas (names), on the same line (who sees "home nearby" booked rides).
      ...((driver as { homeArea?: { lat: number; lng: number; label?: string } }).homeArea ? { homeArea: (driver as unknown as { homeArea: { lat: number; lng: number; label?: string } }).homeArea } : {}), ...(Array.isArray((driver as { preferredAreas?: unknown }).preferredAreas) ? { preferredAreas: ((driver as unknown as { preferredAreas: { areaId: string; name: string }[] }).preferredAreas).map((a) => ({ areaId: a.areaId, name: a.name })) } : {}),
    },
  };
}

/** v0.18.34 §65 (A8/A10): a live-card row from GET /admin/live/drivers alone; the driver list's row adds details when known. */
export function presenceRecord(live: LiveDriverRow, detail?: Driver): DemoRecord {
  if (detail) return driverRecord(detail, live);
  const bare = { driverId: live.driverId, firstName: live.firstName ?? "", accountStatus: "active", onlineStatus: live.onlineStatus, zoneIds: live.zoneId ? [live.zoneId] : [], categoryIds: [], documents: [], version: 0, ...(live.vehicleId ? { vehicleId: live.vehicleId } : {}) } as unknown as Driver;
  return driverRecord(bare, live);
}

/** The live list names (Step 39, C4, C7) are in listNames.ts, kept out of the first load; re-exported here. */
export { DRIVER_BY_ID_LIST, OPEN_TICKETS_LIST, RIDE_CHECK_ALERTS_LIST, RIDE_CHECKS_OF_TRIP_LIST, WAITING_TRIPS_LIST } from "./listNames.ts";

const RIDE_CATEGORIES: string[] = ["economy", "comfort", "premium", "priority", "xl", "electric", "pet"];
const VEHICLE_STATUS: Record<string, string> = { approved: "eligible", pending: "pending", rejected: "ineligible", blocked: "on_hold" };

/**
 * v0.18.161 (contract.json#adminListFilters.carZones; owner 2026-11-25 "Yes, fix it"): the car's zone and country are
 * the server's (Vehicle.zoneId / Vehicle.country; null = none / unknown, never guessed, never SE). Only an older server
 * that sends neither field keeps the old reading (the driver's first zone and country).
 */
export function vehicleRecord(vehicle: Vehicle, drivers: ReadonlyMap<string, Driver>): DemoRecord {
  const driver = vehicle.driverId ? drivers.get(vehicle.driverId) : undefined;
  const zoneId = vehicle.zoneId !== undefined ? vehicle.zoneId ?? "" : driver?.zoneIds[0] ?? "";
  const country = vehicle.country !== undefined ? vehicle.country ?? undefined : driver?.country;
  return {
    id: vehicle.vehicleId,
    name: driver ? fullName(driver.firstName, driver.lastName) : "",
    phone: "",
    zoneId,
    status: VEHICLE_STATUS[vehicle.status] ?? vehicle.status,
    plate: vehicle.plate,
    driverId: vehicle.driverId ?? null,
    fleetId: vehicle.fleetId ?? null,
    year: vehicle.year,
    seats: vehicle.seats,
    make: vehicle.make, model: vehicle.model,
    ...(vehicle.makeId === null ? { liveMakeTyped: true as const } : {}),
    liveVehicleMissing: vehicleMissing(vehicle, country),
    ...(vehicle.fuel ? { fuel: vehicle.fuel } : {}),
    ...(RIDE_CATEGORIES.includes(vehicle.categoryIds?.[0] ?? "") ? { category: vehicle.categoryIds[0] as NonNullable<DemoRecord["category"]> } : {}),
    liveRuleProblems: [...(vehicle.ruleProblems ?? [])],
    liveCategoryIds: [...(vehicle.categoryIds ?? [])],
    liveVehicleStatus: vehicle.status,
    ...(vehicle.country === null ? { liveNoCountry: true as const } : {}),
    ...(vehicle.fitCategories ? { liveFitCategories: [...vehicle.fitCategories] } : {}),
    liveVehicleDocs: { documents: [...(vehicle.documents ?? [])], required: requiredForVehicle(vehicle, country), ...(country ? { country } : {}) },
  };
}

const FLEET_STATUS: Record<string, string> = { approved: "active", pending: "pending", rejected: "on_hold", blocked: "suspended" };

export function fleetRecord(fleet: Fleet, zoneId: string): DemoRecord {
  return { id: fleet.fleetId, name: fleet.name, phone: "", zoneId, status: FLEET_STATUS[fleet.status] ?? fleet.status, ownerId: fleet.ownerDriverId, ...(fleet.sensitiveMasked ? { liveSensitiveMasked: true } : {}) };
}

export function ownerRecord(fleet: Fleet, zoneId: string): DemoRecord {
  return {
    id: fleet.ownerDriverId,
    name: fleet.ownerName,
    phone: "",
    zoneId,
    status: FLEET_STATUS[fleet.status] ?? fleet.status,
    company: fleet.name,
    orgNumber: fleet.orgNumber,
    ...(fleet.licenceNumber ? { licenceNumber: fleet.licenceNumber } : {}),
    joinedAt: fleet.createdAt,
    ...(fleet.code ? { liveFleetCode: fleet.code } : {}),
    ...(fleet.ownerEmail ? { email: fleet.ownerEmail } : {}),
    ...(fleet.sensitiveMasked ? { liveSensitiveMasked: true } : {}),
    // v0.18.226 P1b: Fleet owners › Address missing.
    ...(fleet.addressMissing ? { addressMissing: true } : {}),
    // Step 2F: Fleet owners › VAT answer missing.
    ...(fleet.vatUnknown ? { vatUnknown: true } : {}),
  };
}

/** The demo trip's payment state (DemoRecord.kind) from the server's paymentStatus. */
function paymentKind(status?: string): string | undefined {
  if (status === "partially_refunded") return "captured";
  return status && ["pending", "authorized", "captured", "failed", "refunded"].includes(status) ? status : undefined;
}

const minorOf = (money?: LiveMoney | null): number | null => (money && Number.isFinite(money.amountMinor) ? money.amountMinor : null);

/** The server's facts of a trip, kept whole on the record (owner rule, part 3: no page invents them). */
export function tripFacts(trip: Trip): LiveTripFacts {
  return {
    kind: trip.kind,
    categoryId: trip.categoryId,
    paymentMethod: trip.paymentMethod,
    paymentStatus: trip.paymentStatus ?? null,
    currency: trip.fare.currency,
    pickup: trip.pickup,
    dropoff: trip.dropoff,
    stops: trip.stops ?? [],
    // v0.18.108 (job C9b, contract.json#autoArrive.stops): each stop's visit as the server sends it, never worked out here.
    stopVisits: stopVisitsOf(trip),
    fare: trip.fare.amountMinor,
    fareLines: (trip.fareLines ?? []).map((line) => ({ code: line.code, amountMinor: line.amount.amountMinor })),
    commission: minorOf(trip.commission),
    // BQ-M24 (v0.18.92 moneyBase.commissionRow.admin): the "Movera commission" row is this one server number, never worked out here.
    moveraKeepsNow: minorOf(trip.moveraKeepsNow),
    lostDriverPaid: minorOf(trip.lostDriverPaid),
    // v0.18.226 P1c (owner 2026-12-17, option A): the "Moveras avgift" row and the promotion row, each one server number.
    moveraCommission: minorOf(trip.moveraCommission),
    moveraCredit: minorOf(trip.moveraCredit),
    driverEarnings: minorOf(trip.driverEarnings),
    pickupPay: minorOf(trip.pickupPay),
    driverBonus: minorOf(trip.driverBonus),
    walletApplied: minorOf(trip.walletApplied),
    cashToCollect: minorOf(trip.cashToCollect),
    // BQ-A29 (v0.18.89 §90 / v0.18.90 priceDisplay.owedToMovera): the end's numbers as the server sends them; never worked out here.
    finishCashToCollect: minorOf(trip.finish?.cashToCollect),
    owedToMovera: minorOf(trip.finish?.owedToMovera),
    // Live G8 (6a): the trip page's top numbers and Money card use the server's who-gets-what, the same as its card.
    split: trip.moneySplit ? {
      riderPaid: trip.moneySplit.riderPaid.amountMinor,
      driverTotal: trip.moneySplit.driverTotal.amountMinor,
      movera: trip.moneySplit.movera.amountMinor,
      tip: minorOf(trip.moneySplit.tip) ?? minorOf(trip.tip?.amount) ?? 0,
      refunded: minorOf(trip.moneySplit.refunded) ?? 0,
    } : null,
    driverSilentAlert: trip.driverSilentAlert ?? null,
    searchStep: trip.searchStep?.kind ? { kind: trip.searchStep.kind } : null,
    ratingStatus: trip.ratingStatus ?? null,
    updatedAt: trip.updatedAt,
    // v0.18.7 (driver group 5): the live row's position and ETA, the rider summary, the terms, the waiting amounts and the cancel.
    driverLocation: trip.driverLocation ? { lat: trip.driverLocation.lat, lng: trip.driverLocation.lng, measuredAt: trip.driverLocation.measuredAt } : null,
    eta: trip.eta && Number.isFinite(trip.eta.etaSeconds) && Number.isFinite(trip.eta.distanceMeters) ? { etaSeconds: trip.eta.etaSeconds, distanceMeters: trip.eta.distanceMeters, target: trip.eta.target === "dropoff" ? "dropoff" : "pickup", at: trip.eta.at, source: trip.eta.source === "google" ? "google" : trip.eta.source === "osrm" ? "osrm" : trip.eta.source === "stale" ? "stale" : "estimate" } : null,
    // route-eta-2026-12-01 (owner "the ADMIN panel too"): the server's stored road lines, decoded; never a straight line.
    routeLine: typeof roads(trip).routePolyline === "string" ? decodePolyline(roads(trip).routePolyline!) : null,
    legLine: typeof roads(trip).leg?.polyline === "string"
      ? { target: roads(trip).leg!.target === "dropoff" ? "dropoff" : "pickup", points: decodePolyline(roads(trip).leg!.polyline), version: roads(trip).leg!.version }
      : typeof roads(trip).legRoute?.polyline === "string" ? { target: roads(trip).legRoute!.target === "dropoff" ? "dropoff" : "pickup", points: decodePolyline(roads(trip).legRoute!.polyline) } : null,
    etaLegVersion: typeof (trip.eta as { legVersion?: unknown } | undefined)?.legVersion === "number" ? ((trip.eta as unknown as { legVersion: number }).legVersion) : 0,
    rider: trip.rider?.firstName ? { firstName: trip.rider.firstName, rating: typeof trip.rider.rating === "number" ? trip.rider.rating : null } : null,
    terms: trip.terms ? {
      currency: trip.terms.currency, freeWaitMin: trip.terms.freeWaitMin, waitPerMinMinor: trip.terms.waitPerMin?.amountMinor ?? 0, waitPerMinShownMinor: typeof trip.terms.waitPerMinShown?.amountMinor === "number" ? trip.terms.waitPerMinShown.amountMinor : null, noShowAfterMin: trip.terms.noShowAfterMin, noShowFeeMinor: trip.terms.noShowFee?.amountMinor ?? 0,
      noShowDriverSharePct: trip.terms.noShowDriverSharePct, cancelFreeMin: typeof trip.terms.cancelRule?.freeMin === "number" ? trip.terms.cancelRule.freeMin : null, cancelDriverSharePct: trip.terms.cancelDriverSharePct,
      cancelAfterArrivedIsNoShow: Boolean(trip.terms.cancelAfterArrivedIsNoShow), maxPickupMoveMeters: trip.terms.maxPickupMoveMeters,
    } : null,
    waiting: trip.waiting ? { arrivedAt: trip.waiting.arrivedAt, freeUntil: trip.waiting.freeUntil, noShowAt: trip.waiting.noShowAt, chargedSeconds: trip.waiting.chargedSeconds, noShowFeeMinor: minorOf(trip.waiting.noShowFee), noShowDriverShareMinor: minorOf(trip.waiting.noShowDriverShare), chargedSecondsNow: typeof trip.waiting.chargedSecondsNow === "number" ? trip.waiting.chargedSecondsNow : null, chargedSoFarMinor: minorOf(trip.waiting.chargedSoFar),
      paidMinutes: typeof trip.waiting.paidMinutes === "number" ? trip.waiting.paidMinutes : null, rules: Array.isArray(trip.waiting.rules) ? trip.waiting.rules : [],
      freeWaitMin: typeof trip.waiting.freeWaitMin === "number" ? trip.waiting.freeWaitMin : null, noShowAfterMin: typeof trip.waiting.noShowAfterMin === "number" ? trip.waiting.noShowAfterMin : null,
      // v0.18.51 §73: the server's waitFrom (the later of arrival and pickup time for a booked ride), never worked out here.
      waitFrom: typeof trip.waiting.waitFrom === "string" ? trip.waiting.waitFrom : null,
      // v0.18.93 (job C9, contract.json#autoArrive): the server's arrival kind, stopped clock and finished stops, never worked out here.
      arrivedBy: trip.waiting.arrivedBy === "auto" || trip.waiting.arrivedBy === "tap" ? trip.waiting.arrivedBy : null,
      awaySince: typeof trip.waiting.away?.since === "string" ? trip.waiting.away.since : null,
      pausedSeconds: typeof trip.waiting.pausedSeconds === "number" ? trip.waiting.pausedSeconds : 0,
      pauseCount: typeof trip.waiting.pauseCount === "number" ? trip.waiting.pauseCount : 0 } : null,
    rideCheck: trip.rideCheck ? { checkId: trip.rideCheck.checkId, trigger: trip.rideCheck.trigger, askedAt: trip.rideCheck.askedAt, answerBy: trip.rideCheck.answerBy, answers: { ...trip.rideCheck.answers }, alertedAt: trip.rideCheck.alertedAt ?? null } : null,
    routeChange: trip.routeChange ? { status: trip.routeChange.status, dropoff: trip.routeChange.dropoff, stops: trip.routeChange.stops ?? [], totalMinor: trip.routeChange.total.amountMinor, differenceMinor: trip.routeChange.difference.amountMinor, askedAt: trip.routeChange.askedAt, answerBy: trip.routeChange.answerBy, answeredBy: trip.routeChange.answeredBy ?? null, driverEarningsMinor: minorOf(trip.routeChange.driverEarnings), earningsDifferenceMinor: minorOf(trip.routeChange.earningsDifference), driverTotalMinor: minorOf(trip.routeChange.driverTotal), pickup: trip.routeChange.pickup ?? null, reason: trip.routeChange.reason ?? null } : null,
    adminFlag: trip.adminFlag ? { flagged: trip.adminFlag.flagged, reason: trip.adminFlag.reason ?? null, by: trip.adminFlag.by ?? null, at: trip.adminFlag.at ?? null } : null,
    // v0.18.186 (contract.json#upgradeWhileSearching.projection): the server's record, never worked out here.
    upgrade: trip.upgrade && typeof trip.upgrade.fromCategoryId === "string" && typeof trip.upgrade.toCategoryId === "string" ? { fromCategoryId: trip.upgrade.fromCategoryId, toCategoryId: trip.upgrade.toCategoryId, at: trip.upgrade.at } : null,
    pin: trip.pinRequired ? { code: typeof trip.pickupPin === "string" ? trip.pickupPin : null, verified: Boolean(trip.pinVerified), attempts: typeof trip.pinAttempts === "number" ? trip.pinAttempts : null, blocked: trip.pinBlocked === true, source: trip.pinSource === "rider" || trip.pinSource === "both" ? trip.pinSource : "zone" } : null,
    cancellation: trip.cancellation ? { actor: trip.cancellation.actor, reasonCode: trip.cancellation.reasonCode, at: trip.cancellation.at, feeMinor: minorOf(trip.cancellation.fee), feeStatus: trip.cancellation.feeStatus ?? null, feeKind: trip.cancellation.feeKind ?? null, driverShareMinor: minorOf(trip.cancellation.driverShare), note: trip.cancellation.note ?? null,
      reversal: trip.cancellation.reversal ? { at: trip.cancellation.reversal.at, by: trip.cancellation.reversal.by ?? null, reason: trip.cancellation.reversal.reason ?? null, driverShareTakenBack: Boolean(trip.cancellation.reversal.driverShareTakenBack) } : null,
      refundedToWallet: trip.cancellation.refundedToWallet === true || Boolean(trip.cancellation.refundedAt) } : null,
  };
}

export function tripRecord(trip: Trip, rider?: Rider): DemoRecord {
  return {
    id: trip.tripId,
    name: rider?.firstName || trip.riderId,
    phone: rider?.phone ?? "",
    zoneId: trip.zoneId,
    status: trip.status,
    driverId: trip.driverId ?? null,
    fareOre: trip.fare.amountMinor,
    createdAt: trip.createdAt,
    tripId: trip.riderId,
    riderId: trip.riderId,
    // v0.18.205 (contract.json#guestBooking): the guest beside the rider, and which name a search matched.
    ...(trip.guestName ? { guestName: trip.guestName } : {}),
    ...(trip.searchMatch ? { searchMatch: trip.searchMatch } : {}),
    ...(trip.acceptedAt ? { acceptedAt: trip.acceptedAt } : {}),
    ...(trip.scheduledAt ? { pickupAt: trip.scheduledAt } : {}),
    ...(paymentKind(trip.paymentStatus) ? { kind: paymentKind(trip.paymentStatus) } : {}),
    ...(trip.cancellation ? { cancelReasonCode: trip.cancellation.reasonCode } : {}),
    // v0.18.8 (G6, admin-fake "Trips waiting minutes"): the server's paid waiting minutes, never a demo number.
    ...(typeof trip.waiting?.paidMinutes === "number" ? { waitingMin: trip.waiting.paidMinutes } : {}),
    version: trip.version,
    live: true,
    liveTrip: tripFacts(trip),
  } as DemoRecord;
}

/** The Reservations page's views that are also a booked ride's state in the panel's lists. */
const RIDE_STATES: readonly View[] = ["waiting", "assigned", "no_show", "failed", "cancelled"];

/** A booked ride for Dashboard › Work: the trip's row with the state of the Reservations page's own views. */
export function reservationRecord(trip: Trip, rider?: Rider): DemoRecord {
  const ride = trip as unknown as ServerReservation;
  return {
    ...tripRecord(trip, rider),
    status: RIDE_STATES.find((view) => inView(ride, view)) ?? trip.status,
    driverId: trip.driverId ?? ride.driver?.driverId ?? null,
    category: trip.categoryId as DemoRecord["category"],
  };
}

/** The language the rider's app shows, else the account's (contract.json#noticeLanguage.appLanguage); a server without the field: none. */
function riderLanguage(rider: Rider): AppLanguage | undefined {
  if (rider.appLanguage === undefined) return undefined;
  const language = rider.appLanguage ?? rider.language;
  return isAppLanguage(language) ? language : undefined;
}

/** A rider row: AdminRider. zoneId is empty, the server keeps no home zone for a rider. */
export function riderRecord(rider: Rider): DemoRecord {
  const language = riderLanguage(rider);
  return {
    id: rider.riderId,
    name: rider.firstName,
    phone: rider.phone,
    zoneId: "",
    status: rider.status,
    version: rider.version,
    ...(rider.email ? { email: rider.email } : {}),
    ...(rider.emailVerifiedAt ? { emailVerifiedAt: rider.emailVerifiedAt } : {}),
    ...(rider.sensitiveMasked ? { liveSensitiveMasked: true } : {}),
    live: true,
    liveRider: {
      ...(language ? { language } : {}),
      rating: typeof rider.rating === "number" ? rider.rating : null,
      walletMinor: minorOf(rider.wallet),
      outstandingMinor: rider.outstanding ? rider.outstanding.amountMinor : null,
      currency: rider.wallet?.currency ?? rider.outstanding?.currency ?? null,
      deletionRequestedAt: rider.deletionRequestedAt ?? null,
      moderation: rider.moderation ?? null, pinAlways: typeof rider.safety?.pinAlways === "boolean" ? rider.safety.pinAlways : null, ...(rider.rideProfile ? { rideProfile: rider.rideProfile } : {}), // v0.18.175 pinPerZone.riderChoice (read-only)
      // v0.18.7 (G5 Q3): every owed currency; an older server sends only outstanding (one currency).
      // v0.18.28 (owner Q4): every wallet balance in its own currency; an older server sends only wallet (one currency).
      walletByCurrency: Array.isArray(rider.wallets) ? rider.wallets.filter((money) => Number.isFinite(money?.amountMinor) && money.amountMinor !== 0).map((money) => ({ amountMinor: money.amountMinor, currency: money.currency })) : rider.wallet && rider.wallet.amountMinor !== 0 ? [{ amountMinor: rider.wallet.amountMinor, currency: rider.wallet.currency }] : [],
      outstandingByCurrency: Array.isArray(rider.outstandingByCurrency) && rider.outstandingByCurrency.length ? rider.outstandingByCurrency.filter((money) => Number.isFinite(money?.amountMinor)).map((money) => ({ amountMinor: money.amountMinor, currency: money.currency })) : rider.outstanding ? [{ amountMinor: rider.outstanding.amountMinor, currency: rider.outstanding.currency }] : [],
    },
  };
}

/** A payment row: the trip's PaymentIntent. name is the method, as in the demo's "Card". */
export function paymentRecord(payment: Payment, zoneId = ""): DemoRecord {
  return { id: payment.paymentId, name: payment.method, phone: "", zoneId, status: payment.status, tripId: payment.tripId, fareOre: payment.amount.amountMinor, createdAt: payment.createdAt, kind: payment.method, live: true };
}

/** A refund to send by hand (Swish/bank): the rider and the amount. */
export function refundPayoutRecord(row: RefundPayout): DemoRecord {
  return { id: row.refundId, name: row.riderName, phone: row.riderPhone, zoneId: "", status: row.payoutStatus ?? "pending", tripId: row.tripId, fareOre: row.amount.amountMinor, ...(row.createdAt ? { createdAt: row.createdAt } : {}), notes: row.reason ?? "", live: true };
}

/** A nearby driver as the assign tool shows it; the rating is the server's or null (never invented). */
export function nearbyRow(row: NearbyDriver, categoryId: string, rating: number | null): AssignNearbyDriver {
  return {
    driverId: row.driverId,
    name: row.firstName,
    onlineStatus: row.onlineStatus === "on_trip" ? "on_trip" : "online",
    distanceMeters: row.distanceMeters,
    pickupEtaSeconds: row.pickupEtaSeconds,
    zoneId: row.zoneId ?? "",
    zoneName: row.zoneId ? zoneById(row.zoneId)?.name ?? row.zoneId : "",
    categoryIds: row.categoryIds,
    categoryOk: !categoryId || row.categoryIds.includes(categoryId),
    rating,
    ...(row.location && Number.isFinite(row.location.lat) && Number.isFinite(row.location.lng) ? { at: [row.location.lat, row.location.lng] as [number, number] } : {}),
    ...(row.openOfferId ? { openOfferId: row.openOfferId } : {}),
  };
}

/** A rating as a record (Admin › Reviews): id tripId~from, the server's hidden flag as the status. */
export function ratingRecord(rating: AdminRating): DemoRecord {
  return {
    id: `${rating.tripId}~${rating.from}`,
    name: (rating.from === "rider" ? rating.riderName : rating.driverName) ?? "",
    phone: "",
    zoneId: rating.zoneId,
    status: rating.hidden ? "hidden" : "visible",
    tripId: rating.tripId,
    createdAt: rating.at,
    live: true,
    liveRating: {
      tripId: rating.tripId, from: rating.from, stars: rating.stars, tags: rating.tags, comment: rating.comment ?? null, at: rating.at,
      riderId: rating.riderId, riderName: rating.riderName ?? null, guestName: rating.guestName ?? null, driverId: rating.driverId ?? null, driverName: rating.driverName ?? null, zoneId: rating.zoneId,
      hidden: rating.hidden, hiddenBy: rating.hiddenBy ?? null, hiddenAt: rating.hiddenAt ?? null, hideReason: rating.hideReason ?? null,
    },
  };
}

/** A support ticket as the demo ticket record: the subject is the name, status open / pending / resolved / closed. */
export function ticketRecord(ticket: SupportTicket): DemoRecord {
  return { id: ticket.ticketId, name: ticket.subject, phone: "", openedBy: ticket.openedBy, zoneId: ticket.zoneId ?? "", status: ticket.status, ...(ticket.tripId ? { tripId: ticket.tripId } : {}), ...(ticket.riderId ? { riderId: ticket.riderId } : {}), createdAt: ticket.createdAt, kind: ticket.category, ...(ticket.driverId ? { driverId: ticket.driverId } : {}), live: true };
}

export function auditRow(entry: AuditEntry): AuditRow {
  const after = entry.after ?? {};
  // v0.18.294 (contract.json#auditZone): the row says its zone; an older server has it only in some changes.
  const zone = entry.zoneId ?? (typeof after["zoneId"] === "string" ? (after["zoneId"] as string) : "");
  return {
    id: entry.auditId,
    operationId: entry.requestId,
    at: entry.at,
    actorId: entry.actorId,
    ...(entry.actor === "rider" || entry.actor === "driver" || entry.actor === "admin" || entry.actor === "system" ? { actor: entry.actor } : {}),
    ...(entry.actorRole ? { actorRole: entry.actorRole } : {}),
    action: entry.action,
    targetId: entry.targetId,
    scope: zone,
    before: "",
    after: Object.keys(after).length ? JSON.stringify(after) : "",
    reason: entry.reason ?? "",
    result: entry.result === "pending_approval" ? "pending_approval" : "committed",
  };
}

const APPROVAL_STATUS: Record<Approval["status"], ApprovalRow["status"] | null> = { pending_approval: "pending", approved: "approved", rejected: "rejected", expired: null };

/** An approval row. The server's Approval has no amount: amountOre is NaN, and the page shows "Not connected yet". */
export function approvalRow(approval: Approval): ApprovalRow | null {
  const status = APPROVAL_STATUS[approval.status];
  if (!status) return null;
  return {
    id: approval.approvalId,
    action: approval.action,
    targetId: approval.targetId,
    requestedBy: approval.requestedBy,
    amountOre: Number.NaN,
    reason: "",
    status,
    ...(approval.decidedBy ? { decidedBy: approval.decidedBy } : {}),
    ...(approval.decidedAt ? { decidedAt: approval.decidedAt } : {}),
    ...(approval.decisionNote ? { decisionReason: approval.decisionNote } : {}),
  };
}
