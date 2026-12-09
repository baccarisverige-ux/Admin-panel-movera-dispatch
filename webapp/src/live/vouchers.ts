/**
 * Riders › Vouchers (owner 2026-12-09 via the supervisor: "voucher code entered on Wallet & Payments; redeemed amount
 * credited to wallet balance (Movera-funded). No voucher field on Choose a ride"). The shape is the server's from
 * movera-server draft PR #379 (contract 0.18.213 draft), fixtures/vouchers379.json:
 *  - POST /admin/vouchers { code, country, currency, timeZone, amountMinor, maxUsesTotal, budgetMinor, startsLocal,
 *    endsLocal } (riders.promotions + the voucher right) → 201 the stored row (snake case, bigint as strings);
 *  - refusals 400 voucher_code_invalid / fraud_limits_required / limits_invalid, 409 voucher_code_taken.
 * The draft has no list route yet: GET /admin/vouchers?country= is asked, and a 404 says "not on this server yet".
 * Each redeem gives ONE wallet credit of amountMinor per rider; at most maxUsesTotal riders and budgetMinor in total.
 */
import { tr } from "../i18n/index.ts";
import { parseMinor } from "./format.ts";
import type { LiveMoney } from "./types.ts";

export type VoucherInput = {
  code: string;
  country: string;
  currency: string;
  timeZone: string;
  amountMinor: number | null;
  maxUsesTotal: number | null;
  budgetMinor: number | null;
  startsLocal: string;
  endsLocal: string;
};

export type Voucher = {
  voucherId: string;
  code: string;
  country: string;
  status: string;
  amount: LiveMoney;
  budget: LiveMoney;
  paid: LiveMoney;
  uses: number;
  maxUsesTotal: number;
  startsLocal: string;
  endsLocal: string;
  timeZone: string;
};

/** What the admin types (major units, as text). */
export type VoucherForm = { code: string; amount: string; maxUses: string; budget: string; startsLocal: string; endsLocal: string };
export const VOUCHER_FORM_EMPTY: VoucherForm = { code: "", amount: "", maxUses: "", budget: "", startsLocal: "", endsLocal: "" };

export const normaliseVoucherCode = (code: string): string => code.trim().toUpperCase();
/** The server's code rule (vouchers.ts CODE, migration 0166 CHECK). */
const CODE = /^[A-Z0-9-]{4,24}$/;
const LOCAL = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;
const positive = (value: number | null | undefined): value is number => typeof value === "number" && Number.isSafeInteger(value) && value > 0;

/** The form as the server's body; amounts in the country currency's minor units (null when not a valid amount). */
export function voucherBody(form: VoucherForm, where: { country: string; currency: string; timeZone: string }): VoucherInput {
  const uses = /^\d+$/.test(form.maxUses.trim()) ? Number(form.maxUses.trim()) : null;
  return {
    code: normaliseVoucherCode(form.code),
    country: where.country,
    currency: where.currency,
    timeZone: where.timeZone,
    amountMinor: parseMinor(form.amount.trim(), where.currency),
    maxUsesTotal: uses,
    budgetMinor: parseMinor(form.budget.trim(), where.currency),
    startsLocal: form.startsLocal,
    endsLocal: form.endsLocal,
  };
}

/** The server's save rules (vouchers.ts voucherProblem) plus the dates, checked before sending. Null = can be saved. */
export function voucherProblem(input: VoucherInput): string | null {
  if (!CODE.test(normaliseVoucherCode(input.code))) return "voucher_code_invalid";
  if (!positive(input.amountMinor) || !positive(input.maxUsesTotal) || !positive(input.budgetMinor)) return "fraud_limits_required";
  if (input.budgetMinor < input.amountMinor) return "limits_invalid";
  if (!LOCAL.test(input.startsLocal) || !LOCAL.test(input.endsLocal) || input.endsLocal <= input.startsLocal) return "dates_invalid";
  return null;
}

/** The admin's words for a refusal reason (the panel's own check or the server's answer). */
export function voucherRefusalText(reason: string): string {
  switch (reason) {
    case "voucher_code_invalid": return tr("The code needs 4 to 24 letters, digits or dashes.");
    case "fraud_limits_required": return tr("Enter the amount, the most riders and the total budget.");
    case "limits_invalid": return tr("The total budget must be at least the amount of one voucher.");
    case "dates_invalid": return tr("The end must be after the start.");
    case "voucher_code_taken": return tr("This code is already used by another voucher.");
    default: return reason;
  }
}

const minorOf = (value: unknown): number | null => {
  const n = typeof value === "string" && /^-?\d+$/.test(value) ? Number(value) : value;
  return typeof n === "number" && Number.isSafeInteger(n) ? n : null;
};

/** The server's stored row (snake case; bigint columns as strings) → a list row; null when it is not a voucher row. */
export function voucherOf(raw: unknown): Voucher | null {
  const row = raw as Record<string, unknown> | null;
  if (!row || typeof row["voucher_id"] !== "string" || typeof row["code"] !== "string" || typeof row["currency"] !== "string") return null;
  const currency = row["currency"];
  const amount = minorOf(row["amount_minor"]);
  const budget = minorOf(row["budget_minor"]);
  if (amount === null || budget === null) return null;
  const text = (key: string) => (typeof row[key] === "string" ? (row[key] as string) : "");
  return {
    voucherId: row["voucher_id"],
    code: row["code"],
    country: text("country"),
    status: text("status") || "running",
    amount: { amountMinor: amount, currency },
    budget: { amountMinor: budget, currency },
    paid: { amountMinor: minorOf(row["paid_minor"]) ?? 0, currency },
    uses: minorOf(row["uses"]) ?? 0,
    maxUsesTotal: minorOf(row["max_uses_total"]) ?? 0,
    startsLocal: text("starts_local"),
    endsLocal: text("ends_local"),
    timeZone: text("time_zone"),
  };
}

/** POST /admin/vouchers (fresh Idempotency-Key from the client). A body the rules refuse is never sent. */
export async function createVoucher(client: { post: <T>(path: string, body: unknown) => Promise<T> }, input: VoucherInput): Promise<Voucher> {
  const problem = voucherProblem(input);
  if (problem !== null) throw new Error(voucherRefusalText(problem));
  const saved = voucherOf(await client.post<unknown>("/admin/vouchers", input));
  if (!saved) throw new Error(tr("The server did not send the saved voucher back."));
  return saved;
}

/** GET /admin/vouchers?country= (not in draft PR #379 yet: 404 = missing). */
export async function readVouchers(client: { json: <T>(path: string) => Promise<T> }, country: string): Promise<{ items: Voucher[]; missing: boolean }> {
  try {
    const page = await client.json<{ items?: unknown[] } | null>(`/admin/vouchers?${new URLSearchParams({ country }).toString()}`);
    const items = (Array.isArray(page?.items) ? page.items : []).map(voucherOf).filter((row): row is Voucher => row !== null);
    return { items, missing: false };
  } catch (error) {
    if ((error as { status?: number } | null)?.status === 404) return { items: [], missing: true };
    throw error;
  }
}

/** The status in plain words. */
export function voucherStatusText(status: string): string {
  if (status === "running") return tr("Running");
  if (status === "paused") return tr("Paused");
  if (status === "ended") return tr("Ended");
  return status;
}
