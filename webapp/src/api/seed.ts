import type { CaseDriver } from "../safety/cases.ts";
import { TRIP_STATUSES, type TripStatus } from "../domain/contract.ts";
import type { CurrencyCode } from "../domain/money.ts";
import type { ErrorCode } from "./httpClient.ts";

/** The demo rotates trips through the 18 pre-v0.3 statuses so every seeded trip id keeps its state (no cancelled_by_system in the seed). */
const SEED_TRIP_STATUSES = TRIP_STATUSES.filter((status) => status !== "cancelled_by_system");
import { MARKETS } from "../markets/markets.ts";
import type { RideCheck } from "../safety/rideCheck.ts";
import type { ContactsSms } from "../config/sosContactsSms.ts";
import { marketRows } from "./marketSeed.ts";
import { sosDriverId } from "./presence.ts";
import type { ShownTrip } from "../live/tripShown.ts";
import { seedRideChecks } from "./rideCheckSeed.ts";

export const PLATE = "ABC 123";
export const TRIP_ID = "T0001";
export const PHONE = "+46 70 100 00 01";

const FIRST = ["Erik", "Sara", "Noah", "Maja", "Lars", "Ingrid", "Oscar", "Linnea", "Axel", "Freja", "Hugo", "Alva", "Lukas", "Ella", "Nils", "Astrid"];
const LAST = ["Lind", "Berg", "Ek", "Holm", "Söder", "Nyström", "Dahl", "Blom", "Wallin", "Sand", "Fors", "Lund"];
const STATUSES = ["pending", "active", "on_hold", "suspended"] as const;
const DOC_STATES = ["needed", "in_review", "approved", "rejected", "expiring", "expired"] as const;

