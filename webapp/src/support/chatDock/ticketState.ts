import { tr, uiLocale } from "../../i18n/index.ts";
import { adminLabel } from "../../live/format.ts";
import { isRiderTicket } from "../../live/supportInbox.ts";
import { marketOfZone } from "../../markets/markets.ts";
import type { SupportTicket, TicketMessage } from "../../live/types.ts";

/** Contract v0.18.231 (contract.json#supportDesk.adminState, .finish, .feedback): what the admin sees of one chat. */

/** "Not finished. Nora left this chat at …" while the chat waits for somebody to pick it up; else null. */
export function notFinishedText(ticket: SupportTicket, when: (iso: string) => string): string | null {
  if (!ticket.notFinished) return null;
  const name = adminLabel(ticket.leftBy?.name);
  if (!ticket.leftAt) return tr("Not finished. Press Claim to continue it.");
  const at = when(ticket.leftAt);
  if (ticket.leftReason === "auto") return tr("Not finished. {0} did not answer in time, so this chat became free at {1}. Press Claim to continue it.", [name, at]);
  if (ticket.leftReason === "staff_off") return tr("Not finished. {0} no longer works with this chat since {1}. Press Claim to continue it.", [name, at]);
  return tr("Not finished. {0} left this chat at {1}. Press Claim to continue it.", [name, at]);
}

/** Ends the conversation; a written answer goes with it. The server then sends its "finished" message, if it is on. */
export function finishCall(ticketId: string, text: string): { path: string; body: { text?: string } } {
  const answer = text.trim();
  return { path: `/admin/tickets/${encodeURIComponent(ticketId)}/finish`, body: answer ? { text: answer } : {} };
}

/** The name under a message: an automatic message says so, so nobody thinks a colleague wrote it. */
export function writerName(message: TicketMessage): string {
  if (message.from === "rider") return tr("Rider");
  if (message.from === "driver") return tr("Driver");
  if (message.auto) return message.adminName ? `${adminLabel(message.adminName)} · ${tr("Automatic message")}` : tr("Automatic message");
  return message.adminName ? adminLabel(message.adminName) : tr("Support");
}

/** Stars of the person's rating as "★★★★☆", or null when only a comment came. */
export function starsText(stars: number | undefined): string | null {
  return stars ? "★".repeat(stars) + "☆".repeat(Math.max(0, 5 - stars)) : null;
}

/** The state of a conversation as its chip: New red, Ongoing amber (staff answered), Solved green, Closed grey. */
export function stateChip(status: SupportTicket["status"]): { text: string; tone: "bad" | "warn" | "good" | "" } {
  if (status === "open") return { text: tr("Ticket: new"), tone: "bad" };
  if (status === "pending") return { text: tr("Ticket: ongoing"), tone: "warn" };
  if (status === "resolved") return { text: tr("Ticket: solved"), tone: "good" };
  return { text: tr("Ticket: closed"), tone: "" };
}

/** The first name of the person who wrote; without one (an older server, an erased account) "Rider" or "Driver". */
export const personName = (ticket: SupportTicket): string => ticket.person?.firstName ?? (isRiderTicket(ticket) ? tr("Rider") : tr("Driver"));

/** Date and time parts in the ticket's own zone, so a message and the ride it is about are read on the same clock. */
const inZone = (iso: string, zoneId: string | undefined, options: Intl.DateTimeFormatOptions): string =>
  new Intl.DateTimeFormat(uiLocale(), { ...options, ...(zoneId ? { timeZone: marketOfZone(zoneId)?.timeZone } : {}) }).format(new Date(iso));
export const clockText = (iso: string, zoneId?: string): string => inZone(iso, zoneId, { hour: "2-digit", minute: "2-digit" });
export const dayText = (iso: string, zoneId?: string): string => inZone(iso, zoneId, { weekday: "long", day: "numeric", month: "long" }).replace(",", "");
/** "Sun 25 Oct · 09:00": when a ride was, on its row and its card. */
export const rideTimeText = (iso: string, zoneId?: string): string => `${inZone(iso, zoneId, { weekday: "short", day: "numeric", month: "short" }).replace(",", "")} · ${clockText(iso, zoneId)}`;
/** The time of a row: today the clock, another day the date. */
export function rowTime(iso: string, zoneId: string | undefined, now: Date): string {
  const day = (value: string) => inZone(value, zoneId, { year: "numeric", month: "2-digit", day: "2-digit" });
  return day(iso) === day(now.toISOString()) ? clockText(iso, zoneId) : inZone(iso, zoneId, { day: "numeric", month: "short" });
}

/** Somebody else has it: nobody but a Super admin opens it, and only to read. */
export const heldByOther = (ticket: SupportTicket, adminId: string | undefined): boolean => Boolean(ticket.assignedTo && ticket.assignedTo.adminId !== adminId);
export const heldText = (ticket: SupportTicket): string => tr("{0} is on it", [adminLabel(ticket.assignedTo?.name)]);
export const isOver = (ticket: SupportTicket): boolean => ticket.status === "resolved" || ticket.status === "closed";

/** The mark of a row: who has it; who had it before it was left unfinished; everybody who had it when it is over. */
export function rowMark(ticket: SupportTicket): { text: string; kind: "who" | "unfinished" } | null {
  if (isOver(ticket)) {
    const names = [...new Set([...(ticket.workedBefore ?? []), ...(ticket.assignedTo?.name ? [ticket.assignedTo.name] : [])].map(adminLabel))];
    return names.length ? { text: names.join(", "), kind: "who" } : null;
  }
  if (ticket.assignedTo) return { text: heldText(ticket), kind: "who" };
  if (!ticket.notFinished) return null;
  const before = ticket.leftBy?.name ?? ticket.workedBefore?.at(-1);
  return { text: before ? tr("Not finished · before: {0}", [adminLabel(before)]) : tr("Not finished · needs someone"), kind: "unfinished" };
}

/** The last words of a row: the person's as they stand, staff's with who wrote them; without any, the subject. */
export function lastWords(ticket: SupportTicket, me: string | undefined): string {
  const last = ticket.lastMessage;
  if (!last) return ticket.subject;
  if (last.from !== "support") return last.text;
  if (last.auto) return tr("{0}: {1}", [tr("Automatic message"), last.text]);
  // The message has only a first name: "You" when it is the signed-in admin's own, else that name.
  if (last.adminName && last.adminName === me) return tr("You: {0}", [last.text]);
  return tr("{0}: {1}", [last.adminName ? adminLabel(last.adminName) : tr("Support"), last.text]);
}
