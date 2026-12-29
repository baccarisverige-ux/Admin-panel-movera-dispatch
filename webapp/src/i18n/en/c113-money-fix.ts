/** English dictionary, area c113-money-fix: the money check of 2026-12-29 (contract v0.18.343). The first group (payout below 0) is PROPOSED: the owner has not approved it yet. The round 2 group (of which settled against debt and the money alerts) is APPROVED by the owner on 2026-12-29 (typed, passed on by the boss). Add new keys at the end of this file. Merged in ../en.ts in this order. */
export const enC113MoneyFix = {
  // Payouts, a payout below 0 (no Mark as paid) and the refusal payout_below_zero
  "This driver owes Movera on this payout. Use \"Driver paid Movera\" with the amount received.": "This driver owes Movera on this payout. Use \"Driver paid Movera\" with the amount received.",
  // v0.18.343 round 2: of which settled against debt; the money alerts cash_short, fee_waived, payout_missed. APPROVED by the owner 2026-12-29.
  "Of which settled against debt: {0}": "Of which settled against debt: {0}",
  "A cash count below the amount owed was refused": "A cash count below the amount owed was refused",
  "A driver sent a pay-in-car cash count below what the rider owes. Nothing was booked; the app asked again. Check the ride. Stays until you mark it done.": "A driver sent a pay-in-car cash count below what the rider owes. Nothing was booked; the app asked again. Check the ride. Stays until you mark it done.",
  "A rider fee was waived at the wallet floor": "A rider fee was waived at the wallet floor",
  "Part or all of a cancel or no-show fee was not written to the rider's wallet because it is at its lowest allowed balance. Movera carries that part. Stays until you mark it done.": "Part or all of a cancel or no-show fee was not written to the rider's wallet because it is at its lowest allowed balance. Movera carries that part. Stays until you mark it done.",
  "Ride money in no payout": "Ride money in no payout",
  "A driver has ride money older than a weekly payout already made for him that is in no payout. Solved when the money is in a payout.": "A driver has ride money older than a weekly payout already made for him that is in no payout. Solved when the money is in a payout.",
  "Counted {0}, owed {1} · {2}": "Counted {0}, owed {1} · {2}",
  "Waived {0} of {1} · {2}": "Waived {0} of {1} · {2}",
  "{0} has ride money in no payout": "{0} has ride money in no payout",
  "{0} from {1} on": "{0} from {1} on",
} as const;