export type DemoRecord = {
  id: string;
  name: string;
  phone: string;
  /** v0.18.205 (contract.json#guestBooking): the guest a live trip was booked for, and which name a search matched. */
  guestName?: string;
  searchMatch?: "trip_id" | "phone" | "holder_name" | "guest_name";
  /** Live support tickets (A1 live fix): who opened it, so a driver's ticket alert sits with the drivers. */
  openedBy?: "rider" | "driver" | "admin";
  zoneId: string;
  status: string;
  plate?: string;
  tripId?: string;
  /** U3 prep (step 34): the server's rider id on tickets, incidents and trips; the panel joins riders by it, never by phone. */
  riderId?: string;
  driverId?: string | null;
  fareOre?: number;
  kind?: string;
  fleetId?: string | null;
  year?: number;
  seats?: number;
  fuel?: "petrol" | "diesel" | "electric" | "hybrid";
  category?: "economy" | "comfort" | "premium" | "priority" | "xl" | "electric" | "pet";
  make?: string;
  model?: string;
  waitingMin?: number;
  /** G3-R4: riders online in a zone (LiveDriverList.ridersOnline, list "ridersOnline"). */
  count?: number;
  /** G3-D5: supply and demand of a zone (LiveDriverList.zoneSupply, list "zoneSupply"). */
  supply?: { online: number; free: number; busy: number; waiting: number; level: "ok" | "tight" | "short"; shortage: boolean };
  previousStatus?: string;
  /** Trips: when a driver accepted an admin offer (the assign tool), for the "Driver on the way" list. */
  acceptedAt?: string;
  notes?: string;
  pickupAt?: string;
  createdAt?: string;
  returnAt?: string | null;
  policyVersion?: string;
  email?: string;
  /** Live riders / drivers (v0.18.76 G30): when the e-mail was proven; absent = Not verified. Demo records have none. */
  emailVerifiedAt?: string;
  company?: string;
  orgNumber?: string;
  /** v0.18.226 (contract.json#documentNumbers.read): live fleet owners: the company's licence number. */
  licenceNumber?: string;
  ownerId?: string;
  joinedAt?: string;
  /** Incidents (live, contract v0.7.0): who raised it, the phone's GPS, the car's position, the escalation. */
  raisedBy?: "rider" | "driver" | "system";
  phoneLat?: number;
  phoneLng?: number;
  phoneAt?: string | null;
  carLat?: number;
  carLng?: number;
  carAt?: string | null;
  escalatedAt?: string | null;
  version?: number;
  /** Live incidents (contract v0.12.0 §22): the server rings for this case (SOS, car lost, Ride check "I need help"). */
  alarm?: boolean;
  /** Live Ride check incidents (contract v0.12.0 §22): what the app reported. */
  liveRideCheck?: LiveRideCheck;
  /** Live SOS incidents (contract v0.18.101 §92, BQ-V34): Incident.contactsSms, the SMS to the driver's emergency contacts. */
  liveContactsSms?: ContactsSms;
  /** Live SOS incidents (contract v0.18.148 sosPressTime): Incident.pressedAt, when the SOS that opened the case was pressed. */
  livePressedAt?: string;
  /** Live incidents: Incident.driver, the driver's name, car and plate the case itself carries. */
  liveCaseDriver?: CaseDriver;
  /** Live build: the record came from the Movera server. Nothing on it may be invented (owner rule, part 3). */
  live?: true;
  /**
   * v0.18.54 §76 (contract.json#adminMasking): the server masked this record's phone / e-mail / date of birth (or a
   * fleet's owner e-mail) for this admin; the pages show Reveal with a reason (live/LiveReveal.tsx).
   */
  liveSensitiveMasked?: true;
  /** Live trips: the server's own facts (contract TripProjection), so no page derives them from the id. */
  liveTrip?: LiveTripFacts;
  /** Live drivers: the server's presence and rating (Driver, /admin/live/drivers). */
  liveDriver?: LiveDriverFacts;
  /** Live drivers (contract v0.10.1): what activation reads (Driver.documents, requiredDocuments, requiredFleetDocuments). */
  liveAccount?: LiveAccountFacts;
  /** Live cars (contract v0.10.1): the required car documents not approved yet; non-empty means the car can't be picked or driven. */
  liveVehicleMissing?: string[];
  /** Live builds: the car's documents as the server sent them (v0.17.0: reviewed on the car page, expiry typed). */
  liveVehicleDocs?: { documents: { documentId: string; type: string; status: "missing" | "in_review" | "approved" | "rejected" | "expired"; expiresAt?: string; renewalOf?: string }[]; required: string[]; country?: string };
  /** Live fleet owners (Fleet.code): the fleet's Movera code; missing until the fleet is approved. */
  liveFleetCode?: string;
  /** Live cars: the categories the car is registered for (Vehicle.categoryIds), as the server sent them. */
  liveCategoryIds?: string[];
  /** Live cars (contract v0.18.3 R2): Vehicle.ruleProblems, "<category>:<problem>" while the car breaks the rules. */
  liveRuleProblems?: string[];
  /** Live cars (v0.18.5 G2-D5.4): the server's review status (pending, approved, rejected, blocked). */
  liveVehicleStatus?: string;
  /** v0.18.161 (carZones.noCountry): the server sent Vehicle.country null: a data error shown in red. */
  liveNoCountry?: true;
  /** v0.18.178 (contract.json#carCatalogue): Vehicle.makeId null, the make was typed by the driver (Annat). */
  liveMakeTyped?: true;
  /** Live cars (v0.18.5 G2-D5.3): Vehicle.fitCategories, the categories the admin may give on approval. */
  liveFitCategories?: string[];
  /** Live riders: the server's rating, wallet and unpaid fees (AdminRider). */
  liveRider?: LiveRiderFacts;
  /** Live ratings (GET /admin/ratings, contract v0.9.0). */
  liveRating?: LiveRatingFacts;
  /** Live payouts (GET /admin/payouts, contract v0.9.0): the lines behind the amount. */
  livePayout?: { lines: { code: string; amountMinor: number; count?: number }[]; source: string; periodStart: string; periodEnd: string; tripCount: number; currency: string; summary?: { driverGetsMinor: number; moveraGetsMinor: number } | null };
  /** v0.18.226 P1b (contract.json#sellerDetails.adminList): live fleet owners whose company has no address. */
  addressMissing?: boolean;
  /** Step 2F (contract.json#sellerDetails.vatReminder): live fleet owners whose VAT question is not answered. */
  vatUnknown?: boolean;
};

export type LiveRideCheck = {
  checkId: string;
  trigger: "dropped_far" | "long_stop" | "off_route" | "possible_crash" | string;
  by: "rider" | "driver";
  /** v0.18.285: reported = the person gave a reason on the card (a case without the alarm). */
  answer: "need_help" | "no_answer" | "reported";
  shownAt?: string;
  answeredAt?: string;
  lateAnswer?: "ok" | "need_help" | string;
  /** G7 live fix: the time the person had to answer (the zone's noAnswerSeconds when asked). */
  answerSeconds?: number;
  /** v0.18.285 (contract.json#safety.rideCheck.details): what the person answered; the note is their own words. */
  reasonCode?: string;
  answers?: { questionId: string; optionId: string }[];
  note?: string;
};

