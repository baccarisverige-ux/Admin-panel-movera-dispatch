import { readFileSync } from "node:fs";
import { expect, type Page, type Route } from "@playwright/test";
import { activationMissing } from "../src/live/activation";

/**
 * A faked Movera server for the live trips screens (playwright.live.config.ts starts the app with
 * VITE_ADMIN_API=http://127.0.0.1:4310; every call to that origin is answered here with page.route).
 */
export const API = "http://127.0.0.1:4310";

export const ADMIN = {
  adminId: "A1",
  email: "owner@movera.se",
  name: "Nora Lind",
  firstName: "Nora Lind",
  role: "super",
  permissions: ["overview.read", "drivers.read", "trips.read", "riders.read", "zones.read", "finance.read", "payments.refund"],
  scope: { zones: "all" },
  idleTimeoutSeconds: 900,
  approvalExempt: true,
};

const SEK = (amountMinor: number) => ({ amountMinor, currency: "SEK" });

export const COMPLETED_TRIP = {
  tripId: "T2001",
  status: "completed",
  version: 7,
  sequence: 12,
  kind: "live",
  createdAt: "2026-10-25T08:00:00Z",
  acceptedAt: "2026-10-25T08:01:30Z",
  updatedAt: "2026-10-25T08:31:00Z",
  riderId: "R501",
  driverId: "D1001",
  vehicleId: "V1",
  zoneId: "Z001",
  categoryId: "standard",
  pickup: { address: "Sergels torg 1, Stockholm", lat: 59.3326, lng: 18.0649 },
  dropoff: { address: "Arlanda Terminal 5", lat: 59.6498, lng: 17.9238 },
  stops: [],
  fare: SEK(52000),
  fareLines: [
    { code: "base", amount: SEK(4500) },
    { code: "distance", amount: SEK(31000) },
    { code: "time", amount: SEK(16500) },
  ],
  driverEarnings: SEK(41600),
  commission: SEK(10400),
  // v0.18.92 (BQ-M24): the admin view's one "Movera commission" number (paid trip, no later change: = commission).
  moveraKeepsNow: SEK(10400),
  paymentMethod: "card",
  paymentStatus: "captured",
  ratingStatus: "rated",
  pinRequired: false,
  driver: { driverId: "D1001", firstName: "Anna", vehicle: { vehicleId: "V1", make: "Volvo", model: "V90", plate: "ABC 123" } },
};

export const ACTIVE_TRIP = {
  ...COMPLETED_TRIP,
  tripId: "T2002",
  status: "in_trip",
  version: 3,
  createdAt: "2026-10-26T09:10:00Z",
  acceptedAt: "2026-10-26T09:11:00Z",
  updatedAt: "2026-10-26T09:20:00Z",
  riderId: "R502",
  fare: SEK(23000),
  fareLines: [],
  paymentStatus: "authorized",
  ratingStatus: "none",
};

export const CANCELLED_TRIP = {
  ...COMPLETED_TRIP,
  tripId: "T2003",
  status: "cancelled_by_rider",
  version: 4,
  createdAt: "2026-10-26T07:00:00Z",
  acceptedAt: undefined,
  updatedAt: "2026-10-26T07:04:00Z",
  riderId: "R503",
  driverId: undefined,
  vehicleId: undefined,
  driver: undefined,
  fare: SEK(0),
  fareLines: [],
  paymentStatus: "pending",
  cancellation: { actor: "rider", reasonCode: "changed_mind", at: "2026-10-26T07:04:00Z", fee: null },
};

export const OFFERS = [
  { offerId: "O1", tripId: "T2001", kind: "radar", status: "declined", version: 2, expiresAt: "2026-10-25T08:00:40Z", fare: SEK(52000), driverEarnings: SEK(41600) },
  { offerId: "O2", tripId: "T2001", kind: "exclusive", status: "claimed", version: 2, expiresAt: "2026-10-25T08:01:45Z", fare: SEK(52000), driverEarnings: SEK(41600) },
];


export const DRIVER = {
  driverId: "D1001",
  accountStatus: "on_hold",
  onlineStatus: "offline",
  firstName: "Anna",
  lastName: "Berg",
  email: "anna@example.se",
  // v0.18.76 G30: Anna's e-mail was proven by a code (the admin shows Verified, title with the date).
  emailVerifiedAt: "2026-11-12T10:15:00Z",
  country: "SE",
  cityId: "stockholm_lan",
  accountType: "driver",
  zoneIds: ["Z001"],
  categoryIds: ["standard"],
  fleet: { fleetId: "F1", name: "Taxi Nord AB", role: "member", status: "approved", linkedAt: "2026-10-20T10:00:00Z" },
  documents: [
    { documentId: "DOC1", type: "terms", status: "approved" },
    { documentId: "DOC2", type: "driving_license", status: "in_review" },
  ],
  requiredDocuments: ["terms", "driving_license"],
  version: 2,
};

export const OWNER = { ...DRIVER, driverId: "D1000", firstName: "Bo", lastName: "Nord", email: "bo@example.se", accountStatus: "active", accountType: "fleet", fleet: { ...DRIVER.fleet, role: "owner" }, documents: [{ documentId: "DOC5", type: "terms", status: "approved" }, { documentId: "DOC6", type: "driving_license", status: "approved" }], version: 5 };

export const FLEET = {
  fleetId: "F1",
  name: "Taxi Nord AB",
  orgNumber: "556000-0001",
  country: "SE",
  cityId: "stockholm_lan",
  ownerDriverId: "D1000",
  ownerName: "Bo Nord",
  ownerEmail: "bo@example.se",
  status: "approved",
  code: "MV-AAAA1",
  driverCount: 2,
  vehicleCount: 1,
  createdAt: "2026-10-18T09:00:00Z",
  version: 3,
};

/** A driver's request (he asked with the code), an owner's invite to a number without an account, and one that expired. */
export const INVITATIONS = [
  { invitationId: "INV1", fleetId: "F1", fleetName: "Taxi Nord AB", direction: "driver_request", driverId: "D1002", driverName: "Carl Ek", status: "pending", createdAt: "2026-10-24T08:00:00Z", expiresAt: "2026-10-31T08:00:00Z", version: 1 },
  { invitationId: "INV2", fleetId: "F1", fleetName: "Taxi Nord AB", direction: "owner_invite", phone: "+46700000002", status: "pending", createdAt: "2026-10-25T09:30:00Z", expiresAt: "2026-11-01T09:30:00Z", version: 1 },
  { invitationId: "INV3", fleetId: "F1", fleetName: "Taxi Nord AB", direction: "owner_invite", driverId: "D1003", driverName: "Eva Lund", phone: "+46700000003", status: "pending", createdAt: "2026-10-10T09:30:00Z", expiresAt: "2026-10-17T09:30:00Z", version: 1 },
];

const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");

/** Safety part 1 (contract v0.7.0 §15): an SOS from a rider and a car-lost case, both new. */
export const SOS_INCIDENT = {
  incidentId: "inc_1", tripId: "T2002", kind: "sos", severity: "critical", status: "open", version: 1, raisedBy: "rider", zoneId: "Z001",
  riderId: "R502", driverId: "D1001", position: { lat: 59.3331, lng: 18.0651, accuracyM: 8, at: "2026-10-26T09:20:30Z" },
  driverPosition: { lat: 59.334, lng: 18.066, accuracy: 5, measuredAt: "2026-10-26T09:20:40Z" }, openedAt: "2026-10-26T09:20:31Z", updatedAt: "2026-10-26T09:20:31Z",
};
export const LOST_INCIDENT = {
  incidentId: "inc_2", tripId: "T2001", kind: "driver_silent", severity: "critical", status: "open", version: 1, raisedBy: "system", zoneId: "Z001",
  riderId: "R501", driverId: "D1001", openedAt: "2026-10-26T08:50:00Z", updatedAt: "2026-10-26T08:50:00Z",
};
/** Safety part 2 (contract v0.12.0 §22): the driver's Ride check "I need help" (alarm) and the rider's no answer (silent). */
export const RIDE_CHECK_HELP = {
  incidentId: "inc_3", tripId: "T2002", kind: "ride_check", severity: "critical", status: "open", version: 1, raisedBy: "driver", zoneId: "Z001", alarm: true,
  riderId: "R502", driverId: "D1001", rideCheck: { checkId: "rc-help-1", trigger: "off_route", by: "driver", answer: "need_help", shownAt: "2026-10-26T09:30:00Z", answeredAt: "2026-10-26T09:30:20Z" },
  position: { lat: 59.3331, lng: 18.0651, accuracyM: 8, at: "2026-10-26T09:30:20Z" }, openedAt: "2026-10-26T09:30:20Z", updatedAt: "2026-10-26T09:30:20Z",
};
export const RIDE_CHECK_SILENT = {
  incidentId: "inc_4", tripId: "T2001", kind: "ride_check", severity: "critical", status: "open", version: 1, raisedBy: "system", zoneId: "Z001", alarm: false,
  riderId: "R501", driverId: "D1001", rideCheck: { checkId: "rc-quiet-1", trigger: "long_stop", by: "rider", answer: "no_answer", shownAt: "2026-10-26T09:40:00Z", lateAnswer: "ok" },
  openedAt: "2026-10-26T09:42:00Z", updatedAt: "2026-10-26T09:43:00Z",
};
export type Incident = Record<string, unknown> & { incidentId: string; status: string; version: number };

/** GET /admin/riders (AdminRider): wallet and unpaid fees from the server. */
export const RIDERS = [
  { riderId: "R501", firstName: "Ida", phone: "+46700000501", email: "ida@example.se", emailVerifiedAt: "2026-11-12T10:15:00Z", rating: 4.9, status: "active", version: 2, outstanding: null, wallet: { amountMinor: 5000, currency: "SEK" }, consents: {} },
  { riderId: "R502", firstName: "Omar", phone: "+46700000502", status: "active", version: 1, outstanding: { amountMinor: 4900, currency: "SEK" }, wallet: { amountMinor: 0, currency: "SEK" }, consents: {} },
];

/** GET /admin/live/drivers: Anna online on T2002 with a fresh position. */
export const LIVE_DRIVERS = { items: [{ driverId: "D1001", firstName: "Anna", onlineStatus: "on_trip", moving: true, location: { lat: 59.3345, lng: 18.0632, accuracy: 6, measuredAt: "2026-10-26T09:20:40Z" }, lastFixAt: "2026-10-26T09:20:41Z", stale: false, activeTripId: "T2002", tripStatus: "in_trip", vehicleId: "V1", plate: "ABC 123", zoneId: "Z001" }], staleAfterSeconds: 120, serverTime: "2026-10-26T09:21:00Z" };

export const PAYMENTS = [
  { paymentId: "pay_T2001", tripId: "T2001", amount: { amountMinor: 52000, currency: "SEK" }, method: "card", purpose: "trip", status: "captured", createdAt: "2026-10-25T08:31:00Z", cashCollected: { amountMinor: 0, currency: "SEK" }, walletApplied: { amountMinor: 0, currency: "SEK" } },
  { paymentId: "pay_T2003", tripId: "T2003", amount: { amountMinor: 4500, currency: "SEK" }, method: "cash", purpose: "trip", status: "failed", createdAt: "2026-10-26T07:04:00Z", cashCollected: { amountMinor: 0, currency: "SEK" }, walletApplied: { amountMinor: 0, currency: "SEK" } },
];

export const AUDIT = [
  { auditId: "41", at: "2026-10-26T08:00:00Z", actor: "admin", actorId: "A1", actorRole: "super", action: "driver.status", targetType: "driver", targetId: "D1001", reason: "Documents out of date", result: "committed", after: { zoneId: "Z001", accountStatus: "on_hold" }, requestId: "41" },
];

export const APPROVALS = [
  { approvalId: "AP7", action: "trip.refund", targetType: "trip", targetId: "T2001", status: "pending_approval", requestedBy: "A2", requestedAt: "2026-10-26T09:00:00Z" },
];

export const REFUND_PAYOUTS = [
  { refundId: "RF9", tripId: "T2003", amount: { amountMinor: 4500, currency: "SEK" }, status: "done", reason: "Charged twice", createdAt: "2026-10-26T08:10:00Z", riderId: "R503", riderName: "Lea", riderPhone: "+46700000503", payoutTo: { method: "swish", phone: "+46700000503" }, payoutStatus: "pending" },
];

