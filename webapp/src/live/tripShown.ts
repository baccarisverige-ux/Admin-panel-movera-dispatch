/**
 * The ride a step's dialog showed. An admin decides on what is on the screen: when the ride is another one by the time
 * of the press (its status, driver, payment method or an amount), the step is not sent and the page shows the newest.
 * The version alone cannot say it: the system's own steps move it too (an offer sent or run out in every search round,
 * near the drop-off), and no one would call those a change.
 */
import { ApiError } from "../api/httpClient.ts";
import { tr } from "../i18n/core.ts";
import { moneyOpen } from "./moneyKey.ts";
import { inView, type ServerReservation, type View } from "./reservations.ts";
import type { Trip } from "./types.ts";

export const CHANGED_SINCE_OPENED = "Someone changed this since you opened it. The page shows the newest version; make your change again.";

/** `null` = the server did not say it (a list may say less than the ride's own page): not compared. */
export type ShownTrip = { status: string; driverId: string | null; paymentMethod: string | null; fare: number | null; driverPay: number | null; driverBonus: number; /** After a paid end: what the rider paid, and what of it was given back. */ paid: number | null; refunded: number | null };

/** One state for the eye: it searches, or the rider is in the car. */
const SAME_STATE: Record<string, string> = { offered: "searching", approaching_dropoff: "in_trip" };
const state = (status: string) => SAME_STATE[status] ?? status;
const minor = (value: unknown): number | null => {
  const amount = (value as { amountMinor?: unknown } | null | undefined)?.amountMinor;
  return typeof amount === "number" ? amount : null;
};

export function shownTrip(trip: Trip | ServerReservation): ShownTrip {
  const row = trip as unknown as Record<string, unknown>;
  const split = row["moneySplit"] as Record<string, unknown> | null | undefined;
  const text = (value: unknown) => (typeof value === "string" && value ? value : null);
  return {
    status: trip.status,
    driverId: text(row["driverId"]) ?? text((row["driver"] as { driverId?: unknown } | null | undefined)?.driverId),
    paymentMethod: text(row["paymentMethod"]),
    fare: minor(row["fare"]),
    driverPay: minor(row["driverTotal"]),
    driverBonus: minor(row["driverBonus"]) ?? 0,
    paid: minor(split?.["riderPaid"]),
    refunded: split ? minor(split["refunded"]) ?? 0 : null,
  };
}

const VIEWS: ReadonlySet<string> = new Set<View>(["waiting", "assigned", "no_show", "failed", "cancelled"]);
const differ = (a: number | string | null, b: number | string | null) => a !== null && b !== null && a !== b;

/** Is the ride still the one the dialog showed? `entityState`: what a page without `shown` names, a status or a view of Reservations. */
export function sameRide(now: Trip | ServerReservation, shown: ShownTrip | undefined, entityState?: string): boolean {
  if (!shown) return !entityState || (VIEWS.has(entityState) && now.status !== entityState ? inView(now as ServerReservation, entityState as View) : state(entityState) === state(now.status));
  const is = shownTrip(now);
  return state(shown.status) === state(is.status) && shown.driverId === is.driverId && !differ(shown.paymentMethod, is.paymentMethod)
    && !differ(shown.fare, is.fare) && !differ(shown.driverPay, is.driverPay) && shown.driverBonus === is.driverBonus
    && !differ(shown.paid, is.paid) && !differ(shown.refunded, is.refunded);
}

export class RideChanged extends ApiError {}
export const rideChanged = (): RideChanged => new RideChanged(409, tr(CHANGED_SINCE_OPENED), { code: "version_mismatch", retryable: false });
/** The server's own "changed" in the last moment: the same text. */
export function orRideChanged(error: unknown): unknown {
  return error instanceof ApiError && !(error instanceof RideChanged) && error.status === 409 && error.code === "version_mismatch" ? rideChanged() : error;
}

/**
 * The ride of a money step that a page sends itself: read again, and the step goes only when it is still the one shown.
 * An earlier request without an answer is not compared: its kept key decides (moneyKey.ts).
 */
export async function shownRideNow<T extends Trip>(client: { json: <R>(path: string) => Promise<R> }, trip: T, path: string, body: unknown, shown: ShownTrip | undefined): Promise<T> {
  if (moneyOpen(path, body)) return trip;
  const now = await client.json<T>(`/admin/trips/${encodeURIComponent(trip.tripId)}`);
  if (!sameRide(now, shown)) throw rideChanged();
  return now;
}
