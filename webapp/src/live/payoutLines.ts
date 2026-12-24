/**
 * The words of the payout lines (contract.json#payouts.lines, PayoutLine.code), moved out of LivePayouts.tsx so a test
 * can read them. S5 J9 (v0.18.84 debtModel.driverOwes.paidMovera): paid_to_movera = money the driver paid Movera
 * another way ("Driver paid Movera"), contract texts.paidMoveraLabel. v0.18.209 movera_credit = Movera's credit for its
 * discount (contract.json#moveraCredit.texts.line). An unknown code shows as it is.
 */
import { tr } from "../i18n/index.ts";

export const PAYOUT_LINE_LABEL: Record<string, string> = {
  trips: "Trips",
  waiting: "Waiting",
  pickup_pay: "Pickup pay",
  bonus: "Bonus",
  tips: "Tips",
  cash_collected: "Cash collected",
  fees: "Cancel and no-show fees",
  paid_to_movera: "Paid to Movera",
  // v0.18.209 (contract.json#moveraCredit.texts.line): Movera's credit for its discount on a pay-in-car trip.
  // Tax labels (contract.json#moveraCredit.labels, 2026-12-11): the short form texts.line; the earlier "Credit from Movera (discount)" is replaced.
  movera_credit: "Movera promotion",
  // v0.18.260 (owner Q77, contract.json#cleaningClaims): the paid cleaning fee claims (to the company for a company member, decision 312); the words are the apps'.
  cleaning_fee: "Cleaning fee",
};

export function payoutLineLabel(code: string): string {
  const label = PAYOUT_LINE_LABEL[code];
  return label ? tr(label as Parameters<typeof tr>[0]) : code;
}
