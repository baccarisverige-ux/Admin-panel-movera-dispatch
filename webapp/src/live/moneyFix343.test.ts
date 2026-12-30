/**
 * v0.18.343 (money check of 2026-12-29): a payout below 0 has no Mark as paid and the server's payout_below_zero has its
 * words; the fixed route places go through publish unchanged; a percent cancel fee needs a highest fee.
 */
import assert from "node:assert/strict";
import test from "node:test";
import { ApiError } from "../api/httpClient.ts";
import { cancelFeeDefaults, cancelFeeIssues } from "../dispatch/cancelFees.ts";
import { defaultZoneBook } from "../pricing/zonePricing.ts";
import { bookOfPricing, pricingDocumentOf } from "./configDocs.ts";
import { belowZero, markPaidErrorText } from "./transferRefused.ts";

test("a payout below 0 is not marked paid; the refusal has its own words", () => {
  assert.equal(belowZero({ amount: { amountMinor: -3000 } }), true);
  assert.equal(belowZero({ amount: { amountMinor: 0 } }), false);
  assert.equal(belowZero(undefined), false);
  const refused = new ApiError(409, "x", { code: "conflict", reason: "payout_below_zero" } as never);
  assert.match(markPaidErrorText(refused), /Driver paid Movera/);
});

test("fixed route places are read and written back as the server has them", () => {
  const place = { lat: 59.65, lng: 17.93, radiusMeters: 800 };
  const doc = { fixedRoutes: [{ id: "r1", from: "Arlanda", to: "City", categoryId: "economy", price: { amountMinor: 59900, currency: "SEK" }, fromPlace: place, toPlace: { lat: 59.33, lng: 18.06, radiusMeters: 1500 } }] };
  const book = bookOfPricing(doc, defaultZoneBook("Z001"));
  assert.deepEqual(book.routes[0]?.fromPlace, place);
  const out = pricingDocumentOf(book, "Z001", null) as { fixedRoutes: Array<Record<string, unknown>> };
  assert.deepEqual(out.fixedRoutes[0]?.["fromPlace"], place);
  assert.deepEqual(out.fixedRoutes[0]?.["toPlace"], { lat: 59.33, lng: 18.06, radiusMeters: 1500 });
  const plain = pricingDocumentOf({ ...book, routes: [{ id: "r2", from: "A", to: "B", categoryId: "economy", price: 100 }] }, "Z001", null) as { fixedRoutes: Array<Record<string, unknown>> };
  assert.equal("fromPlace" in plain.fixedRoutes[0]!, false);
});

test("a percent cancel fee without a highest fee is refused before publish", () => {
  const table = cancelFeeDefaults("live");
  assert.deepEqual(cancelFeeIssues(table, "live"), []);
  const issues = cancelFeeIssues({ ...table, premium: { ...table.premium!, max: null } }, "live");
  assert.ok(issues.some((i) => i.includes("needs a highest fee")), issues.join("|"));
});
