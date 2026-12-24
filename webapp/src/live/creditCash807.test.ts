import { test } from "node:test";
import assert from "node:assert/strict";
import { ledgerRowOf } from "./moveraCredit.ts";

// Ledger row 807 (L-CASH-SUM-PROMO, admin part): the ledger's "cash collected" is the server's number, the cash the
// driver took for the trip (trips.cash_collected_minor, the cash of his trip entry less Movera's credit), never a sum
// the panel works out. The admin trip view carries it: finish.owedToMovera = the cash he holds − finish.driverTotal,
// and the cash he holds is that cash plus a cash tip (server src/trips/projection.ts finishOf).
const SEK = (amountMinor: number) => ({ amountMinor, currency: "SEK" });

test("807: an ended pay-in-car trip shows the cash the server booked, not fare − credit − wallet", () => {
  // Fare 200, Movera credit 40, owed 160; the driver counted 150 (an app without a preview may count less).
  const row = ledgerRowOf({
    tripId: "t1", paymentMethod: "cash", fare: SEK(20000), driverEarnings: SEK(20000), moveraCredit: SEK(4000),
    finish: { total: SEK(20000), cashToCollect: SEK(16000), driverTotal: SEK(20000), owedToMovera: SEK(-5000) },
  });
  assert.equal(row.cashCollected.amountMinor, 15000);
});

test("807: a cash tip is the driver's, not the trip's cash", () => {
  const row = ledgerRowOf({
    tripId: "t2", paymentMethod: "cash", fare: SEK(20000), driverEarnings: SEK(20000), moveraCredit: SEK(4000),
    tip: { amount: SEK(2000), method: "cash" },
    finish: { total: SEK(20000), cashToCollect: SEK(16000), driverTotal: SEK(22000), owedToMovera: SEK(-4000) },
  });
  assert.equal(row.cashCollected.amountMinor, 16000);
});

test("807: without the server's finish numbers (trip not ended, older server) the row keeps total − credit − wallet", () => {
  const row = ledgerRowOf({ tripId: "t3", paymentMethod: "cash", fare: SEK(20000), moveraCredit: SEK(4000), walletApplied: SEK(1000) });
  assert.equal(row.cashCollected.amountMinor, 15000);
});

test("807: a card trip takes no cash, whatever finish says", () => {
  const row = ledgerRowOf({
    tripId: "t4", paymentMethod: "card", fare: SEK(20000),
    finish: { total: SEK(20000), cashToCollect: SEK(0), driverTotal: SEK(20000), owedToMovera: SEK(-20000) },
  });
  assert.equal(row.cashCollected.amountMinor, 0);
});
