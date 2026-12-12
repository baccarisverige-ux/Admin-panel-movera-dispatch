import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import contract from "../../../contracts/contract.json" with { type: "json" };
import { en } from "../i18n/en.ts";
import { fr } from "../i18n/fr.ts";
import { sv } from "../i18n/sv.ts";
import { SETTING_INFO } from "../ui/settingInfoTexts.ts";
import { MOVERA_PARTS_HEAD, MOVERA_PARTS_TITLE, RECEIPT_NUMBER_TEXT, TAXIMETER_LINE_KEY, TAXIMETER_LINE_TEXT, moveraPartsCsv, moveraPartsFileName, moveraPartsOf, taximeterLineOn, taximeterLineStored, withTaximeterLine } from "./taximeterLine.ts";

/**
 * v0.18.209 owner 2026-12-11 (contract.json#moveraCredit.taximeter / payoutParts / receiptNumber; Fable build order D):
 * the country setting "Taximeter line (full fare as fixed price)" next to the credit switch (default OFF, needs the
 * credit ON), the payout's Movera parts per trip and their CSV, in sv/en/fr.
 */
const M = (contract as unknown as { moveraCredit: Record<string, Record<string, unknown>> }).moveraCredit;
const fixture = JSON.parse(readFileSync(new URL("../../../contracts/fixtures/movera_credit.json", import.meta.url), "utf8")) as { payoutParts: { lines: { code: string; amountMinor: number }[]; moveraParts: unknown[] } };

test("the setting: key, label and default OFF are the contract's", () => {
  assert.equal(TAXIMETER_LINE_KEY, "money.moveraCredit.taximeterLine.enabled");
  assert.equal(TAXIMETER_LINE_TEXT, "Taximeter line (full fare as fixed price)");
  assert.equal(taximeterLineStored({}), false);
  assert.equal(taximeterLineOn({ moveraCredit: { enabled: true } }), false);
  assert.ok(SETTING_INFO["money.moveraCredit.taximeterLine.enabled"]);
});

test("needs the credit ON: on without it is refused before sending; off is always allowed", () => {
  assert.deepEqual(withTaximeterLine({ moveraCredit: { enabled: false } }, true), { problem: "needs_credit" });
  assert.deepEqual(withTaximeterLine({}, true), { problem: "needs_credit" });
  const on = withTaximeterLine({ tips: [1], moveraCredit: { enabled: true, weeklyCapPerDriver: null } }, true);
  assert.deepEqual(on, { doc: { tips: [1], moveraCredit: { enabled: true, weeklyCapPerDriver: null, taximeterLine: { enabled: true } } } });
  assert.equal(taximeterLineOn((on as { doc: Record<string, unknown> }).doc), true);
  // Stored ON while the credit is OFF reads as OFF (the server reads it only with the credit ON).
  assert.equal(taximeterLineOn({ moveraCredit: { enabled: false, taximeterLine: { enabled: true } } }), false);
  assert.deepEqual(withTaximeterLine({ moveraCredit: { enabled: false, taximeterLine: { enabled: true } } }, false), { doc: { moveraCredit: { enabled: false, taximeterLine: { enabled: false } } } });
});

test("the payout's Movera parts: the server's rows as sent, signed; the sum is the movera_credit line", () => {
  const parts = moveraPartsOf({ moveraParts: [...fixture.payoutParts.moveraParts, { tripId: 3 }, { tripId: "x", endedAt: "y", amount: { amountMinor: "1" } }] });
  assert.equal(parts.length, 3);
  const line = fixture.payoutParts.lines.find((l) => l.code === "movera_credit")!.amountMinor;
  assert.equal(parts.reduce((sum, p) => sum + p.amount.amountMinor, 0), line);
  assert.ok(parts.some((p) => p.amount.amountMinor < 0));
  assert.deepEqual(moveraPartsOf({}), []);
  assert.deepEqual(moveraPartsOf({ moveraParts: [{ tripId: "t", endedAt: "2027-01-01T00:00:00Z", receiptNumber: "=cmd", amount: { amountMinor: 1, currency: "SEK" } }] })[0]!.receiptNumber, undefined);
});

test("the CSV: BOM, ';', the contract's columns, major units, formula guard; file name", () => {
  const parts = moveraPartsOf({ moveraParts: fixture.payoutParts.moveraParts });
  const csv = moveraPartsCsv("PY50", parts);
  assert.ok(csv.startsWith("\uFEFF"));
  const rows = csv.slice(1).trimEnd().split("\r\n");
  assert.equal(rows[0], MOVERA_PARTS_HEAD.join(";"));
  assert.equal(rows[0], "payoutId;tripId;endedAt;receiptNumber;amount;currency");
  assert.deepEqual(rows.slice(1), [
    "PY50;trp_0;2026-12-30T21:05:00Z;SE-2026-000990;-15.00;SEK",
    "PY50;trp_1;2027-01-04T09:12:00Z;SE-2027-000041;30.00;SEK",
    "PY50;trp_2;2027-01-05T17:40:00Z;SE-2027-000057;25.00;SEK",
  ]);
  const guarded = moveraPartsCsv("=HYPERLINK(1)", [{ tripId: "+t", endedAt: "2027", amount: { amountMinor: 1500, currency: "TND" } }]);
  assert.match(guarded, /\n'=HYPERLINK\(1\);'\+t;2027;;1\.500;TND/);
  assert.equal(moveraPartsFileName("PY50"), "movera-payout-PY50-movera-parts.csv");
  assert.equal(moveraPartsFileName("../a b"), "movera-payout-___a_b-movera-parts.csv");
});

test("texts: the contract's sv/en/fr verbatim; every new text is in the three dictionaries", () => {
  const T = (M["taximeter"]!["texts"] as Record<string, Record<string, string>>);
  const P = (M["payoutParts"]!["texts"] as Record<string, Record<string, string>>);
  const R = (M["receiptNumber"]!["texts"] as Record<string, Record<string, string>>);
  for (const words of [T["adminSetting"]!, T["adminSettingHelp"]!, P["title"]!, P["csv"]!, R["label"]!]) {
    assert.equal((en as Record<string, string>)[words["en"]!], words["en"]);
    assert.equal((sv as Record<string, string>)[words["en"]!], words["sv"]);
    assert.equal((fr as Record<string, string>)[words["en"]!], words["fr"]);
  }
  assert.equal(MOVERA_PARTS_TITLE, P["title"]!["en"]);
  assert.equal(RECEIPT_NUMBER_TEXT, "Receipt number");
  assert.equal((sv as Record<string, string>)["Taximeter line (full fare as fixed price)"], "Taxameterrad (hela priset som fast pris)");
});

test("the panel: the switch sits in the credit card, disabled without the credit; the parts sit in the payout detail", () => {
  const card = readFileSync(new URL("./LiveMoveraCredit.tsx", import.meta.url), "utf8");
  assert.match(card, /<LiveTaximeterLine /);
  const line = readFileSync(new URL("./LiveTaximeterLine.tsx", import.meta.url), "utf8");
  assert.match(line, /<SettingInfo id="money.moveraCredit.taximeterLine.enabled"/);
  assert.match(line, /disabled=\{!editable \|\| busy \|\| \(!creditOn && !on\)\}/);
  const payouts = readFileSync(new URL("./LivePayouts.tsx", import.meta.url), "utf8");
  assert.match(payouts, /<LivePayoutParts payout=\{selected\} \/>/);
});
