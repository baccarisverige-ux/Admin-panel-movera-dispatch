import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import contract from "../../../contracts/contract.json" with { type: "json" };
import { registerDictionary, setLanguage, tr, trx } from "../i18n/core.ts";
import { en } from "../i18n/en.ts";
import { fr } from "../i18n/fr.ts";
import { sv } from "../i18n/sv.ts";
import { enC86MoveraCredit } from "../i18n/en/c86-movera-credit.ts";
import { frC86MoveraCredit } from "../i18n/fr/c86-movera-credit.ts";
import { svC86MoveraCredit } from "../i18n/sv/c86-movera-credit.ts";
import { SETTING_INFO } from "../ui/settingInfoTexts.ts";
import { COLUMN_INFO, FIELD_LABEL } from "./driverIncome.ts";
import { PAIR_COLUMN_LABEL } from "./creditPairs.ts";
import { CREDIT_COST_TEXT, CREDIT_LEDGER_TEXT, CREDIT_LINES_HELP, CREDIT_LINE_TEXT, hasCreditLine } from "./moveraCredit.ts";
import { PAYOUT_LINE_LABEL, payoutLineLabel } from "./payoutLines.ts";

registerDictionary("sv", sv);
registerDictionary("fr", fr);

// v0.18.209 tax labels (contract.json#moveraCredit.labels, research 2026-12-11): the driver's VAT base and the commission
// are on the FULL fare. Movera's part is "Promotion paid by Movera on behalf of the rider, part of the fare for trip X"
// (texts.ledgerLine), short "Movera promotion" (texts.line): never a bonus, and no longer "Credit from Movera (discount)".
type Words = Record<"sv" | "en" | "fr", string>;
const T = (contract as unknown as { moveraCredit: { labels: string; texts: { line: Words; ledgerLine: Words; promotionCost: Words } } }).moveraCredit;
const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
const LANGS = ["sv", "en", "fr"] as const;

test("v0.18.209 labels: the payout line, the ledger column and the DAC7 column read the contract's texts.line in sv, en and fr", () => {
  assert.equal(T.texts.line.en, "Movera promotion");
  assert.equal(CREDIT_LINE_TEXT, T.texts.line.en);
  assert.equal(PAYOUT_LINE_LABEL["movera_credit"], T.texts.line.en);
  assert.equal(FIELD_LABEL.moveraCredit, T.texts.line.en);
  assert.equal(PAIR_COLUMN_LABEL.credit, T.texts.line.en);
  for (const lang of LANGS) {
    setLanguage(lang);
    assert.equal(payoutLineLabel("movera_credit"), T.texts.line[lang], lang);
    assert.equal(trx(FIELD_LABEL.moveraCredit), T.texts.line[lang], lang);
    assert.equal(trx(CREDIT_LINE_TEXT), T.texts.line[lang], lang);
  }
  setLanguage("en");
  const ledger = read("./LiveCreditLedger.tsx");
  assert.match(ledger, /<th scope="col" className="num">\{trx\(CREDIT_LINE_TEXT\)\}<\/th>/);
});

