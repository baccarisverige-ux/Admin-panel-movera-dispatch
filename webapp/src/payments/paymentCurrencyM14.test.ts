import assert from "node:assert/strict";
import test from "node:test";
import { paymentRecord } from "../live/recordMappers.ts";
import type { Payment } from "../live/types.ts";
import * as desk from "./desk.ts";

/**
 * M14 (GET /admin/payments: Payment.amount is Money, amountMinor in the currency's own minor unit): a payment row keeps
 * the server's currency and is printed with it, also when its trip (and so its zone) is not in the loaded trips. No
 * country stands in for a currency: without one the number has no sign. TND has 3 decimals (contract.json#currencies).
 */
const pay = (amountMinor: number, currency?: string): Payment => ({ paymentId: "pay_t1", tripId: "t1", amount: { amountMinor, currency }, method: "card", purpose: "trip", status: "captured", createdAt: "2026-12-01T10:00:00Z" }) as Payment;
const facts = (payment: Payment) => desk.factsOf(paymentRecord(payment), [], [], desk.emptyPayOps(), Date.parse("2026-12-02T10:00:00Z")) as desk.PayFacts & { currency?: string | null };
const print = (minor: number, currency: string | null) => (desk as unknown as { payMoney?: (minor: number, currency: string | null) => string }).payMoney?.(minor, currency);

test("M14: the row and its facts keep the server's currency when the trip is not loaded", () => {
  for (const currency of ["SEK", "EUR", "TND"]) {
    assert.equal((paymentRecord(pay(1250, currency)) as { currency?: string }).currency, currency);
    assert.equal(facts(pay(1250, currency)).currency, currency);
  }
});

test("M14: the country of a payment without a known zone follows its currency, not Sweden", () => {
  assert.deepEqual(["SEK", "EUR", "TND"].map((currency) => facts(pay(1250, currency)).country), ["SE", "FR", "TN"]);
});

test("M14: printed with its own currency; the dinar with 3 decimals", () => {
  assert.equal(print(1250, "EUR"), "12,50 €");
  assert.equal(print(12_500, "TND"), "12.500 DT");
  assert.equal(print(1250, "SEK"), "12,50 kr");
});

test("M14: no currency from the server gives the number with no sign", () => {
  assert.equal(facts(pay(1250)).currency, null);
  assert.equal(print(1250, null), "12.50");
});
