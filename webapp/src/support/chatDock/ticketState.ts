import { tr, uiLocale, type MessageKey } from "../../i18n/index.ts";
import { adminLabel } from "../../live/format.ts";
import { isRiderTicket } from "../../live/supportInbox.ts";
import { marketOfZone } from "../../markets/markets.ts";
import { wordsAfterRideLines } from "./rideLines.ts";
import type { SupportTicket, TicketMessage, TicketNote, TicketPart } from "../../live/types.ts";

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

/**
 * v0.18.323 (contract.json#supportDesk.aiFirst): the AI's part of a conversation. The name is the contract's
 * (words.name), the same in every language. A value this page does not know reads as before the AI.
 */
export const AI_NAME = "Movera AI assistant";
const AI_HAS: ReadonlySet<string | undefined> = new Set(["thinking", "talking", "asked", "offered"]);
/** The AI has it now: it writes, waits for his words, or asked him something. */
export const aiHasIt = (ticket: SupportTicket): boolean => AI_HAS.has(ticket.aiState);
/** The words the panel uses for a colleague (heldText). */
export const aiNowText = (): string => tr("{0} is on it", [AI_NAME]);
/** The server's own lines: nobody's words, so without a name under them. */
const OWN_LINES: ReadonlySet<string | undefined> = new Set(["support_joined", "ai_handed", "emergency"]);
export const stoodAlone = (message: TicketMessage): boolean => OWN_LINES.has(message.auto);

/** PROPOSAL (waits for the owner): the words for each of the contract's reasons (aiFirst.handedReasons). */
const HANDED: Record<NonNullable<SupportTicket["handedReason"]>, MessageKey> = {
  not_solved: "They said that the problem is not solved",
  asked_person: "They asked for a person",
  does_not_know: "The AI did not know the answer",
  no_fact: "The AI had no fact for its answer",
  text_refused: "The AI's text was not allowed",
  too_long: "The message was too long for the AI",
  limit: "The AI's limit of answers was reached",
  error: "The AI did not work",
  slow: "The AI was too slow",
  budget: "The AI's money was used up",
  switched_off: "The AI was switched off",
  staff: "A colleague took it",
};
/** Why the AI handed it over; null = it never did. */
export function handedText(ticket: SupportTicket): string | null {
  if (!ticket.handedAt) return null;
  const words = ticket.handedReason ? (HANDED as Partial<Record<string, MessageKey>>)[ticket.handedReason] : undefined;
  return words ? tr(words) : tr("Handed over by the AI");
}
/**
 * Where that stands in the conversation: the index of the message it comes before (messages.length = after all, -1 =
 * nowhere). Before the server's hand-over line and the emergency line in front of it; without a line, by its time.
 */
export function handedAtLine(ticket: SupportTicket): number {
  if (!ticket.handedAt) return -1;
  const messages = ticket.messages ?? [];
  const line = messages.findIndex((message) => message.auto === "ai_handed");
  if (line >= 0) return line > 0 && messages[line - 1]!.auto === "emergency" && messages[line - 1]!.at === messages[line]!.at ? line - 1 : line;
  const next = messages.findIndex((message) => Date.parse(message.at) > Date.parse(ticket.handedAt!));
  return next < 0 ? messages.length : next;
}

/** The name under a message: an automatic message says so, so nobody thinks a colleague wrote it. */
export function writerName(message: TicketMessage): string {
  if (message.from === "rider") return tr("Rider");
  if (message.from === "driver") return tr("Driver");
  if (message.auto === "ai") return AI_NAME;
  if (message.auto) return message.adminName ? `${adminLabel(message.adminName)} · ${tr("Automatic message")}` : tr("Automatic message");
  return message.adminName ? adminLabel(message.adminName) : tr("Support");
}

/** Stars of the person's rating as "★★★★☆", or null when only a comment came. */
export function starsText(stars: number | undefined): string | null {
  return stars ? "★".repeat(stars) + "☆".repeat(Math.max(0, 5 - stars)) : null;
}

