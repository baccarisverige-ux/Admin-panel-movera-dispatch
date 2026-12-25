import { tr } from "../i18n/index.ts";
import type { Page, SupportTicket } from "./types.ts";

/**
 * BQ-A04 (contract v0.18.112, contract.json#supportDesk.inboxOrder; owner item 109 "Yes, pages + oldest first (Rec.)",
 * Rules decisions/session-2026-11-06.md:1116): Admin › Support reads the tickets in the server's order (the oldest
 * waiting ticket first, then the others newest change first), 50 at a time with "Load more"; the panel never sorts.
 */
export const INBOX_PAGE = 50;

/** v0.18.202: origin = only Movera tickets (movera) or only the people's own (person). */
export type InboxFilters = { status: string; /** v0.18.299: the server's stage (new, ongoing, closed). */ stage?: string; assigned: string; zoneQuery: string; origin?: string;
  /** v0.18.299 (contract.json#supportDesk.staffInbox): one side's conversations, newest message first, with the counts of both sides on the first page. */
  side?: "rider" | "driver" };
export type SideCounts = Record<"new" | "ongoing" | "closed" | "unread", number>;
export type InboxPage = Page<SupportTicket> & { counts?: Record<"rider" | "driver", SideCounts> };

/** GET /admin/tickets for one page; `cursor` = the previous page's nextCursor, sent back unchanged. */
export function inboxPath(filters: InboxFilters, cursor: string | null): string {
  return `/admin/tickets?limit=${INBOX_PAGE}${filters.status ? `&status=${filters.status}` : ""}${filters.stage ? `&stage=${filters.stage}` : ""}${filters.assigned ? `&assignedTo=${filters.assigned}` : ""}${filters.origin ? `&origin=${filters.origin}` : ""}${filters.zoneQuery ? `&${filters.zoneQuery}` : ""}${filters.side ? `&personKind=${filters.side}&order=newest${cursor ? "" : "&counts=true"}` : ""}${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`;
}

/** The loaded pages in the server's order; a ticket that moved between two reads shows once (its first place). */
export function joinInboxPages(pages: readonly Page<SupportTicket>[]): SupportTicket[] {
  const seen = new Set<string>();
  const out: SupportTicket[] = [];
  for (const page of pages) for (const item of page.items) if (!seen.has(item.ticketId)) { seen.add(item.ticketId); out.push(item); }
  return out;
}

/** Whose ticket it is: staff open tickets for riders too (openedBy admin). */
export const isRiderTicket = (item: SupportTicket): boolean => (item.openedBy === "admin" ? Boolean(item.riderId) : item.openedBy === "rider");

/** "Waiting since <time>" while the person waits for an answer (SupportTicket.waitingSince); else null. */
export function waitingSinceText(ticket: SupportTicket, when: (iso: string) => string): string | null {
  return ticket.waitingSince ? tr("Waiting since {0}", [when(ticket.waitingSince)]) : null;
}