export type LiveRatingFacts = { tripId: string; from: "rider" | "driver"; stars: number; tags: string[]; comment: string | null; at: string; riderId: string; riderName: string | null; guestName?: string | null; driverId: string | null; driverName: string | null; zoneId: string; hidden: boolean; hiddenBy: string | null; hiddenAt: string | null; hideReason: string | null };

export type LivePlace = { address?: string; lat: number; lng: number };
/** v0.18.108 (job C9b, contract.json#autoArrive.stops / #stopWaits.projection): one middle stop's visit as the server sends it. */
export type LiveStopVisit = { arrivedAt: string; arrivedBy: "auto" | "tap" | null; leftAt: string | null; awaySince: string | null; pausedSeconds: number; pauseCount: number };
/** Money in minor units of the trip's currency; null when the server did not send that line. */
export type LiveTripFacts = {
  /** What a step on this ride is compared with at the press (live/tripShown.ts). */
  shown?: ShownTrip;
  kind: "live" | "scheduled";
  categoryId: string;
  paymentMethod: string;
  paymentStatus: string | null;
  currency: string;
  pickup: LivePlace;
  dropoff: LivePlace;
  stops: LivePlace[];
  /** The driver and the car on the ride itself, for a role that cannot read the lists of drivers and cars. */
  driver?: { firstName: string; plate: string; car: string } | null;
  /** v0.18.108 (job C9b): per stop (same order), the server's visit; null for a stop not arrived at. Absent on older records. */
  stopVisits?: (LiveStopVisit | null)[];
  fare: number;
  fareLines: { code: string; amountMinor: number }[];
  commission: number | null;
  /** v0.18.92 (BQ-M24): the admin's "Movera commission" row — the server's moveraKeepsNow; null/absent → "Not connected yet". */
  moveraKeepsNow?: number | null;
  /** v0.18.92: the server's lostDriverPaid (admin view); null/absent when not sent. */
  lostDriverPaid?: number | null;
  /** v0.18.226 P1c: the server's moveraCommission (admin view, paid ends); null/absent → no "Moveras avgift" row. */
  moveraCommission?: number | null;
  /** v0.18.226 P1c: the server's moveraCredit (Movera's promotion); null/absent → no promotion row. */
  moveraCredit?: number | null;
  driverEarnings: number | null;
  pickupPay: number | null;
  driverBonus: number | null;
  walletApplied: number | null;
  cashToCollect: number | null;
  /** BQ-A29 (v0.18.89 §90, TripFinish.cashToCollect): the end's cash to collect as sent; null/absent when not sent. */
  finishCashToCollect?: number | null;
  /** BQ-A29 (v0.18.89 §90 / v0.18.90, TripFinish.owedToMovera): the driver's balance after the trip (above 0 he owes Movera, below 0 Movera owes him); null/absent when not sent. */
  owedToMovera?: number | null;
  /** Live G8 (contract.json#finish): the server's who-gets-what; null from a server without it. */
  split?: { riderPaid: number; driverTotal: number; movera: number; tip: number; refunded: number } | null;
  driverSilentAlert: { at?: string; [key: string]: unknown } | null;
  ratingStatus: string | null;
  updatedAt: string;
  /** v0.18.7 (G5): the driver's last position while the trip goes on with a driver (contract.json#pickupWaiting.adminLiveRow). */
  driverLocation: { lat: number; lng: number; measuredAt: string } | null;
  /** v0.18.7 (G5 Q4): the server's road-route ETA to the pickup or the drop-off; null while arrived or after the end. */
  eta: { etaSeconds: number; distanceMeters: number; target: "pickup" | "dropoff"; at: string; source: "google" | "osrm" | "estimate" | "stale" } | null;
  /** route-eta-2026-12-01: the trip's booked Google road line (GET /admin/trips/{id} routePolyline), [lat, lng] points; absent when not sent. */
  routeLine?: [number, number][] | null;
  /** route-eta-2026-12-01: the road line of the leg the live ETA follows (legRoute, re-routes included); absent when not sent. */
  legLine?: { target: "pickup" | "dropoff"; points: [number, number][]; version?: number } | null;
  /** route-eta-2026-12-01 (single source): the leg version the newest ETA follows (TripEta.legVersion; 0 = none). */
  etaLegVersion?: number;
  /** v0.18.7 (G5 Q1): the rider's first name and rating from accept to the end. */
  rider: { firstName: string; rating: number | null } | null;
  /** v0.18.7: the rules the trip is charged by. */
  terms: { currency: string; freeWaitMin: number; waitPerMinMinor: number; /** A1 v0.18.85: incl. the app fee (rider pays); null from an older server. */ waitPerMinShownMinor: number | null; noShowAfterMin: number; noShowFeeMinor: number; noShowDriverSharePct: number; cancelFreeMin: number | null; cancelDriverSharePct: number; cancelAfterArrivedIsNoShow: boolean; maxPickupMoveMeters: number } | null;
  /** v0.18.7 (G5 Q5/Q6): the waiting at the pickup with the no-show amounts and the running cost. */
  waiting: { arrivedAt: string; freeUntil: string; noShowAt: string; chargedSeconds: number; noShowFeeMinor: number | null; noShowDriverShareMinor: number | null; chargedSecondsNow: number | null; chargedSoFarMinor: number | null; paidMinutes: number | null; rules: string[]; freeWaitMin: number | null; noShowAfterMin: number | null; waitFrom: string | null;
    /** v0.18.93 (job C9, contract.json#autoArrive): automatic or tapped arrival, the stopped clock while away, the finished stops (all from the server). */
    arrivedBy?: "auto" | "tap" | null; awaySince?: string | null; pausedSeconds?: number; pauseCount?: number } | null;
  /** v0.18.8 (G6): the rider PIN when the trip needs one (the admin reads it to the driver on the phone). */
  /** v0.18.175 (contract.json#pinPerZone.pinSource): source = why the trip needs a PIN (zone | rider | both; "zone" from an older server). */
  /** v0.18.186 (contract.json#upgradeWhileSearching): upgraded while searching (TripProjection.upgrade); absent on older records. */
  upgrade?: { fromCategoryId: string; toCategoryId: string; at: string } | null;
  pin: { code: string | null; verified: boolean; attempts: number | null; blocked: boolean; source: "zone" | "rider" | "both" } | null;
  /** The cancel as the server recorded it: who, the reason code, the fee, whether it is paid / owed / waived, which rule set it, and the driver's share. */
  /** v0.18.9 (G7): the server's ride check, the latest route change (with the driver's money) and the admin flag. */
  rideCheck?: { checkId: string; trigger: string; askedAt: string; answerBy: string; answers: { rider?: string; driver?: string }; alertedAt: string | null } | null;
  routeChange?: { status: string; dropoff: LivePlace; stops: LivePlace[]; totalMinor: number; differenceMinor: number; askedAt: string; answerBy: string; answeredBy: string | null; driverEarningsMinor: number | null; earningsDifferenceMinor: number | null; /** BQ-A29: TripRouteChange.driverTotal as sent (v0.18.89). */ driverTotalMinor?: number | null; /** v0.18.143 (whileSearching): the new pickup and reason of a change made while searching. */ pickup?: LivePlace | null; reason?: string | null } | null;
  adminFlag?: { flagged: boolean; reason: string | null; by: string | null; at: string | null } | null;
  /** v0.18.39 §63: the rider's latest search step (no_driver_nearby → the trip row's "No driver in reach" mark). */
  searchStep?: { kind: string } | null;
  cancellation: { actor: string; reasonCode: string; at: string; feeMinor: number | null; feeStatus: string | null; feeKind: string | null; driverShareMinor: number | null; note: string | null; reversal: { at: string; by: string | null; reason: string | null; driverShareTakenBack: boolean } | null; refundedToWallet: boolean } | null;
};
export type LiveAccountFacts = {
  accountStatus: string;
  /** The driver's own first name (Driver.firstName), for texts that name him (Add or take money's confirm). */
  firstName?: string;
  accountType?: "driver" | "fleet";
  country?: string;
  fleetRole?: "owner" | "member";
  vehicleId?: string;
  documents: { documentId: string; type: string; status: "missing" | "in_review" | "approved" | "rejected" | "expired"; expiresAt?: string; renewalOf?: string }[];
  /** The check of the driver's bank (live/bankCheck.ts). */
  bankReview?: import("../live/types.ts").BankReview;
  requiredDocuments?: string[];
  requiredFleetDocuments?: string[];
  /** v0.18.0: the categories the admin allows (PUT /admin/drivers/{id}/categories). */
  categoryIds?: string[];
  /** When the account was created (sign-up), when the server sends it. */
  createdAt?: string;
  /** When the driver accepted the terms (Driver.termsAcceptedAt). */
  termsAcceptedAt?: string;
  /** v0.18.54 §76: Driver.dateOfBirth, YYYY-MM-DD or the year only when masked. */
  dateOfBirth?: string;
  /** v0.18.166 (contract.json#signupV2): the sign-up details (live only). */
  address?: { street: string; postalCode: string; city: string };
  personalNumber?: string;
  taxiLicenseNumber?: string;
};

