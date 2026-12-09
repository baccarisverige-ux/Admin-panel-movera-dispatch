/**
 * Rider wallet, admin part (Rules plan/WALLET-STEPS-S2.md a3; owner 2026-12-09 "Vouchers + wallet now"; contract
 * 0.18.214 draft, not in the contract copy yet). Pure parts, so node --test covers them:
 *  - the ONE setting money.wallet.enabled = CountryRules.wallet.enabled of the country Standard, chosen with the admin's
 *    top country selector (owner rule 2026-12-09: a setting never lists countries inside it). Default OFF in every
 *    country: OFF = today (the released rider app has the wallet off). The wallet is NOT a payment method (Rule D):
 *    a Movera balance used first on a pay-in-car ride, the rest is paid in the car.
 *  - the rider page's wallet history: GET /admin/riders/{riderId}/wallet/entries (the rider's own WalletEntryPage shape,
 *    GET /wallet/entries). A server without that admin route answers 404: the page says so, never a crash.
 */
import { tr } from "../i18n/index.ts";
import type { Doc } from "./configDocs.ts";
import type { LiveMoney } from "./types.ts";

/** The settings id (the "i" and the plan's name). */
export const WALLET_SETTING_ID = "money.wallet.enabled";

/** Is the wallet on in this country document? Anything but a real `true` is OFF (the default). */
export function walletEnabledOn(doc: Doc | null | undefined): boolean {
  const block = doc?.["wallet"] as { enabled?: unknown } | undefined;
  return block?.enabled === true;
}

/** The country document with only the wallet switch changed; every other key stays as stored. */
export function withWalletEnabled(doc: Doc, enabled: boolean): Doc {
  return { ...doc, wallet: { enabled } };
}

/* ---------------------------------------------------------------- history */

export type WalletEntry = { entryId: string; amount: LiveMoney; kind: string; tripId?: string; at: string };
export type WalletHistory = { items: WalletEntry[]; nextCursor: string | null; missing: boolean };

export const WALLET_HISTORY_PAGE = 20;

export function riderWalletEntriesPath(riderId: string, cursor?: string | null): string {
  const query = new URLSearchParams({ limit: String(WALLET_HISTORY_PAGE) });
  if (cursor) query.set("cursor", cursor);
  return `/admin/riders/${encodeURIComponent(riderId)}/wallet/entries?${query.toString()}`;
}

const isMoney = (value: unknown): value is LiveMoney => {
  const money = value as { amountMinor?: unknown; currency?: unknown } | null;
  return Boolean(money) && Number.isSafeInteger(money!.amountMinor) && typeof money!.currency === "string";
};

function entryOf(raw: unknown): WalletEntry | null {
  const row = raw as Partial<WalletEntry> | null;
  if (!row || typeof row.entryId !== "string" || typeof row.kind !== "string" || typeof row.at !== "string" || !isMoney(row.amount)) return null;
  return { entryId: row.entryId, amount: { amountMinor: row.amount.amountMinor, currency: row.amount.currency }, kind: row.kind, ...(typeof row.tripId === "string" ? { tripId: row.tripId } : {}), at: row.at };
}

/** One page of the rider's wallet entries, newest first (the server's order). 404 = the route is not on this server. */
export async function readRiderWalletHistory(client: { json: <T>(path: string) => Promise<T> }, riderId: string, cursor?: string | null): Promise<WalletHistory> {
  try {
    const page = await client.json<{ items?: unknown[]; nextCursor?: unknown } | null>(riderWalletEntriesPath(riderId, cursor));
    const items = (Array.isArray(page?.items) ? page.items : []).map(entryOf).filter((row): row is WalletEntry => row !== null);
    return { items, nextCursor: typeof page?.nextCursor === "string" ? page.nextCursor : null, missing: false };
  } catch (error) {
    if ((error as { status?: number } | null)?.status === 404) return { items: [], nextCursor: null, missing: true };
    throw error;
  }
}

/** The WalletEntry kinds (contract WalletEntry.kind) in plain words; an unknown kind is shown as sent. */
export function walletEntryKindText(kind: string): string {
  switch (kind) {
    case "topup": return tr("Top-up");
    case "charge": return tr("Used on a ride");
    case "refund": return tr("Refund");
    case "payout": return tr("Paid out");
    case "adjustment": return tr("Credit from Movera");
    case "fee": return tr("Unpaid fee");
    case "debt_paid": return tr("Debt paid");
    default: return kind;
  }
}
