import { test } from "node:test";
import assert from "node:assert/strict";
import type { LiveClient } from "./session.ts";
import { ApiError } from "../api/httpClient.ts";
import { loadPaymentDefaults, paymentDefaultsOf, paymentDefaultsPath, paymentDefaultsRow } from "./paymentDefaults.ts";
import { registerDictionary, setLanguage } from "../i18n/core.ts";
import { sv } from "../i18n/sv.ts";
import { fr } from "../i18n/fr.ts";
import { enC92PaymentDefaults } from "../i18n/en/c92-payment-defaults.ts";
import { svC92PaymentDefaults } from "../i18n/sv/c92-payment-defaults.ts";
import { frC92PaymentDefaults } from "../i18n/fr/c92-payment-defaults.ts";

/**
 * Payment screens D-1 (P2b foundations), admin area c92: the rider's default payment method per profile, read only on
 * the rider page under Work e-mail, from GET /admin/riders/:riderId/payment-defaults (riders.read):
 * "Default payment: Personal <method> · Business <method>". An older server (route missing), a 403 or any error hides
 * the row: the rider page never waits for it and never breaks.
 */
const calls: string[] = [];
const client = (answer: () => unknown) => ({ json: async (path: string) => { calls.push(path); return answer(); } }) as unknown as LiveClient;

test("c92 D-1: the path is the rider's, id encoded", () => {
  assert.equal(paymentDefaultsPath("rdr 1/x"), "/admin/riders/rdr%201%2Fx/payment-defaults");
});

test("c92 D-1: the server's answer is read as is; junk is nothing", () => {
  assert.deepEqual(paymentDefaultsOf({ riderId: "rdr_1", personal: "cash", business: "card" }), { personal: "cash", business: "card" });
  assert.deepEqual(paymentDefaultsOf({ riderId: "rdr_1", personal: null, business: null }), { personal: null, business: null });
  assert.equal(paymentDefaultsOf(null), null);
  assert.equal(paymentDefaultsOf({ personal: 5, business: null }), null);
  assert.equal(paymentDefaultsOf({ personal: "cash" }), null);
});

test("c92 D-1: the row names both profiles with the admin's payment-method labels; none set → None", () => {
  setLanguage("en");
  assert.deepEqual(paymentDefaultsRow({ personal: "cash", business: "card" }), { label: "Default payment", value: "Personal Pay in car · Business Card" });
  assert.deepEqual(paymentDefaultsRow({ personal: "apple_pay", business: null }), { label: "Default payment", value: "Personal Apple Pay · Business None" });
  assert.deepEqual(paymentDefaultsRow({ personal: "google_pay", business: "cash" }), { label: "Default payment", value: "Personal Google Pay · Business Pay in car" });
  // A method this panel does not know yet is shown as the server sends it (never dropped).
  assert.deepEqual(paymentDefaultsRow({ personal: "klarna", business: null }), { label: "Default payment", value: "Personal klarna · Business None" });
  registerDictionary("sv", sv);
  registerDictionary("fr", fr);
  setLanguage("sv");
  assert.deepEqual(paymentDefaultsRow({ personal: "cash", business: "card" }), { label: "Standardbetalning", value: "Privat Betala i bilen · Företag Kort" });
  setLanguage("fr");
  assert.equal(paymentDefaultsRow({ personal: null, business: null }).label, "Paiement par défaut");
  setLanguage("en");
});

test("c92 D-1: loadPaymentDefaults reads once; a missing route (older server), a 403 or any error is null (row hidden)", async () => {
  calls.length = 0;
  assert.deepEqual(await loadPaymentDefaults(client(() => ({ riderId: "rdr_1", personal: "cash", business: null })), "rdr_1"), { personal: "cash", business: null });
  assert.deepEqual(calls, ["/admin/riders/rdr_1/payment-defaults"]);
  for (const status of [404, 403, 500]) {
    const failing = client(() => { throw new ApiError(status, "x"); });
    assert.equal(await loadPaymentDefaults(failing, "rdr_1"), null);
  }
  assert.equal(await loadPaymentDefaults(client(() => { throw new TypeError("Failed to fetch"); }), "rdr_1"), null);
});

test("c92 D-1: the new text exists in en, sv and fr (Personal / Business / None and the method labels are existing keys)", () => {
  for (const dict of [enC92PaymentDefaults, svC92PaymentDefaults, frC92PaymentDefaults]) assert.deepEqual(Object.keys(dict), ["Default payment"]);
  assert.equal(svC92PaymentDefaults["Default payment"], "Standardbetalning");
  assert.equal(frC92PaymentDefaults["Default payment"], "Paiement par défaut");
});
