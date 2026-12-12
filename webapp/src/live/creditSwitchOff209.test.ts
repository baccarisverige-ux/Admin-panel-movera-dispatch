import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import contract from "../../../contracts/contract.json" with { type: "json" };
import fixture from "../../../contracts/fixtures/movera_credit.json" with { type: "json" };
import { COUNTRY_RULES_STANDARD_ONLY_KEPT, countryRulesOf } from "./configDocs.ts";
import { optionalMoney, type IncomeTotals } from "./driverIncome.ts";
import { moneyGroups } from "./kpis.ts";
import { hasCreditLine, limitsCheck, limitsFormOf, ledgerRowOf, moveraCreditOn, weeklyBalanceOf } from "./moveraCredit.ts";
import { payoutLineLabel } from "./payoutLines.ts";
import type { KpiDay } from "./types.ts";

// v0.18.209 (contract.json#moveraCredit.switch.gates "OFF: ... today's behaviour exactly"; owner rule: the whole feature
// ships switched OFF, and with the switch OFF everything is exactly as today). With enabled=false (or no block at all) and
// no credit data from the server: no promotion row or line, every amount as before, and a settings save sends the same
// document as before.
const C = contract as unknown as { moveraCredit: { switch: { default: boolean } }; configDefaults: { moveraCredit: { enabled: boolean } }; payouts: { lines: string[] } };
const SEK = (amountMinor: number) => ({ amountMinor, currency: "SEK" });

test("OFF = today: the switch is OFF by default in the contract and for every stored shape that is not a real true", () => {
  assert.equal(C.moveraCredit.switch.default, false);
  assert.equal(C.configDefaults.moveraCredit.enabled, false);
  for (const doc of [null, undefined, {}, { country: "SE" }, { moveraCredit: {} }, { moveraCredit: { enabled: false } }, { moveraCredit: { enabled: false, weeklyCapPerDriver: SEK(100000), pairTripsPerWeek: 5 } }, { moveraCredit: null }]) {
    assert.equal(moveraCreditOn(doc as never), false, JSON.stringify(doc));
  }
});

test("OFF = today: a Tips & limits save of a country without the block sends no moveraCredit key — the same document as before", () => {
  const input = { tips: [10, 20], raiseSteps: [5], driverBonus: { defaultLimit: 50, hardMax: 100 } };
  const stored = { version: 3, country: "SE", currency: "SEK", payoutMode: "manual" };
  const sent = countryRulesOf("SE", "SEK", input, stored);
  assert.equal(Object.hasOwn(sent, "moveraCredit"), false, "nothing new is written while nobody edits the credit card");
  assert.equal(sent["payoutMode"], "manual");
  // Exactly the keys of the same save without this feature's kept key (the kept list only keeps; it never adds).
  const withoutFeature = Object.keys(sent).filter((key) => key !== "moveraCredit").sort();
  assert.deepEqual(Object.keys(sent).sort(), withoutFeature);
  assert.ok((COUNTRY_RULES_STANDARD_ONLY_KEPT as readonly string[]).includes("moveraCredit"));
  // A stored OFF block is kept as it is, byte for byte.
  const off = { ...stored, moveraCredit: { enabled: false } };
  assert.deepEqual(countryRulesOf("SE", "SEK", input, off)["moveraCredit"], { enabled: false });
});

test("OFF = today: the weekly-limit form of an untouched country has nothing to save (the Save button stays off, nothing is sent)", () => {
  for (const [country, currency] of [["SE", "SEK"], ["FR", "EUR"], ["TN", "TND"]] as const) {
    for (const doc of [{ country, currency }, { country, currency, moveraCredit: { enabled: false } }]) {
      const check = limitsCheck(doc, country, limitsFormOf(doc, country));
      assert.deepEqual([check.ok, check.changed, check.change], [true, false, {}], `${country} ${JSON.stringify(doc)}`);
    }
  }
  const card = readFileSync(new URL("./LiveCreditCap.tsx", import.meta.url), "utf8");
  assert.match(card, /if \(busy \|\| !check\.ok \|\| !check\.changed\) return;/);
  const panel = readFileSync(new URL("./LiveMoveraCredit.tsx", import.meta.url), "utf8");
  assert.match(panel, /onChange=\{\(\) => \{ setNotice\(""\); setAsking\(true\); \}\}/, "the switch never saves without the confirm dialog");
});