export type LiveDriverFacts = {
  /** v0.18.29 A2 (fix job 0) (owner Q4): this driver's payouts are paused (admin view). */
  payoutHold?: { reason: string; at: string } | null;
  onlineStatus: string;
  rating: number | null;
  location: { lat: number; lng: number; measuredAt: string } | null;
  lastFixAt: string | null;
  stale: boolean | null;
  /** v0.18.218 (contract.json#staleFix.admin): LiveDriver.positionAgeSeconds / oldPosition — the shown point was measured more than 300 s ago. */
  positionAgeSeconds?: number;
  oldPosition?: boolean;
  activeTripId: string | null;
  /** v0.18.37 §61: on a trip and going offline when his trips end (Driver / LiveDriver.offlineAfterTrip). */
  offlineAfterTrip?: boolean;
  /** v0.18.65 §86: on a trip with next-trip offers stopped (Driver / LiveDriver.nextTripsOff). */
  nextTripsOff?: boolean;
  /** BQ-A07: Driver.offlineReason / offlineNote / offlineAt (v0.18.6), only while he is offline. */
  offlineReason?: string;
  offlineNote?: string;
  offlineAt?: string;
  /** v0.18.4 (G3-D2): Driver.performance when the server sent it (GET /admin/drivers/{driverId}). */
  performance?: { acceptancePct: number | null; cancellationPct: number | null; rating: number | null };
  /** v0.18.17 (owner BL-Q4): the home area the driver set in the app. */
  homeArea?: { lat: number; lng: number; label?: string } | null;
  /** v0.18.172: Driver.preferredAreas (names). */
  preferredAreas?: { areaId: string; name: string }[];
};
/** v0.18.29 A2 (fix job 0) (G16 Q16-2): Rider.moderation. */
export type LiveRiderModeration = { level: "none" | "warning" | "paused" | "banned"; reason?: string; until: string | null; setAt?: string };

