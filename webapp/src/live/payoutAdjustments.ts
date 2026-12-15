/**
 * DRIVER-WALLET-PAYOUT-DETAILS (owner 2026-12-14; contract draft Payout.breakdown / Payout.adjustments /
 * payoutAdjustment.admin): a driver's weekly payouts with the server's lines, and "Add or take money" (+/−, reason,
 * optional trip). The adjustment goes into the driver's next payout ("Övrigt" in his wallet). Every amount is the
 * server's; the panel only turns the typed amount into signed minor units.
 */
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
  other?: MoneyMinor;
  cashReceived: MoneyMinor;
  debt?: { amount: MoneyMinor; state: "settled" | "carried" | "fromLastWeek" };
  moveraGets: MoneyMinor;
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

/**
 * C (driverPayoutDetails.debt fromLastWeek): the older debt this payout pays is NOT inside Payout.amount (the transfer
 * is Payout.amount - fromLastWeek): the payout shown is what the driver gets, so that debt is taken off here. carried
 * and settled are already inside Payout.amount (the contract's sum): shown as the server's amount.
 */
export function payoutShown(payout: WeeklyPayout): MoneyMinor {
  const debt = payout.breakdown?.debt;
  if (debt?.state !== "fromLastWeek" || debt.amount.currency !== payout.amount.currency) return payout.amount;
  return { amountMinor: payout.amount.amountMinor - Math.abs(debt.amount.amountMinor), currency: payout.amount.currency };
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
