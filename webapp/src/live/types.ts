/**
 * The wire shapes of contract v0.5.3 that the live people area reads (openapi.yaml: AdminSession, AdminMe, Driver,
 * Fleet, FleetView, FleetInvitation, Vehicle, Document). Only the fields the panel shows are typed; unknown fields pass
 * through.
 */
import type { Role } from "../auth/permissions.ts";
import type { AutoMessage } from "../support/autoMessages/model";

export type AdminScope = { zones: "all" | string[]; countries?: string[]; fleetPartnerId?: string };

export type AdminMe = {
  adminId: string;
  email: string;
  name: string;
  /** v0.18.18: the first name set in Team (absent until set). */
  firstName?: string;
  role: Role;
  /** Fully expanded: the panel's 34 permission ids. */
  permissions: string[];
  scope: AdminScope;
  language?: string;
  idleTimeoutSeconds: number;
  approvalExempt: boolean;
};

export type AdminSession = {
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
  actor: "admin";
  admin: AdminMe;
};

export type DriverAccountStatus = "pending" | "active" | "on_hold" | "suspended";
export type DriverOnlineStatus = "offline" | "going_online" | "online" | "on_trip" | "suspended";
export type DocumentStatus = "missing" | "in_review" | "approved" | "rejected" | "expired";

/** AdminBankReview (0.18.332, contract.json#driverBankDetails.review): the bank as a whole and its newest statement; never a full number. */
export type BankReviewState = "none" | "statement_missing" | "in_review" | "refused" | "approved";
export type BankStatementState = "none" | "in_review" | "clear" | "rejected" | "approved";
export type BankReview = { state: BankReviewState; statement: BankStatementState; last4?: string };
export type ReviewStatus = "pending" | "approved" | "rejected" | "blocked";

/**
 * v0.18.5 (owner G2-D1 "Keep old until new approved (Recommended)"): renewalOf = the approved document this upload
 * renews; it is listed right after that one and reviewed with its own documentId.
 */
/** v0.18.164: hasFile = a file is stored (absent from an older server). */
export type DocumentSummary = { documentId: string; type: string; status: DocumentStatus; expiresAt?: string; renewalOf?: string; hasFile?: boolean; fileUrl?: string };

export type DocumentRecord = {
  documentId: string;
  ownerId: string;
  type: string;
  status: DocumentStatus;
  expiresAt?: string;
  fileUrl?: string;
  reviewNote?: string;
  version: number;
  fileName?: string;
  mediaType?: string;
  uploadedAt?: string;
  reviewedAt?: string;
  /** v0.18.5 (G2-D1): set on a renewal. */
  renewalOf?: string;
};

export type FleetLink = { fleetId: string; name: string; role: "owner" | "member"; status: ReviewStatus; linkedAt: string };

/** v0.18.4 (G3-D2): the driver's own numbers over the last windowDays days; null while there are too few. */
export type DriverPerformance = { windowDays: number; from: string; offersAnswerable: number; offersAccepted: number; tripsCancelled: number; ratingCount: number; acceptancePct: number | null; cancellationPct: number | null; rating: number | null };