export const PAYOUTS = [
  { payoutId: "PY1", driverId: "D1001", driverName: "Anna Berg", zoneId: "Z001", amount: { amountMinor: -6500, currency: "SEK" }, status: "pending", periodStart: "2026-10-19T22:00:00Z", periodEnd: "2026-10-26T23:00:00Z", createdAt: "2026-10-27T01:00:00Z", source: "weekly", tripCount: 2,
    lines: [{ code: "trips", amount: { amountMinor: 39400, currency: "SEK" }, count: 2 }, { code: "waiting", amount: { amountMinor: 600, currency: "SEK" } }, { code: "bonus", amount: { amountMinor: 1000, currency: "SEK" } }, { code: "fees", amount: { amountMinor: 2500, currency: "SEK" } }, { code: "cash_collected", amount: { amountMinor: -50000, currency: "SEK" } }] },
];
/**
 * A payout above 0 (Movera sends money; its lines add up to 435,00 kr): Mark as paid stands only on such a payout
 * (contract.json#priceDisplay.payoutSummary.markPaidBelowZero, v0.18.343). PAYOUTS[0] (PY1) stays below 0.
 */
export const PAYOUT_ABOVE_ZERO = { ...PAYOUTS[0]!, amount: { amountMinor: 43500, currency: "SEK" }, lines: PAYOUTS[0]!.lines.filter((line) => line.code !== "cash_collected") };

export const TICKETS = [
  { ticketId: "TK1", tripId: "T2001", openedBy: "rider", riderId: "R501", category: "ride_dispute", subject: "Charged too much", status: "open", feedback: { text: "Quick help, thanks!", at: "2026-10-27T11:00:00Z" }, priority: "normal", createdAt: "2026-10-26T09:00:00Z", updatedAt: "2026-10-26T09:00:00Z", zoneId: "Z001", lastMessageAt: "2026-10-26T09:00:00Z" },
];
export const TICKET_MESSAGES = [{ messageId: "M1", from: "rider", text: "The driver took a long way.", at: "2026-10-26T09:00:00Z" }];

export const RATINGS = [
  { tripId: "T2001", from: "rider", stars: 2, tags: ["clean_car"], comment: "Late and rude", at: "2026-10-25T08:40:00Z", riderId: "R501", riderName: "Ida", driverId: "D1001", driverName: "Anna Berg", zoneId: "Z001", hidden: false },
  { tripId: "T2001", from: "driver", stars: 5, tags: ["polite", "on_time"], at: "2026-10-25T08:41:00Z", riderId: "R501", riderName: "Ida", driverId: "D1001", driverName: "Anna Berg", zoneId: "Z001", hidden: false },
];

export const RISK = [
  { who: "driver", id: "D1001", name: "Anna Berg", zoneId: "Z001", signals: { cancels: { value: 40, count: 2, total: 5 }, low_rating: { value: 3.9, count: 12 } } },
  { who: "rider", id: "R502", name: "Omar", zoneId: "Z001", signals: { failed_payments: { value: 5, count: 5 } } },
];

/** One live day and one summarized day per zone in the range asked (GET /admin/kpis). */
const SE_ZONES = ["Z001", "Z002", "Z003", "Z004", "Z005", "Z006", "Z007", "Z008", "Z009", "ARN", "BMA"];
export function kpiDays(from: string, to: string) {
  const out = [];
  for (let day = from; day <= to; ) {
    const live = day === to;
    for (const zoneId of SE_ZONES.slice(1)) out.push({ date: day, zoneId, source: live ? "live" : "summary", currency: "SEK", completedTrips: 0, cancelledTrips: 0, noShows: 0, gross: 0, commission: 0, driverEarnings: 0, pickupPay: 0, driverBonus: 0, cashCollected: 0, walletApplied: 0, newRiders: 0, newDrivers: 0, tips: 0, refunds: 0, fees: 0, moveraEarnings: 0 });
    out.push({ date: day, zoneId: "Z001", source: live ? "live" : "summary", currency: "SEK", completedTrips: 3, cancelledTrips: 1, noShows: 0, gross: 123400, commission: 24680, driverEarnings: 98720, pickupPay: 1500, driverBonus: 0, cashCollected: 52000, walletApplied: 0, newRiders: 1, newDrivers: 0, tips: 2000, refunds: 1000, fees: 4000, moveraEarnings: 25000 });
    const next = new Date(`${day}T12:00:00Z`);
    next.setUTCDate(next.getUTCDate() + 1);
    day = next.toISOString().slice(0, 10);
  }
  return out;
}

export const VEHICLE = { vehicleId: "V1", make: "Volvo", model: "V90", year: 2022, color: "black", plate: "ABC 123", seats: 4, categoryIds: ["standard"], status: "pending", version: 1, fleetId: "F1", driverId: "D1001" };

const CORS = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "GET,POST,PATCH,OPTIONS", "access-control-expose-headers": "*" };

export type Call = { method: string; path: string; headers: Record<string, string>; body: unknown };
export type TripState = {
  trips: Record<string, unknown>[];
  /** Contract v0.15.0 §24: GET /admin/waitlist answers these. */
  /** Contract v0.16.0 §11: GET /admin/errors and PATCH /admin/errors/{errorId} answer these. */
  errors?: { id: string; app: string; platform: string; appVersions: string[]; message: string; topFrame?: string; kind: string; count: number; devices: number; firstSeen: string; lastSeen: string; status: string; fixedAt?: string }[];
  /** Owner 2026-11-11: phone numbers with a wrong-code sign-in lock; POST /admin/auth/sign-in-locks/unlock lifts them (unlocked keeps each call's phone). */
  signInLocks?: string[];
  unlocked?: string[];
  waitlist?: { phone: string; app: "rider" | "driver"; locale?: string; firstAt: string; lastAt: string; count: number }[];
  calls: Call[];
  /** Answer GET /admin/trips with this status (e.g. 500) instead of the list. */
  listFails?: number;
  /** Hold GET /admin/trips this many ms (loading state). */
  listDelayMs?: number;
  refundDelayMs?: number;
  /** Changes to the signed-in admin (language, permissions). */
  admin?: Partial<typeof ADMIN> & { language?: string };
  drivers: (typeof DRIVER)[];
  fleets: (typeof FLEET)[];
  vehicles: (typeof VEHICLE)[];
  /** Answer GET /admin/drivers with this status instead of the list. */
  driversFail?: number;
  /** Step 39 (0.28a): GET /admin/drivers and GET /admin/trips page by `limit` with a numeric cursor (the real server pages at 50). */
  pagedLists?: boolean;
  /** v0.18.78 (L78-A): the first page (no cursor) of the admin lists carries `total` (default off: an old or uncounted server). */
  listTotals?: boolean;
  /** v0.18.78 (L78-A): a server before v0.18.78: GET /admin/incidents with driverId / riderId answers 400 unknown_filter. */
  oldIncidentFilters?: boolean;
  /** Hold POST /admin/drivers/{id}/status this many ms. */
  statusDelayMs?: number;
  /** v0.18.76 G30: the country's emailVerifiedForApproval is on: Activate of a driver without emailVerifiedAt answers 409 email_not_verified. */
  emailCheckForApproval?: boolean;
  /**
   * Payment screens D-5: GET /admin/riders/{id}/business-receipt-email answers these per rider id (masked or full as the
   * test sets it, or a number = that HTTP error). Not set = an older server without the route (404 No route).
   */
  workEmails?: Record<string, Record<string, unknown> | number>;
  /** Payment screens D-1: GET /admin/riders/{id}/payment-defaults, the same way (not set = an older server without the route). */
  paymentDefaults?: Record<string, Record<string, unknown> | number>;
  invitations: (typeof INVITATIONS)[number][];
  /** GET /admin/incidents and the incident feed (contract v0.7.0). */
  incidents: Incident[];
  /** Feed events so far: one per change, numbered from 1. */
  incidentEvents: { eventId: string; sequence: number; kind: string; incident: Incident; occurredAt: string; serverTime: string }[];
  riders: Record<string, unknown>[];
  payouts: Record<string, unknown>[];
  tickets: Record<string, unknown>[];
  supportSettings?: Record<string, unknown>;
  alertBook?: Record<string, unknown>;
  /** v0.18.20: the alerts the fake server "found" besides the open incidents (default none), and those marked done. */
  serverAlerts?: Record<string, unknown>[];
  closedAlerts?: string[];
  incidentSettings?: Record<string, unknown>;
  reservationPolicy?: { includedWaitingMinutes: number; rev: number };
  reviewRules?: Record<string, unknown>;
  reviewQueue?: Record<string, unknown>[];
  ticketMessages: Record<string, unknown>[];
  ratings: Record<string, unknown>[];
  approvals: (typeof APPROVALS)[number][];
  refundPayouts: (typeof REFUND_PAYOUTS)[number][];
  /** v0.17.2: more rows of GET /admin/live/drivers (e.g. a driver in Paris). */
  liveDrivers: Record<string, unknown>[];
  /** G3 (v0.18.4): nobody online on the server (no Anna either). */
  noLiveDrivers?: boolean;
  /** G3-R4 (v0.18.4): LiveDriverList.ridersOnline. */
  ridersOnline?: { zoneId: string; count: number }[];
  /** G3-D5 (v0.18.4): LiveDriverList.zoneSupply. */
  zoneSupply?: { zoneId: string; online: number; free: number; busy: number; waiting: number; level: "ok" | "tight" | "short"; shortage: boolean }[];
  /** G3-R1 (v0.18.4): more GET /admin/audit lines (e.g. driver.auto_offline). */
  audit?: Record<string, unknown>[];
  /** v0.18.9 (G7): GET /admin/ride-checks rows, admin trip notes and opened cases. */
  rideChecks?: Record<string, unknown>[];
  notes?: Record<string, unknown>[];
  cases?: Record<string, unknown>[];
};

/** Step 39: one server page (limit, numeric cursor = the next index), as the riders list has paged since step 33. */
function pageOf<T>(all: T[], url: URL): { items: T[]; nextCursor: string | null } {
  const limit = Number(url.searchParams.get("limit") ?? all.length) || all.length;
  const start = Number(url.searchParams.get("cursor") ?? 0) || 0;
  return { items: all.slice(start, start + limit), nextCursor: start + limit < all.length ? String(start + limit) : null };
}

/** contract v0.18.299 (contract.json#supportDesk.staffInbox.stage): new = no staff member ever had or answered it; closed = solved or closed. */
/** v0.18.299: the numbers of both sides, sent with the first page: conversations per stage, and those with something unread. */
const inboxCounts = (tickets: Record<string, unknown>[]) => {
  const side = (rider: boolean) => {
    const own = tickets.filter((item) => (item["openedBy"] === "admin" ? Boolean(item["riderId"]) : item["openedBy"] === "rider") === rider);
    const of = (stage: string) => own.filter((item) => item["stage"] === stage).length;
    return { new: of("new"), ongoing: of("ongoing"), closed: of("closed"), unread: own.filter((item) => item["unreadForAdmin"]).length };
  };
  return { rider: side(true), driver: side(false) };
};
/** v0.18.299: with order=newest a safety conversation that is not over stands first, whatever its time. */
const waitsForSafety = (item: Record<string, unknown>) => item["category"] === "safety" && item["status"] !== "resolved" && item["status"] !== "closed";
const staged = (tickets: Record<string, unknown>[]): Record<string, unknown>[] => tickets.map((item) => {
  const touched = item["assignedTo"] || item["notFinished"] || (item["workedBefore"] as unknown[] | undefined)?.length || (item["messages"] as { from: string; auto?: string }[] | undefined)?.some((m) => m.from === "support" && !m.auto);
  return { stage: item["status"] === "resolved" || item["status"] === "closed" ? "closed" : touched ? "ongoing" : "new", ...item };
});

