import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { COLUMN_INFO, FIELD_LABEL, OPTIONAL_FIELDS, TABLE_FIELDS, optionalMoney } from "./driverIncome.ts";

// v0.18.209 (contract.json#moveraCredit.dac7, Lane B job 1 step A-3 driver_income_includes_credit): the DAC7 year report
// shows what Movera paid for its promotions as its own column; it is already inside Earnings (netEarnings). Tax labels
// (contract.json#moveraCredit.labels, 2026-12-11): the column reads texts.line "Movera promotion" (before: "Credit from Movera").
test("v0.18.209: DAC7 has a 'Movera promotion' column right after Earnings, with a note that it is in Earnings", () => {
  assert.deepEqual([...OPTIONAL_FIELDS], ["moveraCredit", "cleaningFees"]); // v0.18.263 added cleaningFees (cleaningFeeViews263.test.ts)
  assert.equal(FIELD_LABEL.moveraCredit, "Movera promotion");
  assert.match(COLUMN_INFO.moveraCredit, /already in Earnings/);
  assert.match(COLUMN_INFO.moveraCredit, /DAC7/);
  assert.equal(TABLE_FIELDS.indexOf("moveraCredit"), TABLE_FIELDS.indexOf("netEarnings") + 1);
});

test("v0.18.209: a row without moveraCredit (older server, or no credit) reads 0 in the row's currency", () => {
  assert.deepEqual(optionalMoney({ netEarnings: { amountMinor: 100, currency: "EUR" } }, "moveraCredit"), { amountMinor: 0, currency: "EUR" });
  assert.deepEqual(optionalMoney({ netEarnings: { amountMinor: 100, currency: "SEK" }, moveraCredit: { amountMinor: 1500, currency: "SEK" } }, "moveraCredit"), { amountMinor: 1500, currency: "SEK" });
});

test("v0.18.209: the page renders every table field through optionalMoney (no crash on an older server)", () => {
  const page = readFileSync(new URL("./LiveDriverIncome.tsx", import.meta.url), "utf8");
  assert.match(page, /optionalMoney\(totals, field\)/);
});
