import { statusLabel } from "../domain/labels.ts";
import { trx } from "../i18n/core.ts";
import { marketOfZone } from "../markets/markets.ts";
import { parseMinor } from "./format.ts";
import { readAllPages } from "./allPages.ts";
import { tripChangeMark, tripChangedSince } from "./adminEvents.ts";
import type { LiveClient } from "./session.ts";

/**
 * v0.18.17 Book later on live (contract.json#bookLater.admin; owner 2026-11-03): Admin › Reservations reads the server's
 * booked rides (GET /admin/trips?kind=scheduled) and each button calls the server. Pure functions, so node --test covers them.
 */

/** The parts of a server TripProjection (admin view) the Reservations list shows. */
export type ServerReservation = {
  tripId: string;
  /** Decision 122 (0.18.252): a booked card ride whose new hold was refused. */
  cardRenewal?: unknown;
  status: string;
  version: number;
  kind: string;
  zoneId: string;
  categoryId: string;
  scheduledAt?: string;
  createdAt?: string;
  riderId?: string;
  driver?: { driverId: string; firstName?: string } | null;
  pickup?: { address?: string };
  dropoff?: { address?: string };
  fare?: { amountMinor: number; currency: string };
  reservation?: { mode: "now" | "list"; dispatchAt: string; freeChangeUntil: string; noDriver: boolean; overdue?: boolean; notStarted?: boolean; atRisk?: boolean; changeAsk?: { until: string; previousAt: string }; mustBeOnlineAt?: string };
  /** The rules the trip is charged by (TripProjection.terms); noShowAfterMin = the no-show wait after the pickup time. */
  terms?: { noShowAfterMin?: number };
  /** From the driver's Arrived (TripProjection.waiting): noShowAt = the later of arrival and pickup time + the wait (v0.18.51 §73). */
  waiting?: { noShowAt?: string } | null;
};

export type ReservationAction = "dispatchNow" | "unassign" | "assign" | "offer" | "raise" | "noShow" | "contact" | "cancel" | "open";

const TERMINAL = new Set(["completed", "cancelled_by_rider", "cancelled_by_driver", "cancelled_by_admin", "cancelled_by_system", "no_show", "expired", "failed"]);
const NO_DRIVER = new Set(["requested", "searching", "offered"]);

/**
 * Supervisor S7 R1–R3: from driver_to_pickup on, and for failed, the row shows the contract's status words
 * (contract.json#statusWords.families.tripStatus, already in the admin's language). Before, it said "On the way" with
 * the rider on board and "Cancelled" for failed.
 */
const CONTRACT_WORDED = new Set(["driver_to_pickup", "arrived", "rider_onboard", "in_trip", "approaching_dropoff", "failed"]);
/** The page's own words (English keys, translated with trx). */
const PAGE_WORDS = new Set(["Done", "No-show", "No driver found", "Cancelled", "In Scheduled rides", "Sent to drivers", "Driver asked to keep the new time", "Driver holds it"]);
const ON_THE_ROAD = new Set(["accepted", "driver_to_pickup", "arrived", "rider_onboard", "in_trip", "approaching_dropoff"]);
const OPEN = new Set([...NO_DRIVER, ...ON_THE_ROAD]);

/** The plain-words state of a booked ride (English key the page translates; contract words for CONTRACT_WORDED). */
export function reservationState(trip: ServerReservation): string {
  if (CONTRACT_WORDED.has(trip.status)) return statusLabel(trip.status, "tripStatus");
  if (TERMINAL.has(trip.status)) return trip.status === "completed" ? "Done" : trip.status === "no_show" ? "No-show" : trip.status === "expired" ? "No driver found" : "Cancelled";
  if (trip.status === "requested") return "In Scheduled rides";
  if (NO_DRIVER.has(trip.status)) return "Sent to drivers";
  if (trip.status === "accepted") return trip.reservation?.changeAsk ? "Driver asked to keep the new time" : "Driver holds it";
  return statusLabel(trip.status, "tripStatus");
}

/** The row's state in the admin's language: the contract words as they are, the page's own words through trx. */
export function reservationStateLabel(trip: ServerReservation): string {
  const words = reservationState(trip);
  return PAGE_WORDS.has(words) ? trx(words) : words;
}

/**
 * Supervisor S7 R4 (contract.json#bookLater.liveFixes.noShowTime; v0.18.51 §73): the server takes a booked ride's
 * no-show only from Waiting.noShowAt (the later of the driver's arrival and the pickup time + noShowAfterMin; 409
 * no_show_too_early before). Once the driver arrived the server's noShowAt decides; before that, the pickup time +
 * the trip's no-show wait (the earliest it can be). Without any time the server decides alone (true).
 */
export function bookedNoShowDue(scheduledAt: string | undefined, noShowAfterMin: number | undefined, now: number = Date.now(), noShowAt?: string | null): boolean {
  const serverAt = Date.parse(noShowAt ?? "");
  if (Number.isFinite(serverAt)) return now >= serverAt;
  const pickup = Date.parse(scheduledAt ?? "");
  if (!Number.isFinite(pickup)) return true;
  return now >= pickup + Math.max(0, noShowAfterMin ?? 0) * 60_000;
}

