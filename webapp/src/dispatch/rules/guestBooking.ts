import contractJson from "../../../../contracts/contract.json" with { type: "json" };
import { tr } from "../../i18n/core.ts";
import type { ZoneDispatch } from "./model.ts";

/**
 * v0.18.205 (contract.json#guestBooking; Fable guest booking admin step): a rider may book a ride for someone else (a
 * guest). Per zone, DispatchDocument.guestBooking { on } ("Book for someone else", default on from
 * configDefaults.guestBooking) feeds the rider app's features.guestBooking; it only shows or hides the Guest pill, the
 * server takes a valid name either way. The panel publishes the field only once the admin changed it. The guest name is
 * always shown as plain text (React escapes it), beside the account holder, never instead of him.
 */
const GB = contractJson as unknown as { configDefaults: { guestBooking: { on: boolean } } };
export const GUEST_BOOKING_DEFAULT: boolean = GB.configDefaults.guestBooking.on;
export const GUEST_BOOKING_HELP = "Lets riders book a ride for someone else and type that person's name. The driver sees the name after accepting; the booking, payment and receipt stay with the rider.";
export const GUEST_RIDE = "Guest ride";

/** What the zone uses now: its own switch, else the contract default (on). */
export function guestBookingOf(zone: Pick<ZoneDispatch, "guestBooking">): boolean {
  return zone.guestBooking?.on ?? GUEST_BOOKING_DEFAULT;
}

/** The document's value, or undefined (not set). */
export function guestBookingFromDoc(doc: unknown): ZoneDispatch["guestBooking"] {
  const raw = (doc as { guestBooking?: { on?: unknown } } | null)?.guestBooking;
  return typeof raw === "object" && raw !== null && typeof raw.on === "boolean" ? { on: raw.on } : undefined;
}

/** "For <guest>", or null on an ordinary ride. */
export function guestLine(guest: string | null | undefined): string | null {
  return guest ? tr("For {0}", [guest]) : null;
}

/** The ride list's rider cell as text (what the table's own search reads). */
export function riderCellText(name: string, guest: string | null | undefined): string {
  const line = guestLine(guest);
  return line ? `${name} · ${line}` : name;
}

export type SearchMatch = "trip_id" | "phone" | "holder_name" | "guest_name";
/** Which name a server search matched, for the names only (an id or phone match needs no note). */
export function searchMatchText(match: SearchMatch | null | undefined): string | null {
  if (match === "guest_name") return tr("Matched the guest's name");
  if (match === "holder_name") return tr("Matched the rider's name");
  return null;
}