export type Driver = {
  driverId: string;
  /** v0.18.29 A2 (fix job 0) (owner Q4): payouts paused, admin view. */
  payoutHold?: { reason: string; at: string; by?: string };
  /** The check of the driver's bank (live/bankCheck.ts). */
  bankReview?: BankReview;
  accountStatus: DriverAccountStatus;
  onlineStatus: DriverOnlineStatus;
  /** v0.18.37 §61: tapped Go offline during the trip. */
  offlineAfterTrip?: boolean;
  /** v0.18.65 §86: stopped next-trip offers on the trip sheet's radar for his current trip. */
  nextTripsOff?: boolean;
  /** v0.18.6 (owner "Send the real reason"): why the server set him offline, sent only while offline (BQ-A07). */
  offlineReason?: string;
  /** v0.18.6: the admin's note, only with offlineReason vehicle_blocked. */
  offlineNote?: string;
  offlineAt?: string;
  firstName: string;
  lastName?: string;
  /** v0.18.54 §76: YYYY-MM-DD, or the year only ("1990") when masked for this admin. */
  dateOfBirth?: string;
  /** v0.18.54 §76: masked as "a•••@example.com" for an admin without drivers.viewSensitive. */
  email?: string;
  /** v0.18.76 G30: when the current e-mail was proven (code or Apple / Google); absent = Not verified. Never masked. */
  emailVerifiedAt?: string;
  /** v0.18.166 (signupV2): Swedish personnummer; "1985••••-••••" when masked for this admin. */
  personalNumber?: string;
  /** v0.18.166: the number on the Taxiförarlegitimation. */
  taxiLicenseNumber?: string;
  /** v0.18.166 (owner 2026-11-26 "Oui, ajouter l'adresse"): home address; the street masked ("S•••") for an admin without drivers.viewSensitive. */
  address?: { street: string; postalCode: string; city: string };
  country?: string;
  cityId?: string;
  language?: string;
  accountType?: "driver" | "fleet";
  zoneIds: string[];
  categoryIds: string[];
  vehicleId?: string;
  fleet?: FleetLink;
  payoutTo?: "self" | "fleet";
  documents: DocumentSummary[];
  requiredDocuments?: string[];
  requiredFleetDocuments?: string[];
  termsAcceptedAt?: string;
  /** When the account was created, if the server sends it (not in the contract yet: read when present). */
  createdAt?: string;
  /** Pending invitations waiting for this account's answer (a driver's incoming invites, an owner's incoming requests). */
  pendingFleetInvitations?: number;
  version: number;
  location?: { lat: number; lng: number; measuredAt: string };
  lastFixAt?: string;
  rating?: number;
  /** v0.18.4 (G3-D2): on GET /admin/drivers/{driverId} (not on the list). */
  performance?: DriverPerformance;
  /** v0.18.54 §76 (contract.json#adminMasking): true when phone / email / dateOfBirth were masked for this admin; absent when full. */
  sensitiveMasked?: boolean;
};

export type Fleet = {
  fleetId: string;
  name: string;
  orgNumber: string;
  address?: string;
  country: string;
  cityId: string;
  ownerDriverId: string;
  ownerName: string;
  /** v0.18.54 §76: masked as "b•••@example.com" for an admin without drivers.viewSensitive. */
  ownerEmail?: string;
  /** v0.18.54 §76: true when ownerEmail was masked for this admin; absent when full. */
  sensitiveMasked?: boolean;
  status: ReviewStatus;
  code?: string;
  driverCount: number;
  vehicleCount: number;
  /** v0.18.159 (contract.json#fleetNeedsCar.adminView): fleet_has_no_car while approval is refused (published setting + no car). */
  approvalBlockedReason?: "fleet_has_no_car";
  createdAt: string;
  version: number;
  /** v0.18.161 (adminListFilters.carZones): the fleet's zone; absent from an older server. */
  zoneId?: string;
  /** v0.18.226 (contract.json#documentNumbers.read): the company's licence number; absent while none (or an older server). */
  licenceNumber?: string;
  // v0.18.226 P1b (contract.json#sellerDetails): the company as the seller of its rides; all absent from an older server.
  /** The VAT number, canonical; absent = none. */
  vatNumber?: string;
  /** true = VAT registered, false = said not registered, absent = not answered (never read as false). */
  vatRegistered?: boolean;
  /** The day the VAT answer applies from (YYYY-MM-DD). */
  vatRegisteredFrom?: string;
  /** true while the company address is empty (a new approval is refused: fleet_address_missing). */
  addressMissing?: boolean;
  /** Step 2F: true while the VAT question is not answered (contract.json#sellerDetails.vatReminder). */
  vatUnknown?: boolean;
};

export type FleetDriver = {
  driverId: string;
  firstName: string;
  lastName?: string;
  accountStatus: DriverAccountStatus;
  onlineStatus: DriverOnlineStatus;
  vehicleId?: string;
  linkedAt: string;
};