test("v0.18.209 labels: each ledger amount carries the contract's texts.ledgerLine with the trip, in sv, en and fr", () => {
  assert.equal(T.texts.ledgerLine.en, "Promotion paid by Movera on behalf of the rider, part of the fare for trip {trip}");
  for (const lang of LANGS) {
    setLanguage(lang);
    assert.equal(trx(CREDIT_LEDGER_TEXT, ["48213"]), T.texts.ledgerLine[lang].replace("{trip}", "48213"), lang);
  }
  setLanguage("en");
  const ledger = read("./LiveCreditLedger.tsx");
  assert.match(ledger, /title=\{row\.moveraCredit\.amountMinor > 0 \? trx\(CREDIT_LEDGER_TEXT, \[row\.tripId\]\) : undefined\}/);
  assert.match(ledger, /The driver's VAT and the commission are on the full fare\./);
  assert.match(COLUMN_INFO.moveraCredit, /^Promotion paid by Movera on behalf of the rider, part of the fare/);
});

test("v0.18.209 labels: the KPI keeps the contract's texts.promotionCost in sv, en and fr", () => {
  assert.equal(CREDIT_COST_TEXT, "Promotion cost (Movera pays)");
  for (const lang of LANGS) {
    setLanguage(lang);
    assert.equal(tr("Promotion cost (Movera pays)"), T.texts.promotionCost[lang], lang);
  }
  setLanguage("en");
  assert.match(read("./LiveMoneyReport.tsx"), /label: "Promotion cost \(Movera pays\)", value: t\.promotionCost/);
});

/** Every text an admin can read for this feature: the screens' own files, the feature's dictionary in three languages, and its labels in shared files. */
const OWN_FILES = ["./LiveMoveraCredit.tsx", "./LiveCreditCap.tsx", "./LiveCreditLedger.tsx", "./LiveCreditPairs.tsx", "./creditPairs.ts", "./moveraCredit.ts", "../pages/CreditPairsPage.tsx"];
const shownTexts = (): [string, string][] => [
  ...OWN_FILES.map((file): [string, string] => [file, read(file)]),
  ...[["en", enC86MoveraCredit], ["sv", svC86MoveraCredit], ["fr", frC86MoveraCredit]].flatMap(([lang, dictionary]) => Object.entries(dictionary as Record<string, string>).map(([key, value]): [string, string] => [`${lang as string}: ${key}`, `${key} ${value}`])),
  ...["money.moveraCredit.enabled", "money.moveraCredit.weeklyCapPerDriver", "money.moveraCredit.pairTripsPerWeek"].map((id): [string, string] => [id, JSON.stringify(SETTING_INFO[id])]),
  ["payout line", PAYOUT_LINE_LABEL["movera_credit"]!],
  ["DAC7 label", FIELD_LABEL.moveraCredit],
  ["DAC7 info", COLUMN_INFO.moveraCredit],
  ["pairs labels", Object.values(PAIR_COLUMN_LABEL).join(" ")],
  ["KPI", read("./LiveMoneyReport.tsx").split("\n").filter((line) => line.includes('id: "promotion"')).join("\n")],
  ["contract texts", JSON.stringify(T.texts)],
];

test("v0.18.209 labels: no admin text of this feature says 'bonus' (Movera's part is never a bonus, a gift or driver pay)", () => {
  const texts = shownTexts();
  assert.ok(texts.length > 150, "the feature's texts were read");
  for (const id of ["money.moveraCredit.enabled", "money.moveraCredit.weeklyCapPerDriver", "money.moveraCredit.pairTripsPerWeek"]) assert.ok(SETTING_INFO[id], id);
  assert.equal(texts.filter(([where]) => where === "KPI")[0]![1].split("\n").length, 2, "the KPI card and the zone column");
  assert.deepEqual(texts.filter(([, text]) => /bonus/i.test(text)).map(([where]) => where), []);
  assert.deepEqual(texts.filter(([, text]) => /\bgift\b|\bgåva\b|\bcadeau\b/i.test(text)).map(([where]) => where), []);
  assert.match(T.labels, /never as a bonus/);
});

test("v0.18.209 labels: the earlier wordings are no longer shown anywhere", () => {
  const old = ["Credit from Movera (discount)", "Credit from Movera", "Movera credit", "Movera credit owed to driver", "Weekly payout to driver (credit paid out)", "Movera credits the driver", "Movera credits you"];
  // The old dictionary entries stay (nothing is deleted); no screen, label or info text asks for them any more.
  const sources = [...OWN_FILES, "./LiveDriverIncome.tsx", "./LivePayouts.tsx", "./LiveMoneyReport.tsx"].map((file) => read(file).replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, ""));
  for (const text of old) {
    for (const source of sources) assert.ok(!source.includes(`"${text}"`) && !source.includes(`tr("${text}`), text);
    assert.notEqual(PAYOUT_LINE_LABEL["movera_credit"], text);
    assert.notEqual(FIELD_LABEL.moveraCredit, text);
  }
  for (const id of ["money.moveraCredit.enabled", "money.moveraCredit.weeklyCapPerDriver", "money.moveraCredit.pairTripsPerWeek"]) assert.doesNotMatch(JSON.stringify(SETTING_INFO[id]), /credits the driver|Credit from Movera/);
  assert.ok(Object.hasOwn(en, "Credit from Movera (discount)"), "the old entry is kept in the dictionary (Rule 21)");
});

test("v0.18.209 labels: a payout with Movera's line explains the lines (owner 2026-12-11), in sv, en and fr, without the word bonus", () => {
  // Fare 200, promotion 40, driver pay 160: trips 160, cash collected −200, Movera promotion +40, amount 0.
  const lines = [{ code: "trips" }, { code: "cash_collected" }, { code: "movera_credit" }];
  assert.equal(hasCreditLine(lines), true);
  assert.equal(hasCreditLine(lines.slice(0, 2)), false);
  assert.match(CREDIT_LINES_HELP, /^Cash collected counts the full fare: the rider's cash plus the Movera promotion\./);
  for (const [name, dictionary] of [["en", en], ["sv", sv], ["fr", fr]] as const) {
    const text = (dictionary as Record<string, string>)[CREDIT_LINES_HELP];
    assert.ok(text, name);
    assert.doesNotMatch(text, /bonus/i, name);
  }
  assert.equal((sv as Record<string, string>)[CREDIT_LINES_HELP]!.startsWith("Insamlade kontanter räknar hela priset"), true);
  assert.equal((fr as Record<string, string>)[CREDIT_LINES_HELP]!.startsWith("Les espèces encaissées comptent le prix entier"), true);
  assert.ok(shownTexts().some(([, text]) => text.includes(CREDIT_LINES_HELP)), "the no-bonus test reads this text too");
});
