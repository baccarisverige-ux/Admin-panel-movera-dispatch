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
