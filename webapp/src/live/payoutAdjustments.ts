/**
 * DRIVER-WALLET-PAYOUT-DETAILS (owner 2026-12-14; contract draft Payout.breakdown / Payout.adjustments /
 * payoutAdjustment.admin): a driver's weekly payouts with the server's lines, and "Add or take money" (+/−, reason,
 * optional trip). The adjustment goes into the driver's next payout ("Övrigt" in his wallet). Every amount is the
 * server's; the panel only turns the typed amount into signed minor units.
 */
import { MARKETS } from "../markets/markets.ts";

export type MoneyMinor = { amountMinor: number; currency: string };
export type AdjustmentType = "dispute" | "bonus" | "correction";
export const ADJUSTMENT_TYPES: readonly AdjustmentType[] = ["correction", "bonus", "dispute"];
export const ADJUSTMENT_TYPE_LABEL: Record<AdjustmentType, string> = { dispute: "Dispute", bonus: "Bonus", correction: "Correction" };

export type PayoutAdjustment = {
  adjustmentId: string;
  type: AdjustmentType;
  label: string;
  tripId?: string;
  tripDate?: string;
  amount: MoneyMinor;
  createdAt: string;
  payoutId?: string | null;
};

export type PayoutBreakdown = {
  rides: MoneyMinor;
  tips: MoneyMinor;
  ridesAndTips: MoneyMinor;
  /** v0.18.263 (contract.json#cleaningClaims.payoutViews): the paid cleaning fees, no longer in rides; sent only when not 0. */
  cleaningFee?: MoneyMinor;
  other?: MoneyMinor;
  cashReceived: MoneyMinor;
  debt?: { amount: MoneyMinor; state: "settled" | "carried" | "fromLastWeek" };
  moveraGets: MoneyMinor;
  /**
   * movera-contracts #255 (server being added): the part of a paid payout's card transfer held out (an open dispute or
   * money not settled yet) and sent in a later transfer. "held" = some is still held (amount = what is still held);
   * "sent" = all of it went out later (amount = what was sent later). Absent when nothing was held.
   */
  held?: { amount: MoneyMinor; state: "held" | "sent" };
};

export type WeeklyPayout = {
  payoutId: string;
  amount: MoneyMinor;
  status: string;
  periodStart: string;
  periodEnd: string;
  tripCount?: number;
  paidAt?: string | null;
  breakdown?: PayoutBreakdown;
  adjustments?: PayoutAdjustment[];
};

export const driverPayoutsPath = (driverId: string) => `/admin/payouts?driverId=${encodeURIComponent(driverId)}&limit=12`;
export const adjustmentPath = (driverId: string) => `/admin/drivers/${encodeURIComponent(driverId)}/payout-adjustments`;
export const driverPayoutsKey = (driverId: string) => ["live", "driver-payouts", driverId] as const;

/** "12,50" / "12.5" / "12" → 1250 minor units (2 decimals; TND 3). Null when not a positive amount. */
export function minorOf(text: string, decimals = 2): number | null {
  const clean = text.trim().replace(/\s/g, "").replace(",", ".");
  if (!/^\d+(\.\d+)?$/.test(clean)) return null;
  const [whole, frac = ""] = clean.split(".");
  if (frac.length > decimals) return null;
  const minor = Number(whole) * 10 ** decimals + Number(frac.padEnd(decimals, "0") || "0");
  return Number.isSafeInteger(minor) && minor > 0 ? minor : null;
}

export type AdjustmentDraft = { sign: "add" | "take"; amount: string; currency: string; type: AdjustmentType; reason: string; tripId: string };
export type AdjustmentBody = { type: AdjustmentType; amount: MoneyMinor; reason: string; tripId?: string };

