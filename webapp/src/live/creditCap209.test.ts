import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import contract from "../../../contracts/contract.json" with { type: "json" };
import { ApiError } from "../api/httpClient.ts";
import { errorText } from "./format.ts";
import { en } from "../i18n/en.ts";
import { fr } from "../i18n/fr.ts";
import { sv } from "../i18n/sv.ts";
import { SETTING_INFO } from "../ui/settingInfoTexts.ts";
import {
  CREDIT_CAP_KEY, PAIR_TRIPS, PAIR_TRIPS_KEY, capMajorText, capProblem, creditCapDefault, creditCapOf, creditCapRange, limitsCheck, limitsFormOf, moveraCreditOn, pairTripsOf,
  pairTripsProblem, withCreditLimits, withMoveraCredit,
} from "./moveraCredit.ts";

// v0.18.209 owner D6 (contract.json#moveraCredit.weeklyCap, .pairs; owner-confirmed 2026-12-11): Payouts › Movera discount
// credit › Weekly limit. CountryRules.moveraCredit.weeklyCapPerDriver (Money in the country currency, null = no cap,
// 0 = no Movera credit) and pairTripsPerWeek (2–50, default 5), beside the switch in the country's Standard.
type Cap = { defaults: Record<string, { amountMinor: number; currency: string }>; ranges: Record<string, { minMinor: number; maxMinor: number }> };
const C = contract as unknown as { moveraCredit: { weeklyCap: Cap; pairs: { default: number; min: number; max: number } }; configDefaults: { moveraCredit: { weeklyCapPerDriver: Cap["defaults"]; pairTripsPerWeek: number } } };
const SEK = (amountMinor: number) => ({ amountMinor, currency: "SEK" });

test("v0.18.209 cap: the defaults and ranges are the contract's (SE 1 000 kr, FR 100 €, TN 100 DT; 0 to 10 × the default)", () => {
  assert.deepEqual(creditCapDefault("SE"), { amountMinor: 100000, currency: "SEK" });
  assert.deepEqual(creditCapDefault("FR"), { amountMinor: 10000, currency: "EUR" });
  assert.deepEqual(creditCapDefault("TN"), { amountMinor: 100000, currency: "TND" });
  for (const country of Object.keys(C.moveraCredit.weeklyCap.defaults)) {
    assert.deepEqual(creditCapDefault(country), C.moveraCredit.weeklyCap.defaults[country], country);
    assert.deepEqual(creditCapDefault(country), C.configDefaults.moveraCredit.weeklyCapPerDriver[country], country);
    assert.deepEqual(creditCapRange(country), C.moveraCredit.weeklyCap.ranges[country], country);
    assert.equal(creditCapRange(country)!.minMinor, 0);
    assert.equal(creditCapRange(country)!.maxMinor, 10 * creditCapDefault(country)!.amountMinor, country);
  }
  assert.equal(creditCapDefault("XX"), null);
  assert.equal(creditCapRange("XX"), null);
  assert.deepEqual(PAIR_TRIPS, { default: C.moveraCredit.pairs.default, min: C.moveraCredit.pairs.min, max: C.moveraCredit.pairs.max });
  assert.deepEqual(PAIR_TRIPS, { default: 5, min: 2, max: 50 });
  assert.equal(C.configDefaults.moveraCredit.pairTripsPerWeek, PAIR_TRIPS.default);
  assert.equal(CREDIT_CAP_KEY, "money.moveraCredit.weeklyCapPerDriver");
  assert.equal(PAIR_TRIPS_KEY, "money.moveraCredit.pairTripsPerWeek");
});

