import type { SupportTicket, TicketMessage } from "../../live/types.ts";

/** GET /admin/tickets: the chats I work on that are not finished (contract.json#supportDesk.adminView, assignedTo=me). */
export const MY_CHATS_PATH = "/admin/tickets?limit=50&assignedTo=me&status=open&status=pending";

export const isMine = (item: SupportTicket, adminId: string | undefined): boolean => adminId !== undefined && item.assignedTo?.adminId === adminId;

/** My chats in a fixed order (oldest ticket first), so a tab never jumps when somebody writes. */
export function myChats(items: readonly SupportTicket[], adminId: string | undefined): SupportTicket[] {
  return items
    .filter((item) => isMine(item, adminId) && (item.status === "open" || item.status === "pending"))
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.ticketId.localeCompare(b.ticketId));
}

/**
 * The server sends its live event for a ticket without a zone to all-zone admins only (server src/realtime/adminEvents.ts
 * mayHearLive), so an agent who holds such a chat would never see a new message. Only then the tabs read again by
 * themselves; every other chat is refreshed by the event.
 */
export const NO_ZONE_REFRESH_MS = 30_000;
export const refreshEvery = (chats: readonly SupportTicket[]): number | false => (chats.some((c) => !c.zoneId) ? NO_ZONE_REFRESH_MS : false);

/** The person's messages after support's last answer (an automatic message is no answer) that I have not seen; seen = the last message I had on screen. */
export function unreadCount(messages: readonly TicketMessage[] | undefined, seen: string | undefined): number {
  const all = messages ?? [];
  const from = Math.max(all.map((m) => m.from === "support" && !m.auto).lastIndexOf(true), seen ? all.findIndex((m) => m.messageId === seen) : -1);
  return all.slice(from + 1).filter((m) => m.from !== "support").length;
}

/** The page of the person who wrote (or was written to). */
export function personPath(ticket: SupportTicket): string | null {
  if (ticket.personErased) return null;
  if (ticket.riderId && ticket.openedBy !== "driver") return `/riders/${encodeURIComponent(ticket.riderId)}`;
  return ticket.driverId ? `/drivers/${encodeURIComponent(ticket.driverId)}` : null;
}
