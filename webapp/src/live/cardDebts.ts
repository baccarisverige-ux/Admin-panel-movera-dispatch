import { ApiError } from "../api/httpClient.ts";
import { trx } from "../i18n/index.ts";
import { errorText } from "./format.ts";
import { newKey, type LiveClient } from "./session.ts";
import { statusTextOf, type DebtStatusWord } from "./cardMoney.ts";

/**
 * v0.18.228 (contract.json#debtWallet.admin / disputed / settings; P3 step 7). The card debts as the server sends them
 * in GET /admin/payments/card (CardMoneyOverview, read as is, never worked out here): each debt's tries, max tries, stop
 * reason, dispute reason and the rider's shown balance; the negative balances; POST
 * /admin/payments/card-debts/{tripId}/dispute; RiderAppConfig.cardDebtRetry. An older server without the new fields
 * reads as no tries / no negative balances (never a crash); a row the page cannot read is left out.
 * v0.18.230 (contract.json#debtWallet.erasedRider.adminView): written_off ("Written off", with writtenOffAt /
 * writtenOffBy) is read only (no Pause / Resume); any status this admin does not know shows its raw word (row kept).
 * v0.18.234 (erasedRider.writtenOffSums): writtenOff, how many debts Movera wrote off and how much, per currency and
 * reason; absent when the server sends none.
 */
export type Money = { amountMinor: number; currency: string };
export type DebtStatus = "open" | "next_payment" | "disputed" | "paid" | "waived" | "written_off";
export type TryKind = "daily" | "next_ride" | "pay_now";
export type TryResult = "paid" | "declined" | "action_required";
export type DebtTry = { n: number; kind: TryKind; result: TryResult; declineCode: string | null; adviceCode: string | null; last4: string | null; at: string };
export type CardDebtRow = {
  tripId: string; riderId: string; amount: Money; status: DebtStatusWord; createdAt: string; writtenOffAt: string | null; writtenOffBy: string | null;
  tries: DebtTry[]; triesCount: number | null; maxTries: number | null; lastTryAt: string | null;
  stopReason: string | null; disputedReason: string | null; shownBalance: Money | null;
};
export type NegativeBalance = { riderId: string; currency: string; realBalance: Money; cardDebt: Money; disputed: Money; shownBalance: Money; oldestAt: string };
export type WrittenOffSum = { currency: string; reason: string; count: number; amount: Money };
export type CardDebtsView = { debts: CardDebtRow[]; negativeBalances: NegativeBalance[]; writtenOff?: WrittenOffSum[]; serverHasTries: boolean };

/** Labels (English keys, translated with tr() where shown; i18n area c94-card-debts). */
export const STATUS_LABEL: Record<DebtStatus, string> = { open: "Open: daily tries running", next_payment: "Waiting: next ride or Pay now", disputed: "Disputed: paused", paid: "Paid", waived: "Waived", written_off: "Written off" };
/** The status cell: label (or the raw word of an unknown status) and, for written_off, the date and who. */
export const cardDebtStatusText = (d: Pick<CardDebtRow, "status" | "writtenOffAt" | "writtenOffBy">, t: (key: string) => string, date: (iso: string) => string): string => statusTextOf(STATUS_LABEL, d, t, date);
/** Pause (disputed) only on a debt still tried; Resume only on a disputed one. written_off and unknown statuses: read only. */
export const canPauseDebt = (d: Pick<CardDebtRow, "status">): boolean => d.status === "open" || d.status === "next_payment";
export const canResumeDebt = (d: Pick<CardDebtRow, "status">): boolean => d.status === "disputed";
export const KIND_LABEL: Record<TryKind, string> = { daily: "Daily", next_ride: "Next ride", pay_now: "Pay now" };
export const RESULT_LABEL: Record<TryResult, string> = { paid: "Paid", declined: "Declined", action_required: "Bank asks the rider" };
export const WRITTEN_OFF_REASON_LABEL: Readonly<Record<string, string>> = { erased_rider: "Written off, rider erased", under_minimum: "Written off, under the smallest card charge" };
/** The reason in words; one this admin does not know shows its raw word. */
export const writtenOffReasonText = (reason: string, t: (key: string) => string): string => (Object.hasOwn(WRITTEN_OFF_REASON_LABEL, reason) ? t(WRITTEN_OFF_REASON_LABEL[reason]!) : reason);
/** One line per reason; its currencies stay apart (never added up). */
export function writtenOffByReason(sums: readonly WrittenOffSum[] = []): { reason: string; sums: WrittenOffSum[] }[] {
  return [...new Set(sums.map((s) => s.reason))].map((reason) => ({ reason, sums: sums.filter((s) => s.reason === reason) }));
}
const OFF_SESSION_STOPS = new Set(["authentication_required", "authentication_not_handled"]);

