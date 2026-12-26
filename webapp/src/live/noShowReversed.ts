import type { Trip } from "./types.ts";

/**
 * What Reverse no-show did, from the server's answer (contract.json#arrivedWaiting.reverseNoShow), never from the tick:
 * the driver's share was taken back; there is a share and the driver keeps it; or there was no share, and then nothing is
 * said about one. An i18n key.
 */
export function noShowReversedText(answer: unknown, takeBack: boolean): string {
  const cancellation = (answer as Partial<Trip> | null | undefined)?.cancellation;
  if (cancellation?.reversal?.driverShareTakenBack) return "No-show reversed. The fee is gone and the driver's share is taken back.";
  if (!takeBack && (cancellation?.driverShare?.amountMinor ?? 0) > 0) return "No-show reversed. The fee is gone; the driver keeps their share.";
  return "No-show undone";
}