test("v0.18.209 cap: what the server applies — stored null is no cap, nothing stored or a refused stored value is the default", () => {
  assert.deepEqual(creditCapOf(null, "SE"), SEK(100000));
  assert.deepEqual(creditCapOf({ moveraCredit: { enabled: false } }, "SE"), SEK(100000));
  assert.equal(creditCapOf({ moveraCredit: { enabled: true, weeklyCapPerDriver: null } }, "SE"), null);
  assert.deepEqual(creditCapOf({ moveraCredit: { enabled: true, weeklyCapPerDriver: SEK(0) } }, "SE"), SEK(0));
  assert.deepEqual(creditCapOf({ moveraCredit: { enabled: true, weeklyCapPerDriver: SEK(250000) } }, "SE"), SEK(250000));
  assert.deepEqual(creditCapOf({ moveraCredit: { enabled: true, weeklyCapPerDriver: SEK(1000001) } }, "SE"), SEK(100000), "out of range reads as the default");
  assert.deepEqual(creditCapOf({ moveraCredit: { enabled: true, weeklyCapPerDriver: { amountMinor: 5000, currency: "EUR" } } }, "SE"), SEK(100000), "another currency reads as the default");
  assert.equal(pairTripsOf(null), 5);
  assert.equal(pairTripsOf({ moveraCredit: { enabled: false, pairTripsPerWeek: 8 } }), 8);
  assert.equal(pairTripsOf({ moveraCredit: { enabled: false, pairTripsPerWeek: 1 } }), 5);
  assert.equal(pairTripsOf({ moveraCredit: { enabled: false, pairTripsPerWeek: 51 } }), 5);
});

test("v0.18.209 cap: out of range and another currency are refused before anything is sent", () => {
  assert.equal(capProblem("SE", null), null, "no cap is always allowed");
  assert.equal(capProblem("SE", SEK(0)), null, "0 = no Movera credit at all");
  assert.equal(capProblem("SE", SEK(1000000)), null);
  assert.equal(capProblem("SE", SEK(1000001)), "out_of_range");
  assert.equal(capProblem("SE", SEK(-1)), "out_of_range");
  assert.equal(capProblem("FR", { amountMinor: 100001, currency: "EUR" }), "out_of_range");
  assert.equal(capProblem("TN", { amountMinor: 1000000, currency: "TND" }), null);
  assert.equal(capProblem("SE", { amountMinor: 5000, currency: "EUR" }), "wrong_currency");
  assert.equal(capProblem("FR", SEK(5000)), "wrong_currency");
  assert.equal(capProblem("XX", SEK(5000)), "country_not_listed");

  const doc = { country: "SE", currency: "SEK" };
  const typed = (capText: string, noCap = false, pairText = "5") => limitsCheck(doc, "SE", { noCap, capText, pairText });
  assert.equal(typed("abc").capProblem, "not_a_number");
  assert.equal(typed("").capProblem, "not_a_number");
  assert.equal(typed("-5").capProblem, "not_a_number");
  assert.equal(typed("12.345").capProblem, "not_a_number", "more decimals than the currency has");
  assert.equal(typed("10000.01").capProblem, "out_of_range");
  assert.equal(typed("10000").capProblem, null);
  assert.equal(typed("abc", true).capProblem, null, "no weekly limit: the amount is not read");
  for (const refused of [typed("abc"), typed("10000.01")]) {
    assert.equal(refused.ok, false);
    assert.equal(Object.hasOwn(refused.change, "weeklyCapPerDriver"), false, "a refused cap is never part of what is saved");
  }
  // The country document is in another currency than the contract's for that country: refused, whatever is typed.
  assert.equal(limitsCheck({ country: "SE", currency: "EUR" }, "SE", { noCap: false, capText: "500", pairText: "5" }).capProblem, "wrong_currency");
  // The pair threshold: a whole number 2–50.
  for (const bad of ["1", "51", "2.5", "", "x"]) assert.equal(typed("1000", false, bad).pairProblem, "out_of_range", bad);
  for (const good of ["2", "5", "50"]) assert.equal(typed("1000", false, good).pairProblem, null, good);
  assert.equal(pairTripsProblem(2), null);
  assert.equal(pairTripsProblem(51), "out_of_range");
});

