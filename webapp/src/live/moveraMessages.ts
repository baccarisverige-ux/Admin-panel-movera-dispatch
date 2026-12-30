import type { SupportTicket } from "./types.ts";

/**
 * v0.18.202 job 4 step 3 (contract.json#driverNoticeGroups.moveraSend; Fable 2026-12-05): Admin › Support "New message"
 * to one driver (POST /admin/drivers/{driverId}/message), several or all (POST /admin/drivers/messages, sent by the
 * server in the background). Every message is a Movera ticket (origin movera) the driver sees in his Messages tab.
 */
/** "rider" = one rider: the server's single send to a rider (POST /admin/riders/{riderId}/message) has a text and no title. */
export type Recipients = "one" | "several" | "all" | "rider";
export const BULK_MAX_IDS = 500;
const ID = /^[A-Za-z0-9_-]{1,64}$/;

export function parseDriverIds(text: string): { ids: string[]; bad: string[] } {
  const ids: string[] = [];
  const bad: string[] = [];
  for (const part of text.split(/[\s,;]+/).filter(Boolean)) {
    if (!ID.test(part)) bad.push(part);
    else if (!ids.includes(part)) ids.push(part);
  }
  return { ids, bad };
}

export function sendIssue(mode: Recipients, ids: readonly string[], title: string, body: string): string | null {
  if (mode === "one" && ids.length !== 1) return "Choose one driver.";
  if (mode === "rider" && ids.length !== 1) return "Rider id, e.g. R0042";
  if (mode === "several" && ids.length === 0) return "Add at least one driver id.";
  if (mode === "several" && ids.length > BULK_MAX_IDS) return "At most 500 drivers at once. Use All drivers.";
  const t = title.trim();
  if (mode !== "rider" && (t.length < 1 || t.length > 80)) return "Write a title (1-80 characters).";
  const b = body.trim();
  if (b.length < 1 || b.length > 2000) return "Write the message (1-2000 characters).";
  return null;
}

export function moveraCall(mode: Recipients, ids: readonly string[], title: string, body: string): { path: string; body: Record<string, unknown> } {
  if (mode === "one") return { path: `/admin/drivers/${encodeURIComponent(ids[0] ?? "")}/message`, body: { text: body, title } };
  if (mode === "rider") return { path: `/admin/riders/${encodeURIComponent(ids[0] ?? "")}/message`, body: { text: body } };
  return { path: "/admin/drivers/messages", body: mode === "all" ? { all: true, title, body } : { driverIds: [...ids], title, body } };
}

/** How many the confirm step says will get it (All: the driver count read before the confirm). */
export function recipientCount(mode: Recipients, ids: readonly string[], allCount: number): number {
  return mode === "all" ? allCount : ids.length;
}

/** All drivers is a deliberate act: the admin types the number of drivers. */
export function allConfirmed(mode: Recipients, typed: string, count: number): boolean {
  return mode !== "all" || (typed.trim() !== "" && typed.trim() === String(count));
}

export function isMoveraTicket(ticket: SupportTicket): boolean {
  return ticket.origin === "movera";
}

/** The list tags: "From Movera" on Movera tickets, "Unread reply" when the person wrote last (unreadForAdmin). */
export function ticketTags(ticket: SupportTicket): string[] {
  return [...(isMoveraTicket(ticket) ? ["From Movera"] : []), ...(ticket.unreadForAdmin ? ["Unread reply"] : [])];
}

/** Fix 2 (Fable 2026-12-05): the confirm step's count = the server's dry run of the same send (one driver: 1, no call). */
export function countCall(mode: Recipients, ids: readonly string[], title: string, body: string): { path: string; body: Record<string, unknown> } | null {
  if (mode === "one" || mode === "rider") return null;
  const call = moveraCall(mode, ids, title, body);
  return { path: call.path, body: { ...call.body, dryRun: true } };
}

/** Fix 3: a Movera ticket closes without text (POST /admin/tickets/{id}/close: no notice); a person ticket by an answer. */
export function closeCall(ticket: SupportTicket, text: string): { path: string; body: Record<string, unknown> } | null {
  if (ticket.status === "closed") return null;
  const id = encodeURIComponent(ticket.ticketId);
  if (isMoveraTicket(ticket)) return { path: `/admin/tickets/${id}/close`, body: {} };
  return text.trim() ? { path: `/admin/tickets/${id}/reply`, body: { text: text.trim(), status: "closed" } } : null;
}

/** Fix 4: Reopen shows only where the server takes it: a ticket that takes no replies (solved or closed). */
export function showReopen(ticket: SupportTicket): boolean {
  return ticket.status === "resolved" || ticket.status === "closed";
}

/** Owner 2026-12-05: "Several drivers" and "All drivers" need drivers.broadcast; one driver needs only support.reply. */
export const BROADCAST_PERMISSION = "drivers.broadcast";
export function recipientModes(canBroadcast: boolean): Recipients[] {
  return canBroadcast ? ["one", "several", "all"] : ["one"];
}
