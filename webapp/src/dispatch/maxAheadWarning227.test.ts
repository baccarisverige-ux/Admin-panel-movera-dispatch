/**
 * Contract v0.18.227 step B BOOK-MAX-6-DAYS (owner 2026-12-15 "max 6 days ahead"; 2026-12-16: an admin may set more than
 * 6, range 1-365 kept, with a warning line above 6 in the owner's words; contract.json#bookLater.maxAheadWarning).
 * Rule 36: fails on main (default 90, no warning).
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { BOOKING_WINDOW_DEFAULT, BOOKING_LIMITS } from "./rules/model.ts";
import { maxAheadWarning, MAX_AHEAD_WARNING } from "./maxAheadWarning.ts";
import { en } from "../i18n/en.ts";
import { fr } from "../i18n/fr.ts";
import { sv } from "../i18n/sv.ts";

const C = JSON.parse(readFileSync(new URL("../../../contracts/contract.json", import.meta.url), "utf8"));

test("a new zone books at most 6 days ahead by default; the range stays 1-365", () => {
  assert.equal(BOOKING_WINDOW_DEFAULT.maxAheadDays, 6);
  assert.equal(C.configDefaults.reservations.maxAheadDays, 6);
  assert.deepEqual(BOOKING_LIMITS.maxAheadDays, { min: 1, max: 365 });
});

test("the warning shows only above 6, in the owner's words (the contract's text)", () => {
  assert.equal(MAX_AHEAD_WARNING, C.bookLater.maxAheadWarning.text);
  assert.equal(MAX_AHEAD_WARNING, "Card hold lasts about 7 days; a new hold is placed 1 day before pickup.");
  for (const days of [1, 5, 6]) assert.equal(maxAheadWarning(days), null, String(days));
  for (const days of [7, 30, 90, 365]) assert.equal(maxAheadWarning(days), MAX_AHEAD_WARNING, String(days));
});

test("the warning and the new example are in sv, fr and en", () => {
  for (const key of [MAX_AHEAD_WARNING, "Example: pickup at 10:00 can be booked until 09:45 at the latest, and up to 6 days ahead."] as const) {
    for (const [lang, dict] of [["en", en], ["sv", sv], ["fr", fr]] as const) {
      const value = (dict as Record<string, string>)[key];
      assert.ok(value && value.trim(), `${lang}: ${key}`);
    }
  }
});