export async function fakeTripServer(page: Page, init: Partial<TripState> = {}): Promise<TripState> {
  const state: TripState = { trips: [COMPLETED_TRIP, ACTIVE_TRIP, CANCELLED_TRIP].map((trip) => ({ ...trip })), calls: [], drivers: [{ ...DRIVER }, { ...OWNER }], fleets: [{ ...FLEET }], vehicles: [{ ...VEHICLE }], invitations: INVITATIONS.map((item) => ({ ...item })), incidents: [], incidentEvents: [], riders: RIDERS.map((item) => ({ ...item })), payouts: PAYOUTS.map((item) => ({ ...item })), tickets: TICKETS.map((item) => ({ ...item })), ticketMessages: TICKET_MESSAGES.map((item) => ({ ...item })), ratings: RATINGS.map((item) => ({ ...item })), approvals: APPROVALS.map((item) => ({ ...item })), refundPayouts: REFUND_PAYOUTS.map((item) => ({ ...item })), liveDrivers: [], ...init };
  /** v0.18.78: `total` on the first page of a list (listTotals on), counted with the same filters as the page. */
  const counted = <B extends object>(body: B, all: unknown[], url: URL): B & { total?: number } => (state.listTotals && !url.searchParams.get("cursor") ? { ...body, total: all.length } : body);
  const feed = (kind: string, incident: Incident) => state.incidentEvents.push({ eventId: `ev${state.incidentEvents.length + 1}`, sequence: state.incidentEvents.length + 1, kind, incident: { ...incident }, occurredAt: "2026-10-26T09:21:00Z", serverTime: "2026-10-26T09:21:00Z" });
  if (!init.incidentEvents) state.incidents.forEach((incident) => feed(incident.escalatedAt ? "incident_escalated" : "incident_opened", incident));
  const json = (route: Route, status: number, body: unknown) => route.fulfill({ status, headers: { ...CORS, "content-type": "application/json" }, body: JSON.stringify(body) });
  const wait = (ms?: number) => (ms ? new Promise((resolve) => setTimeout(resolve, ms)) : Promise.resolve());
  await page.route(`${API}/**`, async (route) => {
    const request = route.request();
    const method = request.method();
    const url = new URL(request.url());
    if (method === "OPTIONS") return route.fulfill({ status: 204, headers: CORS });
    const body = request.postDataJSON?.() ?? null;
    state.calls.push({ method, path: url.pathname + url.search, headers: request.headers(), body });
    const p = url.pathname;
    // Contract v0.17.2 (contract.json#adminListFilters): zoneId, zoneIds and country narrow the lists.
    const named = [...(url.searchParams.get("zoneId") ? [url.searchParams.get("zoneId")!] : []), ...url.searchParams.getAll("zoneIds").flatMap((part) => part.split(",")).filter(Boolean)];
    const country = url.searchParams.get("country");
    const ofCountry = country ? new Set(SEED_ZONES().filter((zone) => zone.country === country).map((zone) => zone.zoneId)) : null;
    const picked = named.length || ofCountry ? new Set((named.length ? named : [...ofCountry!]).filter((zone) => !ofCountry || ofCountry.has(zone))) : null;
    const inZones = <T,>(items: T[], zoneOfItem: (item: T) => readonly string[]) => (picked ? items.filter((item) => zoneOfItem(item).some((zone) => picked.has(zone))) : items);
    const zoneField = (item: unknown) => [String((item as { zoneId?: string }).zoneId ?? "")];
    const tripZone = (tripId: unknown) => String(state.trips.find((trip) => trip.tripId === tripId)?.zoneId ?? "Z001");
    if (p === "/api/v1/admin/auth/sign-in" && body?.password !== "correct-horse") return json(route, 401, { code: "unauthenticated", message: "Unauthenticated", requestId: "r-401", retryable: false, reason: "invalid_credentials" });
    if (p === "/api/v1/admin/auth/sign-in") return json(route, 200, { accessToken: "access-1", refreshToken: "refresh-1", expiresIn: 900, actor: "admin", admin: { ...ADMIN, ...state.admin } });
    if (p === "/api/v1/admin/auth/sign-out") return route.fulfill({ status: 204, headers: CORS });
    if (request.headers().authorization !== "Bearer access-1") return json(route, 401, { code: "unauthenticated", message: "Sign in again.", requestId: "r-401", retryable: false });
    // Contract v0.16.1 §9: the admin saves their own panel language; the next sign-in answers it too.
    if (p === "/api/v1/admin/auth/me" && method === "PATCH") {
      const sent = (body ?? {}) as { language?: string | null; firstName?: string | null };
      if (sent.firstName !== undefined) {
        // v0.18.18: the own first name.
        state.admin = { ...(state.admin ?? {}), firstName: sent.firstName ?? undefined };
        return json(route, 200, { ...ADMIN, ...state.admin });
      }
      const language = sent.language;
      const { language: _old, ...rest } = state.admin ?? {};
      void _old;
      state.admin = language ? { ...rest, language } : rest;
      return json(route, 200, { ...ADMIN, ...state.admin });
    }
    if (p === "/api/v1/admin/auth/me" && method === "GET") return json(route, 200, { ...ADMIN, ...state.admin });
    // Contract v0.11.0 §20: the zone list every live screen reads (fakeZones() answers writes too).
    if (p === "/api/v1/admin/zones" && method === "GET") return json(route, 200, { zones: SEED_ZONES() });
    // v0.18.110 BQ-V44: Drivers › Bonuses on live reads the server's bonus campaigns (none in this fake).
    if (p === "/api/v1/admin/bonuses" && method === "GET") return json(route, 200, { items: [], nextCursor: null });
    if (p === "/api/v1/admin/drivers") {
      if (state.driversFail) return json(route, state.driversFail, { code: "unavailable", message: "The server is busy.", requestId: "r-503", retryable: false });
      const status = url.searchParams.get("accountStatus");
      const q = (url.searchParams.get("q") ?? "").toLowerCase();
      const all = inZones(state.drivers, (item) => item.zoneIds).filter((item) => (!status || item.accountStatus === status) && (!q || JSON.stringify(item).toLowerCase().includes(q)));
      return json(route, 200, counted(state.pagedLists ? pageOf(all, url) : { items: all, nextCursor: null }, all, url));
    }
    const driver = /^\/api\/v1\/admin\/drivers\/([^/]+)(\/status)?$/.exec(p);
    if (driver) {
      const index = state.drivers.findIndex((item) => item.driverId === driver[1]);
      if (index < 0) return json(route, 404, { code: "not_found", message: "No such driver.", requestId: "r-404d", retryable: false });
      if (!driver[2]) return json(route, 200, state.drivers[index]);
      await wait(state.statusDelayMs);
      const current = state.drivers[index];
      if (body.expectedVersion !== current.version) return json(route, 409, { code: "version_mismatch", message: "Stale version", requestId: "r-409d", retryable: false, projection: current });
      if (!body.note) return json(route, 400, { code: "invalid_request", message: "note is required", requestId: "r-400d", retryable: false });
      // Contract v0.10.1: active needs every required document approved (a fleet owner also the company's).
      const missing = body.accountStatus === "active" ? activationMissing(current as Parameters<typeof activationMissing>[0]) : [];
      if (missing.length) return json(route, 409, { code: "documents_not_approved", message: "Required documents are not approved", requestId: "r-409a", retryable: false, details: missing });
      if (state.emailCheckForApproval && body.accountStatus === "active" && !(current as { emailVerifiedAt?: string }).emailVerifiedAt) return json(route, 409, { code: "invalid_transition", reason: "email_not_verified", message: "Conflict", requestId: "r-409e", retryable: false, projection: current });
      state.drivers[index] = { ...current, accountStatus: body.accountStatus, version: current.version + 1 };
      return json(route, 200, state.drivers[index]);
    }
    const filtered = <T extends { status: string }>(items: T[]) => {
      const status = url.searchParams.get("status");
      const q = (url.searchParams.get("q") ?? "").toLowerCase();
      return items.filter((item) => (!status || item.status === status) && (!q || JSON.stringify(item).toLowerCase().includes(q)));
    };
    // Like the server (REMINDERS 60): fleets / vehicles ignore the zone pick; their total counts the admin's whole scope.
    if (p === "/api/v1/admin/fleets") return json(route, 200, counted({ items: filtered(state.fleets), nextCursor: null }, filtered(state.fleets), url));
    if (p === "/api/v1/admin/vehicles") return json(route, 200, counted({ items: filtered(state.vehicles), nextCursor: null }, filtered(state.vehicles), url));
    if (p === "/api/v1/admin/fleets/F1") {
      const [owner, member] = [state.drivers.find((item) => item.driverId === "D1000"), state.drivers.find((item) => item.driverId === "D1001")];
      return json(route, 200, {
        fleet: state.fleets[0],
        drivers: [owner, member].filter(Boolean).map((item) => ({ driverId: item!.driverId, firstName: item!.firstName, lastName: item!.lastName, accountStatus: item!.accountStatus, onlineStatus: item!.onlineStatus, linkedAt: "2026-10-20T10:00:00Z" })),
        vehicles: state.vehicles,
        invitations: state.invitations.filter((item) => item.status === "pending"),
      });
    }
    if (p === "/api/v1/admin/fleets/F1/code") {
      state.fleets[0] = { ...state.fleets[0]!, code: "MV-BBBB2", version: state.fleets[0]!.version + 1 };
      return json(route, 200, state.fleets[0]);
    }
    const invitation = /^\/api\/v1\/admin\/fleets\/F1\/invitations\/([^/]+)\/(accept|cancel)$/.exec(p);
    if (invitation) {
      const item = state.invitations.find((row) => row.invitationId === invitation[1]);
      if (!item) return json(route, 404, { code: "not_found", message: "No such invitation in this fleet.", requestId: "r-inv404", retryable: false, reason: "invitation_not_found" });
      if (Date.parse(item.expiresAt) < Date.parse("2026-10-25T12:00:00Z")) return json(route, 409, { code: "invalid_transition", message: "The invitation has expired.", requestId: "r-inv409", retryable: false, reason: "invitation_expired" });
      if (invitation[2] === "accept" && !item.driverId) return json(route, 409, { code: "invalid_transition", message: "That number has no account yet.", requestId: "r-inv409b", retryable: false, reason: "driver_not_signed_up" });
      item.status = invitation[2] === "accept" ? "accepted" : "cancelled";
      return json(route, 200, { ...item, decidedAt: "2026-10-25T12:00:00Z", version: 2 });
    }
    if (p === "/api/v1/admin/fleets/F1/drivers/D1001/remove") return json(route, 409, { code: "invalid_transition", message: "The driver is on a trip.", requestId: "r-trip", retryable: false, reason: "on_trip" });

    /* ---- P1d v0.18.226 (contract.json#documentNumbers), own block: like a server before 0.18.226 unless a spec answers these routes itself. */
    if (p.startsWith("/api/v1/admin/document-numbers")) return json(route, 404, { code: "not_found", message: "This operation is not enabled on this server.", requestId: "r-404n", retryable: false, reason: "operation_not_enabled" });

    if (p === "/api/v1/admin/documents/DOC2/file") return route.fulfill({ status: 200, headers: { ...CORS, "content-type": "image/png" }, body: PNG });
    if (p === "/api/v1/admin/documents/DOC2/review") {
      state.drivers = state.drivers.map((item) => (item.driverId === "D1001" ? { ...item, documents: item.documents.map((doc) => (doc.documentId === "DOC2" ? { ...doc, status: body.decision } : doc)) } : item));
      return json(route, 200, { documentId: "DOC2", ownerId: "D1001", type: "driving_license", status: body.decision, version: 2, reviewNote: body.note });
    }
    const review = /^\/api\/v1\/admin\/vehicles\/([^/]+)\/review$/.exec(p);
    if (review) {
      const index = state.vehicles.findIndex((item) => item.vehicleId === review[1]);
      if (index < 0) return json(route, 404, { code: "not_found", message: "No such vehicle.", requestId: "r-404v", retryable: false });
      if (body.expectedVersion !== state.vehicles[index].version) return json(route, 409, { code: "version_mismatch", message: "Stale version", requestId: "r-409v", retryable: false });
      state.vehicles[index] = { ...state.vehicles[index], status: body.decision, version: state.vehicles[index].version + 1 };
      return json(route, 200, state.vehicles[index]);
    }
    if (p === "/api/v1/admin/riders") {
      // Step 33: the server's search (q: phone contains, first name contains, rider id exact) and cursor paging (limit; the cursor is the next index).
      const q = (url.searchParams.get("q") ?? "").trim().toLowerCase();
      const all = inZones(state.riders, (rider) => state.trips.filter((trip) => trip.riderId === rider["riderId"]).map((trip) => String(trip.zoneId)).concat(state.trips.some((trip) => trip.riderId === rider["riderId"]) ? [] : ["Z001"]))
        .filter((rider) => !q || String(rider["phone"] ?? "").includes(q) || String(rider["firstName"] ?? "").toLowerCase().includes(q) || String(rider["riderId"]) === q);
      const limit = Number(url.searchParams.get("limit") ?? all.length) || all.length;
      const start = Number(url.searchParams.get("cursor") ?? 0) || 0;
      const items = all.slice(start, start + limit);
      return json(route, 200, counted({ items, nextCursor: start + limit < all.length ? String(start + limit) : null }, all, url));
    }
    if (p === "/api/v1/admin/live/drivers") return json(route, 200, { ...LIVE_DRIVERS, items: inZones([...(state.noLiveDrivers ? [] : LIVE_DRIVERS.items), ...state.liveDrivers], zoneField), ...(state.ridersOnline ? { ridersOnline: inZones(state.ridersOnline, zoneField), ridersOnlineWindowSeconds: 120 } : {}), ...(state.zoneSupply ? { zoneSupply: inZones(state.zoneSupply, zoneField) } : {}) });
    if (p === "/api/v1/admin/payments") {
      const items = inZones(PAYMENTS, (item) => [tripZone(item.tripId)]);
      return json(route, 200, counted({ items, nextCursor: null }, items, url));
    }
    if (p === "/api/v1/admin/audit") {
      // C5/C6 (A15 N9, §1): the server's targetId filter and page limit.
      const targetId = url.searchParams.get("targetId");
      const limit = Number(url.searchParams.get("limit") ?? 0);
      const rows = [...(state.audit ?? []), ...AUDIT].filter((row) => !targetId || (row as { targetId?: string }).targetId === targetId);
      return json(route, 200, { items: limit ? rows.slice(0, limit) : rows, nextCursor: null });
    }
    if (p === "/api/v1/admin/approvals") return json(route, 200, { items: state.approvals, nextCursor: null });
    const decided = /^\/api\/v1\/admin\/approvals\/([^/]+)\/(approve|reject)$/.exec(p);
    if (decided) {
      state.approvals = state.approvals.filter((item) => item.approvalId !== decided[1]);
      return json(route, 200, { approvalId: decided[1], status: decided[2] === "approve" ? "approved" : "rejected" });
    }
    // C7 (A15 N12): the server's status filter (repeated status=…).
    if (p === "/api/v1/admin/payouts" && method === "GET") return json(route, 200, { items: inZones(state.payouts, zoneField).filter((item) => !url.searchParams.getAll("status").length || url.searchParams.getAll("status").includes(String(item["status"]))), nextCursor: null });
    if (p === "/api/v1/admin/payouts" && method === "POST") {
      const made = { payoutId: `PY${state.payouts.length + 1}`, driverId: body.driverId, driverName: "Anna Berg", zoneId: "Z001", amount: { amountMinor: 41600, currency: "SEK" }, status: "pending", periodStart: body.from, periodEnd: body.to, createdAt: "2026-10-27T10:00:00Z", source: "manual", tripCount: 1, lines: [{ code: "trips", amount: { amountMinor: 41600, currency: "SEK" }, count: 1 }] };
      state.payouts.unshift(made);
      return json(route, 201, made);
    }
    const payoutPaid = /^\/api\/v1\/admin\/payouts\/([^/]+)\/paid$/.exec(p);
    if (payoutPaid) {
      const item = state.payouts.find((row) => row["payoutId"] === payoutPaid[1]);
      if (!item) return json(route, 404, { code: "not_found", message: "No such payout.", requestId: "r-404p", retryable: false });
      item["status"] = "paid";
      item["paidAt"] = "2026-10-27T10:05:00Z";
      return json(route, 200, item);
    }
    if (p === "/api/v1/admin/tickets") return json(route, 200, { items: staged(inZones(state.tickets, zoneField).filter((item) => { const who = url.searchParams.get("assignedTo"); const held = (item["assignedTo"] as { adminId: string } | undefined)?.adminId; const statuses = url.searchParams.getAll("status"); const kind = url.searchParams.get("personKind"); const rider = item["openedBy"] === "admin" ? Boolean(item["riderId"]) : item["openedBy"] === "rider"; return (!kind || (kind === "rider") === rider) && (!statuses.length || statuses.includes(String(item["status"]))) && (!who || (who === "none" ? !held : held === (who === "me" ? ADMIN.adminId : who))); })).filter((item) => { const stages = url.searchParams.getAll("stage"); return !stages.length || stages.includes(String(item["stage"])); }).sort((one, two) => (url.searchParams.get("order") === "newest" ? Number(waitsForSafety(two)) - Number(waitsForSafety(one)) : 0)), nextCursor: null, ...(url.searchParams.get("counts") === "true" ? { counts: inboxCounts(staged(inZones(state.tickets, zoneField))) } : {}) });
    // v0.18.18 admin first names (contract.json#adminNames).
    if (p === "/api/v1/admin/agents") return json(route, 200, { items: [{ adminId: ADMIN.adminId, firstName: (state.admin?.firstName as string | undefined) ?? ADMIN.firstName, role: "super", zones: ["*"] }, { adminId: "A2", role: "support", zones: ["Z001"] }] });
    const agentName = /^\/api\/v1\/admin\/agents\/([^/]+)$/.exec(p);
    if (agentName && method === "PATCH") return json(route, 200, { adminId: agentName[1], firstName: body.firstName, role: "support", zones: ["Z001"] });
    // v0.18.15 review rules (contract.json#reviewRules).
    if (p === "/api/v1/admin/reviews/rules") {
      const all = (state.reviewRules ??= {}) as Record<string, unknown>;
      if (method === "PUT") { all[body.country] = body; return json(route, 200, body); }
      const country = url.searchParams.get("country") ?? "SE";
      return json(route, 200, all[country] ?? { country, warn: { on: true, below: 4.5 }, review: { on: true, below: 4.2 }, minReviews: 3, badWords: { on: true, words: ["idiot", "stupid", "scam"] }, warningText: { sv: "Ditt betyg har sjunkit. Här är några tips för att få fler nöjda resenärer.", fr: "Votre note a baissé.", en: "Your rating has dropped." } });
    }
    if (p === "/api/v1/admin/reviews/queue") return json(route, 200, { items: state.reviewQueue ?? [] });
    const reviewDone = /^\/api\/v1\/admin\/reviews\/queue\/(driver|rider)\/([^/]+)\/done$/.exec(p);
    if (reviewDone) { state.reviewQueue = (state.reviewQueue ?? []).filter((row) => row["personId"] !== reviewDone[2]); return json(route, 200, { items: state.reviewQueue }); }
    // v0.18.19 (owner): the all-zones reservation policy.
    if (p === "/api/v1/admin/reservations/policy") {
      const doc = (state.reservationPolicy ??= { includedWaitingMinutes: 5, rev: 1 });
      if (method === "PUT") {
        if (body.expectedRev !== doc.rev) return json(route, 409, { code: "version_mismatch", message: "Someone saved first." });
        doc.rev += 1; doc.includedWaitingMinutes = body.includedWaitingMinutes;
      }
      return json(route, 200, { ...doc, updatedAt: "2026-11-03T10:00:00Z" });
    }
    // v0.18.15 incidents (contract.json#incidentDesk).
    if (p === "/api/v1/admin/incidents/settings") {
      const doc = (state.incidentSettings ??= { rev: 1, settings: {} }) as { rev: number; settings: unknown };
      if (method === "PUT") { doc.rev += 1; doc.settings = body.settings; }
      return json(route, 200, doc);
    }
    if (/^\/api\/v1\/admin\/incidents\/[^/]+\/report$/.test(p)) return route.fulfill({ status: 204, headers: CORS });
    // v0.18.15 alerts full flow (contract.json#alertDesk).
    if (p.startsWith("/api/v1/admin/alerts/")) {
      const book = (state.alertBook ??= { rev: 1, settings: {}, rules: [], records: [], mutes: {}, quiet: { on: false, from: "22:00", to: "07:00" }, people: [{ adminId: ADMIN.adminId, name: ADMIN.name }, { adminId: "A2", name: "Erik Ek" }] }) as Record<string, any>;
      const verb = /^\/api\/v1\/admin\/alerts\/([^/]+)\/(take|done|snooze|pass)$/.exec(p);
      if (verb) {
        const id = decodeURIComponent(verb[1]!);
        book.records = book.records.filter((r: Record<string, unknown>) => r["alertId"] !== id);
        const owner = verb[2] === "pass" ? body.to : ADMIN.adminId;
        book.records.push({ alertId: id, kind: body.kind, level: body.level, title: body.title, since: body.since, status: verb[2] === "take" || verb[2] === "pass" ? "taken" : verb[2] === "done" ? "done" : "snoozed", owner, events: [{ at: "2026-10-27T10:00:00Z", by: ADMIN.adminId, kind: verb[2], text: "" }] });
      }
      const mute = /^\/api\/v1\/admin\/alerts\/mutes\/([^/]+)$/.exec(p);
      if (mute) { if (method === "DELETE") delete book.mutes[mute[1]!]; else book.mutes[mute[1]!] = { until: "2099-01-01T00:00:00Z", by: ADMIN.adminId }; }
      if (p.startsWith("/api/v1/admin/alerts/quiet")) book.quiet = body;
      if (p === "/api/v1/admin/alerts/settings") { book.settings = body.settings; book.rev += 1; }
      if (p === "/api/v1/admin/alerts/rules") { book.rules = body.rules; book.rev += 1; }
      // v0.18.20 server-side alerts (contract.json#alertDesk.serverDetection): the server finds them; done closes them.
      if (verb && verb[2] === "done") state.closedAlerts = [...(state.closedAlerts ?? []), decodeURIComponent(verb[1]!)];
      const found = [
        ...state.incidents.filter((i) => (i.status === "open" || i.status === "investigating") && (i.kind !== "ride_check" || (i as { alarm?: boolean }).alarm)).map((i) => {
          const kind = i.kind === "driver_silent" ? "car_lost" : i.kind === "ride_check" ? "ride_check" : "sos";
          const who = String((i as { riderId?: string; driverId?: string }).riderId ?? (i as { driverId?: string }).driverId ?? "");
          const title = kind === "car_lost" ? { t: "Car lost: {0}", a: [who] } : kind === "ride_check" ? { t: "Ride check: {0}", a: ["Asked for help"], x: [0] } : { t: "SOS from {0}", a: [who] };
          return { alertId: `${kind}:${i.incidentId}.k1`, kind, level: "critical", title: title.t.replace("{0}", String(title.a[0])), titleT: title, zoneId: i.zoneId, country: "SE", since: i.openedAt ?? "2026-10-27T09:50:00Z", state: "open", ref: { incidentId: i.incidentId, tripId: i.tripId } };
        }),
        ...(state.serverAlerts ?? []),
      ].filter((a) => !(state.closedAlerts ?? []).includes(a.alertId));
      return json(route, 200, { ...book, alerts: found });
    }
    // v0.18.15 support desk (contract.json#supportDesk).
    if (p === "/api/v1/admin/support/settings") {
      if (method === "PUT") { state.supportSettings = { ...body, updatedAt: "2026-10-27T10:00:00Z" }; return json(route, 200, state.supportSettings); }
      const country = url.searchParams.get("country") ?? "SE";
      return json(route, 200, state.supportSettings && state.supportSettings["country"] === country ? state.supportSettings : { country, rev: 1, agents: [{ adminId: "A2", name: "Erik Ek" }], topics: ["ride_dispute", "help", "lost_item", "payment", "account", "safety", "other"].map((code) => ({ code, on: true, firstReplyMin: code === "safety" ? 5 : 60, solveHours: 24 })) });
    }
    const deskVerb = /^\/api\/v1\/admin\/tickets\/([^/]+)\/(claim|leave|assign|topic|waiting|solve|finish|reopen|case|note|close)$/.exec(p);
    if (deskVerb) {
      const item = state.tickets.find((row) => row["ticketId"] === deskVerb[1]);
      if (!item) return json(route, 404, { code: "not_found", message: "No such ticket.", requestId: "r-404k", retryable: false });
      const verb = deskVerb[2];
      if (verb === "claim") { item["assignedTo"] = { adminId: ADMIN.adminId, name: ADMIN.name }; for (const key of ["notFinished", "leftAt", "leftReason", "leftBy"]) delete item[key]; }
      if (verb === "leave") { delete item["assignedTo"]; Object.assign(item, { notFinished: true, leftAt: "2026-10-27T10:32:00Z", leftReason: "left", leftBy: { adminId: ADMIN.adminId, name: "Nora" } }); }
      if (verb === "finish") { item["status"] = "resolved"; delete item["assignedTo"]; }
      if (verb === "close") { item["status"] = "closed"; delete item["assignedTo"]; }
      if (verb === "assign") { if (body.adminId) item["assignedTo"] = { adminId: body.adminId, name: body.adminId }; else delete item["assignedTo"]; }
      if (verb === "topic") item["category"] = body.category;
      if (verb === "waiting") item["status"] = body.waiting ? "pending" : "open";
      if (verb === "solve") item["status"] = "resolved";
      if (verb === "reopen") item["status"] = "open";
      // Contract 0.18.317 (contract.json#supportDesk.note): a note changes nothing else of the conversation.
      if (verb === "note") (item["notes"] as unknown[]).push({ adminFirstName: "Nora", at: "2026-10-27T10:15:00Z", text: body.note });
      if (verb === "case") item["incidentId"] = "inc_CASE1";
      return json(route, 200, { ...staged([item])[0], messages: item["messages"] ?? state.ticketMessages });
    }
    const ticket = /^\/api\/v1\/admin\/tickets\/([^/]+)(\/reply)?$/.exec(p);
    if (ticket) {
      const item = state.tickets.find((row) => row["ticketId"] === ticket[1]);
      if (!item) return json(route, 404, { code: "not_found", message: "No such ticket.", requestId: "r-404k", retryable: false });
      if (ticket[2]) {
        // As the server (src/support/tickets.ts adminReply): a closed ticket takes no answer.
        if (item["status"] === "closed") return json(route, 409, { code: "invalid_transition", reason: "ticket_closed", message: "This ticket is closed.", requestId: "r-409t", retryable: false });
        const thread = (item["messages"] as typeof state.ticketMessages | undefined) ?? state.ticketMessages;
        thread.push({ messageId: `M${thread.length + 1}`, from: "support", text: body.text, at: "2026-10-27T10:00:00Z", adminName: "Nora Lind" });
        item["status"] = body.status ?? "pending";
      }
      return json(route, 200, { ...staged([item])[0], messages: item["messages"] ?? state.ticketMessages });
    }
    if (p === "/api/v1/admin/ratings") return json(route, 200, { items: inZones(state.ratings, zoneField), nextCursor: null });
    const moderate = /^\/api\/v1\/admin\/ratings\/([^/]+)\/(rider|driver)\/(hide|restore)$/.exec(p);
    if (moderate) {
      const item = state.ratings.find((row) => row["tripId"] === moderate[1] && row["from"] === moderate[2]);
      if (!item) return json(route, 404, { code: "not_found", message: "No such rating.", requestId: "r-404r", retryable: false });
      item["hidden"] = moderate[3] === "hide";
      return json(route, 200, item);
    }
    if (p === "/api/v1/admin/risk/signals") return json(route, 200, { items: inZones(RISK, zoneField), nextCursor: null });
    // Contract v0.16.0 §11: Crashes & errors, newest lastSeen first; PATCH needs an Idempotency-Key.
    if (p === "/api/v1/admin/errors" && method === "GET") {
      const q = url.searchParams;
      const items = (state.errors ?? []).filter((item) => (!q.get("app") || item.app === q.get("app")) && (!q.get("platform") || item.platform === q.get("platform")) && (!q.get("version") || item.appVersions.includes(q.get("version")!)) && (!q.get("status") || item.status === q.get("status")));
      return json(route, 200, { items: [...items].sort((a, b) => Date.parse(b.lastSeen) - Date.parse(a.lastSeen)), nextCursor: null });
    }
    const errorGroup = /^\/api\/v1\/admin\/errors\/([^/]+)$/.exec(p);
    if (errorGroup && method === "PATCH") {
      if (!request.headers()["idempotency-key"]) return json(route, 400, { code: "invalid_request", message: "Idempotency-Key is required", requestId: "r-400e", retryable: false });
      const item = (state.errors ?? []).find((group) => group.id === errorGroup[1]);
      if (!item) return json(route, 404, { code: "not_found", message: "No such error group.", requestId: "r-404e", retryable: false });
      item.status = body.status;
      if (body.status === "fixed") item.fixedAt = "2026-10-29T12:00:00Z";
      else delete item.fixedAt;
      return json(route, 200, item);
    }
    // Contract v0.15.0 §24: the sign-in waiting list.
    if (p === "/api/v1/admin/waitlist") {
      const app = url.searchParams.get("app");
      return json(route, 200, { items: (state.waitlist ?? []).filter((item) => !app || item.app === app), nextCursor: null });
    }
    if (p === "/api/v1/admin/kpis") return json(route, 200, { days: inZones(kpiDays(url.searchParams.get("fromDate") ?? "2026-10-27", url.searchParams.get("toDate") ?? "2026-10-27"), zoneField), generatedAt: "2026-10-27T10:00:00Z" });
    if (p === "/api/v1/admin/dispatch/stream") return json(route, 200, { items: [], nextCursor: null });
    // v0.18.226 P1 step 4 (contract.json#adminApproval): the second approver setting (no row = defaults, ON).
    if (p === "/api/v1/admin/payments/second-approval" && route.request().method() === "GET") return json(route, 200, { on: true, maxMinor: { SEK: 200000, EUR: 18000 }, defaults: { on: true, maxMinor: { SEK: 200000, EUR: 18000 } } });
    if (p === "/api/v1/admin/refunds/payouts") return json(route, 200, { items: state.refundPayouts, nextCursor: null });
    const paid = /^\/api\/v1\/admin\/refunds\/([^/]+)\/paid$/.exec(p);
    if (paid) {
      state.refundPayouts = state.refundPayouts.filter((item) => item.refundId !== paid[1]);
      return json(route, 200, { refundId: paid[1], payoutStatus: "paid" });
    }
    // Owner 2026-11-11: lift a number's wrong-code lock (settings.edit); the server answers { phone, lifted }.
    if (p === "/api/v1/admin/auth/sign-in-locks/unlock" && method === "POST") {
      if (!(state.admin?.permissions ?? ADMIN.permissions).includes("settings.edit")) return json(route, 403, { code: "forbidden", message: "Missing permission settings.edit.", requestId: "r-403ul", retryable: false });
      const phone = typeof body?.phone === "string" ? body.phone : "";
      if (!/^\+[1-9]\d{6,14}$/.test(phone)) return json(route, 400, { code: "invalid_request", reason: "invalid_phone", message: "Send the phone number in international form, e.g. +46701234567.", requestId: "r-400ul", retryable: false });
      (state.unlocked ??= []).push(phone);
      const lifted = (state.signInLocks ?? []).filter((item) => item === phone).length;
      state.signInLocks = (state.signInLocks ?? []).filter((item) => item !== phone);
      return json(route, 200, { phone, lifted });
    }
    // v0.18.54 §76 (contract.json#adminMasking): Reveal with a reason (rider / driver / fleet) answers the full values once;
    // the SOS reveal answers both phones of an OPEN case (reason optional, "SOS"). The fake keeps the full values in the seeds.
    const reveal = /^\/api\/v1\/admin\/(riders|drivers|fleets)\/([^/]+)\/reveal$/.exec(p);
    if (reveal && method === "POST") {
      const reason = typeof body?.reason === "string" ? body.reason.trim() : "";
      if (reason.length < 3 || reason.length > 200) return json(route, 400, { code: "invalid_request", message: "reason is required", requestId: "r-400rv", retryable: false, reason: "reason_required" });
      const revealedAt = "2026-10-26T10:00:00Z";
      if (reveal[1] === "riders") {
        const full = RIDERS.find((item) => item.riderId === reveal[2]);
        if (!full || !state.riders.some((item) => item["riderId"] === reveal[2])) return json(route, 404, { code: "not_found", message: "No such rider.", requestId: "r-404rv", retryable: false });
        return json(route, 200, { riderId: full.riderId, phone: full.phone, ...(full.email ? { email: full.email } : {}), revealedAt });
      }
      if (reveal[1] === "drivers") {
        const full = [DRIVER, OWNER].find((item) => item.driverId === reveal[2]);
        if (!full || !state.drivers.some((item) => item.driverId === reveal[2])) return json(route, 404, { code: "not_found", message: "No such driver.", requestId: "r-404dv", retryable: false });
        return json(route, 200, { driverId: full.driverId, phone: "+46701110001", email: full.email, dateOfBirth: "1990-05-17", revealedAt });
      }
      if (!state.fleets.some((item) => item.fleetId === reveal[2])) return json(route, 404, { code: "not_found", message: "No such fleet.", requestId: "r-404fv", retryable: false });
      return json(route, 200, { fleetId: reveal[2], ownerEmail: FLEET.ownerEmail, revealedAt });
    }
    const sosReveal = /^\/api\/v1\/admin\/incidents\/([^/]+)\/reveal-contacts$/.exec(p);
    if (sosReveal && method === "POST") {
      const current = state.incidents.find((item) => item.incidentId === sosReveal[1]);
      if (!current) return json(route, 404, { code: "not_found", message: "No such incident.", requestId: "r-404sv", retryable: false });
      if (!["open", "investigating"].includes(current.status)) return json(route, 409, { code: "invalid_transition", message: "The case is closed.", requestId: "r-409sv", retryable: false, reason: "incident_closed" });
      return json(route, 200, { incidentId: current.incidentId, rider: current.riderId ? { phone: RIDERS.find((item) => item.riderId === current.riderId)?.phone ?? "+46700000599" } : null, driver: current.driverId ? { phone: "+46701110001" } : null, revealedAt: "2026-10-26T10:00:00Z" });
    }
    if (p === "/api/v1/admin/incidents") {
      // B1.26b: the server's status (repeated) and tripId filters, and cursor paging by limit (contract GET /admin/incidents).
      const statuses = url.searchParams.getAll("status");
      const tripId = url.searchParams.get("tripId");
      // v0.18.78 (L78-A): driverId / riderId (AND, an unknown id = an empty page); an older server refuses the keys.
      const driverId = url.searchParams.get("driverId");
      const riderId = url.searchParams.get("riderId");
      if ((driverId !== null || riderId !== null) && state.oldIncidentFilters) return json(route, 400, { code: "invalid_request", reason: "unknown_filter", message: "Unknown filter.", requestId: "r-400uf", retryable: false });
      const rows = inZones(state.incidents, zoneField).filter((item) => (!statuses.length || statuses.includes(item.status)) && (!tripId || item.tripId === tripId) && (driverId === null || item.driverId === driverId) && (riderId === null || item.riderId === riderId));
      const from = Number(url.searchParams.get("cursor") ?? 0);
      const end = from + Number(url.searchParams.get("limit") ?? 50);
      return json(route, 200, counted({ items: rows.slice(from, end), nextCursor: end < rows.length ? String(end) : null }, rows, url));
    }
    if (p === "/api/v1/admin/incidents/stream") {
      const after = Number(url.searchParams.get("after") ?? 0);
      const items = state.incidentEvents.filter((event) => event.sequence > after);
      if ((request.headers().accept ?? "").includes("text/event-stream")) {
        return route.fulfill({ status: 200, headers: { ...CORS, "content-type": "text/event-stream" }, body: `: stream open\n\n${items.map((event) => `id: ${event.sequence}\ndata: ${JSON.stringify(event)}\n\n`).join("")}` });
      }
      return json(route, 200, { items, nextCursor: null });
    }
    if (p === "/api/v1/admin/ride-checks") {
      // C4 (A15 N15): the server's tripId / answer / from filters (contract GET /admin/ride-checks).
      const want = { tripId: url.searchParams.get("tripId"), answer: url.searchParams.get("answer"), from: url.searchParams.get("from") };
      const rows = inZones(state.rideChecks ?? [], zoneField).filter((row) => {
        const item = row as { tripId?: string; answer?: string | null; shownAt?: string };
        const answer = item.answer ?? "waiting";
        return (!want.tripId || item.tripId === want.tripId) && (!want.answer || answer === want.answer) && (!want.from || !item.shownAt || item.shownAt >= want.from);
      });
      return json(route, 200, { items: rows, nextCursor: null });
    }
    // v0.18.9 (G7): POST /admin/incidents/{id}/level.
    const level = /^\/api\/v1\/admin\/incidents\/([^/]+)\/level$/.exec(p);
    if (level) {
      const index = state.incidents.findIndex((item) => item.incidentId === level[1]);
      if (index < 0) return json(route, 404, { code: "not_found", message: "No such incident.", requestId: "r-404l", retryable: false });
      const current = state.incidents[index];
      if (body.expectedVersion !== current.version) return json(route, 409, { code: "version_mismatch", message: "Stale version", requestId: "r-409l", retryable: false, projection: current });
      const next: Incident = { ...current, severity: body.severity, version: current.version + 1 };
      state.incidents[index] = next;
      feed("incident_updated", next);
      return json(route, 200, next);
    }
    const incidentCall = /^\/api\/v1\/admin\/incidents\/([^/]+)(?:\/(take|resolve|dismiss))?$/.exec(p);
    if (incidentCall) {
      const index = state.incidents.findIndex((item) => item.incidentId === incidentCall[1]);
      if (index < 0) return json(route, 404, { code: "not_found", message: "No such incident.", requestId: "r-404i", retryable: false });
      const current = state.incidents[index];
      if (!incidentCall[2]) return json(route, 200, current);
      if (body.expectedVersion !== current.version) return json(route, 409, { code: "version_mismatch", message: "Stale version", requestId: "r-409i", retryable: false, projection: current });
      const from: Record<string, string[]> = { take: ["open"], resolve: ["open", "investigating"], dismiss: ["open", "investigating"] };
      if (!from[incidentCall[2]].includes(current.status)) return json(route, 409, { code: "invalid_transition", message: "Not now", requestId: "r-409j", retryable: false, projection: current });
      const at = "2026-10-26T09:22:00Z";
      const next: Incident = incidentCall[2] === "take"
        ? { ...current, status: "investigating", takenBy: "A1", takenAt: at, version: current.version + 1 }
        : { ...current, status: incidentCall[2] === "resolve" ? "resolved" : "dismissed", resolvedBy: "A1", resolvedAt: at, ...(body.note ? { resolution: body.note } : {}), version: current.version + 1 };
      state.incidents[index] = next;
      feed(incidentCall[2] === "take" ? "incident_updated" : "incident_closed", next);
      return json(route, 200, next);
    }
    if (p === "/api/v1/admin/trips") {
      await wait(state.listDelayMs);
      if (state.listFails) return json(route, state.listFails, { code: "internal", message: "The server failed.", requestId: "r-500", retryable: true });
      const statuses = url.searchParams.getAll("status");
      const q = (url.searchParams.get("q") ?? "").toLowerCase();
      const riderId = url.searchParams.get("riderId");
      const flaggedOnly = url.searchParams.get("flagged") === "true";
      // route-eta-2026-12-01 (review round 2): like the real server, list rows never carry the road lines (only GET
      // /admin/trips/{tripId} does).
      const listRow = (trip: (typeof state.trips)[number]) => { const { routePolyline: _r, legRoute: _l, leg: _g, ...row } = trip as Record<string, unknown>; return row as typeof trip; };
      const items = inZones(state.trips.map(listRow), (trip) => [String(trip.zoneId)]).filter((trip) => (!statuses.length || statuses.includes(String(trip.status))) && (!riderId || trip.riderId === riderId) && (!q || JSON.stringify(trip).toLowerCase().includes(q)) && (!flaggedOnly || (trip.adminFlag as { flagged?: boolean } | undefined)?.flagged === true));
      if (state.pagedLists) return json(route, 200, counted(pageOf(items, url), items, url));
      const cursor = url.searchParams.get("cursor");
      if (!cursor && items.length > 2) return json(route, 200, counted({ items: items.slice(0, 2), nextCursor: "c2" }, items, url));
      return json(route, 200, counted({ items: cursor ? items.slice(2) : items, nextCursor: null }, items, url));
    }
    const one = /^\/api\/v1\/admin\/trips\/([^/]+)(\/offers|\/refund|\/adjust|\/reverse-no-show|\/pin\/unlock|\/flag|\/notes|\/case|\/reveal-contact|\/cancel|\/reassign|\/no-show|\/complete|\/driver-pay|\/receipt\/resend)?$/.exec(p);
    if (one) {
      const trip = state.trips.find((item) => item.tripId === one[1]);
      if (!trip) return json(route, 404, { code: "not_found", message: "No such trip.", requestId: "r-404t", retryable: false });
      if (!one[2]) return json(route, 200, trip);
      // v0.18.9 (G7, contract.json#onTrip.adminTrip): flag, notes, case, reveal contact (no trip version change).
      if (one[2] === "/flag") {
        trip.adminFlag = body.flagged ? { flagged: true, ...(body.reason ? { reason: body.reason } : {}), by: "A1", at: "2026-10-26T10:00:00Z" } : { flagged: false, by: "A1", at: "2026-10-26T10:00:00Z" };
        return json(route, 200, trip.adminFlag);
      }
      if (one[2] === "/notes") {
        state.notes = state.notes ?? [];
        if (method === "GET") return json(route, 200, { items: state.notes.filter((note) => note.tripId === trip.tripId), nextCursor: null });
        if (!body?.text) return json(route, 400, { code: "invalid_request", message: "text is required", requestId: "r-400n", retryable: false });
        const note = { noteId: `tno_${state.notes.length + 1}`, tripId: trip.tripId, text: body.text, adminId: "A1", adminName: "Sara", at: "2026-10-26T10:00:00Z" };
        state.notes.unshift(note);
        return json(route, 201, note);
      }
      if (one[2] === "/case") {
        state.cases = state.cases ?? [];
        const ticket = { ticketId: `tkt_${state.cases.length + 1}`, tripId: trip.tripId, openedBy: "admin", visibleToPerson: body.visibleToPerson === true, ...(body.about === "rider" ? { riderId: trip.riderId } : { driverId: trip.driverId }), category: body.category, subject: body.subject, status: "open", priority: body.category === "safety" ? "high" : "normal", createdAt: "2026-10-26T10:00:00Z", updatedAt: "2026-10-26T10:00:00Z", lastMessageAt: "2026-10-26T10:00:00Z", zoneId: trip.zoneId };
        state.cases.push({ ...ticket, text: body.text, about: body.about });
        return json(route, 201, ticket);
      }
      if (one[2] === "/reveal-contact") {
        if (!body?.reason?.trim()) return json(route, 400, { code: "invalid_request", message: "reason is required", requestId: "r-400c", retryable: false });
        return json(route, 200, { who: body.who, phone: body.who === "driver" ? "+46701110001" : "+46702220002", revealedAt: "2026-10-26T10:00:00Z" });
      }
      if (one[2] === "/cancel" || one[2] === "/reassign" || one[2] === "/no-show" || one[2] === "/complete") {
        if (body.expectedVersion !== trip.version) return json(route, 409, { code: "version_mismatch", message: "Stale version", requestId: "r-409s", retryable: false, projection: trip });
        if (!body.note) return json(route, 400, { code: "invalid_request", message: "note is required", requestId: "r-400s", retryable: false });
        const status = { "/cancel": "cancelled_by_admin", "/reassign": "searching", "/no-show": "no_show", "/complete": "completed" }[one[2]];
        Object.assign(trip, { status, version: Number(trip.version) + 1, ...(one[2] === "/cancel" ? { cancellation: { actor: "admin", reasonCode: body.reasonCode, at: "2026-10-26T10:00:00Z", note: body.note } } : {}), ...(one[2] === "/reassign" ? { driverId: undefined } : {}) });
        return json(route, 200, trip);
      }
      // v0.18.10 (G8, contract.json#finish): change the driver's pay (reason) and resend the receipt (reason).
      if (one[2] === "/driver-pay") {
        if (!body?.reason?.trim() || !body?.change?.amountMinor) return json(route, 400, { code: "invalid_request", message: "change and reason are required", requestId: "r-400p", retryable: false });
        // v0.18.82 S5 J4 (moneyBase.versionGuard): expectedVersion required; a stale one (a second click) is 409 with the trip.
        if (typeof body.expectedVersion !== "number") return json(route, 400, { code: "invalid_request", message: "expectedVersion is required", requestId: "r-400pv", retryable: false });
        if (body.expectedVersion !== trip.version) return json(route, 409, { code: "version_mismatch", message: "The trip changed since you last saw it.", requestId: "r-409p", retryable: false, projection: trip });
        const total = (trip.driverTotal?.amountMinor ?? 0) + body.change.amountMinor;
        Object.assign(trip, { version: Number(trip.version) + 1, driverTotal: { amountMinor: total, currency: body.change.currency }, ...(trip.moneySplit ? { moneySplit: { ...trip.moneySplit, driverTotal: { amountMinor: total, currency: body.change.currency } } } : {}) });
        return json(route, 200, trip);
      }
      if (one[2] === "/receipt/resend") {
        if (!body?.reason?.trim()) return json(route, 400, { code: "invalid_request", message: "reason is required", requestId: "r-400r", retryable: false });
        return json(route, 200, { tripId: trip.tripId, notificationId: "ntf_1", sentAt: "2026-11-01T10:00:00Z" });
      }
      if (one[2] === "/offers") return json(route, 200, { items: OFFERS.filter((offer) => offer.tripId === trip.tripId), nextCursor: null });
      if (one[2] === "/adjust") {
        // v0.18.7 (G5): POST /admin/trips/{tripId}/adjust waiveCancelFee: the owed fee is waived; the rider's debt in that currency drops.
        if (body.expectedVersion !== trip.version) return json(route, 409, { code: "version_mismatch", message: "Stale version", requestId: "r-409a", retryable: false, projection: trip });
        if (!body.reason) return json(route, 400, { code: "invalid_request", message: "reason is required", requestId: "r-400a", retryable: false });
        const cancellation = trip.cancellation as { fee?: { amountMinor: number; currency: string } | null; feeStatus?: string } | undefined;
        // v0.18.82 S5 J6 (contract.json#moneyBase.adminFare): the old fare is refused; driverPay changes only the driver's pay.
        if (body.fare) return json(route, 400, { code: "invalid_request", message: "Type the driver's pay (driverPay); the rider's price cannot be changed.", reason: "fare_is_driver_pay", requestId: "r-400f", retryable: false });
        if (body.driverPay) trip.driverTotal = { amountMinor: body.driverPay.amountMinor, currency: body.driverPay.currency };
        // v0.18.9 (G7): the charged waiting (waitingSeconds).
        if (typeof body.waitingSeconds === "number") trip.waiting = { arrivedAt: "2026-10-26T09:12:00Z", freeUntil: "2026-10-26T09:15:00Z", noShowAt: "2026-10-26T09:20:00Z", rules: [], ...((trip.waiting as object | undefined) ?? {}), chargedSeconds: body.waitingSeconds, paidMinutes: Math.ceil(body.waitingSeconds / 60) };
        if (body.waiveCancelFee && cancellation?.fee) {
          cancellation.feeStatus = "waived";
          const rider = state.riders.find((item) => item["riderId"] === trip.riderId) as { outstanding?: { amountMinor: number; currency: string } | null; outstandingByCurrency?: { amountMinor: number; currency: string }[] } | undefined;
          if (rider) {
            rider.outstandingByCurrency = (rider.outstandingByCurrency ?? (rider.outstanding ? [rider.outstanding] : [])).map((money) => (money.currency === cancellation.fee!.currency ? { ...money, amountMinor: Math.max(0, money.amountMinor - cancellation.fee!.amountMinor) } : money)).filter((money) => money.amountMinor > 0);
            rider.outstanding = rider.outstandingByCurrency[0] ?? null;
          }
        }
        trip.version = Number(trip.version) + 1;
        return json(route, 200, trip);
      }
      if (one[2] === "/pin/unlock") {
        if (body.expectedVersion !== trip.version) return json(route, 409, { code: "version_mismatch", message: "Stale version", requestId: "r-409p", retryable: false, projection: trip });
        if (!body.reason) return json(route, 400, { code: "invalid_request", message: "reason is required", requestId: "r-400p", retryable: false });
        Object.assign(trip, { pinBlocked: false, pinAttempts: 0, version: Number(trip.version) + 1 });
        return json(route, 200, trip);
      }
      if (one[2] === "/reverse-no-show") {
        // v0.18.8 (G6): POST /admin/trips/{tripId}/reverse-no-show: idempotent; the status stays no_show.
        const cancellation = trip.cancellation as { feeStatus?: string; driverShare?: { amountMinor: number }; reversal?: unknown } | undefined;
        if (trip.status !== "no_show") return json(route, 409, { code: "invalid_transition", message: "Not a no-show", requestId: "r-409n", retryable: false, reason: "not_a_no_show" });
        if (cancellation?.reversal) return json(route, 200, trip);
        if (body.expectedVersion !== trip.version) return json(route, 409, { code: "version_mismatch", message: "Stale version", requestId: "r-409r", retryable: false, projection: trip });
        if (!body.reason) return json(route, 400, { code: "invalid_request", message: "reason is required", requestId: "r-400r", retryable: false });
        if (cancellation) {
          if (cancellation.feeStatus === "paid") Object.assign(cancellation, { refundedAt: "2026-10-26T10:00:00Z", refundedToWallet: true });
          cancellation.feeStatus = "waived";
          cancellation.reversal = { at: "2026-10-26T10:00:00Z", by: "A1", reason: body.reason, driverShareTakenBack: Boolean(body.takeBackDriverShare) && (cancellation.driverShare?.amountMinor ?? 0) > 0 }; // true only when something was taken
        }
        trip.fare = { ...(trip.fare as object), amountMinor: 0 };
        trip.version = Number(trip.version) + 1;
        return json(route, 200, trip);
      }
      await wait(state.refundDelayMs);
      if (body.expectedVersion !== trip.version) return json(route, 409, { code: "version_mismatch", message: "Stale version", requestId: "r-409", retryable: false, projection: trip });
      const fare = trip.fare as { amountMinor: number };
      if (body.amount.amountMinor > fare.amountMinor) return json(route, 400, { code: "invalid_request", message: `At most ${fare.amountMinor / 100} SEK is left to refund.`, requestId: "r-400", retryable: false, reason: "refund_too_large" });
      trip.paymentStatus = body.amount.amountMinor === fare.amountMinor ? "refunded" : "partially_refunded";
      trip.version = Number(trip.version) + 1;
      return json(route, 201, { refundId: "RF1", paymentId: "P1", tripId: trip.tripId, amount: body.amount, reason: body.reason, status: "done", createdAt: "2026-10-26T10:00:00Z" });
    }
    const workEmail = /^\/api\/v1\/admin\/riders\/([^/]+)\/business-receipt-email$/.exec(p);
    if (workEmail && method === "GET" && state.workEmails) {
      const answer = state.workEmails[decodeURIComponent(workEmail[1]!)];
      if (typeof answer === "number") return json(route, answer, { code: answer === 403 ? "forbidden" : answer === 404 ? "not_found" : "internal", message: "No.", requestId: `r-${answer}w`, retryable: false });
      if (answer) return json(route, 200, answer);
      return json(route, 404, { code: "not_found", message: "No such rider.", requestId: "r-404w", retryable: false, reason: "rider_not_found" });
    }
    const payDefaults = /^\/api\/v1\/admin\/riders\/([^/]+)\/payment-defaults$/.exec(p);
    if (payDefaults && method === "GET" && state.paymentDefaults) {
      const answer = state.paymentDefaults[decodeURIComponent(payDefaults[1]!)];
      if (typeof answer === "number") return json(route, answer, { code: answer === 403 ? "forbidden" : answer === 404 ? "not_found" : "internal", message: "No.", requestId: `r-${answer}d`, retryable: false });
      if (answer) return json(route, 200, answer);
      return json(route, 404, { code: "not_found", message: "No such rider.", requestId: "r-404d", retryable: false, reason: "rider_not_found" });
    }
    return json(route, 404, { code: "not_found", message: `No route ${method} ${p}`, requestId: "r-404", retryable: false });
  });
  return state;
}