test("OFF = today: a trip without a credit — the rider pays and the driver collects the full fare (contract fixture switch_off_full_fare)", () => {
  type Case = { name: string; total: number; expect: { cashDue: number; moveraCredit: number; driverEarnings: number } };
  const off = (fixture as unknown as { trips: Case[] }).trips.find((one) => one.name === "switch_off_full_fare")!;
  assert.equal(off.expect.moveraCredit, 0);
  assert.equal(off.expect.cashDue, off.total);
  const row = ledgerRowOf({ tripId: "T1", paymentMethod: "cash", fare: SEK(off.total), driverEarnings: SEK(off.expect.driverEarnings) });
  assert.deepEqual(row.moveraCredit, SEK(0));
  assert.deepEqual(row.cashCollected, SEK(off.total), "cash in the car = the full fare, as today");
  assert.deepEqual(row.fullPrice, SEK(off.total));
  assert.deepEqual(row.driverEarns, SEK(off.expect.driverEarnings));
  assert.equal(row.reversed, false);
});

test("OFF = today: a payout without a movera_credit line shows no promotion line and the same amount", () => {
  const payout = { amount: SEK(-12000), status: "due", lines: [{ code: "trips", amount: SEK(48000), count: 4 }, { code: "cash_collected", amount: SEK(-60000) }] };
  assert.deepEqual(payout.lines.map((line) => payoutLineLabel(line.code)).filter((label) => label === "Movera promotion"), [], "the line is the server's: none sent, none shown");
  const balance = weeklyBalanceOf(payout);
  assert.deepEqual(balance.moveraCredit, SEK(0));
  assert.deepEqual(balance.payout, SEK(-12000), "the payout amount is the server's, untouched");
  assert.deepEqual(balance.collectedInCar, SEK(60000));
  // The payout detail renders the server's lines only: no line is made up for the credit.
  const page = readFileSync(new URL("./LivePayouts.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(page, /movera_credit/, "the payout detail never adds a movera_credit line itself");
  // Owner 2026-12-11: the helper text about the lines is shown only on a payout that has Movera's line.
  assert.equal(hasCreditLine(payout.lines), false);
  assert.equal(hasCreditLine([]), false);
  assert.equal(hasCreditLine(undefined), false);
  assert.match(page, /\{hasCreditLine\(selected\.lines\) \? <p className="op-help" data-testid="payout-credit-lines-help">\{trx\(CREDIT_LINES_HELP\)\}<\/p> : null\}/);
  assert.match(readFileSync(new URL("./LiveCreditLedger.tsx", import.meta.url), "utf8"), /\{hasCreditLine\(payout\.lines\) \? <p className="op-help" data-testid="credit-ledger-lines-help">/);
});

test("OFF = today: Reports › Money and DAC7 read 0 when the server sends no credit", () => {
  const day = { date: "2026-12-07", zoneId: "z1", source: "summary", currency: "SEK", completedTrips: 2, cancelledTrips: 0, noShows: 0, gross: 40000, commission: 8000, driverEarnings: 32000, pickupPay: 0, driverBonus: 0, cashCollected: 0, walletApplied: 0, newRiders: 0, newDrivers: 0, tips: 0, refunds: 0, moveraEarnings: 6500 } as KpiDay;
  const [group] = moneyGroups([day], ["2026-12-07"]);
  assert.equal(group!.total.promotionCost, 0);
  assert.equal(group!.total.moveraEarnings, 6500, "Movera earnings are the server's, as today");
  const totals = { rides: 3, grossFares: SEK(30000), netEarnings: SEK(24000) } as unknown as IncomeTotals;
  assert.deepEqual(optionalMoney(totals, "moveraCredit"), SEK(0));
  assert.deepEqual(optionalMoney(totals, "netEarnings"), SEK(24000));
});
