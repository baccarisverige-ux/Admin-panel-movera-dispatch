import assert from "node:assert/strict";
import test from "node:test";
import { changedLimits, REQUEST_LIMIT_DEFAULTS, REQUEST_LIMIT_FIELDS, REQUEST_LIMIT_LABEL, requestLimitIssue, requestLimitsOf, withRequestLimits } from "./requestLimits.ts";
import { countryRulesOf } from "../live/configDocs.ts";
import contract from "../../../contracts/contract.json" with { type: "json" };
import { en } from "../i18n/en.ts";
import { personLimitsOf } from "./countrySettings.ts";
import { retryDelay } from "../api/commandFlow.ts";
import { ApiError } from "../api/httpClient.ts";

test("request limits: contract defaults 120 / 60, ranges checked", () => {
  const read = requestLimitsOf({ limits: { writesPerUserPerMinute: 300, writesPerAddressPerMinute: 5 } });
  assert.equal(REQUEST_LIMIT_DEFAULTS.writesPerUserPerMinute, 120);
  assert.equal(REQUEST_LIMIT_DEFAULTS.writesPerAddressPerMinute, 60);
  assert.equal(read.writesPerUserPerMinute, 300);
  assert.equal(read.writesPerAddressPerMinute, 60, "out of range reads as the default");
  assert.equal(requestLimitIssue("writesPerUserPerMinute", 29), "Between 30 and 10000.");
  assert.equal(requestLimitIssue("writesPerAddressPerMinute", 10001), "Between 20 and 10000.");
  assert.equal(requestLimitIssue("writesPerAddressPerMinute", 1.5), "Enter a whole number.");
  assert.equal(requestLimitIssue("writesPerUserPerMinute", 120), null);
});

test("request limits: saving keeps the other limits and fields of the Standard", () => {
  const doc = { country: "SE", tips: [], limits: { wrongCodesPerDay: 20 } };
  assert.deepEqual(withRequestLimits(doc, { writesPerUserPerMinute: 200, writesPerAddressPerMinute: 80 }), { country: "SE", tips: [], limits: { wrongCodesPerDay: 20, writesPerUserPerMinute: 200, writesPerAddressPerMinute: 80 } });
});

test("Tips & limits save keeps CountryRules.limits (fail-before: dropped the admin's limits)", () => {
  const base = { version: 3, publishedAt: "2026-11-04T00:00:00Z", limits: { writesPerUserPerMinute: 200 } };
  const doc = countryRulesOf("SE", "SEK", { tips: [10], raiseSteps: [5], driverBonus: { defaultLimit: 50, hardMax: 1000 } }, base);
  assert.deepEqual(doc["limits"], { writesPerUserPerMinute: 200 });
});

test("L-ADMIN-LIMIT-FIELDS: every limit of contract.json#countryLimits has a field in the admin, with the contract's default and range", () => {
  const spec = contract.countryLimits as unknown as { defaults: Record<string, number>; ranges: Record<string, [number, number]> };
  const perPerson = Object.keys(personLimitsOf(undefined)); // Pricing › Tips & limits
  assert.deepEqual([...REQUEST_LIMIT_FIELDS, ...perPerson].sort(), Object.keys(spec.defaults).sort());
  for (const field of REQUEST_LIMIT_FIELDS) {
    assert.equal(REQUEST_LIMIT_DEFAULTS[field], spec.defaults[field], field);
    const [min, max] = spec.ranges[field]!;
    assert.equal(requestLimitIssue(field, min), null);
    assert.equal(requestLimitIssue(field, max), null);
    assert.equal(requestLimitIssue(field, min - 1), `Between ${min} and ${max}.`);
    assert.ok(REQUEST_LIMIT_LABEL[field] in en, `${field} has a label in the dictionaries`);
  }
});

test("a save writes only the limits that were changed; the others stay as the server has them", () => {
  const saved = requestLimitsOf({ limits: { uploadsPerHour: 40 } });
  assert.deepEqual(changedLimits(saved, { ...saved, wrongCodesPerDay: 20 }), { wrongCodesPerDay: 20 });
  assert.deepEqual(withRequestLimits({ limits: { uploadsPerHour: 40 } }, { wrongCodesPerDay: 20 }), { limits: { uploadsPerHour: 40, wrongCodesPerDay: 20 } });
});

test("429: the admin waits Retry-After before retrying (at most 60 s)", () => {
  assert.equal(retryDelay(0, new ApiError(429, "Slow down", { code: "rate_limited", retryAfterSeconds: 7 })), 7000);
  assert.equal(retryDelay(0, new ApiError(429, "Slow down", { code: "rate_limited", retryAfterSeconds: 600 })), 60_000);
  assert.equal(retryDelay(0, new ApiError(503, "Down", { code: "unavailable" })), 1000);
  assert.equal(retryDelay(2, new Error("x")), 4000);
});

test("L-ADMIN-LIMIT-LOCK-HELP: the help of 'wrong codes per day' says the number is locked everywhere at 4 times it (contract.json auth.otp.note)", async () => {
  const { SETTINGS_INFO } = await import("../ui/settingInfo/settings.ts");
  const note = (contract as { auth: { otp: { note: string } } }).auth.otp.note;
  assert.match(note, /4 × countryLimits\.wrongCodesPerDay wrong codes in 24 h over all addresses/);
  const what = SETTINGS_INFO["settings.requestLimits.wrongCodesPerDay"].what;
  assert.match(what, /at 4 times this number of wrong codes in 24 hours, from all internet addresses together, the phone number is locked everywhere\./);
});