/** The state of a conversation as its chip: the server's stage (contract.json#supportDesk.staffInbox.stage), never worked out here. */
export function stageChip(stage: SupportTicket["stage"]): { text: string; tone: "bad" | "warn" | "" } | null {
  if (stage === "new") return { text: tr("Ticket: new"), tone: "bad" };
  if (stage === "ongoing") return { text: tr("Ticket: ongoing"), tone: "warn" };
  return stage === "closed" ? { text: tr("Ticket: closed"), tone: "" } : null;
}

/** The first name of the person who wrote; an erased account says so; else "Rider" or "Driver". */
export const personName = (ticket: SupportTicket): string => ticket.personErased ? tr("Account erased") : ticket.person?.firstName ?? (isRiderTicket(ticket) ? tr("Rider") : tr("Driver"));

/**
 * Whose clock a time is read on: a ticket or a ride. The server's own word comes first, because not every role may read
 * the zone list; then the zone list's; without either the computer's.
 */
export type Place = { zoneId?: string | undefined; timeZone?: string | undefined };
/** The ride's clock where only the ride's zone is known (the trip read): the ticket's, when they are of one zone. */
export const ridePlace = (trip: { zoneId?: string | undefined }, ticket: Place): Place => (trip.zoneId === ticket.zoneId ? { zoneId: trip.zoneId, timeZone: ticket.timeZone } : { zoneId: trip.zoneId });

/** Date and time parts on the place's own clock, so a message and the ride it is about are read on the same clock. */
const inZone = (iso: string, place: Place | undefined, options: Intl.DateTimeFormatOptions): string =>
  new Intl.DateTimeFormat(uiLocale(), { ...options, timeZone: place?.timeZone ?? (place?.zoneId ? marketOfZone(place.zoneId)?.timeZone : undefined) }).format(new Date(iso));
export const clockText = (iso: string, place?: Place): string => inZone(iso, place, { hour: "2-digit", minute: "2-digit" });
export const dayText = (iso: string, place?: Place): string => inZone(iso, place, { weekday: "long", day: "numeric", month: "long" }).replace(",", "");
/** "Sun 25 Oct · 09:00": when a ride was, on its row and its card. */
export const rideTimeText = (iso: string, place?: Place): string => `${inZone(iso, place, { weekday: "short", day: "numeric", month: "short" }).replace(",", "")} · ${clockText(iso, place)}`;
/** "25 Oct · 09:00": when a row last changed, always the date and the clock, also today; another year says its year. */
export function rowTime(iso: string, place?: Place, now = new Date().toISOString()): string {
  const year = (one: string) => inZone(one, place, { year: "numeric" });
  return `${inZone(iso, place, { day: "numeric", month: "short", ...(year(iso) === year(now) ? {} : { year: "numeric" }) })} · ${clockText(iso, place)}`;
}

/** On the clock the server gives with the ticket; an older server gives none, then the computer's. */
export const whenOf = (timeZone: string | undefined) => (iso: string) => new Date(iso).toLocaleString(uiLocale(), { dateStyle: "medium", timeStyle: "short", ...(timeZone ? { timeZone } : {}) });

/** Somebody else has it: nobody but a Super admin opens it, and only to read. */
export const heldByOther = (ticket: SupportTicket, adminId: string | undefined): boolean => Boolean(ticket.assignedTo && ticket.assignedTo.adminId !== adminId);
export const heldText = (ticket: SupportTicket): string => tr("{0} is on it", [adminLabel(ticket.assignedTo?.name)]);
export const isOver = (ticket: SupportTicket): boolean => ticket.status === "resolved" || ticket.status === "closed";

/** Shut for me: the server says so on the row (v0.18.308); an older server does not, then a colleague's is shut. */
export const isShut = (ticket: SupportTicket, adminId: string | undefined, superAdmin: boolean): boolean =>
  ticket.canOpen !== undefined ? !ticket.canOpen : !superAdmin && !isOver(ticket) && heldByOther(ticket, adminId);
/** The one line for a row that does not open: who has it, or who ended it. */
export function shutText(ticket: SupportTicket): string {
  if (!isOver(ticket) && ticket.assignedTo) return heldText(ticket);
  return ticket.endedBy?.adminFirstName ? `${tr("Ticket: closed")} ${tr("by {0}", [adminLabel(ticket.endedBy.adminFirstName)])}` : tr("You cannot see this.");
}