/** The POST body, or the English problem to show. Take = negative. Reason 3..300 characters. */
export function adjustmentBody(draft: AdjustmentDraft): AdjustmentBody | { problem: string } {
  const minor = minorOf(draft.amount, draft.currency === "TND" ? 3 : 2);
  if (minor === null) return { problem: "Type an amount above 0." };
  const reason = draft.reason.trim();
  if (reason.length < 3 || reason.length > 300) return { problem: "Write a reason (3 to 300 characters)." };
  const trip = draft.tripId.trim();
  return {
    type: draft.type,
    amount: { amountMinor: draft.sign === "take" ? -minor : minor, currency: draft.currency },
    reason,
    ...(trip ? { tripId: trip } : {}),
  };
}

/**
 * D (contract.json#driverPayoutDetails.breakdown): cashReceived is 0 or above and is money he already has, taken off the
 * payout: shown with a minus (0 stays 0).
 */
export function cashShown(cash: MoneyMinor | undefined): MoneyMinor | undefined {
  return cash ? { amountMinor: cash.amountMinor === 0 ? 0 : -Math.abs(cash.amountMinor), currency: cash.currency } : undefined;
}

export const DEBT_STATE_LABEL: Record<NonNullable<PayoutBreakdown["debt"]>["state"], string> = { carried: "Carried to next payout", fromLastWeek: "From last week", settled: "Settled" };

/**
 * D (driverPayoutDetails.debt): carried and fromLastWeek are money taken off the payout: always shown with a minus
 * (the contract sends them negative); settled is the money he paid Movera that brought the payout up: shown as sent (+).
 */
export function debtShown(debt: PayoutBreakdown["debt"]): MoneyMinor | undefined {
  if (!debt) return undefined;
  const minor = debt.state === "settled" ? debt.amount.amountMinor : -Math.abs(debt.amount.amountMinor);
  return { amountMinor: minor, currency: debt.amount.currency };
}

/** The fields payoutShown reads: a driver page WeeklyPayout and a Payments › Payouts LivePayout both fit. */
export type PayoutShownSource = {
  amount: MoneyMinor;
  breakdown?: { debt?: PayoutBreakdown["debt"]; held?: PayoutBreakdown["held"] } | null;
  adjustments?: readonly { adjustmentId: string; amount: MoneyMinor }[] | null;
};

/** The adjustmentId of a lost dispute's held part ("dsp_" + disputeId + "_held", contract.json#driverPayoutDetails.disputes). */
export const isHeldPart = (adjustmentId: string) => adjustmentId.endsWith("_held");

/**
 * C (contract.json#driverPayoutDetails.debt / .sum / .disputes): what the driver gets from this payout, the ONE number
 * the driver page's Payout column and Payments › Payouts "Driver gets" both show (the driver app uses the same rule).
 * The transfer is Payout.amount - fromLastWeek - held shares:
 * - debt fromLastWeek (older debt this payout pays) is NOT inside Payout.amount: taken off (sent negative);
 * - a lost dispute's held part (adjustments[] "…_held", negative) was inside Payout.amount but never sent: taken off.
 * carried and settled debt are already inside Payout.amount (the contract's sum): nothing more is taken. A part in
 * another currency than the payout is not mixed in. A sign a server sent the wrong way is read as money taken off.
 * Wallet follow-up 2 (#255 breakdown.held): a part of the card transfer still held (state "held") is taken off too, so
 * "Paid X" is what reached the bank; once sent later (state "sent") nothing more is taken off.
 */
export function payoutShown(payout: PayoutShownSource): MoneyMinor {
  const currency = payout.amount.currency;
  const debt = payout.breakdown?.debt;
  const fromLastWeek = debt?.state === "fromLastWeek" && debt.amount.currency === currency ? Math.abs(debt.amount.amountMinor) : 0;
  const held = (payout.adjustments ?? []).filter((item) => isHeldPart(item.adjustmentId) && item.amount.currency === currency).reduce((sum, item) => sum + Math.abs(item.amount.amountMinor), 0);
  const heldOut = payout.breakdown?.held;
  const stillHeld = heldOut?.state === "held" && heldOut.amount.currency === currency ? Math.abs(heldOut.amount.amountMinor) : 0;
  return { amountMinor: payout.amount.amountMinor - fromLastWeek - held - stillHeld, currency };
}

