import { test } from "node:test";
import assert from "node:assert/strict";
import fixture from "../../../contracts/fixtures/movera_credit.json" with { type: "json" };
import { ledgerRowOf, ledgerTripsPath, weeklyBalanceOf } from "./moveraCredit.ts";

// v0.18.209 (contract.json#moveraCredit.views / payoutLine; approved mockup plan/mockups/lane-b-admin-ledger.png): Payouts ›
// Earnings ledger — each trip with full price, cash collected, Movera credit and what the driver earns; the week's balance
// from the payout's lines. The panel adds nothing new up: it shows the server's numbers side by side.
type FixtureTrip = { name: string; paymentMethod: string; total: number; wallet: number; driverEarnings: number; expect: { cashDue: number; moveraCredit: number; driverEarnings: number } };
const SEK = (amountMinor: number) => ({ amountMinor, currency: "SEK" });

test("v0.18.209: a ledger row equals the contract fixture: full price, cash collected = total − credit − wallet, credit, driver earns full price", () => {
  for (const trip of (fixture as unknown as { trips: FixtureTrip[] }).trips) {
    const row = ledgerRowOf({
      tripId: trip.name, paymentMethod: trip.paymentMethod, fare: SEK(trip.total), driverEarnings: SEK(trip.driverEarnings),
      ...(trip.wallet ? { walletApplied: SEK(trip.wallet) } : {}),
      ...(trip.expect.moveraCredit ? { moveraCredit: SEK(trip.expect.moveraCredit) } : {}),
    });
    assert.equal(row.fullPrice.amountMinor, trip.total, trip.name);
    assert.equal(row.moveraCredit.amountMinor, trip.expect.moveraCredit, trip.name);
    assert.equal(row.driverEarns?.amountMinor, trip.expect.driverEarnings, trip.name);
    if (trip.paymentMethod === "cash") {
      assert.equal(row.cashCollected.amountMinor, trip.expect.cashDue, trip.name);
      assert.equal(row.cashCollected.amountMinor + row.moveraCredit.amountMinor + trip.wallet, trip.total, `${trip.name}: cash + credit + wallet = total`);
    } else {
      assert.equal(row.cashCollected.amountMinor, 0, trip.name);
    }
  }
});

test("v0.18.209: mockup rows — #48213 250 kr, 200 kr collected, +50 kr credit; #48207 180 kr, no credit", () => {
  const a = ledgerRowOf({ tripId: "48213", paymentMethod: "cash", fare: SEK(25000), driverEarnings: SEK(25000), moveraCredit: SEK(5000), driver: { driverId: "d1", firstName: "A. Karlsson" } });
  assert.deepEqual([a.fullPrice.amountMinor, a.cashCollected.amountMinor, a.moveraCredit.amountMinor, a.driverEarns?.amountMinor, a.driverName, a.payInCar], [25000, 20000, 5000, 25000, "A. Karlsson", true]);
  const b = ledgerRowOf({ tripId: "48207", paymentMethod: "cash", fare: SEK(18000), driverEarnings: SEK(18000) });
  assert.deepEqual([b.cashCollected.amountMinor, b.moveraCredit.amountMinor], [18000, 0]);
});

test("v0.18.209: a reversed credit is shown as reversed and adds nothing to the trip's cash", () => {
  const row = ledgerRowOf({ tripId: "t", paymentMethod: "cash", fare: SEK(15000), moveraCredit: SEK(1500), moveraCreditReversed: true });
  assert.equal(row.reversed, true);
  assert.equal(row.cashCollected.amountMinor, 13500, "the cash in the car does not change when the credit is reversed");
});

test("v0.18.209: the weekly balance is the payout's own lines: collected in car, Movera credit, the payout", () => {
  const balance = weeklyBalanceOf({ amount: SEK(5000), status: "paid", paidAt: "2026-12-15T08:00:00Z", lines: [
    { code: "trips", amount: SEK(438000), count: 30 }, { code: "cash_collected", amount: SEK(-438000) }, { code: "movera_credit", amount: SEK(5000) },
  ] });
  assert.deepEqual(balance, { collectedInCar: SEK(438000), moveraCredit: SEK(5000), payout: SEK(5000), paid: true });
  const none = weeklyBalanceOf({ amount: SEK(-2000), status: "pending", lines: [{ code: "trips", amount: SEK(0), count: 0 }] });
  assert.deepEqual(none, { collectedInCar: SEK(0), moveraCredit: SEK(0), payout: SEK(-2000), paid: false });
});

test("v0.18.209: the ledger reads the driver's trips of the payout's period (one read, newest first, max 100)", () => {
  assert.equal(ledgerTripsPath({ driverId: "drv_1", periodStart: "2026-12-07T00:00:00Z", periodEnd: "2026-12-14T00:00:00Z" }), "/admin/trips?driverId=drv_1&from=2026-12-07T00%3A00%3A00Z&to=2026-12-14T00%3A00%3A00Z&limit=100");
});