export type LiveRiderFacts = {
  /** v0.18.29 A2 (fix job 0): the rider's warning / pause / ban (null from an older server). */
  moderation?: LiveRiderModeration | null;
  rating: number | null;
  walletMinor: number | null;
  outstandingMinor: number | null;
  currency: string | null;
  deletionRequestedAt: string | null;
  /** v0.18.7 (G5 Q3): what the rider owes in every currency (unpaid cancel / no-show fees), oldest debt first. */
  outstandingByCurrency: { amountMinor: number; currency: string }[];
  /** v0.18.28 (fix job 6, owner Q4): the wallet balances, one per currency (never added together). */
  walletByCurrency?: { amountMinor: number; currency: string }[];
  /** v0.18.175 (contract.json#pinPerZone.riderChoice): the rider's own "PIN on all my rides" (null from an older server). */
  pinAlways?: boolean | null;
  /** v0.18.208 (job 1 section J, R7): the rider's saved ride profile, read-only here; missing = personal. */
  rideProfile?: "personal" | "business" | null;
};

/** A trip row: a DemoRecord whose status is a contract TripStatus. */
export type TripRecord = Omit<DemoRecord, "status" | "previousStatus"> & {
  status: TripStatus;
  previousStatus?: TripStatus;
  /** contract.json#cancelReasons code of the last cancel (admin_* when an admin cancelled). */
  cancelReasonCode?: string;
};

export type AuditRow = {
  id: string;
  operationId: string;
  at: string;
  actorId: string;
  /** Live: AuditEntry.actor (rider, driver, admin, system); demo rows are all admins. */
  actor?: "rider" | "driver" | "admin" | "system";
  /** Live: AuditEntry.actorRole, the admin's role. */
  actorRole?: string;
  action: string;
  targetId: string;
  scope: string;
  before: string;
  after: string;
  reason: string;
  result: "committed" | "rejected" | "denied" | "conflict" | "pending_approval";
};

export type OperationRow = {
  operationId: string;
  idempotencyKey: string;
  action: string;
  targetId: string;
  status: "committed" | "rejected" | "pending_approval";
  httpStatus: number;
  /** Contract error code of a stored rejection, replayed with it. */
  code?: ErrorCode;
  message: string;
  rev: number;
  at: string;
};

export type ApprovalRow = {
  id: string;
  action: string;
  targetId: string;
  requestedBy: string;
  /** Minor units of `currency` (öre, cents or millimes); the server reads it from the stored record. */
  amountOre: number;
  /** Missing on approvals saved before currencies were stored: those are SEK. */
  currency?: CurrencyCode;
  reason: string;
  status: "pending" | "approved" | "rejected";
  decidedBy?: string;
  decidedAt?: string;
  decisionReason?: string;
};

