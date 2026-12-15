import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { registerDictionary, setLanguage, tr } from "../i18n/core.ts";
import { fr } from "../i18n/fr.ts";
import { sv } from "../i18n/sv.ts";
import { liveMoney } from "./format.ts";
import { payoutSummaryLines } from "./moneyRows.ts";
import { payoutShown, type PayoutAdjustment, type PayoutBreakdown, type WeeklyPayout } from "./payoutAdjustments.ts";

/**
 * Wallet follow-up (contract.json#driverPayoutDetails):
 * B: "Add or take money" kept one draft for the whole driver page: typed for one driver, it showed on the next driver's
 *    page. The form is now its own component with key={driverId}; the confirm names the driver (first name, en/sv/fr).
 * C: the payout shown as what the driver gets also takes off the lost-dispute part held out of the transfer
 *    (adjustments "…_held"), and Payments › Payouts "Driver gets" is that same number: ONE helper, payoutShown.
 *    shown = Payout.amount + debt fromLastWeek (negative) + Σ held parts (negative).
 */
const DRIVER_UI = readFileSync(new URL("./LiveDriverPayouts.tsx", import.meta.url), "utf8");
const PAYOUTS_UI = readFileSync(new URL("./LivePayouts.tsx", import.meta.url), "utf8");
const MONEY_ROWS = readFileSync(new URL("./moneyRows.ts", import.meta.url), "utf8");
const PAGE = readFileSync(new URL("../pages/DriverDetailPage.tsx", import.meta.url), "utf8");
const SEK = (amountMinor: number) => ({ amountMinor, currency: "SEK" });
const adj = (adjustmentId: string, amountMinor: number): PayoutAdjustment => ({ adjustmentId, type: "dispute", label: "Card payment disputed", amount: SEK(amountMinor), createdAt: "2026-12-05T10:00:00Z", payoutId: "po1" });
const payout = (adjustments: PayoutAdjustment[], debt?: NonNullable<PayoutBreakdown["debt"]>): WeeklyPayout => ({
  payoutId: "po1", amount: SEK(93000), status: "pending", periodStart: "2026-12-08T00:00:00Z", periodEnd: "2026-12-15T00:00:00Z",
  breakdown: { rides: SEK(100000), tips: SEK(5000), ridesAndTips: SEK(105000), cashReceived: SEK(12000), moveraGets: SEK(20000), ...(debt ? { debt } : {}) },
  adjustments,
});

test("C: the held part of a lost dispute (…_held) is taken off the payout shown, with last week's debt", () => {
  const p = payout([adj("dsp_77_held", -2000), adj("dsp_78", -1500), { ...adj("adj_1", 5000), type: "bonus" }], { amount: SEK(-8000), state: "fromLastWeek" });
  // 930,00 − 80,00 (from last week) − 20,00 (held) = 830,00; the payout line part (dsp_78) and the bonus are inside Payout.amount.
  assert.equal(liveMoney(payoutShown(p)), "830,00 kr");
  assert.equal(liveMoney(payoutShown(payout([adj("dsp_77_held", -2000)]))), "910,00 kr", "held part alone");
  assert.equal(liveMoney(payoutShown(payout([adj("dsp_77_held", 2000)]))), "910,00 kr", "a held part sent unsigned is still money taken off");
  assert.equal(liveMoney(payoutShown(payout([{ ...adj("dsp_77_held", -2000), amount: { amountMinor: -2000, currency: "EUR" } }]))), "930,00 kr", "another currency is not mixed in");
});

test("C: Payments › Payouts \"Driver gets\" = the driver page's payout (payoutShown), not the summary's own number", () => {
  const p = { ...payout([adj("dsp_77_held", -2000)], { amount: SEK(-8000), state: "fromLastWeek" }), summary: { driverGets: SEK(105000), moveraGets: SEK(20000) } };
  const lines = payoutSummaryLines(p)!;
  assert.equal(lines[0]!.key, "driverGets");
  assert.equal(lines[0]!.text, liveMoney(payoutShown(p)));
  assert.equal(lines[0]!.text, "830,00 kr");
  assert.equal(lines[1]!.text, "200,00 kr", "Movera gets stays the server's");
  assert.equal(payoutSummaryLines({ summary: { driverGets: SEK(105000), moveraGets: SEK(20000) } })![0]!.text, liveMoney(SEK(105000)), "an older server (no breakdown) keeps summary.driverGets");
});

test("C: one helper for both places (driver page Payout column and Payments › Payouts)", () => {
  assert.match(DRIVER_UI, /liveMoney\(payoutShown\(p\)\)/);
  assert.match(MONEY_ROWS, /import \{ payoutShown[^}]*\} from "\.\/payoutAdjustments\.ts"/);
  assert.match(PAYOUTS_UI, /import \{ payoutShown[^}]*\} from "\.\/payoutAdjustments"/);
  assert.doesNotMatch(PAYOUTS_UI, /liveMoney\(selected\.amount\)/, "the payout card's Driver gets is payoutShown too");
  assert.match(PAYOUTS_UI, /if \(!lines\) return liveMoney\(payoutShown\(item\)\)/);
});

test("B: the Add or take money form is keyed by the driver, and the page passes his name (full name since follow-up 4a)", () => {
  assert.match(DRIVER_UI, /<AdjustmentForm key=\{driverId\}/);
  assert.match(DRIVER_UI, /title=\{tr\("Add or take money for \{0\}", \[driverName\]\)\}/);
  // The draft lives in the keyed form only (never in the page-level component).
  const page = DRIVER_UI.slice(DRIVER_UI.indexOf("export function LiveDriverPayouts"));
  assert.ok(page.length > 0 && DRIVER_UI.indexOf("function AdjustmentForm") < DRIVER_UI.indexOf("export function LiveDriverPayouts"));
  assert.doesNotMatch(page, /useState<AdjustmentDraft>/);
  assert.match(PAGE, /<LiveDriverPayouts driverId=\{driver\.id\} currency=\{adjustmentCurrency\(driver\.liveAccount\?\.country, country\)\} driverName=\{adjustmentDriverName\(driver\)\} \/>/);
});

test("B: the confirm's title names the driver in en, sv and fr", () => {
  registerDictionary("sv", sv);
  registerDictionary("fr", fr);
  try {
    const said = (language: "en" | "sv" | "fr") => { setLanguage(language); return tr("Add or take money for {0}", ["Anna"]); };
    assert.equal(said("en"), "Add or take money for Anna");
    assert.equal(said("sv"), "Lägg till eller dra pengar för Anna");
    assert.equal(said("fr"), "Ajouter ou retirer de l'argent pour Anna");
  } finally {
    setLanguage("en");
  }
});