/** debtWallet.hardStop / dailyRetry: why the daily tries stopped, in words. */
export function stopReasonText(code: string | null): string {
  if (!code) return "—";
  if (code === "max_tries") return "Max tries used";
  if (OFF_SESSION_STOPS.has(code)) return "The bank asks the rider";
  return `Card stopped: ${code}`;
}
export const triesText = (count: number | null, max: number | null): string => (count === null || max === null ? "—" : `${count} of ${max}`);

const str = (v: unknown): string | null => (typeof v === "string" && v ? v : null);
const strOrNull = (v: unknown): string | null | undefined => (typeof v === "string" ? v : v === null ? null : undefined);
const oneOf = <T extends string>(v: unknown, values: readonly T[]): T | null => (typeof v === "string" && (values as readonly string[]).includes(v) ? (v as T) : null);
const rowsOf = (v: unknown): Record<string, unknown>[] => (Array.isArray(v) ? v.filter((r): r is Record<string, unknown> => typeof r === "object" && r !== null) : []);
function moneyOf(v: unknown): Money | null {
  const m = v as Partial<Money> | null;
  return m && typeof m === "object" && typeof m.amountMinor === "number" && Number.isInteger(m.amountMinor) && typeof m.currency === "string" && m.currency ? { amountMinor: m.amountMinor, currency: m.currency } : null;
}

function tryOf(r: Record<string, unknown>): DebtTry | null {
  const kind = oneOf(r["kind"], ["daily", "next_ride", "pay_now"] as const);
  const result = oneOf(r["result"], ["paid", "declined", "action_required"] as const);
  const n = r["n"];
  const declineCode = strOrNull(r["declineCode"]);
  const adviceCode = strOrNull(r["adviceCode"]);
  const last4 = strOrNull(r["paymentMethodLast4"]);
  if (typeof n !== "number" || !Number.isInteger(n) || n < 1 || !kind || !result || declineCode === undefined || adviceCode === undefined || last4 === undefined || !str(r["at"])) return null;
  return { n, kind, result, declineCode, adviceCode, last4, at: r["at"] as string };
}

function debtOf(r: Record<string, unknown>): CardDebtRow | null {
  const amount = moneyOf(r["amount"]);
  // Any non-empty status word is kept (an unknown one is shown raw, never left out).
  const status = str(r["status"]);
  if (!str(r["tripId"]) || !str(r["riderId"]) || !amount || !status || !str(r["createdAt"])) return null;
  const hasTries = Array.isArray(r["tries"]);
  const tries = rowsOf(r["tries"]).map(tryOf).filter((t): t is DebtTry => t !== null);
  const max = r["maxTries"];
  const shown = moneyOf(r["shownBalance"]);
  return {
    tripId: r["tripId"] as string, riderId: r["riderId"] as string, amount, status, createdAt: r["createdAt"] as string,
    writtenOffAt: str(r["writtenOffAt"]), writtenOffBy: str(r["writtenOffBy"]),
    tries, triesCount: hasTries ? tries.length : null, maxTries: typeof max === "number" && Number.isInteger(max) ? max : null,
    lastTryAt: str(r["lastTryAt"]) ?? (tries.length > 0 ? tries[tries.length - 1]!.at : null),
    stopReason: str(r["stopReason"]), disputedReason: str(r["disputedReason"]), shownBalance: shown && shown.currency === amount.currency ? shown : null,
  };
}

