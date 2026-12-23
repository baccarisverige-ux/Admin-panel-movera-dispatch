import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { registerDictionary, setLanguage, tr } from "../i18n/core.ts";
import { fr } from "../i18n/fr.ts";
import { sv } from "../i18n/sv.ts";
import { liveMoney } from "./format.ts";
import { payoutSummaryLines } from "./moneyRows.ts";
import { adjustmentCurrency, adjustmentDriverName, heldLine, payoutShown, type PayoutBreakdown, type WeeklyPayout } from "./payoutAdjustments.ts";

/**
 * Wallet follow-up (contract.json#driverPayoutDetails):
 * 4a: the "Add or take money" confirm names the driver by his FULL name (first + last, as the driver record has them).
 * 4b: the adjustment's currency is the driver's home currency (his country: SE SEK, FR EUR, TN TND); the zone's country
 *     only when he has no country.
 * 2:  PayoutBreakdown.held (movera-contracts #255, server being added): the part of a paid payout's card transfer held
 *     out (open dispute / money not settled) and sent in a later transfer. state "held" = still held: taken off the
 *     payout shown ("Paid X" = what reached the bank); state "sent" = all went out later: nothing more taken off. The
 *     payout's details say "Held, sent later: X" / "Sent later: X" (en/sv/fr) on the driver page and Payments › Payouts.
 */
const DRIVER_UI = readFileSync(new URL("./LiveDriverPayouts.tsx", import.meta.url), "utf8");
const PAYOUTS_UI = readFileSync(new URL("./LivePayouts.tsx", import.meta.url), "utf8");
const PAGE = readFileSync(new URL("../pages/DriverDetailPage.tsx", import.meta.url), "utf8");
const SEK = (amountMinor: number) => ({ amountMinor, currency: "SEK" });

test("4a: the confirm names the driver by his full name (first + last from the driver record)", () => {
  assert.equal(adjustmentDriverName({ name: "Anna Berg", liveAccount: { firstName: "Anna" } }), "Anna Berg");
  assert.equal(adjustmentDriverName({ name: "", liveAccount: { firstName: "Anna" } }), "Anna", "no full name on the record: his first name");
  assert.match(PAGE, /driverName=\{adjustmentDriverName\(driver\)\}/);
  assert.match(DRIVER_UI, /title=\{tr\("Add or take money for \{0\}", \[driverName\]\)\}/);
  assert.match(DRIVER_UI, /who=\{driverName\}/);
});

test("4b: the adjustment's currency is the driver's home currency; the zone's country only without his", () => {
  assert.equal(adjustmentCurrency("FR", "SE"), "EUR", "a French driver working in a Swedish zone");
  assert.equal(adjustmentCurrency("TN", "SE"), "TND");
  assert.equal(adjustmentCurrency("SE", "FR"), "SEK");
  assert.equal(adjustmentCurrency(undefined, "FR"), "EUR", "no country: the zone's");
  assert.equal(adjustmentCurrency("", "TN"), "TND");
  assert.equal(adjustmentCurrency("XX", "SE"), "SEK", "an unknown country: the zone's");
  assert.match(PAGE, /currency=\{adjustmentCurrency\(driver\.liveAccount\?\.country, country\)\}/);
});

const payout = (held?: PayoutBreakdown["held"], debt?: PayoutBreakdown["debt"]): WeeklyPayout => ({
  payoutId: "po1", amount: SEK(93000), status: "paid", periodStart: "2026-12-01T00:00:00Z", periodEnd: "2026-12-08T00:00:00Z", paidAt: "2026-12-09T08:00:00Z",
  breakdown: { rides: SEK(100000), tips: SEK(5000), ridesAndTips: SEK(105000), cashReceived: SEK(12000), moveraGets: SEK(20000), ...(debt ? { debt } : {}), ...(held ? { held } : {}) },
  adjustments: [],
});

test("2: a part still held (state held) is taken off the payout shown; once sent (state sent) it is not", () => {
  assert.equal(liveMoney(payoutShown(payout({ amount: SEK(15000), state: "held" }))), "780,00 kr", "930 − 150 still held = what reached the bank");
  assert.equal(liveMoney(payoutShown(payout({ amount: SEK(-15000), state: "held" }))), "780,00 kr", "a held amount sent signed is still money taken off");
  assert.equal(liveMoney(payoutShown(payout({ amount: SEK(15000), state: "held" }, { amount: SEK(-8000), state: "fromLastWeek" }))), "700,00 kr", "with last week's debt");
  assert.equal(liveMoney(payoutShown(payout({ amount: SEK(15000), state: "sent" }))), "930,00 kr", "all sent later: nothing more taken off");
  assert.equal(liveMoney(payoutShown(payout({ amount: { amountMinor: 15000, currency: "EUR" }, state: "held" }))), "930,00 kr", "another currency is not mixed in");
  assert.equal(liveMoney(payoutShown(payout())), "930,00 kr", "absent: nothing held");
});

test("2: Payments › Payouts Driver gets takes off the held part too (one helper)", () => {
  const p = { ...payout({ amount: SEK(15000), state: "held" }), summary: { driverGets: SEK(105000), moveraGets: SEK(20000) } };
  assert.equal(payoutSummaryLines(p)![0]!.text, "780,00 kr");
});

test("2: the details line: Held, sent later / Sent later, en/sv/fr", () => {
  registerDictionary("sv", sv);
  registerDictionary("fr", fr);
  const said = (held: PayoutBreakdown["held"]) => { const line = heldLine(held); return line ? tr(line.text, [liveMoney(line.amount)]) : null; };
  try {
    setLanguage("en");
    assert.equal(said(undefined), null);
    assert.equal(said({ amount: SEK(15000), state: "held" }), "Held, sent later: 150,00 kr");
    assert.equal(said({ amount: SEK(-15000), state: "held" }), "Held, sent later: 150,00 kr", "shown without a sign");
    assert.equal(said({ amount: SEK(15000), state: "sent" }), "Sent later: 150,00 kr");
    setLanguage("sv");
    assert.equal(said({ amount: SEK(15000), state: "held" }), "Hålls inne, skickas senare: 150,00 kr");
    assert.equal(said({ amount: SEK(15000), state: "sent" }), "Skickades senare: 150,00 kr");
    setLanguage("fr");
    assert.equal(said({ amount: SEK(15000), state: "held" }), "Retenu, envoyé plus tard\u00a0: 150,00 kr");
    assert.equal(said({ amount: SEK(15000), state: "sent" }), "Envoyé plus tard\u00a0: 150,00 kr");
  } finally {
    setLanguage("en");
  }
});

test("2: the line is shown in the payout's details on the driver page and on Payments › Payouts", () => {
  assert.match(DRIVER_UI, /heldLine\(p\.breakdown\?\.held\)/);
  assert.match(DRIVER_UI, /data-testid="payout-held"/);
  assert.match(PAYOUTS_UI, /heldLine\(selected\.breakdown\?\.held\)/);
  assert.match(PAYOUTS_UI, /data-testid="payout-held"/);
});