/** Wallet follow-up 2: the payout's details line for breakdown.held (English key, translated by the page); null when absent. */
export function heldLine(held: PayoutBreakdown["held"] | undefined): { text: "Held, sent later: {0}" | "Sent later: {0}"; amount: MoneyMinor } | null {
  if (!held?.amount || typeof held.amount.amountMinor !== "number") return null;
  const amount = { amountMinor: Math.abs(held.amount.amountMinor), currency: held.amount.currency };
  if (held.state === "held") return { text: "Held, sent later: {0}", amount };
  if (held.state === "sent") return { text: "Sent later: {0}", amount };
  return null;
}

/** Wallet follow-up 4a: the driver named in Add or take money's confirm: his full name (first + last, as the record has them). */
export function adjustmentDriverName(driver: { name: string; liveAccount?: { firstName?: string } | null }): string {
  return driver.name.trim() || driver.liveAccount?.firstName || "";
}

/**
 * Wallet follow-up 4b: the adjustment's currency is the driver's home currency (his country: SE SEK, FR EUR, TN TND);
 * the country of his zone only when he has no (known) country.
 */
export function adjustmentCurrency(driverCountry: string | null | undefined, zoneCountry: string): string {
  const home = MARKETS.find((item) => item.id === driverCountry) ?? MARKETS.find((item) => item.id === zoneCountry);
  return home?.currency ?? "SEK";
}

/**
 * D (server being added; the PayoutAdjustment shape of openapi): GET /admin/drivers/{driverId}/payout-adjustments
 * (finance.read) = { items } this driver's adjustments not yet paid in a payout (payoutId null), newest first. A reload
 * or another admin sees them. An item that already names a payout is not waiting (left out).
 */
export async function readWaitingAdjustments(client: { json<T>(path: string): Promise<T> }, driverId: string): Promise<PayoutAdjustment[]> {
  const answer = await client.json<{ items?: PayoutAdjustment[] } | null>(adjustmentPath(driverId));
  return (Array.isArray(answer?.items) ? answer.items : []).filter((item) => item && !item.payoutId);
}

/** D: the line just saved, shown at once on top of the server's list until the server's re-read lists it. */
export function withJustSaved(server: readonly PayoutAdjustment[] | undefined, line: PayoutAdjustment): PayoutAdjustment[] {
  return [line, ...(server ?? []).filter((item) => item.adjustmentId !== line.adjustmentId)];
}

/**
 * E: the adjustments saved here that no payout lists yet. The server puts one into the NEXT payout (payoutId null until
 * the payout run makes it), so GET /admin/payouts does not show it before the run: the driver view shows it at once
 * from the save's answer (201 PayoutAdjustment), under "Next payout", until a payout lists the same adjustmentId.
 */
export function waitingAdjustments(saved: readonly PayoutAdjustment[], items: readonly WeeklyPayout[]): PayoutAdjustment[] {
  const listed = new Set(items.flatMap((item) => (item.adjustments ?? []).map((adjustment) => adjustment.adjustmentId)));
  return saved.filter((adjustment) => !listed.has(adjustment.adjustmentId));
}

/** The line the save made: the server's answer, or (an answer without the item) the sent body as a line of its own. */
export function savedAdjustment(answer: unknown, body: AdjustmentBody, localId: string, now: string): PayoutAdjustment {
  const item = answer as Partial<PayoutAdjustment> | null;
  if (item && typeof item.adjustmentId === "string" && item.amount && typeof item.amount.amountMinor === "number") return item as PayoutAdjustment;
  return { adjustmentId: localId, type: body.type, label: body.reason, ...(body.tripId ? { tripId: body.tripId } : {}), amount: body.amount, createdAt: now, payoutId: null };
}

export const waitingAdjustmentsKey = (driverId: string) => ["live", "driver-payout-adjustments-waiting", driverId] as const;