export type InboxItem = { id: string; title: string; path: string };

export type DemoDb = {
  rev: number;
  updatedAt: string;
  zones: { id: string; name: string }[];
  drivers: DemoRecord[];
  riders: DemoRecord[];
  vehicles: DemoRecord[];
  fleets: DemoRecord[];
  fleetOwners: DemoRecord[];
  trips: DemoRecord[];
  reservations: DemoRecord[];
  tickets: DemoRecord[];
  incidents: DemoRecord[];
  /** Every Ride check the driver and rider apps sent, OK or not. */
  rideChecks: RideCheck[];
  payments: DemoRecord[];
  refunds: DemoRecord[];
  payouts: DemoRecord[];
  wallet: DemoRecord[];
  templates: DemoRecord[];
  banners: DemoRecord[];
  events: DemoRecord[];
  bonuses: DemoRecord[];
  staff: DemoRecord[];
  audits: AuditRow[];
  operations: Record<string, OperationRow>;
  approvals: ApprovalRow[];
  inbox: InboxItem[];
  slices: Record<string, unknown>;
};

export const ZONES = [
  ["Z001", "Norrmalm"],
  ["Z002", "Södermalm"],
  ["Z003", "Östermalm"],
  ["Z004", "Kungsholmen"],
  ["Z005", "Vasastan"],
  ["Z006", "Bromma"],
  ["Z007", "Solna"],
  ["Z008", "Kista"],
  ["Z009", "Södertälje"],
  ["ARN", "Arlanda"],
  ["BMA", "Bromma airport"],
] as const;

function mix(index: number): number {
  let value = (index + 1) * 1103515245 + 12345;
  value = Math.imul(value ^ (value >>> 16), 0x45d9f3b);
  return (value >>> 0) % 1000;
}

function person(index: number): string {
  return `${FIRST[index % FIRST.length]} ${LAST[mix(index) % LAST.length]}`;
}

function phone(index: number): string {
  if (index === 0) return PHONE;
  const body = String(1000001 + index).padStart(7, "0");
  return `+46 70 ${body.slice(0, 3)} ${body.slice(3, 5)} ${body.slice(5)}`;
}

/** The instant the demo data is built around. */
export const SEED_NOW = "2026-10-05T16:00:00.000Z";

