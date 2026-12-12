import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import contract from "../../../contracts/contract.json" with { type: "json" };
import { COUNTRY_RULES_STANDARD_ONLY_KEPT, countryRulesOf, standardKey } from "./configDocs.ts";
import { MOVERA_CREDIT_KEY, moveraCreditOn, withMoveraCredit } from "./moveraCredit.ts";

// v0.18.209 (contract.json#moveraCredit.switch; owner rule 2026-12-09 "every admin setting is built for ALL countries and
// saved per country document via the admin TOP country selector; a setting never lists countries inside it"). Lane B job 1
// step A-3 credit_setting_follows_top_country_selector_default_off.
const C = contract as unknown as { moveraCredit: { switch: { key: string; default: boolean } }; configDefaults: { moveraCredit: { enabled: boolean } } };

test("v0.18.209: one setting money.moveraCredit.enabled, default OFF (contract)", () => {
  assert.equal(MOVERA_CREDIT_KEY, C.moveraCredit.switch.key);
  assert.equal(C.moveraCredit.switch.default, false);
  assert.equal(C.configDefaults.moveraCredit.enabled, false);
  assert.equal(moveraCreditOn(null), false);
  assert.equal(moveraCreditOn(undefined), false);
  assert.equal(moveraCreditOn({ country: "SE" }), false);
  assert.equal(moveraCreditOn({ moveraCredit: {} }), false);
  assert.equal(moveraCreditOn({ moveraCredit: { enabled: "yes" } }), false, "only a real true turns it on");
  assert.equal(moveraCreditOn({ moveraCredit: { enabled: true } }), true);
});

test("v0.18.209: the switch writes only moveraCredit of that country's document; every other key is kept", () => {
  const stored = { version: 4, country: "FR", currency: "EUR", tips: [{ amount: { amountMinor: 100, currency: "EUR" }, enabled: true }], payoutMode: "manual" };
  const on = withMoveraCredit(stored, true);
  assert.deepEqual(on, { ...stored, moveraCredit: { enabled: true } });
  assert.deepEqual(withMoveraCredit(on, false), { ...stored, moveraCredit: { enabled: false } });
  assert.equal(Object.hasOwn(stored, "moveraCredit"), false, "the stored document is not changed in place");
});

test("v0.18.209: the Tips & limits save keeps the switch on the country standard (Standard-only kept key)", () => {
  assert.ok((COUNTRY_RULES_STANDARD_ONLY_KEPT as readonly string[]).includes("moveraCredit"));
  const input = { tips: [10], raiseSteps: [5], driverBonus: { defaultLimit: 50, hardMax: 100 } };
  const saved = countryRulesOf("SE", "SEK", input, { country: "SE", moveraCredit: { enabled: true } });
  assert.deepEqual(saved["moveraCredit"], { enabled: true });
  const zone = countryRulesOf("SE", "SEK", input, { country: "SE", moveraCredit: { enabled: true } }, { standard: false });
  assert.equal(zone["moveraCredit"], undefined, "a zone's own rules never carry it (the server reads the standard only)");
});

test("v0.18.209: the panel follows the top country selector; it has no country list inside it", () => {
  const panel = readFileSync(new URL("./LiveMoveraCredit.tsx", import.meta.url), "utf8");
  const page = readFileSync(new URL("./LivePayouts.tsx", import.meta.url), "utf8");
  assert.match(page, /<LiveMoveraCredit country=\{scope\.market\.id\} countryName=\{scope\.market\.name\} \/>/);
  assert.match(panel, /standardKey\(country\)/);
  assert.doesNotMatch(panel, /<select|COUNTRIES|OPEN\[|COUNTRY_LABEL/, "no country picker inside the setting");
  assert.match(panel, /<ConfirmInfo/, "turning it on or off asks first, with the shared '!'");
  assert.match(panel, /<SettingInfo id="money.moveraCredit.enabled"/);
  assert.equal(standardKey("FR"), "standard-FR");
});
