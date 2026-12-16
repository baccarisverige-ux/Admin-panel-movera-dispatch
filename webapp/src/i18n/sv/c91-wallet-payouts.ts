/** Swedish dictionary, area c91-wallet-payouts: driver page "Weekly payouts" and "Add or take money" (DRIVER-WALLET-PAYOUT-DETAILS, owner 2026-12-14). Add new keys at the end of this file. Merged in ../sv.ts in this order. */
import type { enC91WalletPayouts } from "../en/c91-wallet-payouts.ts";

export const svC91WalletPayouts: Record<keyof typeof enC91WalletPayouts, string> = {
  "Weekly payouts": "Veckoutbetalningar",
  "Rides and tips": "Körningar och dricks",
  "Add or take money": "Lägg till eller dra pengar",
  "Goes into the driver's next payout and shows in his wallet under Other, with your reason.": "Går in i förarens nästa utbetalning och visas i hans plånbok under Övrigt, med din anledning.",
  "Add or take": "Lägg till eller dra",
  "Add money (+)": "Lägg till pengar (+)",
  "Take money (−)": "Dra pengar (−)",
  "Trip (optional)": "Resa (valfritt)",
  "Dispute": "Tvist",
  "Correction": "Rättelse",
  "Saved. It is in the driver's next payout.": "Sparat. Det ingår i förarens nästa utbetalning.",
  "Type an amount above 0.": "Skriv ett belopp över 0.",
  "Write a reason (3 to 300 characters).": "Skriv en anledning (3 till 300 tecken).",
  // Fable 2 D/E: debt column, the next payout before its run.
  "Debt": "Skuld",
  "Carried to next payout": "Flyttas till nästa utbetalning",
  "From last week": "Från förra veckan",
  "Next payout": "Nästa utbetalning",
  "Not run yet": "Inte körd än",
  "Saved, not in a payout yet: it goes into the next payout run.": "Sparat, inte i en utbetalning än: det kommer med i nästa utbetalningskörning.",
  // Fable 2 follow-up D: the POST refuses an identical unpaid adjustment (409 duplicate_adjustment).
  "This adjustment is already saved and waiting for the next payout (same type, amount, reason and trip). Nothing new was saved.": "Den här justeringen är redan sparad och väntar på nästa utbetalning (samma typ, belopp, orsak och resa). Inget nytt sparades.",
  // Wallet follow-up B: the Add or take money confirm names the driver (his first name).
  "Add or take money for {0}": "Lägg till eller dra pengar för {0}",
  // Wallet follow-up 2 (movera-contracts #255 breakdown.held): the part of the card transfer held out and sent later.
  "Held, sent later: {0}": "Hålls inne, skickas senare: {0}",
  "Sent later: {0}": "Skickades senare: {0}",
};
