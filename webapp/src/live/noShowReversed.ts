import type { Trip } from "./types.ts";

/** The driver was paid no share of a fee for this no-show (cancellation.driverShare absent or 0): there is nothing to take back. */
export const NO_DRIVER_SHARE = "The driver got no share of a fee on this trip, so nothing is taken back.";

/**
 * What Reverse no-show did, from the server's answer (contract.json#arrivedWaiting.reverseNoShow), never from the tick:
 * the driver's share was taken back; there is a share and the driver keeps it; or there was no share. An answer without a
 * cancellation claims nothing about a share. An i18n key.
 */
export function noShowReversedText(answer: unknown, takeBack: boolean): string {
  const cancellation = (answer as Partial<Trip> | null | undefined)?.cancellation;
  if (cancellation?.reversal?.driverShareTakenBack) return "No-show reversed. The fee is gone and the driver's share is taken back.";
  if (!takeBack && (cancellation?.driverShare?.amountMinor ?? 0) > 0) return "No-show reversed. The fee is gone; the driver keeps their share.";
  return cancellation ? NO_DRIVER_SHARE : "No-show undone";
}
