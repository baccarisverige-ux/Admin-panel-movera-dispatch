import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import contract from "../../../contracts/contract.json" with { type: "json" };
import { COLUMN_INFO, FIELD_LABEL, OPTIONAL_FIELDS, TABLE_FIELDS, optionalMoney } from "./driverIncome.ts";

/**
 * v0.18.263 (contract.json#cleaningClaims.payoutViews): a paid cleaning fee is no longer in rides / ridesAndTips. The
 * payout shows it as optional PayoutBreakdown.cleaningFee and driver income as optional DriverIncomeTotals.cleaningFees
 * (inside netEarnings). Both are sent only when not 0, so absent reads as nothing.
 */
const C = contract as unknown as { cleaningClaims: { payoutViews: string } };

test("v0.18.263: the contract names both amounts", () => {
  assert.match(C.cleaningClaims.payoutViews, /PayoutBreakdown\.cleaningFee/);
  assert.match(C.cleaningClaims.payoutViews, /DriverIncomeTotals\.cleaningFees/);
});

test("driver income: cleaningFees is its own optional column, with words and help; absent reads 0", () => {
  assert.ok((OPTIONAL_FIELDS as readonly string[]).includes("cleaningFees"));
  assert.ok((TABLE_FIELDS as readonly string[]).includes("cleaningFees"));
  assert.equal(FIELD_LABEL["cleaningFees" as keyof typeof FIELD_LABEL], "Cleaning fees");
  assert.match(COLUMN_INFO["cleaningFees" as keyof typeof COLUMN_INFO] ?? "", /already in Earnings/);
  const SEK = (amountMinor: number) => ({ amountMinor, currency: "SEK" });
  assert.deepEqual(optionalMoney({ netEarnings: SEK(100) }, "cleaningFees" as never), SEK(0));
  assert.deepEqual(optionalMoney({ netEarnings: SEK(100), cleaningFees: SEK(50000) } as never, "cleaningFees" as never), SEK(50000));
});

test("driver payouts: a Cleaning fee column reads breakdown.cleaningFee beside Rides and tips (never shown twice)", () => {
  const ui = readFileSync(new URL("./LiveDriverPayouts.tsx", import.meta.url), "utf8");
  assert.match(ui, /p\.breakdown\?\.cleaningFee/);
  assert.match(ui, /tr\("Cleaning fee"\)/);
  const types = readFileSync(new URL("./payoutAdjustments.ts", import.meta.url), "utf8");
  assert.match(types, /cleaningFee\?: MoneyMinor;/);
});
