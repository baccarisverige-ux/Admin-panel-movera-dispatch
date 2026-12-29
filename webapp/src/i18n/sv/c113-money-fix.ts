/** Swedish dictionary, area c113-money-fix: the money check of 2026-12-29 (contract v0.18.343). The first group (payout below 0) is PROPOSED: the owner has not approved it yet. The round 2 group (of which settled against debt and the money alerts) is APPROVED by the owner on 2026-12-29 (typed, passed on by the boss). Add new keys at the end of this file. Merged in ../sv.ts in this order. */
export const svC113MoneyFix = {
  // Payouts, a payout below 0 (no Mark as paid) and the refusal payout_below_zero
  "This driver owes Movera on this payout. Use \"Driver paid Movera\" with the amount received.": "Föraren är skyldig Movera på den här utbetalningen. Använd \"Föraren har betalat Movera\" med beloppet som kom in.",
  // v0.18.343 round 2: of which settled against debt; the money alerts cash_short, fee_waived, payout_missed. APPROVED by the owner 2026-12-29.
  "Of which settled against debt: {0}": "Varav kvittat mot skuld: {0}",
  "A cash count below the amount owed was refused": "En kontantsumma under det som var skyldigt avvisades",
  "A driver sent a pay-in-car cash count below what the rider owes. Nothing was booked; the app asked again. Check the ride. Stays until you mark it done.": "En förare skickade en kontantsumma under det som kunden är skyldig. Inget bokades; appen frågade igen. Kontrollera resan. Ligger kvar tills du markerar det som klart.",
  "A rider fee was waived at the wallet floor": "En kundavgift efterskänktes vid plånbokens golv",
  "Part or all of a cancel or no-show fee was not written to the rider's wallet because it is at its lowest allowed balance. Movera carries that part. Stays until you mark it done.": "Hela eller en del av en avboknings- eller uteblivenavgift skrevs inte till kundens plånbok eftersom den är på sitt lägsta tillåtna saldo. Movera står för den delen. Ligger kvar tills du markerar det som klart.",
  "Ride money in no payout": "Resepengar i ingen utbetalning",
  "A driver has ride money older than a weekly payout already made for him that is in no payout. Solved when the money is in a payout.": "En förare har resepengar som är äldre än en veckoutbetalning som redan gjorts till honom och som inte ligger i någon utbetalning. Löst när pengarna ligger i en utbetalning.",
  "Counted {0}, owed {1} · {2}": "Räknat {0}, skyldigt {1} · {2}",
  "Waived {0} of {1} · {2}": "Efterskänkt {0} av {1} · {2}",
  "{0} has ride money in no payout": "{0} har resepengar i ingen utbetalning",
  "{0} from {1} on": "{0} från {1}",
};