export async function signIn(page: Page, landing = "Dashboard") {
  await page.goto("/");
  await page.getByLabel("Email").fill("owner@movera.se");
  await page.getByLabel("Password").fill("correct-horse");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("heading", { level: 2, name: landing })).toBeVisible();
}

/**
 * Contract v0.7.2 (contract.json#surgeLive): GET /admin/surge/now and GET /admin/zones/{zoneId}/surge/history, with
 * times relative to now (the page keeps the last 6 hours of the chart). `now` / `history` set to a number answer
 * with that error status. Every surge call is kept, so a spec can check that POST …/surge/notify never goes out.
 */
export type SurgeFake = {
  now: ((at: number) => unknown) | number;
  history: ((zoneId: string, at: number) => unknown) | number;
  calls: { method: string; path: string }[];
};

const minutesAgo = (at: number, minutes: number) => new Date(at - minutes * 60_000).toISOString();

/** The fake server's surge now: Norrmalm ×1.8 smart, Södermalm ×2.2 manual, Östermalm no surge (sample known). */
export const SURGE_NOW = (at: number) => ({
  at: new Date(at).toISOString(),
  zones: [
    { zoneId: "Z001", multiplier: 1.8, source: "smart", requests: 14, freeDrivers: 5, ratio: 2.8, checkedAt: minutesAgo(at, 1) },
    { zoneId: "Z002", multiplier: 2.2, source: "manual", until: new Date(at + 40 * 60_000).toISOString(), scheduleId: "sur_1", requests: 6, freeDrivers: 4, ratio: 1.5, checkedAt: minutesAgo(at, 1) },
    { zoneId: "Z003", multiplier: 1, source: "off", requests: 2, freeDrivers: 9, ratio: 0.2, checkedAt: minutesAgo(at, 1) },
  ],
});

