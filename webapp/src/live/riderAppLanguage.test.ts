import test from "node:test";
import assert from "node:assert/strict";
import { riderRecord } from "./recordMappers.ts";

// contract.json#noticeLanguage.appLanguage: Rider.appLanguage is the language the person's app shows (sv, fr, en, or
// null while no app has reported one); the language the texts use = appLanguage, else language. No key = an older server.
const RIDER = { riderId: "rdr_1", firstName: "Ida", phone: "+46700000001", status: "active", version: 1, outstanding: null };
const shown = (fields: Record<string, unknown>) => riderRecord({ ...RIDER, ...fields } as never).liveRider?.language;

test("a live rider's language is the one the app shows, else the account's", () => {
  assert.equal(shown({ appLanguage: "sv", language: "en" }), "sv");
  assert.equal(shown({ appLanguage: "fr" }), "fr");
  assert.equal(shown({ appLanguage: null, language: "en" }), "en");
});

test("no language to show: an older server without appLanguage, null without an account language, a language the panel has no name for", () => {
  assert.equal(shown({ language: "en" }), undefined);
  assert.equal(shown({}), undefined);
  assert.equal(shown({ appLanguage: null }), undefined);
  assert.equal(shown({ appLanguage: "xx" }), undefined);
});
