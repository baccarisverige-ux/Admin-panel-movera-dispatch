import { tr } from "../../i18n/index.ts";
import { adminLabel } from "../../live/format.ts";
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