export type Vehicle = {
  vehicleId: string;
  make: string;
  model: string;
  year: number;
  color: string;
  plate: string;
  seats: number;
  categoryIds: string[];
  status: ReviewStatus;
  version: number;
  fleetId?: string;
  driverId?: string;
  inUse?: boolean;
  documents?: DocumentSummary[];
  requiredDocuments?: string[];
  /** v0.18.0: the car's fuel. */
  fuel?: "petrol" | "diesel" | "hybrid" | "electric";
  /** v0.18.178 (contract.json#carCatalogue): the catalogue rows picked; null = typed by the driver (Annat); absent from an older server. */
  makeId?: string | null;
  modelId?: string | null;
  /** v0.18.3 (R2): "<category>:<problem>" while the car breaks the country's rules; Approve is 409 vehicle_rules_not_met. */
  ruleProblems?: string[];
  /** v0.18.5 (owner G2-D5.3): the ride categories and extras this car fits now; the admin gives some of them on approval. */
  fitCategories?: string[];
  /** v0.18.161 (adminListFilters.carZones): the car's zone (fleet's, else driver's first, else null); absent from an older server. */
  zoneId?: string | null;
  /** v0.18.161: the car's country (fleet's, else driver's, else null = unknown); absent from an older server. */
  country?: string | null;
};

export type FleetInvitationStatus = "pending" | "accepted" | "declined" | "cancelled" | "expired";

/**
 * Joining a fleet is two-sided (CONTRACT.md §14 "Joining is an invitation"): the driver asked with the code
 * (driver_request) or the owner invited a phone number (owner_invite; driverId missing until that number signs up).
 */
export type FleetInvitation = {
  invitationId: string;
  fleetId: string;
  fleetName: string;
  direction: "driver_request" | "owner_invite";
  driverId?: string;
  driverName?: string;
  phone?: string;
  status: FleetInvitationStatus;
  createdAt: string;
  expiresAt: string;
  decidedAt?: string;
  /** Admins only: why it cannot be accepted as things are now (joined_other_fleet_since, L-INVITE-GONE-HINT; fleet_account,
   * other_fleet, other_country). The fleet owner is never told (fleetInvitations.privacy). Not every server sends it yet. */
  cannotAccept?: string;
  version: number;
};

export type FleetView = { fleet: Fleet; drivers: FleetDriver[]; vehicles: Vehicle[]; invitations?: FleetInvitation[] };

// v0.18.78: `total` (first page of an admin list, optional) = rows matching the same query.
export type Page<T> = { items: T[]; nextCursor: string | null; total?: number };

/** contract Money: integer minor units. */
export type LiveMoney = { amountMinor: number; currency: string };
export type TripPlace = { address?: string; lat: number; lng: number };
/** v0.18.108 (job C9b, contract StopVisit / stopWaits.projection): stops[i] (canonical) and the stopVisits mirror carry these. */
export type TripStopVisit = { arrivedAt?: string; leftAt?: string; arrivedBy?: "auto" | "tap"; away?: { since: string }; pausedSeconds?: number; pauseCount?: number };

/** v0.18.7 (G5 Q4): the server's road-route ETA, refreshed every 30 s while a driver is on the way or driving. */
export type TripEta = { etaSeconds: number; distanceMeters: number; target: "pickup" | "dropoff"; at: string; source: "google" | "osrm" | "estimate" | "stale" };
/** v0.18.7 (G5 Q1): the rider as the driver and admin see them from accept to the end (never the rider's own view). */
export type RiderSummary = { firstName: string; rating?: number };
/** v0.18.7: the rules a trip is charged by (booking snapshot + the zone's switches at booking time). */
export type TripTerms = { currency: string; freeWaitMin: number; waitPerMin: LiveMoney; waitPerMinShown?: LiveMoney; stopWaitPerMinShown?: LiveMoney; noShowAfterMin: number; noShowFee: LiveMoney; noShowDriverSharePct: number; cancelRule: { freeMin?: number; fee?: LiveMoney | null; [key: string]: unknown } | null; cancelDriverSharePct: number; cancelAfterArrivedIsNoShow: boolean; maxPickupMoveMeters: number };
/** contract Waiting (+ v0.18.7 Q5/Q6 amounts). */
export type TripWaiting = { arrivedAt: string; freeUntil: string; noShowAt: string; chargedSeconds: number; noShowFee?: LiveMoney; noShowDriverShare?: LiveMoney; chargedSecondsNow?: number; chargedSoFar?: LiveMoney; /** v0.18.8 (G6): whole paid minutes (rounded up), the applied rule ids and the effective minutes. */ paidMinutes?: number; rules?: string[]; freeWaitMin?: number; noShowAfterMin?: number; /** v0.18.51 §73: when the free waiting starts (live: arrivedAt; booked: the later of arrivedAt and scheduledAt). */ waitFrom?: string; /** v0.18.93 (contract.json#autoArrive): how the driver arrived; the stopped clock while he is away; the finished stops. */ arrivedBy?: "auto" | "tap"; away?: { since: string }; pausedSeconds?: number; pauseCount?: number };
/** contract Cancellation (+ v0.18.7 Q2/Q6 feeKind and driverShare). */
export type TripCancellation = { actor: string; reasonCode: string; at: string; fee: LiveMoney | null; note?: string; feeStatus?: "paid" | "owed" | "waived" | string; feeKind?: "cancel" | "no_show" | string; driverShare?: LiveMoney; /** v0.18.8 (G6): the admin's reverse of a no-show. */ reversal?: { at: string; by?: string; reason?: string; driverShareTakenBack: boolean }; /** v0.18.8 round 1: a paid fee refunded to the wallet (feeStatus stays waived). */ refundedAt?: string; refundedToWallet?: boolean };

