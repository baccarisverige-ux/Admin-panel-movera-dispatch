import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { registerDictionary, setLanguage } from "../i18n/core.ts";
import { sv } from "../i18n/sv.ts";
import { refundMadeNote } from "./refundDestination.ts";

// Ledger row 986 (L-REFUND-SAME-METHOD, decision 117 "With the same method he pay"; leading 2026-12-24 07:17, choice A):
// the line after "Give money back" names the method the ride was paid with, as the trip's refund list does
// (cardRefunds.ts refundMethodPlace). A card ride keeps "Back to card".
const SEK = (amountMinor: number) => ({ amountMinor, currency: "SEK" });
const nbsp = (text: string) => text.replace(/\u00a0/g, " ");
const made = "Refund made: 50,00 kr.";

test("986: an Apple Pay / Google Pay ride says Back to Apple Pay / Google Pay, not Back to card", () => {
  setLanguage("en");
  assert.equal(refundMadeNote(made, { destination: "card", amount: SEK(5000) }, null, undefined, "apple_pay"), `${made} Back to Apple Pay.`);
  assert.equal(refundMadeNote(made, { destination: "card", amount: SEK(5000) }, null, undefined, "google_pay"), `${made} Back to Google Pay.`);
  assert.equal(refundMadeNote(made, { destination: "card" }, null, undefined, "klarna"), `${made} Back to Klarna.`);
});

test("986: a card ride, an unknown method or no method keeps Back to card", () => {
  setLanguage("en");
  assert.equal(refundMadeNote(made, { destination: "card" }, null, undefined, "card"), `${made} Back to card.`);
  assert.equal(refundMadeNote(made, { destination: "card" }, null, undefined, null), `${made} Back to card.`);
  assert.equal(refundMadeNote(made, { destination: "card" }, null), `${made} Back to card.`);
});

test("986: the split with Movera credit names the method too", () => {
  setLanguage("en");
  const note = refundMadeNote(made, { destination: "card", amount: SEK(2000) }, null, { amount: SEK(5000), credit: SEK(3000) }, "apple_pay");
  assert.equal(nbsp(note), `${made} Back to Apple Pay: 20,00 kr. The rest, 30,00 kr, was paid with Movera credit.`);
});

test("986: the plain line uses the translated words (sv)", () => {
  registerDictionary("sv", sv);
  setLanguage("sv");
  assert.match(refundMadeNote(made, { destination: "card" }, null, undefined, "apple_pay"), /Tillbaka till Apple Pay\.$/);
  setLanguage("en");
});

test("986: both pages pass the ride's payment method", () => {
  const tripMoney = readFileSync(new URL("./LiveTripMoney.tsx", import.meta.url), "utf8");
  const refund = readFileSync(new URL("./LiveRefund.tsx", import.meta.url), "utf8");
  assert.match(tripMoney, /refundMadeNote\([^;]*t\.paymentMethod/);
  assert.match(refund, /refundMadeNote\([^;]*current\.paymentMethod/);
});