/** Which buttons a booked ride has now (the server checks again). */
export function reservationActions(trip: ServerReservation, now: number = Date.now()): ReservationAction[] {
  if (TERMINAL.has(trip.status)) return ["open"];
  const actions: ReservationAction[] = [];
  if (trip.status === "requested") actions.push("dispatchNow");
  if (trip.status === "accepted") actions.push("unassign");
  if (NO_DRIVER.has(trip.status)) actions.push("assign", "offer", "raise");
  if (["accepted", "driver_to_pickup", "arrived"].includes(trip.status) && (trip.kind !== "scheduled" || bookedNoShowDue(trip.scheduledAt, trip.terms?.noShowAfterMin, now, trip.waiting?.noShowAt))) actions.push("noShow");
  actions.push("contact", "cancel", "open");
  return actions;
}

/** Needs attention: no driver close to pickup (the server's no-driver flag, owner Q3). */
export const needsAttention = (trip: ServerReservation): boolean => Boolean(trip.reservation?.noDriver) && NO_DRIVER.has(trip.status);

export type View = "all" | "waiting" | "assigned" | "warning" | "cancelled" | "failed" | "no_show";

export function inView(trip: ServerReservation, view: View): boolean {
  if (view === "all") return true;
  if (view === "waiting") return NO_DRIVER.has(trip.status);
  // S7 R3: a ride with its driver, also with the rider on board (before only under All).
  if (view === "assigned") return ON_THE_ROAD.has(trip.status);
  if (view === "failed") return trip.status === "failed";
  if (view === "warning") return needsAttention(trip);
  if (view === "no_show") return trip.status === "no_show";
  return trip.status.startsWith("cancelled") || trip.status === "expired";
}

/** Soonest pickup first; ended rides last. */
export function sortReservations(trips: readonly ServerReservation[]): ServerReservation[] {
  return [...trips].sort((a, b) => Number(TERMINAL.has(a.status)) - Number(TERMINAL.has(b.status)) || Date.parse(a.scheduledAt ?? "") - Date.parse(b.scheduledAt ?? "") || a.tripId.localeCompare(b.tripId));
}

/** The server call of a button: path and body (the admin's reason is required for unassign and cancel). */
export function reservationCall(action: Exclude<ReservationAction, "open">, trip: ServerReservation, input: { reason?: string; driverId?: string; amountMinor?: number } = {}): { path: string; body: Record<string, unknown> } {
  const id = encodeURIComponent(trip.tripId);
  const reason = (input.reason ?? "").trim();
  if (action === "dispatchNow") return { path: `/admin/trips/${id}/reservation/dispatch-now`, body: { expectedVersion: trip.version, ...(reason ? { reason } : {}) } };
  if (action === "unassign") {
    if (!reason) throw new Error("Write why the driver is taken off.");
    return { path: `/admin/trips/${id}/reservation/unassign`, body: { expectedVersion: trip.version, reason } };
  }
  if (action === "assign") {
    const driverId = (input.driverId ?? "").trim();
    if (!driverId) throw new Error("Pick a driver.");
    return { path: `/admin/trips/${id}/assign`, body: { expectedVersion: trip.version, driverId, ...(reason ? { note: reason } : {}), approvalAware: true } }; // contract 0.18.298 bonusInside
  }
  if (action === "offer") {
    const ids = (input.driverId ?? "").split(/[\s,]+/).map((x) => x.trim()).filter(Boolean).slice(0, 10);
    if (!ids.length) throw new Error("Pick a driver.");
    return { path: `/admin/trips/${id}/radar-group`, body: { expectedVersion: trip.version, driverIds: ids, ...(reason ? { note: reason } : {}), approvalAware: true } };
  }
  if (action === "raise") {
    const amount = input.amountMinor ?? 0;
    if (!(amount > 0)) throw new Error("Write how much to add.");
    const currency = reservationCurrency(trip);
    if (currency === null) throw new Error("The trip's currency is not known.");
    return { path: `/admin/trips/${id}/driver-bonus`, body: { expectedVersion: trip.version, amount: { amountMinor: amount, currency }, ...(reason ? { note: reason } : {}), approvalAware: true } }; // v0.18.226 Part B
  }
  if (action === "noShow") {
    if (!reason) throw new Error("Write why it is a no-show.");
    return { path: `/admin/trips/${id}/no-show`, body: { expectedVersion: trip.version, note: reason } };
  }
  if (action === "contact") {
    if (!reason) throw new Error("Write what was said.");
    return { path: `/admin/trips/${id}/notes`, body: { text: reason } };
  }
  if (!reason) throw new Error("Write why the ride is cancelled.");
  return { path: `/admin/trips/${id}/cancel`, body: { expectedVersion: trip.version, reasonCode: "admin_other", note: reason, approvalAware: true } };
}