/** contract TripProjection as GET /admin/trips and GET /admin/trips/{tripId} send it (the fields the panel reads). */
export type Trip = {
  tripId: string;
  /** v0.18.205 (contract.json#guestBooking): the guest the rider booked for; absent = for the rider himself. */
  guestName?: string;
  /** v0.18.205 (contract.json#guestBooking.search): with q only, which part matched. */
  searchMatch?: "trip_id" | "phone" | "holder_name" | "guest_name";
  status: string;
  version: number;
  kind: "live" | "scheduled";
  scheduledAt?: string;
  createdAt: string;
  updatedAt: string;
  acceptedAt?: string;
  riderId: string;
  driverId?: string;
  vehicleId?: string;
  zoneId: string;
  categoryId: string;
  pickup: TripPlace;
  dropoff: TripPlace;
  stops: (TripPlace & TripStopVisit)[];
  /** v0.7.1 mirror of the stop taps (+ the four v0.18.108 fields); stops[i] is canonical. */
  stopVisits?: (TripStopVisit & { stopIndex: number })[];
  fare: LiveMoney;
  fareLines?: { code: string; amount: LiveMoney }[];
  driverEarnings?: LiveMoney;
  /** v0.18.10 (contract.json#finish): the driver's one number (earnings, pickup pay, bonus, tip, Movera changes) and who gets what. */
  driverTotal?: LiveMoney;
  moneySplit?: { riderPaid: LiveMoney; driverTotal: LiveMoney; movera: LiveMoney; debtCollected?: LiveMoney; tip?: LiveMoney; refunded?: LiveMoney };
  tip?: { amount: LiveMoney; method: string; at: string };
  commission?: LiveMoney;
  /** v0.18.92 (BQ-M24, contract.json#moneyBase.commissionRow.admin): what Movera keeps now — the admin's one "Movera commission" number. Optional: older servers do not send it. */
  moveraKeepsNow?: LiveMoney;
  /** v0.18.92 (contract.json#moneyBase.lostDriverPaid, admin view): paid to the driver(s) who lost the trip; sent when above 0. */
  lostDriverPaid?: LiveMoney;
  /** v0.18.226 P1c (contract.json#driverTripDetails.moveraCommission, admin view): Movera's real fee on a paid ride. Optional: absent on an older server, a fee end or under way. */
  moveraCommission?: LiveMoney;
  /** v0.18.209 (contract.json#moveraCredit.views): Movera's promotion on this pay-in-car trip; absent = none. */
  moveraCredit?: LiveMoney;
  driverBonus?: LiveMoney;
  pickupPay?: LiveMoney;
  walletApplied?: LiveMoney;
  cashToCollect?: LiveMoney;
  /** v0.18.10 finish + v0.18.89 §90 / v0.18.90 (contract.json#priceDisplay.owedToMovera, admin view): on an ended trip with a fare. Optional: older servers do not send it. */
  finish?: { endedEarly?: boolean; total?: LiveMoney; cashToCollect?: LiveMoney; driverTotal?: LiveMoney; owedToMovera?: LiveMoney; [key: string]: unknown };
  driverSilentAlert?: { at?: string; [key: string]: unknown };
  /** v0.18.39 §63 (contract.json#dispatch.searchStep, admin view): the latest rider-waiting step while searching. */
  searchStep?: { id?: string; kind: string; message?: string; at?: string } | null;
  ratingStatus?: string;
  paymentMethod: string;
  paymentStatus?: string;
  driver?: { driverId: string; firstName: string; vehicle?: { vehicleId?: string; make?: string; model?: string; color?: string; plate?: string } };
  cancellation?: TripCancellation;
  /** v0.18.7 (contract.json#pickupWaiting.adminLiveRow): on a trip going on with a driver, list rows and the trip page alike. */
  driverLocation?: { lat: number; lng: number; measuredAt: string; accuracy?: number; heading?: number; moving?: boolean };
  etaSeconds?: number;
  eta?: TripEta;
  rider?: RiderSummary;
  terms?: TripTerms;
  waiting?: TripWaiting;
  /** v0.18.8 (G6, contract.json#arrivedWaiting.pin): the rider PIN (admin view only: pickupPin, pinAttempts). */
  pinRequired?: boolean;
  pickupPin?: string;
  pinVerified?: boolean;
  pinAttempts?: number;
  /** v0.18.8 round 1: 3 × maxAttempts wrong tries in all; only an admin unlock (POST /admin/trips/{id}/pin/unlock) clears it. */
  pinBlocked?: boolean;
  /** v0.18.175 (contract.json#pinPerZone.pinSource): why the trip needs a PIN; only with pinRequired. */
  pinSource?: "zone" | "rider" | "both";
  /** v0.18.186 (contract.json#upgradeWhileSearching.projection): the rider switched category while searching. */
  upgrade?: { fromCategoryId: string; toCategoryId: string; at: string };
  /** v0.18.9 (G7, contract.json#onTrip): the server's ride check asked to both sides, the latest route change, the admin flag. */
  rideCheck?: TripRideCheck;
  routeChange?: TripRouteChange;
  adminFlag?: AdminTripFlag;
};
export type TripRideCheck = { checkId: string; trigger: string; askedAt: string; answerBy: string; answers: { rider?: "ok" | "need_help"; driver?: "ok" | "need_help" }; alertedAt?: string };
export type TripRouteChange = { changeId: string; status: "pending" | "accepted" | "refused" | "expired" | "withdrawn"; dropoff: TripPlace; stops: TripPlace[]; total: LiveMoney; difference: LiveMoney; askedAt: string; answerBy: string; answeredAt?: string; answeredBy?: "driver" | "rider" | "system"; driverEarnings?: LiveMoney; earningsDifference?: LiveMoney; /** v0.18.89 §90 (priceDisplay.routeChange): what the driver gets for the whole trip with the new route; optional. */ driverTotal?: LiveMoney; /** v0.18.143 (whileSearching) */ pickup?: TripPlace; reason?: "rider_changed_route" };
export type AdminTripFlag = { flagged: boolean; reason?: string; by?: string; at?: string };
export type AdminTripNote = { noteId: string; tripId: string; text: string; adminId: string; adminName?: string; at: string };
/** GET /admin/ride-checks rows (contract.json#onTrip.rideCheck.adminList). */
export type RideCheckRow = { tripId: string; zoneId?: string; checkId: string; side: "rider" | "driver"; trigger: string; origin: "server" | "app"; shownAt?: string; answer?: "ok" | "need_help" | "no_answer"; answeredAt?: string; incidentId?: string; /** v0.18.285 (safety.rideCheck.details): what the person answered. */ reasonCode?: string; answers?: { questionId: string; optionId: string }[]; note?: string; [key: string]: unknown };

