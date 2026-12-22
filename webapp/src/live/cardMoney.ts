import { tr } from "../i18n/index.ts";
import type { LiveClient } from "./session.ts";

/**
 * v0.18.223 Fable 2 payment review M8 (Rule 0: the admin sees what the server does with card money;
 * contract.json#cardPayments.adminViews). Card money is the server's, read as is and never worked out here:
 * - GET /admin/payments/card (finance.read) → CardMoneyOverview: card debts, disputes (with the driver's share taken),
 *   held driver shares, Connect transfers (with what Stripe reversed), drivers' Connect accounts, open card alerts.
 * - POST /admin/payments/card-alerts/{alertKey}/close (finance.edit, body { note? }, Idempotency-Key) → CardAlert.
 * - GET /admin/trips/{tripId} and …/receipt carry cardPayment (CardPaymentState) on a ride ever held on a card.
 * A row the page cannot read is left out (never shown with made-up values).
 * v0.18.230 (contract.json#debtWallet.erasedRider.adminView, L-ERASED-DEBT-WRITEOFF): a debt status is read as the
 * server's word: disputed and written_off have labels (written_off rows also carry writtenOffAt / writtenOffBy, read
 * only); ANY other status shows its raw word, so the row and the trip's card box are never left out for it.
 */
export type Money = { amountMinor: number; currency: string };
export type CardDebtStatus = "open" | "next_payment" | "disputed" | "paid" | "waived" | "written_off";
/** The server's debt status: one of CardDebtStatus, or a newer word this admin does not know yet (shown raw). */
export type DebtStatusWord = CardDebtStatus | (string & {});
export type CardDebt = { tripId: string; riderId: string; amount: Money; status: DebtStatusWord; retries: number; nextRetryAt: string | null; createdAt: string; paidAt: string | null; writtenOffAt: string | null; writtenOffBy: string | null };
export type CardDispute = { disputeId: string; tripId: string | null; amount: Money; reason: string | null; status: string; createdAt: string; closedAt: string | null; driverShareTaken: Money };
export type HeldShare = { payoutId: string; tripId: string; driverId: string; amount: Money; kept: Money; reason: "dispute" | "unsettled" | null; outcome: "released" | "forfeited" | null; releasedAt: string | null; createdAt: string };
export type CardTransfer = { payoutId: string; driverId: string; transferId: string; amount: Money; reversed: Money; createdAt: string };
export type ConnectAccount = { driverId: string; firstName: string; status: "pending" | "active"; createdAt: string; updatedAt: string };
export type CardAlert = { alertKey: string; zoneId: string | null; tripId: string | null; driverId: string | null; title: string; detail: string | null; createdAt: string; closedAt: string | null };
export type CardMoneyOverview = { debts: CardDebt[]; disputes: CardDispute[]; heldShares: HeldShare[]; transfers: CardTransfer[]; accounts: ConnectAccount[]; alerts: CardAlert[] };
/** no_hold / never_charged: a card ride where nothing was held (L-ADMIN-CARD-BOX); an older server sends no box for it. */
export type CardState = "held" | "captured" | "released" | "debt" | "no_hold" | "never_charged";
export type CardPaymentState = { state: CardState; hold: Money | null; captured: Money | null; availableOn: string | null; refundQueued: Money; refundSent: Money; refundRefused: Money; debt: { amount: Money; status: DebtStatusWord } | null; openDisputes: number };

export const CARD_MONEY_PATH = "/admin/payments/card";
export const closeAlertPath = (alertKey: string) => `/admin/payments/card-alerts/${encodeURIComponent(alertKey)}/close`;

/** Labels (English keys, translated with tr() where shown). */
export const DEBT_STATUS_LABEL: Record<CardDebtStatus, string> = { open: "Open: retries running", next_payment: "Taken with the next card ride", disputed: "Disputed: paused", paid: "Paid", waived: "Waived", written_off: "Written off" };
/** contract.json#debtWallet.erasedRider.change: who wrote a debt off; any other value (a later admin:<id>) is shown raw. */
export const WRITTEN_OFF_BY_LABEL: Readonly<Record<string, string>> = { "system:erased_rider": "By the system (rider erased)", "system:under_minimum": "By the system (under the smallest card charge)" };
/** Debts still to collect: the card box marks them (open, next_payment, disputed). */
const DEBT_STATUS_WARN = new Set<string>(["open", "next_payment", "disputed"]);

