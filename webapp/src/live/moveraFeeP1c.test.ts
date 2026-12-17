import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { en } from "../i18n/en.ts";
import { fr } from "../i18n/fr.ts";
import { sv } from "../i18n/sv.ts";
import { tripFacts } from "./liveAdminApi.ts";
import { moveraCommissionRow, moveraFeeRow, moveraFeeText, promotionRow } from "./moneyRows.ts";
import type { Trip } from "./types.ts";

/**
 * v0.18.226 P1c admin part (owner 2026-12-17, option A; contract.json#driverTripDetails.moveraCommission and
 * TripProjection.moveraCommission, admin view, paid ends only): the live trip page shows Movera's REAL fee as its own
 * row "Moveras avgift" (the server's moveraCommission, printed with a minus, 0 without a sign) next to the net row, which
 * keeps the server's moveraKeepsNow and is labelled "Movera behåller nu". Without moveraCommission (older server, a
 * cancel / no-show fee end, a trip under way) the rows are today's: "Moveras provision" = moveraKeepsNow. The promotion
 * row reads the server's moveraCredit. Every number is one server field: the admin never adds or subtracts.
 */
const money = (amountMinor: number, currency = "SEK") => ({ amountMinor, currency });
const NBSP = /[\u00a0\u202f]/g;
const plain = (text: string) => text.replace(NBSP, " ");

function trip(extra: Partial<Trip> & Record<string, unknown>, currency = "SEK"): Trip {
  return {
    tripId: "t-1", riderId: "r-1", zoneId: "z", status: "completed", kind: "live", categoryId: "economy", paymentMethod: "cash",
    pickup: { lat: 59.3, lng: 18.0 }, dropoff: { lat: 59.4, lng: 18.1 }, stops: [], fare: money(10000, currency), createdAt: "2026-12-17T10:00:00Z", updatedAt: "2026-12-17T10:30:00Z", version: 3,
    ...extra,
  } as unknown as Trip;
}

// The owner's bonus example: fare 100 kr, the driver's trip earnings 80 kr, Movera adds 40 kr → the real fee 20 kr,
// what Movera keeps now −20 kr (the server's numbers).
const BONUS = { driverEarnings: money(8000), driverBonus: money(4000), commission: money(-2000), moveraKeepsNow: money(-2000), moveraCommission: money(2000),
  moneySplit: { riderPaid: money(10000), driverTotal: money(12000), movera: money(-2000), debtCollected: money(0), refunded: money(0) } };

test("bonus example: the fee row is the server's moveraCommission (20,00 kr), the net row stays moveraKeepsNow (−20,00 kr)", () => {
  const facts = tripFacts(trip(BONUS));
  assert.equal(facts.moveraCommission, 2000);
  assert.equal(facts.moveraKeepsNow, -2000);
  assert.equal(facts.driverBonus, 4000);
  assert.deepEqual(moveraFeeRow(BONUS), money(2000));
  assert.deepEqual(moveraCommissionRow(BONUS), money(-2000));
  assert.equal(plain(moveraFeeText(money(2000))), "− 20,00 kr");
});

test("the fee prints as a minus; 0 prints without a sign (as the driver app)", () => {
  assert.equal(plain(moveraFeeText(money(0))), "0,00 kr");
  assert.equal(plain(moveraFeeText(money(1050, "EUR"))).startsWith("− "), true);
  assert.equal(plain(moveraFeeText(money(1050, "EUR"))).includes("10,50"), true);
  assert.deepEqual(moveraFeeRow({ moveraCommission: money(0) }), money(0), "0 is a real fee row, shown without a sign");
});

test("no moveraCommission (older server, cancel / no-show fee end, under way): no fee row, today's facts unchanged", () => {
  // Older server: a paid trip with moveraKeepsNow only.
  const older = tripFacts(trip({ commission: money(2000), moveraKeepsNow: money(2000) }));
  assert.equal(older.moveraCommission, null);
  const olderRow: { moveraCommission?: undefined; moveraKeepsNow: ReturnType<typeof money> } = { moveraKeepsNow: money(2000) };
  assert.equal(moveraFeeRow(olderRow), null);
  // A cancel fee end (no paid end): the server sends moveraKeepsNow (its fee part), never moveraCommission.
  const cancel = tripFacts(trip({ status: "cancelled_by_rider", commission: money(2000), moveraKeepsNow: money(2000) }));
  assert.equal(cancel.moveraCommission, null);
  assert.equal(cancel.moveraKeepsNow, 2000);
  // Under way: no fee row.
  assert.equal(tripFacts(trip({ status: "in_trip", commission: money(2000), moveraKeepsNow: money(2000) })).moveraCommission, null);
  // A broken amount is never a row.
  assert.equal(moveraFeeRow({ moveraCommission: { amountMinor: Number.NaN, currency: "SEK" } }), null);
});

test("promotion example: the row is the server's moveraCredit (30,00 kr); absent or 0 → no row (no arithmetic)", () => {
  const facts = tripFacts(trip({ moveraCredit: money(3000), moveraKeepsNow: money(-1000), moveraCommission: money(2000) }));
  assert.equal(facts.moveraCredit, 3000);
  assert.deepEqual(promotionRow({ moveraCredit: money(3000) }), money(3000));
  assert.equal(promotionRow({ moveraCredit: money(0) }), null);
  assert.equal(promotionRow({}), null);
  assert.equal(tripFacts(trip({})).moveraCredit, null);
});

test("words: sv Moveras avgift / Movera behåller nu, en Movera's fee / Movera keeps now, fr Frais Movera / Movera garde maintenant; old label kept", () => {
  assert.equal(sv["Movera's fee"], "Moveras avgift");
  assert.equal(sv["Movera keeps now"], "Movera behåller nu");
  assert.equal(en["Movera's fee"], "Movera's fee");
  assert.equal(en["Movera keeps now"], "Movera keeps now");
  assert.equal(fr["Movera's fee"], "Frais Movera");
  assert.equal(fr["Movera keeps now"], "Movera garde maintenant");
  assert.equal(sv["Movera commission"], "Moveras provision", "the older-server row keeps today's word");
});

test("the trip page rows read only these server fields (no subtraction in the fee or promotion rows)", () => {
  const parts = readFileSync(new URL("../trips/TripParts.tsx", import.meta.url), "utf8");
  const live = readFileSync(new URL("./LiveTripMoney.tsx", import.meta.url), "utf8");
  assert.match(parts, /data-testid="split-movera-fee"/);
  assert.match(parts, /facts\.moveraCredit/);
  assert.doesNotMatch(parts, /line\(tr\("Promotion \(paid by Movera\)"\), null/, "the promotion row is no longer hard-wired to Not connected yet");
  assert.match(live, /data-testid="trip-movera-fee"/);
  assert.match(live, /moveraFeeRow\(t\)/);
});