/** The fake server's history of a zone: 6 hours of 10-minute points, the price check and a timeline. */
export const SURGE_HISTORY = (zoneId: string, at: number) => {
  const bucket = Math.floor(at / 600_000) * 600_000;
  const points = Array.from({ length: 37 }, (_, i) => {
    const time = bucket - (36 - i) * 600_000;
    const busy = i >= 30 ? 1 : 0;
    const requests = [4, 5, 7, 6, 8, 9, 7, 6, 5, 6, 8, 10, 12, 11, 9, 8, 7, 6, 6, 7, 9, 11, 13, 12, 10, 9, 8, 9, 11, 14, 20, 26, 30, 34, 38, 40, 42][i]!;
    const freeDrivers = busy ? 5 : 9 - (i % 3);
    return { at: new Date(time).toISOString(), requests, freeDrivers, ratio: Math.round((requests / freeDrivers) * 10) / 10, multiplier: busy ? (i >= 33 ? 1.8 : 1.5) : 1 };
  });
  return {
    zoneId,
    from: minutesAgo(at, 480),
    to: new Date(at).toISOString(),
    bucketMin: 10,
    points,
    priceCheck: { windowMin: 60, saw: 40, left: 12, leftPct: 30 },
    timeline: [
      { at: minutesAgo(at, 25), kind: "smart_change", multiplier: 1.8, previous: 1.5, by: "smart" },
      { at: minutesAgo(at, 60), kind: "smart_change", multiplier: 1.5, previous: 1, by: "smart", effect: { drivers: -2, ridesPct: 12, leftPct: 30 } },
      { at: minutesAgo(at, 180), kind: "manual_stop", multiplier: 1, previous: 2, by: "A1" },
      { at: minutesAgo(at, 240), kind: "manual_start", multiplier: 2, previous: 1, by: "A1", effect: { drivers: 4, ridesPct: 18, leftPct: 9 } },
    ],
  };
};

