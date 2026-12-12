import { test } from "node:test";
import assert from "node:assert/strict";
import contract from "../../../contracts/contract.json" with { type: "json" };
import { PAYOUT_LINE_LABEL, payoutLineLabel } from "./payoutLines.ts";
import { registerDictionary, setLanguage } from "../i18n/core.ts";
import { sv } from "../i18n/sv.ts";
import { fr } from "../i18n/fr.ts";

registerDictionary("sv", sv);
registerDictionary("fr", fr);

// v0.18.209 (contract.json#moveraCredit.payoutLine, Lane B job 1 step A-3 payout_line_credit): the payout line
// movera_credit has its own words in sv / en / fr (contract texts.line: "Movera promotion" since the tax labels of
// 2026-12-11, contract.json#moveraCredit.labels; before that "Credit from Movera (discount)").
const C = contract as unknown as { payouts: { lines: string[] }; moveraCredit: { texts: { line: Record<"sv" | "en" | "fr", string> } } };

test("v0.18.209: every contract payout line has words; movera_credit is the contract's texts.line ('Movera promotion')", () => {
  assert.ok(C.payouts.lines.includes("movera_credit"));
  for (const code of C.payouts.lines) assert.ok(PAYOUT_LINE_LABEL[code], `${code} has no words`);
  assert.equal(PAYOUT_LINE_LABEL["movera_credit"], C.moveraCredit.texts.line.en);
});

test("v0.18.209: the movera_credit line reads the contract's words in sv, en and fr", () => {
  for (const lang of ["sv", "en", "fr"] as const) {
    setLanguage(lang);
    assert.equal(payoutLineLabel("movera_credit"), C.moveraCredit.texts.line[lang], lang);
  }
  setLanguage("en");
});