/** contract Offer (GET /admin/trips/{tripId}/offers). */
export type TripOffer = { offerId: string; driverId?: string; kind: string; status: string; expiresAt: string; fare: LiveMoney; driverEarnings?: LiveMoney; pickupPay?: LiveMoney; driverBonus?: LiveMoney; priority?: boolean; groupId?: string; source?: string };

/** contract Refund (201 of POST /admin/trips/{tripId}/refund). */
export type Refund = { refundId: string; amount: LiveMoney; status: string; reason: string; /** Fable security C1: card = back to the card (set by the server); null until the rider chooses. */ destination?: string | null };

/** GET /admin/live/drivers: drivers not offline, with the last position. */
export type LiveDriverRow = {
  driverId: string;
  firstName: string;
  onlineStatus: DriverOnlineStatus;
  moving?: boolean;
  location?: { lat: number; lng: number; measuredAt: string; resentAt?: string };
  lastFixAt?: string;
  stale: boolean;
  /** v0.18.218 (contract.json#staleFix.admin): the server's time minus location.measuredAt, whole seconds. */
  positionAgeSeconds?: number;
  /** v0.18.218: the shown point was measured more than 300 s ago ("Old position · measured X min ago"). */
  oldPosition?: boolean;
  activeTripId?: string;
  tripStatus?: string;
  vehicleId?: string;
  plate?: string;
  zoneId?: string;
  /** v0.18.37 §61: tapped Go offline during the trip; offline when his trips end. */
  offlineAfterTrip?: boolean;
  /** v0.18.65 §86: on a trip with next-trip offers stopped (trip sheet radar). */
  nextTripsOff?: boolean;
};
export type LiveDriverList = { items: LiveDriverRow[]; staleAfterSeconds: number; serverTime: string; total?: number; nextCursor?: string | null; ridersOnline?: { zoneId: string; count: number }[]; ridersOnlineWindowSeconds?: number; zoneSupply?: ZoneSupplyRow[] };
/** v0.18.4 (G3-D5): GET /admin/live/drivers → zoneSupply, one row per zone. */
export type ZoneSupplyRow = { zoneId: string; online: number; free: number; busy: number; waiting: number; level: "ok" | "tight" | "short"; shortage: boolean };