function negativeOf(r: Record<string, unknown>): NegativeBalance | null {
  const currency = str(r["currency"]);
  const parts = [moneyOf(r["realBalance"]), moneyOf(r["cardDebt"]), moneyOf(r["disputed"]), moneyOf(r["shownBalance"])];
  // Each amount in its own currency: a row whose amounts are not all in the row's currency is left out (never mixed).
  if (!str(r["riderId"]) || !currency || parts.some((m) => !m || m.currency !== currency) || !str(r["oldestAt"])) return null;
  const [realBalance, cardDebt, disputed, shownBalance] = parts as Money[];
  return { riderId: r["riderId"] as string, currency, realBalance: realBalance!, cardDebt: cardDebt!, disputed: disputed!, shownBalance: shownBalance!, oldestAt: r["oldestAt"] as string };
}

function writtenOffOf(r: Record<string, unknown>): WrittenOffSum | null {
  const currency = str(r["currency"]);
  const reason = str(r["reason"]);
  const amount = moneyOf(r["amount"]);
  const count = r["count"];
  if (!currency || !reason || !amount || amount.currency !== currency || typeof count !== "number" || !Number.isInteger(count) || count < 1) return null;
  return { currency, reason, count, amount };
}

/** The card debts part of GET /admin/payments/card (the raw body; cardMoney.ts keeps its own older view). */
export function cardDebtsOf(body: unknown): CardDebtsView {
  const b = body && typeof body === "object" ? (body as Record<string, unknown>) : {};
  const debts = rowsOf(b["debts"]).map(debtOf).filter((d): d is CardDebtRow => d !== null);
  const writtenOff = rowsOf(b["writtenOff"]).map(writtenOffOf).filter((w): w is WrittenOffSum => w !== null);
  return { debts, negativeBalances: rowsOf(b["negativeBalances"]).map(negativeOf).filter((n): n is NegativeBalance => n !== null), ...(writtenOff.length > 0 ? { writtenOff } : {}), serverHasTries: debts.some((d) => d.triesCount !== null) };
}

export const CARD_DEBTS_PATH = "/admin/payments/card";
export async function loadCardDebts(client: LiveClient): Promise<CardDebtsView> {
  return cardDebtsOf(await client.json(CARD_DEBTS_PATH));
}

/* ---- dispute (debtWallet.disputed; finance.edit) */
export const disputePath = (tripId: string) => `/admin/payments/card-debts/${encodeURIComponent(tripId)}/dispute`;
/** The reason the server takes: 3 to 500 characters, trimmed. */
export function reasonProblem(reason: string): string | null {
  const r = reason.trim();
  return r.length < 3 || r.length > 500 ? "Write a reason (3 to 500 characters)." : null;
}
/**
 * One confirmed Pause / Resume: ONE Idempotency-Key for this confirm, the same key when it is sent again (a retry
 * after a lost answer never pauses twice); a new confirm makes a new attempt (a new key).
 */
export function disputeAttempt(tripId: string, disputed: boolean, reason: string) {
  const key = newKey();
  return {
    key,
    async send(client: LiveClient): Promise<unknown> {
      const problem = reasonProblem(reason);
      if (problem) throw new Error(trx(problem));
      return client.json(disputePath(tripId), { method: "POST", body: JSON.stringify({ disputed, reason: reason.trim() }), idempotencyKey: key });
    },
  };
}
/** 409 card_debt_not_open: the row the page shows is stale (paid, waived or written off meanwhile); reload it. */
export const debtNotOpen = (error: unknown): boolean => error instanceof ApiError && error.reason === "card_debt_not_open";
/** The server's answer in words (English keys, translated where shown). */
export function disputeErrorText(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.reason === "card_job_running") return "A payment is being made right now. Try again in a moment.";
    // v0.18.230 (debtWallet.erasedRider.afterWriteOff): a written-off debt answers card_debt_not_open too.
    if (error.reason === "card_debt_not_open") return "This debt is already closed (paid, waived or written off).";
    if (error.reason === "card_debt_not_found" || error.status === 404) return "This debt was not found (or it is in a zone you do not cover).";
    if (error.status === 403) return "Your role cannot do this.";
  }
  return errorText(error);
}

/* ---- settings (RiderAppConfig.cardDebtRetry): kept in ../dispatch/cardDebtRetry.ts (the zone rules read them too). */
export { CARD_DEBT_RETRY_DEFAULTS, cardDebtRetryOf, cardDebtRetryProblem, type CardDebtRetry } from "../dispatch/cardDebtRetry.ts";