/**
 * A debt's status cell in words: the label (through `t`) for a known status, the raw word for any other (never `t`,
 * never left out); for written_off also the date (`date`) and who (label through `t`, other values raw), when sent.
 */
export function statusTextOf(labels: Readonly<Record<string, string>>, d: { status: string; writtenOffAt?: string | null; writtenOffBy?: string | null }, t: (key: string) => string, date: (iso: string) => string): string {
  const parts = [Object.hasOwn(labels, d.status) ? t(labels[d.status]!) : d.status];
  if (d.status === "written_off") {
    if (d.writtenOffAt) parts.push(date(d.writtenOffAt));
    if (d.writtenOffBy) parts.push(Object.hasOwn(WRITTEN_OFF_BY_LABEL, d.writtenOffBy) ? t(WRITTEN_OFF_BY_LABEL[d.writtenOffBy]!) : d.writtenOffBy);
  }
  return parts.join(" · ");
}
/** The Card money list's status cell (DEBT_STATUS_LABEL). */
export const debtStatusText = (d: { status: string; writtenOffAt?: string | null; writtenOffBy?: string | null }, t: (key: string) => string, date: (iso: string) => string): string => statusTextOf(DEBT_STATUS_LABEL, d, t, date);
export const CARD_STATE_LABEL: Record<CardState, string> = { held: "Held on the card", captured: "Paid by card", released: "Hold released", debt: "Card debt", no_hold: "No hold on the card", never_charged: "The card was never charged" };
export const HELD_REASON_LABEL: Record<"dispute" | "unsettled", string> = { dispute: "Open dispute", unsettled: "Money not settled yet" };
export const HELD_OUTCOME_LABEL: Record<"released" | "forfeited", string> = { released: "Sent to the driver", forfeited: "Kept for a lost dispute" };
export const ACCOUNT_STATUS_LABEL: Record<"pending" | "active", string> = { pending: "Pending", active: "Active" };
/** contract.json#cardPayments.disputeHold (owner 2026-12-14): the lost-dispute rule, said once above the disputes. */
export const LOST_DISPUTE_RULE = "A lost dispute takes from the driver ONLY his share of the disputed amount, never the whole ride: for example a 300 kr ride, 30 kr disputed, his share 80 %: 24 kr. Movera keeps that much from his held share and sends him the rest.";
/** contract.json#cardPayments.refunds: a card refund is queued and sent by the server's card job; never shown as sent before. */
export const CARD_REFUND_RULE = "A refund of a card ride first lowers its open card debt, then goes back to the card: at most what the card paid. While the card is still held, the end of the ride takes that much less. The server sends card refunds itself: until Stripe has it, it shows as waiting, never as sent. A refund Stripe refuses is a card alert.";

const str = (v: unknown): string | null => (typeof v === "string" ? v : null);
const strOrNull = (v: unknown): string | null | undefined => (typeof v === "string" ? v : v === null ? null : undefined);
const int = (v: unknown): number | null => (typeof v === "number" && Number.isInteger(v) && v >= 0 ? v : null);
export function moneyOf(v: unknown): Money | null {
  const m = v as Partial<Money> | null;
  return m && typeof m === "object" && typeof m.amountMinor === "number" && Number.isInteger(m.amountMinor) && typeof m.currency === "string" && m.currency ? { amountMinor: m.amountMinor, currency: m.currency } : null;
}
const oneOf = <T extends string>(v: unknown, values: readonly T[]): T | null => (typeof v === "string" && (values as readonly string[]).includes(v) ? (v as T) : null);
/** A debt status as sent: any non-empty word (known or not); null when it is not a text. */
const statusWord = (v: unknown): string | null => (typeof v === "string" && v ? v : null);
/** An optional text field: the text, else null (a missing or wrong-typed value never drops the row). */
const optText = (v: unknown): string | null => (typeof v === "string" && v ? v : null);
const rowsOf = (v: unknown): Record<string, unknown>[] => (Array.isArray(v) ? v.filter((r): r is Record<string, unknown> => typeof r === "object" && r !== null) : []);