/** GET /admin/trips/{tripId}/trace: the car's positions on the trip (kept 30 days). */
/** BQ-A08: fixes are GeoFix (accuracy, heading?, speedMps?), in time order; keptUntil is optional in the contract. */
export type TripTrace = { tripId: string; fixes: { lat: number; lng: number; accuracy?: number; measuredAt: string }[]; keptUntil?: string };

/** GET /admin/riders (AdminRider). */
export type Rider = {
  riderId: string;
  /** v0.18.29 A2 (fix job 0) (G16 Q16-2): warning / pause / ban with its reason. */
  moderation?: { level: "none" | "warning" | "paused" | "banned"; reason?: string; until: string | null; setAt?: string };
  firstName: string;
  /** E.164, or v0.18.54 §76 masked ("+46•••••12") for an admin without riders.viewSensitive. */
  phone: string;
  email?: string;
  /** v0.18.76 G30: when the current e-mail was proven (code or Apple / Google); absent = Not verified. Never masked. */
  emailVerifiedAt?: string;
  /** v0.18.54 §76: true when phone / email were masked for this admin; absent when full. */
  sensitiveMasked?: boolean;
  rating?: number;
  status: string;
  version: number;
  outstanding: LiveMoney | null;
  /** v0.18.7 (G5 Q3): every currency the rider owes in, oldest debt first; outstanding is the first of them. */
  outstandingByCurrency?: LiveMoney[];
  wallet?: LiveMoney;
  /** v0.18.28 (fix job 6, owner Q4): every non-zero wallet balance, one per currency. */
  wallets?: LiveMoney[];
  language?: string;
  deletionRequestedAt?: string;
  /** v0.18.175 (contract.json#pinPerZone.riderChoice): the rider's own PIN choice. */
  safety?: { pinAlways: boolean };
  /** v0.18.208 (job 1 section J): Personal | Business saved on the account (default personal). */
  rideProfile?: "personal" | "business";
};

/** GET /admin/payments (PaymentIntent; the cash week adds cashCollected and walletApplied). */
export type Payment = { paymentId: string; tripId: string; amount: LiveMoney; method: string; purpose: string; status: string; createdAt: string; cashCollected?: LiveMoney; walletApplied?: LiveMoney };

/** GET /admin/refunds/payouts: refunds to send by hand (Swish/bank). */
export type RefundPayout = { refundId: string; tripId?: string; amount: LiveMoney; status?: string; reason?: string; createdAt?: string; riderId: string; riderName: string; riderPhone: string; payoutTo: unknown; payoutStatus?: string };

/** GET /admin/audit (AuditEntry). */
export type AuditEntry = { auditId: string; at: string; actor: string; actorId: string; actorRole?: string; action: string; targetType: string; targetId: string; reason?: string; result: string; after?: Record<string, unknown>; requestId: string;
  /** v0.18.294 (contract.json#auditZone): the one zone the row belongs to; absent for several zones, no zone, or an older server. */
  zoneId?: string };