export function createSeed(now = SEED_NOW): DemoDb {
  const zones = ZONES.map(([id, name]) => ({ id, name }));
  const zoneId = (index: number) => zones[index % 9].id;
  const drivers = Array.from({ length: 60 }, (_, index) => ({
    id: `D${String(index + 1).padStart(4, "0")}`,
    name: person(index),
    phone: phone(index + 20),
    zoneId: zoneId(index),
    status: STATUSES[index % STATUSES.length],
    kind: DOC_STATES[index % DOC_STATES.length],
    fleetId: index % 5 === 0 ? `F${(index % 3) + 1}` : null,
  }));
  const vehicleCategories = ["economy", "comfort", "premium", "priority", "xl", "electric", "pet"] as const;
  const vehicles = Array.from({ length: 45 }, (_, index) => {
    const category = vehicleCategories[index % vehicleCategories.length];
    const fuel = category === "electric" ? "electric" as const : index % 3 === 0 ? "hybrid" as const : "petrol" as const;
    return {
      id: `V${String(index + 1).padStart(4, "0")}`,
      name: drivers[index % drivers.length].name,
      phone: "",
      zoneId: zoneId(index),
      status: index % 7 === 0 ? "ineligible" : "eligible",
      plate: index === 0 ? PLATE : `MVR ${String(100 + index)}`,
      driverId: drivers[index % drivers.length].id,
      fleetId: drivers[index % drivers.length].fleetId ?? null,
      year: index % 11 === 0 ? 2013 : 2018 + (index % 7),
      seats: category === "xl" ? 6 : 4,
      fuel,
      category,
      make: index % 2 === 0 ? "Volvo" : "Mercedes-Benz",
      model: index % 2 === 0 ? "XC40" : "E-Class",
    };
  });
  // Every driver has a car: the last fifteen Stockholm drivers get theirs after the original 45.
  const extraVehicles = drivers.slice(vehicles.length).map((driver, offset) => {
    const index = vehicles.length + offset;
    const category = vehicleCategories[index % vehicleCategories.length];
    return {
      id: `V${String(index + 1).padStart(4, "0")}`,
      name: driver.name,
      phone: "",
      zoneId: driver.zoneId,
      status: "eligible",
      plate: `MVR ${String(100 + index)}`,
      driverId: driver.id,
      fleetId: driver.fleetId ?? null,
      year: 2019 + (index % 6),
      seats: category === "xl" ? 6 : 4,
      fuel: category === "electric" ? "electric" as const : "hybrid" as const,
      category,
      make: index % 2 === 0 ? "Volvo" : "Toyota",
      model: index % 2 === 0 ? "XC60" : "Corolla",
    };
  });
  const riders = Array.from({ length: 250 }, (_, index) => ({
    id: `R${String(index + 1).padStart(4, "0")}`,
    name: person(index + 3),
    phone: phone(index),
    zoneId: zoneId(index),
    status: index % 17 === 0 ? "blocked" : "active",
    tripId: `T${String((index % 600) + 1).padStart(4, "0")}`,
  }));
  const trips = Array.from({ length: 600 }, (_, index) => ({
    id: `T${String(index + 1).padStart(4, "0")}`,
    name: riders[index % riders.length].name,
    phone: riders[index % riders.length].phone,
    zoneId: zoneId(index),
    status: SEED_TRIP_STATUSES[index % SEED_TRIP_STATUSES.length],
    driverId: index % 4 === 0 ? null : drivers[index % drivers.length].id,
    fareOre: 4900 + (index % 40) * 100,
    createdAt: new Date(Date.parse(now) - (index % 30) * 86400000).toISOString(),
  }));
  const reservations = Array.from({ length: 40 }, (_, index) => {
    const pickupAt = new Date(Date.parse(now) + (20 + index * 45) * 60_000).toISOString();
    return {
      id: `B${String(index + 1).padStart(3, "0")}`,
      name: riders[index].name,
      phone: riders[index].phone,
      zoneId: zoneId(index),
      status: index % 11 === 0 ? "cancelled" : index % 5 === 0 ? "waiting" : index % 7 === 0 ? "booked" : "assigned",
      driverId: index % 5 === 0 || index % 7 === 0 || index % 11 === 0 ? null : drivers[index % drivers.length].id,
      category: vehicleCategories[index % vehicleCategories.length],
      pickupAt,
      returnAt: index % 8 === 0 ? new Date(Date.parse(pickupAt) + 8 * 60 * 60_000).toISOString() : null,
      policyVersion: index < 20 ? "res-2" : "res-1",
    };
  });
  const tickets = Array.from({ length: 35 }, (_, index) => ({
    id: `S${String(index + 1).padStart(3, "0")}`,
    name: riders[index].name,
    phone: riders[index].phone,
    zoneId: zoneId(index),
    status: index % 3 === 0 ? "open" : "claimed",
  }));
  const incidents = Array.from({ length: 6 }, (_, index) => ({
    id: `INC-${index + 1}`,
    name: riders[index].name,
    phone: riders[index].phone,
    zoneId: zoneId(index),
    status: index === 0 ? "queued" : "closed",
    driverId: index === 0 ? sosDriverId(drivers, zoneId(index)) : null,
  }));
  const payments = Array.from({ length: 300 }, (_, index) => ({
    id: `PAY${String(index + 1).padStart(4, "0")}`,
    name: "Card",
    phone: "",
    zoneId: zoneId(index),
    status: index % 8 === 0 ? "failed" : "captured",
    fareOre: index === 199 ? 60_000 : 10000 + index * 10,
  }));
  const refunds = Array.from({ length: 20 }, (_, index) => ({
    id: `RF${String(index + 1).padStart(3, "0")}`,
    name: payments[index].id,
    phone: "",
    zoneId: payments[index].zoneId,
    status: "refunded",
    fareOre: 5000,
  }));
  const payouts = Array.from({ length: 8 }, (_, index) => ({
    id: `PO${index + 1}`,
    name: `Week ${index + 1}`,
    phone: "",
    zoneId: "Z001",
    status: "scheduled",
    driverId: drivers[index].id,
    fareOre: 125000,
  }));
  const wallet = Array.from({ length: 30 }, (_, index) => ({
    id: `W${index + 1}`,
    name: riders[index].name,
    phone: riders[index].phone,
    zoneId: riders[index].zoneId,
    status: "posted",
    fareOre: 10000,
    driverId: riders[index].id,
  }));
  const templates = Array.from({ length: 19 }, (_, index) => ({
    id: `TPL${index + 1}`,
    name: `Island ${index + 1}`,
    phone: "",
    zoneId: "Z001",
    status: "draft",
  }));
  const banners = Array.from({ length: 6 }, (_, index) => ({
    id: `BN${index + 1}`,
    name: `Rider home ${index + 1}`,
    phone: "",
    zoneId: "Z001",
    status: "draft",
  }));
  const events = ["Summer", "Nobel", "Marathon", "Midsummer"].map((name, index) => ({
    id: `EV${index + 1}`,
    name,
    phone: "",
    zoneId: zoneId(index),
    status: "draft",
  }));
  const bonuses = [
    ["ARN120", "Airport 120"],
    ["EVE60", "Evening 60"],
    ["PEAK80", "Peak 80"],
  ].map(([id, name]) => ({ id, name, phone: "", zoneId: "ARN", status: "active" }));
  const roles = ["super", "ops", "support", "safety", "finance"];
  const staff = Array.from({ length: 12 }, (_, index) => ({
    id: `A${index + 1}`,
    name: person(index + 8),
    phone: phone(index + 400),
    zoneId: "Z001",
    status: roles[index % roles.length],
  }));
  const fleets = ["North fleet", "South fleet", "Airport fleet"].map((name, index) => ({
    id: `F${index + 1}`,
    name,
    phone: "",
    zoneId: zones[index].id,
    status: "active",
    ownerId: index === 1 ? "O2" : "O1",
  }));
  const abroad = marketRows(now, { riders, drivers, zones: zones.slice(0, 9).map((zone) => zone.id) });
  const rideChecks = seedRideChecks(now, { trips, riders, vehicles: [...vehicles, ...extraVehicles] });
  return {
    rev: 1,
    updatedAt: now,
    zones: MARKETS.flatMap((item) => item.zones.map(({ id, name }) => ({ id, name }))),
    drivers: [...drivers, ...abroad.drivers],
    riders: [...riders, ...abroad.riders],
    vehicles: [...vehicles, ...extraVehicles, ...abroad.vehicles],
    fleets: [...fleets, ...abroad.fleets],
    fleetOwners: abroad.fleetOwners,
    trips: [...trips, ...abroad.trips],
    reservations: [...reservations, ...abroad.sePastReservations, ...abroad.reservations],
    tickets: [...tickets, ...abroad.tickets],
    incidents: [...incidents, ...abroad.incidents, ...rideChecks.incidents],
    rideChecks: rideChecks.checks,
    payments: [...payments, ...abroad.payments],
    refunds,
    payouts: [...payouts, ...abroad.payouts],
    wallet,
    templates,
    banners,
    events,
    bonuses,
    staff,
    audits: [],
    operations: {},
    approvals: [],
    inbox: [
      { id: "in-1", title: `${drivers[4].name} has an expiring document`, path: `/drivers/${drivers[4].id}` },
      { id: "in-2", title: `${reservations[0].id} has no driver`, path: `/reservations/${reservations[0].id}` },
    ],
    slices: {},
  };
}