test("v0.18.209 cap: the form shows the stored value; only what was edited is written; every other key is kept", () => {
  const stored = { version: 4, country: "SE", currency: "SEK", tips: [1], payoutMode: "manual", moveraCredit: { enabled: true } };
  assert.deepEqual(limitsFormOf(stored, "SE"), { noCap: false, capText: "1000", pairText: "5" });
  assert.deepEqual(limitsFormOf({ ...stored, moveraCredit: { enabled: true, weeklyCapPerDriver: null, pairTripsPerWeek: 9 } }, "SE"), { noCap: true, capText: "1000", pairText: "9" });
  assert.equal(capMajorText({ amountMinor: 9950, currency: "EUR" }), "99.50");
  assert.equal(capMajorText({ amountMinor: 100000, currency: "TND" }), "100");
  assert.equal(capMajorText({ amountMinor: 100500, currency: "TND" }), "100.500");

  const same = limitsCheck(stored, "SE", limitsFormOf(stored, "SE"));
  assert.deepEqual([same.ok, same.changed, same.change], [true, false, {}], "nothing edited: nothing to save");

  const cap = limitsCheck(stored, "SE", { noCap: false, capText: "2500,50", pairText: "5" });
  assert.deepEqual(cap.change, { weeklyCapPerDriver: SEK(250050) });
  assert.deepEqual(withCreditLimits(stored, cap.change), { ...stored, moveraCredit: { enabled: true, weeklyCapPerDriver: SEK(250050) } });

  const none = limitsCheck(stored, "SE", { noCap: true, capText: "1000", pairText: "7" });
  assert.deepEqual(none.change, { weeklyCapPerDriver: null, pairTripsPerWeek: 7 });
  assert.deepEqual(withCreditLimits(stored, none.change), { ...stored, moveraCredit: { enabled: true, weeklyCapPerDriver: null, pairTripsPerWeek: 7 } });

  const zero = limitsCheck(stored, "SE", { noCap: false, capText: "0", pairText: "5" });
  assert.deepEqual(zero.change, { weeklyCapPerDriver: SEK(0) });

  // A document without the block: the switch is written OFF (`enabled` is required), never turned on by a limit.
  const bare = { country: "FR", currency: "EUR" };
  const saved = withCreditLimits(bare, { pairTripsPerWeek: 3 });
  assert.deepEqual(saved, { ...bare, moveraCredit: { enabled: false, pairTripsPerWeek: 3 } });
  assert.equal(moveraCreditOn(saved), false);
  assert.equal(Object.hasOwn(bare, "moveraCredit"), false, "the stored document is not changed in place");

  // The switch keeps the limits; the limits keep the switch.
  const withLimits = { ...stored, moveraCredit: { enabled: true, weeklyCapPerDriver: SEK(50000), pairTripsPerWeek: 4 } };
  assert.deepEqual(withMoveraCredit(withLimits, false), { ...stored, moveraCredit: { enabled: false, weeklyCapPerDriver: SEK(50000), pairTripsPerWeek: 4 } });
});

test("v0.18.209 cap: the server's 400 invalid_credit_cap is shown in words", () => {
  const refused = new ApiError(400, "invalid", { code: "invalid_request", reason: "invalid_credit_cap" } as never);
  assert.equal(errorText(refused), "The server refused the weekly limit: it must be in the country's currency and inside the allowed range.");
});

test("v0.18.209 cap: the card — two settings with their i, a confirm with the shared '!', and the help text the owner asked for", () => {
  const card = readFileSync(new URL("./LiveCreditCap.tsx", import.meta.url), "utf8");
  const panel = readFileSync(new URL("./LiveMoveraCredit.tsx", import.meta.url), "utf8");
  assert.match(panel, /<LiveCreditCap http=\{http\} docKey=\{key\} country=\{country\}/, "the limit sits in the switch's card, for the country picked at the top");
  assert.match(card, /<SettingInfo id="money\.moveraCredit\.weeklyCapPerDriver"/);
  assert.match(card, /<SettingInfo id="money\.moveraCredit\.pairTripsPerWeek"/);
  assert.match(card, /<ConfirmInfo/);
  assert.match(card, /disabled=\{!editable \|\| busy \|\| !check\.ok \|\| !check\.changed\}/, "Save is off while a value is refused or nothing changed");
  assert.match(card, /if \(busy \|\| !check\.ok \|\| !check\.changed\) return;/, "and save() itself sends nothing then");
  assert.doesNotMatch(card, /<select|COUNTRIES|allowedCountries/, "no country picker inside the setting");
  const help = "Over the limit, the Movera promotion on that trip is lowered and the rider pays the difference in the car. The driver never pays it.";
  assert.ok(card.includes(`tr("${help}")`));
  for (const [name, dictionary] of [["en", en], ["sv", sv], ["fr", fr]] as const) assert.ok((dictionary as Record<string, string>)[help], name);
  for (const id of [CREDIT_CAP_KEY, PAIR_TRIPS_KEY]) assert.ok(SETTING_INFO[id], id);
  assert.match(SETTING_INFO[CREDIT_CAP_KEY]!.what, /rider pays the difference/);
  assert.match(SETTING_INFO[CREDIT_CAP_KEY]!.what, /driver never pays/);
});