function debtOf(r: Record<string, unknown>): CardDebt | null {
  const amount = moneyOf(r["amount"]);
  const status = statusWord(r["status"]);
  const retries = int(r["retries"]);
  const nextRetryAt = strOrNull(r["nextRetryAt"]);
  const paidAt = strOrNull(r["paidAt"]);
  if (!str(r["tripId"]) || !str(r["riderId"]) || !amount || !status || retries === null || nextRetryAt === undefined || !str(r["createdAt"]) || paidAt === undefined) return null;
  return { tripId: r["tripId"] as string, riderId: r["riderId"] as string, amount, status, retries, nextRetryAt, createdAt: r["createdAt"] as string, paidAt, writtenOffAt: optText(r["writtenOffAt"]), writtenOffBy: optText(r["writtenOffBy"]) };
}

function disputeOf(r: Record<string, unknown>): CardDispute | null {
  const amount = moneyOf(r["amount"]);
  const taken = moneyOf(r["driverShareTaken"]);
  const tripId = strOrNull(r["tripId"]);
  const reason = strOrNull(r["reason"]);
  const closedAt = strOrNull(r["closedAt"]);
  if (!str(r["disputeId"]) || tripId === undefined || !amount || reason === undefined || !str(r["status"]) || !str(r["createdAt"]) || closedAt === undefined || !taken) return null;
  return { disputeId: r["disputeId"] as string, tripId, amount, reason, status: r["status"] as string, createdAt: r["createdAt"] as string, closedAt, driverShareTaken: taken };
}

function heldOf(r: Record<string, unknown>): HeldShare | null {
  const amount = moneyOf(r["amount"]);
  const kept = moneyOf(r["kept"]);
  const reason = r["reason"] === null ? null : oneOf(r["reason"], ["dispute", "unsettled"] as const);
  const outcome = r["outcome"] === null ? null : oneOf(r["outcome"], ["released", "forfeited"] as const);
  const releasedAt = strOrNull(r["releasedAt"]);
  if (!str(r["payoutId"]) || !str(r["tripId"]) || !str(r["driverId"]) || !amount || !kept || (reason === null && r["reason"] !== null) || (outcome === null && r["outcome"] !== null) || releasedAt === undefined || !str(r["createdAt"])) return null;
  return { payoutId: r["payoutId"] as string, tripId: r["tripId"] as string, driverId: r["driverId"] as string, amount, kept, reason, outcome, releasedAt, createdAt: r["createdAt"] as string };
}

function transferOf(r: Record<string, unknown>): CardTransfer | null {
  const amount = moneyOf(r["amount"]);
  const reversed = moneyOf(r["reversed"]);
  if (!str(r["payoutId"]) || !str(r["driverId"]) || !str(r["transferId"]) || !amount || !reversed || !str(r["createdAt"])) return null;
  return { payoutId: r["payoutId"] as string, driverId: r["driverId"] as string, transferId: r["transferId"] as string, amount, reversed, createdAt: r["createdAt"] as string };
}

function accountOf(r: Record<string, unknown>): ConnectAccount | null {
  const status = oneOf(r["status"], ["pending", "active"] as const);
  if (!str(r["driverId"]) || typeof r["firstName"] !== "string" || !status || !str(r["createdAt"]) || !str(r["updatedAt"])) return null;
  return { driverId: r["driverId"] as string, firstName: r["firstName"], status, createdAt: r["createdAt"] as string, updatedAt: r["updatedAt"] as string };
}

/** One CardAlert as the server sent it; null when it cannot be read. */
export function cardAlertOf(raw: unknown): CardAlert | null {
  if (typeof raw !== "object" || raw === null) return null;
  const r = raw as Record<string, unknown>;
  const zoneId = strOrNull(r["zoneId"]);
  const tripId = strOrNull(r["tripId"]);
  const driverId = strOrNull(r["driverId"]);
  const detail = strOrNull(r["detail"]);
  const closedAt = strOrNull(r["closedAt"]);
  if (!str(r["alertKey"]) || zoneId === undefined || tripId === undefined || driverId === undefined || typeof r["title"] !== "string" || detail === undefined || !str(r["createdAt"]) || closedAt === undefined) return null;
  return { alertKey: r["alertKey"] as string, zoneId, tripId, driverId, title: r["title"], detail, createdAt: r["createdAt"] as string, closedAt };
}

const listOf = <T>(v: unknown, read: (r: Record<string, unknown>) => T | null): T[] => rowsOf(v).flatMap((r) => { const item = read(r); return item ? [item] : []; });