export type ZoneScope = string | readonly string[] | null;

export function inScope<T extends { zoneId: string }>(rows: T[], scope: ZoneScope): T[] {
  if (!scope) return rows;
  if (Array.isArray(scope)) {
    const allowed = new Set(scope);
    return rows.filter((row) => allowed.has(row.zoneId));
  }
  return rows.filter((row) => row.zoneId === scope);
}

export function searchDb(db: DemoDb, query: string, scope: ZoneScope = null): { kind: string; id: string; label: string; path: string }[] {
  const needle = query.trim().toLowerCase();
  if (!needle) return [];
  const hits: { kind: string; id: string; label: string; path: string }[] = [];
  const consider = (kind: string, row: DemoRecord, path: string) => {
    const hay = `${row.id} ${row.name} ${row.phone} ${row.plate ?? ""} ${row.tripId ?? ""}`.toLowerCase();
    if (hay.includes(needle)) hits.push({ kind, id: row.id, label: `${row.name || row.plate || row.id}`, path });
  };
  for (const row of inScope(db.drivers, scope)) consider("driver", row, `/drivers/${row.id}`);
  for (const row of inScope(db.riders, scope)) consider("rider", row, `/riders/${row.id}`);
  for (const row of inScope(db.trips, scope)) consider("trip", row, `/trips/${row.id}`);
  for (const row of inScope(db.vehicles, scope)) consider("vehicle", row, `/vehicles/${row.id}`);
  for (const row of inScope(db.reservations, scope)) consider("reservation", row, `/reservations/${row.id}`);
  for (const row of inScope(db.tickets, scope)) consider("ticket", row, `/tickets/${row.id}`);
  return hits.slice(0, 8);
}