/** GET /admin/approvals (Approval). */
export type Approval = { approvalId: string; action: string; targetType: string; targetId: string; status: "pending_approval" | "approved" | "rejected" | "expired"; requestedBy: string; requestedAt: string; decidedBy?: string; decidedAt?: string; decisionNote?: string };

/** GET /admin/trips/{tripId}/nearby-drivers. */
export type NearbyDriver = { driverId: string; firstName: string; onlineStatus: string; moving?: boolean; location: { lat: number; lng: number; measuredAt: string }; distanceMeters: number; pickupEtaSeconds: number; zoneId?: string; categoryIds: string[]; openOfferId?: string };

/** GET /admin/ratings (AdminRating, contract v0.9.0). */
export type AdminRating = { tripId: string; from: "rider" | "driver"; stars: number; tags: string[]; comment?: string; at: string; riderId: string; riderName?: string; /** v0.18.205 */ guestName?: string; driverId?: string; driverName?: string; zoneId: string; hidden: boolean; hiddenBy?: string; hiddenAt?: string; hideReason?: string };

/** GET /admin/tickets (SupportTicket, contract v0.9.0). */
export type TicketMessage = { messageId: string; from: "rider" | "driver" | "support"; text: string; at: string; adminName?: string;
  /** v0.18.231 (contract.json#supportDesk.autoMessages.message): an automatic message (never an answer); no adminName except support_took. */
  auto?: "person_wrote" | "support_took" | "support_silent" | "person_silent" | "finished" | "reopened" | "support_joined"
    /** v0.18.323 (contract.json#supportDesk.aiFirst.messages): the AI's words; the server's line at the hand-over; the emergency number. */
    | "ai" | "ai_handed" | "emergency" };
export type SupportTicket = { ticketId: string; tripId?: string; openedBy: "rider" | "driver" | "admin"; riderId?: string; driverId?: string; category: string; subject: string; status: "open" | "pending" | "resolved" | "closed"; priority?: string; createdAt: string; updatedAt: string; zoneId?: string; lastMessageAt?: string; messages?: TicketMessage[];
  /** v0.18.299 (contract.json#supportDesk.staffLastWords): on the staff list, the ticket's newest message; absent from an older server. */
  lastMessage?: TicketMessage;
  /** v0.18.299 (contract.json#supportDesk.staffInbox), on the staff list: the person's messages after the last staff answer, and the ride's time. Absent = not known, never 0. */
  unreadCountForAdmin?: number;
  /** v0.18.299 (contract.json#supportDesk.staffInbox): new = no staff member has had or answered it; ongoing; closed = solved or closed. personErased = the account is gone. */
  stage?: "new" | "ongoing" | "closed"; personErased?: boolean; trip?: { tripId: string; startsAt: string; zoneId?: string; timeZone?: string };
  /** v0.18.317 (contract.json#supportDesk.timeZone): the clock of the ticket's zone, else of its country; on `trip` the ride's zone's. Absent from an older server. */
  timeZone?: string;
  /** v0.18.15 support desk (contract.json#supportDesk.adminView). */
  assignedTo?: { adminId: string; name?: string }; solvedBy?: string; solvedAt?: string; incidentId?: string; feedback?: { /** v0.18.231: 1-5; absent = only a comment. */ stars?: number; text: string; at: string }; firstReplyAt?: string; firstReplyDueAt?: string; solveDueAt?: string; late?: { reply: boolean; solve: boolean; followUp?: boolean }; /** v0.18.188 (contract.json#deletionFollowUp.deadline): account_deletion tickets only. */ followUpDueAt?: string;
  /** v0.18.112 BQ-A04 (contract.json#supportDesk.inboxOrder.waitingSince): open + the first rider / driver message with no support answer after it. */
  waitingSince?: string;
  /** v0.18.202 (contract.json#driverNoticeGroups.moveraSend): movera = a message from Movera to a driver; unreadForAdmin = the person wrote last. */
  origin?: "person" | "movera"; unreadForAdmin?: boolean;
  /** v0.18.231 (contract.json#supportDesk.adminState): the person's first name only; blocked = a paused or banned rider. */
  person?: { firstName?: string; blocked?: boolean };
  /** v0.18.231: somebody worked on it and left, or it became free by itself, and nobody has taken it since. */
  notFinished?: boolean; leftAt?: string; leftReason?: "left" | "auto" | "staff_off"; leftBy?: { adminId: string; name?: string }; takenAt?: string; workedBefore?: string[];
  /** v0.18.323 (contract.json#supportDesk.aiFirst.state): who has it, the AI or a person; absent = a person from the start. When and why the AI handed it over. */
  aiState?: "thinking" | "talking" | "asked" | "offered" | "handed" | "solved"; handedAt?: string;
  handedReason?: "not_solved" | "asked_person" | "does_not_know" | "no_fact" | "text_refused" | "too_long" | "limit" | "error" | "slow" | "budget" | "switched_off" | "staff";
  /** v0.18.308 (contract.json#supportDesk.access): may I open it; absent from an older server. */
  canOpen?: boolean;
  /** v0.18.308 (contract.json#supportDesk.history): each time a staff member had it, oldest first; an absent time was never written down. On the ticket only. */
  history?: TicketPart[];
  /** Who ended it and when, while it is ended; {} = not known. */
  endedBy?: { adminFirstName?: string; at?: string };
  /** v0.18.317 (contract.json#supportDesk.note): the staff's private notes, oldest first; [] = none, absent = an older server or not mine to read. */
  notes?: TicketNote[] };
