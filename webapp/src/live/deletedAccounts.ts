/**
 * contract v0.18.188 (contract.json#deletionFollowUp; owner 2026-11-29 "safe way" + "add a section in admin for
 * drivers' and riders' deleted account history"; area c77): People › Deleted accounts (GET /admin/deleted-accounts,
 * drivers.read / riders.read, never a phone number, no name after the erase) and the Support mark of the server-only
 * follow-up ticket account_deletion with its open-since age. Own module (Rule 25).
 */
import { tr } from "../i18n/index.ts";

export const DELETION_CATEGORY = "account_deletion";
export type DeletedKind = "driver" | "rider";
export type DeletedAccount = {
  accountKind: DeletedKind;
  accountId: string;
  requestedAt: string;
  startedBy: "person" | "admin";
  status: "closed" | "erased" | "reactivated";
  /** v0.18.188 (contract.json#deletionFollowUp.reactivation): the driver signed in again within the window. */
  reactivatedAt?: string;
  eraseDueAt: string;
  daysLeft?: number;
  erasedAt?: string;
  country?: string;
  firstName?: string;
  ticketId?: string;
  kept: { trips: number; earningsEntries: number; walletEntries: number; debts: number };
};
export type DeletedAccountPage = { items: DeletedAccount[]; nextCursor?: string };
export type DeletedFilters = { kind: DeletedKind; from?: string; to?: string; country?: string; zoneId?: string };

/** The query string of GET /admin/deleted-accounts(.csv): empty filters are left out. */
export function deletedQuery(f: DeletedFilters, cursor?: string): string {
  const p = new URLSearchParams({ kind: f.kind });
  for (const k of ["from", "to", "country", "zoneId"] as const) if (f[k]) p.set(k, f[k]!);
  if (cursor) p.set("cursor", cursor);
  return p.toString();
}

export async function readDeletedAccounts(client: { json: <T>(path: string) => Promise<T> }, f: DeletedFilters, cursor?: string): Promise<DeletedAccountPage> {
  const page = await client.json<Partial<DeletedAccountPage> | null>(`/admin/deleted-accounts?${deletedQuery(f, cursor)}`);
  const items = Array.isArray(page?.items) ? page.items.filter((x) => x && typeof x.accountId === "string" && x.kept) : [];
  return { items, ...(typeof page?.nextCursor === "string" ? { nextCursor: page.nextCursor } : {}) };
}

export function deletedCsvName(kind: DeletedKind, today: string): string {
  return `movera-deleted-${kind}s-${today}.csv`;
}

/** The owner's words: closed (pending erase, N days left) or personal data erased on <date>. */
export function deletedStatusText(row: DeletedAccount, date: (iso: string) => string): string {
  if (row.status === "reactivated") return tr("Reactivated on {0}", [date(row.reactivatedAt ?? row.requestedAt)]);
  if (row.status === "erased") return tr("Personal data erased on {0}", [date(row.erasedAt ?? row.eraseDueAt)]);
  return tr("Closed, pending erase ({0} days left)", [row.daysLeft ?? 0]);
}

export function startedByText(row: DeletedAccount): string {
  return row.startedBy === "admin" ? tr("An admin") : row.accountKind === "driver" ? tr("The driver in the app") : tr("The rider in the app");
}

/** Kept by law, counts only. */
export function keptText(row: DeletedAccount): string {
  const k = row.kept;
  const parts = [tr("Trips: {0}", [k.trips])];
  if (row.accountKind === "driver") parts.push(tr("Earnings: {0}", [k.earningsEntries]));
  else parts.push(tr("Wallet: {0}", [k.walletEntries]));
  parts.push(tr("Debts: {0}", [k.debts]));
  return parts.join(" · ");
}

/** The name before the erase (only when the server sent it), else the anonymised id. */
export function deletedName(row: DeletedAccount): string {
  return row.status !== "erased" && row.firstName ? `${row.firstName} · ${row.accountId}` : row.accountId;
}

export const isDeletionTicket = (category: string) => category === DELETION_CATEGORY;

/** Open-since age of a ticket: "Open 3 days" (under a day: hours). */
export function openSinceText(createdAt: string, now: Date): string {
  const ms = Math.max(0, now.getTime() - Date.parse(createdAt));
  const days = Math.floor(ms / 86_400_000);
  if (days >= 1) return tr("Open {0} days", [days]);
  return tr("Open {0} h", [Math.floor(ms / 3_600_000)]);
}

/** contract.json#supportDesk.settings.defaults.deletionFollowUpDays (owner 2026-11-29 "Yes, 30 days alert"). */
export const FOLLOW_UP_DAYS_DEFAULT = 30;

/** The follow-up line on an account_deletion ticket (server fields followUpDueAt / late.followUp); null on other tickets. */
export function followUpText(t: { followUpDueAt?: string; late?: { followUp?: boolean } }, date: (iso: string) => string): string | null {
  if (!t.followUpDueAt) return null;
  return t.late?.followUp ? tr("Overdue: follow up was due {0}", [date(t.followUpDueAt)]) : tr("Follow up by {0}", [date(t.followUpDueAt)]);
}