export async function fakeSurge(page: Page, init: Partial<Omit<SurgeFake, "calls">> = {}): Promise<SurgeFake> {
  const fake: SurgeFake = { now: SURGE_NOW, history: SURGE_HISTORY, calls: [], ...init };
  const json = (route: Route, status: number, body: unknown) => route.fulfill({ status, headers: { ...CORS, "access-control-allow-methods": "GET,POST,PUT,OPTIONS", "content-type": "application/json" }, body: JSON.stringify(body) });
  const fail = (route: Route, status: number) => json(route, status, { code: status === 404 ? "not_found" : "unavailable", message: "No surge data.", requestId: `r-${status}s`, retryable: false });
  await page.route(/\/api\/v1\/admin\/(surge\/now|zones\/[^/]+\/surge(\/.*)?)(\?.*)?$/, async (route) => {
    const request = route.request();
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers: { ...CORS, "access-control-allow-methods": "GET,POST,PUT,OPTIONS" } });
    const url = new URL(request.url());
    fake.calls.push({ method: request.method(), path: url.pathname + url.search });
    const at = Date.now();
    if (url.pathname === "/api/v1/admin/surge/now") return typeof fake.now === "number" ? fail(route, fake.now) : json(route, 200, fake.now(at));
    const history = /^\/api\/v1\/admin\/zones\/([^/]+)\/surge\/history$/.exec(url.pathname);
    if (history) return typeof fake.history === "number" ? fail(route, fake.history) : json(route, 200, fake.history(decodeURIComponent(history[1]!), at));
    // Södermalm's running manual surge (the schedule Start / Stop reads); POST …/surge/notify is gone (404, v0.7.2).
    if (request.method() === "GET" && url.pathname === "/api/v1/admin/zones/Z002/surge") {
      return json(route, 200, { scheduleId: "sur_1", zoneId: "Z002", startAt: minutesAgo(at, 20), endAt: new Date(at + 40 * 60_000).toISOString(), cap: 2.2, points: [{ atMin: 0, multiplier: 2.2 }, { atMin: 60, multiplier: 2.2 }], status: "active", version: 3, createdBy: "A1" });
    }
    return fail(route, 404);
  });
  return fake;
}