/** The list's query: every booked ride of the admin's zones (contract.json#adminListFilters, kind=scheduled). */
export const RESERVATIONS_PATH = "/admin/trips?kind=scheduled&limit=200";

/**
 * Q132 round 3 (CI fix): the page's own read names the country and zones picked in the top bar (contract.json#adminListFilters;
 * owner 2026-10-29 "if I chose France it show Sweden trips"). Before Q132 the alert bar's trips read named them on
 * every page; the bar no longer reads trips on live, so the page reads its own list, per country. `null` when the
 * scope allows nothing (no read is sent).
 */
export function reservationsPath(filter: { params: readonly (readonly [string, string])[]; denied: boolean }): string | null {
  if (filter.denied) return null;
  const query = new URLSearchParams(filter.params as [string, string][]).toString();
  return query ? `${RESERVATIONS_PATH}&${query}` : RESERVATIONS_PATH;
}

/**
 * The page's one read of `path` (reservationsPath): every open booked ride, page after page to the server's last, and
 * one page of the ended ones, so the read does not grow with the years. A ride on two pages is one row (its newest).
 * `cut` = the server had more (over 20 pages of open rides, or ended rides after the first page), and the page says so.
 * `null` path = nothing is read.
 */
export function readReservations(client: LiveClient, path: string | null): Promise<ReservationsRead> {
  if (!path) return Promise.resolve({ items: [], cut: false });
  const read = readEvery(client, path);
  lastRead.set(client, { path, at: Date.now(), mark: tripChangeMark(), read });
  return read;
}

async function readEvery(client: LiveClient, path: string): Promise<ReservationsRead> {
  const of = (statuses: ReadonlySet<string>) => `${path}&${new URLSearchParams([...statuses].map((status) => ["status", status])).toString()}`;
  const open = await readAllPages<ServerReservation>(client, of(OPEN));
  // After the open ones: a ride that ends between the two reads is in both, and its newer row stays.
  const ended = await readAllPages<ServerReservation>(client, of(TERMINAL), 1);
  return { items: [...new Map([...open.items, ...ended.items].map((trip) => [trip.tripId, trip])).values()], cut: open.cut || ended.cut };
}

export type ReservationsRead = { items: ServerReservation[]; cut: boolean };
/** The last full read of each session's client, the page's or the "reservations" list's: both show the same rides. */
const lastRead = new WeakMap<LiveClient, { path: string; at: number; mark: number; read: Promise<ReservationsRead> }>();
/** The page's own pace: a clock faster than this (the Dashboard's 10 s) makes no full read of its own. */
const LAST_READ_MAX_AGE_MS = 30_000;

/**
 * The "reservations" list of the panel (Dashboard › Work): the page's last read while it is of the same country and
 * zones, younger than the page's pace and no ride in it changed since (live stream); else the page's read again.
 */
export async function latestReservations(client: LiveClient, path: string | null): Promise<ReservationsRead> {
  const last = lastRead.get(client);
  if (!last || last.path !== path || Date.now() - last.at >= LAST_READ_MAX_AGE_MS) return readReservations(client, path);
  const found = await last.read.catch(() => null);
  if (found && !found.items.some((trip) => tripChangedSince(trip.tripId, last.mark))) return found;
  // Another caller may have started the new read while this one waited.
  return lastRead.get(client) === last ? readReservations(client, path) : latestReservations(client, path);
}

/** Owner BL-Q7: the pickup time passed with no driver; an admin handles it (it keeps going out as Exclusive). */
export const isOverdue = (trip: ServerReservation): boolean => Boolean(trip.reservation?.overdue) && NO_DRIVER.has(trip.status);

/** Checker M5: a driver holds it but did not start at its pickup time. */
export const notStarted = (trip: ServerReservation): boolean => Boolean(trip.reservation?.notStarted) && trip.status === "accepted";

/** Owner leave on time: the driver may be late for a held booked ride. */
export const atRisk = (trip: ServerReservation): boolean => Boolean(trip.reservation?.atRisk) && trip.status === "accepted";

/**
 * The currency a booked ride's money is in: the trip's fare, else its zone's market. BQ-A30b S2: neither known → null
 * (never "SEK": a TND trip would go out in SEK); the raise is then refused and Confirm stays disabled.
 */
export const reservationCurrency = (trip: ServerReservation): string | null => trip.fare?.currency ?? marketOfZone(trip.zoneId)?.currency ?? null;

/**
 * BQ-A30: the typed raise (major units, "5" or "5,250") in the trip currency's minor units — SEK öre ×100, TND millimes
 * ×1000 (parseMinor, the one converter). More decimals than the currency has, zero or text → null (refused, never rounded).
 */
export function raiseAmountMinor(text: string, trip: ServerReservation): number | null {
  const currency = reservationCurrency(trip);
  if (currency === null) return null;
  const minor = parseMinor(text, currency);
  return minor !== null && minor > 0 ? minor : null;
}