export type TicketNote = { adminFirstName?: string; at: string; text: string };
export type TicketPart = { adminFirstName?: string; from?: string; until?: string; ended?: "left" | "ended" | "auto_freed" | "handed_over" | "taken_over" | "unknown" };
/** v0.18.15 GET|PUT /admin/support/settings (contract.json#supportDesk.settings). */
export type SupportTopicSetting = { code: string; on: boolean; firstReplyMin: number; solveHours: number; assignTo?: string | undefined };
/** v0.18.15 (owner "Yes"): a ready reply in one language. */
export type ReadyReply = { id: string; lang: "sv" | "fr" | "en"; title: string; text: string };
export type SupportSettings = { country: "SE" | "FR" | "TN"; rev?: number;
  /** Read only (checker LOW): the admins a topic may send its tickets to. */
  agents?: { adminId: string; name: string }[]; replies?: ReadyReply[]; topics: SupportTopicSetting[]; updatedAt?: string; updatedBy?: string;
  /** v0.18.188 (owner "Yes, 30 days alert"): days before an open account_deletion ticket raises deletion_follow_up (1-365, default 30). */
  deletionFollowUpDays?: number;
  /** v0.18.231 (contract.json#supportDesk.autoMessages, #supportDesk.autoFree); absent from an older server. */
  autoMessages?: AutoMessage[]; autoFreeMinutes?: number };

/** GET /admin/risk/signals (RiskPerson, contract v0.9.0). */
export type RiskSignal = { value: number; count: number; total?: number };
export type RiskPerson = { who: "driver" | "rider"; id: string; name: string; zoneId?: string; signals: Partial<Record<"cancels" | "failed_payments" | "low_rating", RiskSignal>> };

/** GET /admin/kpis (KpiDay, contract v0.9.0; money lines v0.10.3). */
export type KpiDay = { date: string; zoneId: string; source: "live" | "summary"; currency: string; completedTrips: number; cancelledTrips: number; noShows: number; gross: number; commission: number; driverEarnings: number; pickupPay: number; driverBonus: number; cashCollected: number; walletApplied: number; newRiders: number; newDrivers: number;
  /** v0.10.3 (contract.json#kpis.money); absent from an older server = "Not connected yet". */
  tips?: number; refunds?: number; fees?: number; moveraEarnings?: number;
  /** v0.18.209 (contract.json#moveraCredit.kpi): Σ movera_credit entries of the day ("Promotion cost (Movera pays)"); already off moveraEarnings. Absent from an older server = 0. */
  promotionCost?: number;
  /** v0.18.343 (contract.json#kpis.money.cardLosses): lost bank disputes and written-off card debts of the day's trips; already off moveraEarnings. Absent from an older server or an older day. Not shown yet: its tile waits for the owner's picture. */
  cardLosses?: number };