const CONFIG_CORS = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "GET,POST,PUT,OPTIONS", "access-control-expose-headers": "*" };
const configJson = (route: Route, status: number, body: unknown) => route.fulfill({ status, headers: { ...CONFIG_CORS, "content-type": "application/json" }, body: JSON.stringify(body) });
const sample = (name: string) => JSON.parse(readFileSync(new URL(`../../contracts/fixtures/config/${name}.json`, import.meta.url), "utf8")) as Record<string, unknown>;

type Entry = { version: number; liveVersion: number; usesStandard?: boolean; document: Record<string, unknown>; /** G3: the live document when it differs from the draft (History's newest row). */ live?: Record<string, unknown>; /** Checker: old own history rows the server keeps after "use standard". */ staleHistory?: Record<string, unknown> };
type Sent = { method: string; path: string; body: Record<string, unknown> | null };

/** The config documents of the live settings flow (contract v0.8.0): Sweden's Standard, Z001 on the Standard, Z002 with its own. */
export async function fakeSettings(page: Page) {
  const docs = new Map<string, Entry>();
  const sent: Sent[] = [];
  const answers = new Map<string, Record<string, unknown>>();
  const names = { pricing: "pricing_document", dispatch: "dispatch_document", rider_app_config: "rider_app_config", driver_app_config: "driver_app_config" } as const;
  // v0.8.1 Tips & limits: the Standard, a zone on it (Z001) and a zone with its own (Z002).
  const rules = (tips: number[]) => ({ version: 1, publishedAt: "2026-10-27T09:00:00Z", country: "SE", currency: "SEK", tips: tips.map((kr) => ({ amount: { amountMinor: kr * 100, currency: "SEK" }, enabled: true })), raiseSteps: [{ amount: { amountMinor: 2000, currency: "SEK" }, enabled: true }], driverBonus: { defaultLimit: { amountMinor: 20000, currency: "SEK" }, hardMax: { amountMinor: 100000, currency: "SEK" } } });
  docs.set("country_rules:standard-SE", { version: 2, liveVersion: 1, document: rules([10, 20, 50]) });
  docs.set("country_rules:Z001", { version: 1, liveVersion: 0, usesStandard: true, document: rules([10, 20, 50]) });
  docs.set("country_rules:Z002", { version: 3, liveVersion: 2, usesStandard: false, document: rules([15, 35]) });
  for (const [doc, file] of Object.entries(names)) {
    const base = sample(file);
    docs.set(`${doc}:standard-SE`, { version: 2, liveVersion: 1, document: { ...base, zoneId: "standard-SE" } });
    docs.set(`${doc}:Z001`, { version: 1, liveVersion: 0, usesStandard: true, document: { ...base, zoneId: "Z001" } });
    docs.set(`${doc}:Z002`, { version: 3, liveVersion: 2, usesStandard: false, document: { ...base, zoneId: "Z002" } });
  }
  await page.route(`${API}/api/v1/admin/config/**`, async (route) => {
    const request = route.request();
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers: CONFIG_CORS });
    const url = new URL(request.url());
    const [, , , , , doc, action] = url.pathname.split("/");
    const body = (request.postDataJSON?.() ?? null) as Record<string, unknown> | null;
    sent.push({ method: request.method(), path: url.pathname + url.search, body });
    const scope = (q: { zoneId?: unknown; country?: unknown }) => (q.zoneId ? String(q.zoneId) : `standard-${String(q.country)}`);
    if (request.method() === "GET" && action === "history") {
      // G3: History is per zone; its newest row is what the apps have (live). v0.18.118 (configDocs.scope): a country's
      // Standard has a history too, read with ?country= (Go back to Standard compares the live documents, E1).
      const country = url.searchParams.get("country");
      const zone = url.searchParams.get("zoneId") ?? (country ? `standard-${country}` : "");
      const entry = docs.get(`${doc}:${zone}`);
      if (!country && zone.startsWith("standard-")) return configJson(route, 404, { code: "not_found", message: "No such zone.", requestId: "r-404", retryable: false, reason: "zone_not_found" });
      if (entry?.staleHistory) return configJson(route, 200, { items: [{ version: 9, publishedAt: "2026-10-20T10:00:00Z", publishedBy: "seed", action: "publish", document: entry.staleHistory }], nextCursor: null });
      return configJson(route, 200, { items: entry && entry.liveVersion > 0 && !entry.usesStandard ? [{ version: entry.liveVersion, publishedAt: "2026-10-25T23:13:11Z", publishedBy: "seed", action: "publish", document: entry.live ?? entry.document }] : [], nextCursor: null });
    }
    if (request.method() === "GET") {
      const entry = docs.get(`${doc}:${scope({ zoneId: url.searchParams.get("zoneId"), country: url.searchParams.get("country") })}`);
      // Contract v0.18.348 (configDocs.liveDocument): what is published, beside the draft.
      return entry ? configJson(route, 200, { doc, ...entry, ...(entry.liveVersion > 0 && !entry.usesStandard ? { liveDocument: entry.live ?? entry.document } : {}), updatedAt: "2026-10-27T09:00:00Z" }) : configJson(route, 404, { code: "not_found", message: "No such zone.", requestId: "r-404", retryable: false, reason: "zone_not_found" });
    }
    const key = `${doc}:${scope(body ?? {})}`;
    const entry = docs.get(key) ?? { version: 1, liveVersion: 0, document: {} };
    // The same Idempotency-Key gives the first answer again (movera-server src/http/idempotency.ts).
    const idem = request.headers()["idempotency-key"] ?? "";
    if (idem && answers.has(idem)) return configJson(route, 200, answers.get(idem));
    const kept = (answer: Record<string, unknown>) => { if (idem) answers.set(idem, answer); return configJson(route, 200, answer); };
    if (action === "use-standard") {
      docs.set(key, { ...entry, version: 1, liveVersion: 0, usesStandard: true });
      return configJson(route, 200, { doc, zoneId: body?.["zoneId"], version: 9, publishedAt: "2026-10-27T10:00:00Z" });
    }
    if (body?.["expectedVersion"] !== entry.version) return configJson(route, 409, { code: "version_mismatch", message: "The settings changed since you last saw them.", requestId: "r-409", retryable: false });
    if (request.method() === "PUT") {
      docs.set(key, { ...entry, version: entry.version + 1, document: body["document"] as Record<string, unknown>, ...(entry.liveVersion > 0 && !entry.usesStandard ? { live: entry.live ?? entry.document } : {}) });
      return kept({ doc, ...docs.get(key), updatedAt: "2026-10-27T10:00:00Z" });
    }
    docs.set(key, { ...entry, version: entry.version + 1, liveVersion: entry.liveVersion + 1, usesStandard: false, live: entry.document });
    return kept({ doc, version: entry.liveVersion + 1, publishedAt: "2026-10-27T10:00:00Z" });
  });
  return { docs, sent };
}


