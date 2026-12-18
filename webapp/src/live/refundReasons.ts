import { tr } from "../i18n/index.ts";

/** v0.18.226 P1 step 5 (contract.json#finish.refund.reasons; owner Q8): the three reasons and their words. */
export const REFUND_REASONS = ["driver_fault", "movera_fault", "goodwill"] as const;
export type RefundReasonCode = (typeof REFUND_REASONS)[number];
export const LABEL = { driver_fault: () => tr("Driver's fault"), movera_fault: () => tr("Movera's fault"), goodwill: () => tr("Goodwill") } as const;
export const HELP = {
  driver_fault: () => tr("Driver's fault: taken from the driver's next payouts; the driver sees it"),
  movera_fault: () => tr("Movera's fault: Movera pays"),
  goodwill: () => tr("Goodwill: Movera pays"),
} as const;
export const refundReasonLabel = (code: string): string => (code in LABEL ? LABEL[code as RefundReasonCode]() : code);

export const isRefundReason = (value: unknown): value is RefundReasonCode => typeof value === "string" && (REFUND_REASONS as readonly string[]).includes(value);
