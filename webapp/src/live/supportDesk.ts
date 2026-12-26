import { tr } from "../i18n/index.ts";
import type { SupportSettings } from "./types.ts";

/** v0.18.15 support desk helpers for LiveSupport (contract.json#supportDesk). */

/** The desk's command path and body for one button (contract.json#supportDesk.adminCommands). */
export function deskCall(ticketId: string, verb: "claim" | "leave" | "assign" | "topic" | "waiting" | "solve" | "reopen" | "case" | "note", body: Record<string, unknown> = {}): { path: string; body: Record<string, unknown> } {
  return { path: `/admin/tickets/${encodeURIComponent(ticketId)}/${verb}`, body };
}

/** Settings checks before Save (the server checks the same: contract.json#supportDesk.settings.limits). */
export function settingsIssue(s: SupportSettings): string | null {
  if (!s.topics.some((t) => t.on)) return tr("At least one topic must be on.");
  // v0.18.188 (contract.json#supportDesk.settings.limits): deletionFollowUpDays 1-365.
  const days = s.deletionFollowUpDays;
  if (days !== undefined && (!Number.isInteger(days) || days < 1 || days > 365)) return tr("Deletion follow-up must be 1 to 365 days.");
  for (const r of s.replies ?? []) if (!r.title.trim() || !r.text.trim() || r.title.length > 80 || r.text.length > 2000) return tr("Each ready reply needs a title (up to 80) and a text (up to 2000).");
  for (const t of s.topics) {
    if (!Number.isInteger(t.firstReplyMin) || t.firstReplyMin < 1 || t.firstReplyMin > 10080) return tr("First answer must be 1 to 10080 minutes.");
    if (!Number.isInteger(t.solveHours) || t.solveHours < 1 || t.solveHours > 720) return tr("Solve time must be 1 to 720 hours.");
  }
  return null;
}

/**
 * Question 45: Leave refused with ticket_not_yours (server src/support/desk.ts:363) means only the admin who works on the
 * ticket can leave it; every other action refused so means another admin works on it (live/refusalWords.ts).
 */
export function deskRefusal(verb: Parameters<typeof deskCall>[1], failure: unknown): unknown {
  const reason = failure && typeof failure === "object" ? (failure as { reason?: unknown }).reason : undefined;
  return verb === "leave" && reason === "ticket_not_yours" ? new Error("Only the admin who works on this ticket can leave it.") : failure;
}