/** Contract v0.10.0 §19 Content: published items per slot and zone, publish, history, rollback and the legal acceptances. */
export type ContentFakeItem = { slot: string; zoneId: string; version: number; publishedAt: string; publishedBy: string; title: string; text: { sv: string; fr: string; en: string }; reaccept?: boolean; versions?: unknown };
export async function fakeContent(page: Page) {
  const items: ContentFakeItem[] = [
    { slot: "driver-home", zoneId: "Z001", version: 1, publishedAt: "2026-10-27T08:00:00Z", publishedBy: "Mia Admin", title: "Välkommen", text: { sv: "Hej förare!", fr: "Bonjour chauffeur !", en: "Hello driver!" } },
    { slot: "driver-home", zoneId: "Z001", version: 2, publishedAt: "2026-10-28T08:00:00Z", publishedBy: "Mia Admin", title: "Välkommen", text: { sv: "Kör säkert i dag.", fr: "Conduisez prudemment aujourd'hui.", en: "Drive safely today." } },
    { slot: "legal", zoneId: "Z001", version: 1, publishedAt: "2026-10-20T08:00:00Z", publishedBy: "Mia Admin", title: "Villkor", text: { sv: "Villkor v1", fr: "Conditions v1", en: "Terms v1" }, reaccept: true },
  ];
  const acceptances = [
    { actor: "rider", subjectId: "R1", zoneId: "Z001", contentVersion: 1, acceptedAt: "2026-10-21T09:12:00Z" },
    { actor: "driver", subjectId: "D1001", zoneId: "Z001", contentVersion: 1, acceptedAt: "2026-10-21T10:40:00Z" },
  ];
  const sent: Sent[] = [];
  await page.route(/\/api\/v1\/admin\/content(\/.*)?(\?.*)?$/, async (route) => {
    const request = route.request();
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers: CONFIG_CORS });
    const url = new URL(request.url());
    const body = (request.postDataJSON?.() ?? null) as Record<string, unknown> | null;
    sent.push({ method: request.method(), path: url.pathname + url.search, body });
    const [, , , , , slot, action] = url.pathname.split("/");
    const zoneId = url.searchParams.get("zoneId") ?? "";
    if (slot === "legal" && action === "acceptances") return configJson(route, 200, { items: acceptances });
    if (!slot) return configJson(route, 200, { items: items.filter((item) => item.zoneId === zoneId) });
    const of = (zone: string) => items.filter((item) => item.slot === slot && item.zoneId === zone);
    // As the server counts: one above the newest version of this place in this zone.
    const nextVersion = (zone: string) => Math.max(0, ...of(zone).map((item) => item.version)) + 1;
    if (action === "history") return configJson(route, 200, { items: of(zoneId) });
    if (action === "publish") {
      const made = ((body?.["zoneIds"] as string[]) ?? []).map((zone) => ({ ...(body as object), slot, zoneId: zone, version: nextVersion(zone), publishedAt: "2026-10-28T10:00:00Z", publishedBy: "Mia Admin" }) as unknown as ContentFakeItem);
      items.push(...made);
      return configJson(route, 200, { items: made });
    }
    if (action === "rollback") {
      const zone = String(body?.["zoneId"]);
      const earlier = of(zone).find((item) => item.version === body?.["version"]);
      if (!earlier) return configJson(route, 404, { code: "not_found", message: "No such version.", requestId: "r-404", retryable: false });
      const next = { ...earlier, version: nextVersion(zone), publishedAt: "2026-10-28T10:05:00Z" };
      items.push(next);
      return configJson(route, 200, { items: [next] });
    }
    return configJson(route, 404, { code: "not_found", message: "Not found.", requestId: "r-404", retryable: false });
  });
  return { items, sent };
}

/**
 * Contract v0.11.0 §20 (contract.json#zones, fixtures/zones.json): GET /admin/zones, POST /admin/zones, PUT
 * /admin/zones/{zoneId} and POST …/open|close with expectedVersion (409 version_mismatch when stale). No delete.
 */
export type FakeZone = { zoneId: string; names: { sv: string; fr: string; en: string }; country: string; currency: string; timeZone: string; kind: string; polygon: [number, number][]; bounds: { south: number; west: number; north: number; east: number }; center: { lat: number; lng: number }; open: boolean; version: number; createdAt: string; updatedAt?: string; updatedBy?: string };
const zoneOf = (zoneId: string, names: FakeZone["names"], country: string, currency: string, timeZone: string, kind: string, open: boolean, polygon: [number, number][]): FakeZone => {
  const lats = polygon.map((p) => p[0]);
  const lngs = polygon.map((p) => p[1]);
  const bounds = { south: Math.min(...lats), west: Math.min(...lngs), north: Math.max(...lats), east: Math.max(...lngs) };
  return { zoneId, names, country, currency, timeZone, kind, polygon, bounds, center: { lat: (bounds.south + bounds.north) / 2, lng: (bounds.west + bounds.east) / 2 }, open, version: 1, createdAt: "2026-10-28T08:00:00Z" };
};
export const SEED_ZONES = (): FakeZone[] => [
  zoneOf("Z001", { sv: "Stockholm län", fr: "Comté de Stockholm", en: "Stockholm County" }, "SE", "SEK", "Europe/Stockholm", "operating", true, [[59.325, 18.06], [59.35, 18.06], [59.35, 18.11], [59.325, 18.11]]),
  zoneOf("Z002", { sv: "Södermalm", fr: "Södermalm", en: "Södermalm" }, "SE", "SEK", "Europe/Stockholm", "operating", true, [[59.255, 18.008], [59.318, 18.008], [59.318, 18.145], [59.255, 18.145]]),
  zoneOf("Z003", { sv: "Östermalm", fr: "Östermalm", en: "Östermalm" }, "SE", "SEK", "Europe/Stockholm", "operating", true, [[59.325, 18.118], [59.39, 18.118], [59.39, 18.185], [59.325, 18.185]]),
  zoneOf("Z004", { sv: "Kungsholmen", fr: "Kungsholmen", en: "Kungsholmen" }, "SE", "SEK", "Europe/Stockholm", "operating", true, [[59.322, 18.008], [59.355, 18.008], [59.355, 18.055], [59.322, 18.055]]),
  zoneOf("Z005", { sv: "Vasastan", fr: "Vasastan", en: "Vasastan" }, "SE", "SEK", "Europe/Stockholm", "operating", true, [[59.358, 18.015], [59.395, 18.015], [59.395, 18.1], [59.358, 18.1]]),
  zoneOf("Z006", { sv: "Bromma", fr: "Bromma", en: "Bromma" }, "SE", "SEK", "Europe/Stockholm", "operating", true, [[59.3, 17.9], [59.345, 17.9], [59.345, 18.0], [59.3, 18.0]]),
  zoneOf("Z007", { sv: "Solna", fr: "Solna", en: "Solna" }, "SE", "SEK", "Europe/Stockholm", "operating", true, [[59.4, 17.99], [59.445, 17.99], [59.445, 18.055], [59.4, 18.055]]),
  zoneOf("Z008", { sv: "Kista", fr: "Kista", en: "Kista" }, "SE", "SEK", "Europe/Stockholm", "operating", true, [[59.4, 17.85], [59.455, 17.85], [59.455, 17.97], [59.4, 17.97]]),
  zoneOf("Z009", { sv: "Södertälje", fr: "Södertälje", en: "Södertälje" }, "SE", "SEK", "Europe/Stockholm", "operating", true, [[59.17, 17.52], [59.23, 17.52], [59.23, 17.7], [59.17, 17.7]]),
  zoneOf("BMA", { sv: "Bromma flygplats", fr: "Aéroport de Bromma", en: "Bromma Airport" }, "SE", "SEK", "Europe/Stockholm", "airport", true, [[59.348, 17.8], [59.378, 17.8], [59.378, 17.88], [59.348, 17.88]]),
  zoneOf("ARN", { sv: "Arlanda flygplats", fr: "Aéroport d'Arlanda", en: "Arlanda Airport" }, "SE", "SEK", "Europe/Stockholm", "airport", true, [[59.62, 17.85], [59.68, 17.85], [59.68, 17.97], [59.62, 17.97]]),
  zoneOf("FR-PC", { sv: "Paris & Île-de-France", fr: "Paris & Île-de-France", en: "Paris & Île-de-France" }, "FR", "EUR", "Europe/Paris", "operating", true, [[49.24, 1.79], [49.23, 2.17], [49.17, 2.53], [49.12, 2.7], [49.08, 3.07], [49.04, 3.18], [48.93, 3.34], [48.82, 3.49], [48.53, 3.56], [48.37, 3.41], [48.27, 3.05], [48.13, 2.94], [48.12, 2.52], [48.29, 2.18], [48.36, 1.97], [48.44, 1.92], [48.65, 1.58], [48.76, 1.45], [48.94, 1.47], [49.08, 1.61]]),
  zoneOf("CDG", { sv: "Paris-Charles de Gaulle flygplats", fr: "Aéroport Paris-Charles de Gaulle", en: "Paris-Charles de Gaulle Airport" }, "FR", "EUR", "Europe/Paris", "airport", true, [[49.035, 2.49], [49.035, 2.61], [48.985, 2.61], [48.985, 2.49]]),
  zoneOf("ORY", { sv: "Paris-Orly flygplats", fr: "Aéroport Paris-Orly", en: "Paris-Orly Airport" }, "FR", "EUR", "Europe/Paris", "airport", true, [[48.745, 2.32], [48.745, 2.41], [48.71, 2.41], [48.71, 2.32]]),
  zoneOf("TN-TC", { sv: "Stor-Tunis", fr: "Grand Tunis", en: "Greater Tunis" }, "TN", "TND", "Africa/Tunis", "operating", false, [[37.02, 10.05], [37.01, 10.25], [36.92, 10.33], [36.85, 10.37], [36.73, 10.42], [36.62, 10.38], [36.55, 10.22], [36.6, 10.05], [36.66, 9.88], [36.75, 9.75], [36.88, 9.78], [36.97, 9.9]]),
];
export async function fakeZones(page: Page) {
  const zones = SEED_ZONES();
  const sent: Sent[] = [];
  await page.route(/\/api\/v1\/admin\/zones(\/[^/?]+(\/(open|close))?)?(\?.*)?$/, async (route) => {
    const request = route.request();
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers: CONFIG_CORS });
    const url = new URL(request.url());
    const body = (request.postDataJSON?.() ?? null) as Record<string, unknown> | null;
    sent.push({ method: request.method(), path: url.pathname, body });
    const [, , , , , zoneId, action] = url.pathname.split("/");
    if (request.method() === "DELETE") return configJson(route, 404, { code: "not_found", message: "No delete.", requestId: "r-404", retryable: false });
    if (!zoneId && request.method() === "GET") return configJson(route, 200, { zones: [...zones].sort((a, b) => a.zoneId.localeCompare(b.zoneId)) });
    if (!zoneId && request.method() === "POST") {
      const b = body as unknown as FakeZone;
      if (zones.some((z) => z.zoneId === b.zoneId)) return configJson(route, 409, { code: "conflict", message: "A zone with this id exists.", requestId: "r-409", retryable: false, reason: "zone_exists" });
      const made = zoneOf(b.zoneId, b.names, b.country, b.currency, b.timeZone, b.kind ?? "operating", Boolean(b.open), b.polygon);
      zones.push(made);
      return configJson(route, 201, made);
    }
    const zone = zones.find((z) => z.zoneId === zoneId);
    if (!zone) return configJson(route, 404, { code: "not_found", message: "No such zone.", requestId: "r-404", retryable: false, reason: "zone_not_found" });
    if (body?.["expectedVersion"] !== zone.version) return configJson(route, 409, { code: "version_mismatch", message: "The zone changed since you last saw it.", requestId: "r-409v", retryable: false, projection: zone });
    const next: FakeZone = action ? { ...zone, open: action === "open" } : { ...zoneOf(zone.zoneId, (body?.["names"] as FakeZone["names"]) ?? zone.names, zone.country, zone.currency, zone.timeZone, (body?.["kind"] as string) ?? zone.kind, zone.open, (body?.["polygon"] as [number, number][]) ?? zone.polygon), createdAt: zone.createdAt };
    Object.assign(zone, next, { version: zone.version + 1, updatedAt: "2026-10-28T10:00:00Z", updatedBy: "A1" });
    return configJson(route, 200, zone);
  });
  /** Another admin changes a zone behind the page's back (the next write with the old version is stale). */
  const bump = (zoneId: string) => { const zone = zones.find((z) => z.zoneId === zoneId); if (zone) zone.version += 1; };
  return { zones, sent, bump };
}