const shortDay = (iso: string, place?: Place) => inZone(iso, place, { day: "numeric", month: "short" });
export const dayClock = (iso: string, place?: Place): string => `${shortDay(iso, place)} · ${clockText(iso, place)}`;

/** "21 Dec · 16:02 – 16:20". Only the times that were written down; "" without any. */
export function partTime(part: TicketPart, place?: Place): string {
  if (!part.from) return part.until ? tr("Until {0}", [dayClock(part.until, place)]) : "";
  const from = dayClock(part.from, place);
  if (!part.until) return tr("Since {0}", [from]);
  return `${from} – ${shortDay(part.from, place) === shortDay(part.until, place) ? clockText(part.until, place) : dayClock(part.until, place)}`;
}

/**
 * Where each head bar stands: the index of the first message of that part (messages.length = after all). Shown when the
 * conversation is over, or when it changed hands. A part without a start stands at that person's first answer.
 */
export function partsAt(ticket: SupportTicket): { part: TicketPart; at: number }[] {
  const parts = ticket.history ?? [];
  if (!parts.length || (parts.length < 2 && !isOver(ticket))) return [];
  const messages = ticket.messages ?? [];
  let from = 0;
  return parts.map((part) => {
    const first = messages.findIndex((message, at) => at >= from && (part.from ? Date.parse(message.at) >= Date.parse(part.from) : Boolean(part.adminFirstName) && message.from === "support" && message.adminName === part.adminFirstName));
    from = first >= 0 ? first : part.from ? messages.length : from;
    return { part, at: from };
  });
}

/** Where a private note stands: before the first message that came after it (messages.length = after all). */
export function notesAt(ticket: SupportTicket): { note: TicketNote; at: number }[] {
  const messages = ticket.messages ?? [];
  return (ticket.notes ?? []).map((note) => {
    const next = messages.findIndex((message) => Date.parse(message.at) > Date.parse(note.at));
    return { note, at: next < 0 ? messages.length : next };
  });
}

/** The mark of a row: who has it; who had it before it was left unfinished; everybody who had it when it is over. */
export function rowMark(ticket: SupportTicket): { text: string; kind: "who" | "unfinished" } | null {
  if (isOver(ticket)) {
    const names = [...new Set([...(ticket.workedBefore ?? []), ...(ticket.assignedTo?.name ? [ticket.assignedTo.name] : [])].map(adminLabel))];
    if (!names.length && ticket.aiState === "solved") return { text: AI_NAME, kind: "who" };
    return names.length ? { text: names.join(", "), kind: "who" } : null;
  }
  // In danger the staff are called while the AI still answers: then both.
  if (aiHasIt(ticket)) return { text: ticket.assignedTo ? `${aiNowText()} · ${heldText(ticket)}` : aiNowText(), kind: "who" };
  if (ticket.assignedTo) return { text: heldText(ticket), kind: "who" };
  if (!ticket.notFinished) return null;
  const before = ticket.leftBy?.name ?? ticket.workedBefore?.at(-1);
  return { text: before ? tr("Not finished · before: {0}", [adminLabel(before)]) : tr("Not finished · needs someone"), kind: "unfinished" };
}

/** The last words of a row: the person's as they stand (without the ride lines the rider app puts before them), staff's with who wrote them; without any, the subject. */
export function lastWords(ticket: SupportTicket, me: string | undefined): string {
  const last = ticket.lastMessage;
  if (!last) return ticket.subject;
  if (last.from !== "support") return wordsAfterRideLines(last.text) || last.text;
  if (last.auto === "ai_handed" || last.auto === "emergency") return last.text;
  if (last.auto) return tr("{0}: {1}", [last.auto === "ai" ? AI_NAME : tr("Automatic message"), last.text]);
  // The message has only a first name: "You" when it is the signed-in admin's own, else that name.
  if (last.adminName && last.adminName === me) return tr("You: {0}", [last.text]);
  return tr("{0}: {1}", [last.adminName ? adminLabel(last.adminName) : tr("Support"), last.text]);
}