/** CardMoneyOverview as the server sent it; junk rows are left out, a missing list is empty. */
export function cardMoneyOverviewOf(body: unknown): CardMoneyOverview {
  const b = (typeof body === "object" && body !== null ? body : {}) as Record<string, unknown>;
  return {
    debts: listOf(b["debts"], debtOf),
    disputes: listOf(b["disputes"], disputeOf),
    heldShares: listOf(b["heldShares"], heldOf),
    transfers: listOf(b["transfers"], transferOf),
    accounts: listOf(b["accounts"], accountOf),
    alerts: listOf(b["alerts"], cardAlertOf),
  };
}

/** The trip's / receipt's cardPayment; null when absent (not a card ride) or not readable. */
export function cardPaymentStateOf(raw: unknown): CardPaymentState | null {
  if (typeof raw !== "object" || raw === null) return null;
  const r = raw as Record<string, unknown>;
  const state = oneOf(r["state"], ["held", "captured", "released", "debt", "no_hold", "never_charged"] as const);
  const hold = r["hold"] === null ? null : moneyOf(r["hold"]);
  const captured = r["captured"] === null ? null : moneyOf(r["captured"]);
  const availableOn = strOrNull(r["availableOn"]);
  const refundQueued = moneyOf(r["refundQueued"]);
  const refundSent = moneyOf(r["refundSent"]);
  const refundRefused = moneyOf(r["refundRefused"]);
  const openDisputes = int(r["openDisputes"]);
  const rawDebt = r["debt"] as Record<string, unknown> | null | undefined;
  const debtAmount = rawDebt ? moneyOf(rawDebt["amount"]) : null;
  const debtStatus = rawDebt ? statusWord(rawDebt["status"]) : null;
  const debt = rawDebt === null ? null : debtAmount && debtStatus ? { amount: debtAmount, status: debtStatus } : undefined;
  if (!state || (hold === null && r["hold"] !== null) || (captured === null && r["captured"] !== null) || availableOn === undefined || !refundQueued || !refundSent || !refundRefused || debt === undefined || openDisputes === null) return null;
  return { state, hold, captured, availableOn, refundQueued, refundSent, refundRefused, debt, openDisputes };
}

/** What a card-state box shows, in order: [English label, value, warn]. Zero refunds and no disputes are left out. */
/** rawText: `text` is the server's own word (a debt status without a label), shown as it is, never translated. */
export type CardLine = { label: string; money?: Money; text?: string; rawText?: boolean; date?: string; count?: number; warn?: boolean };
export function cardStateLines(s: CardPaymentState): CardLine[] {
  const lines: CardLine[] = [{ label: "Card state", text: CARD_STATE_LABEL[s.state], warn: s.state === "debt" || s.state === "never_charged" }];
  if (s.hold) lines.push({ label: "Held on the card", money: s.hold });
  if (s.captured) lines.push({ label: "Paid by card", money: s.captured });
  if (s.availableOn) lines.push({ label: "Money available on", date: s.availableOn });
  if (s.refundQueued.amountMinor > 0) lines.push({ label: "Card refund waiting to be sent", money: s.refundQueued });
  if (s.refundSent.amountMinor > 0) lines.push({ label: "Card refund sent", money: s.refundSent });
  if (s.refundRefused.amountMinor > 0) lines.push({ label: "Card refund refused by Stripe", money: s.refundRefused, warn: true });
  if (s.debt) {
    const known = Object.hasOwn(DEBT_STATUS_LABEL, s.debt.status);
    lines.push({ label: "Card debt", money: s.debt.amount, text: known ? DEBT_STATUS_LABEL[s.debt.status as CardDebtStatus] : s.debt.status, ...(known ? {} : { rawText: true }), warn: DEBT_STATUS_WARN.has(s.debt.status) });
  }
  if (s.openDisputes > 0) lines.push({ label: "Open disputes", count: s.openDisputes, warn: true });
  return lines;
}

export async function loadCardMoney(client: LiveClient): Promise<CardMoneyOverview> {
  return cardMoneyOverviewOf(await client.json(CARD_MONEY_PATH));
}

/** Close a card alert: POST with a fresh Idempotency-Key (client.post); the note is optional and sent only when typed. */
export async function closeCardAlert(client: LiveClient, alertKey: string, note: string): Promise<CardAlert> {
  if (!alertKey.trim()) throw new Error(tr("This alert has no key."));
  const why = note.trim().slice(0, 1000);
  const closed = cardAlertOf(await client.post(closeAlertPath(alertKey), why ? { note: why } : {}));
  if (!closed) throw new Error(tr("The server's answer could not be read. Reload the page."));
  return closed;
}
