import assert from "node:assert/strict";
import test from "node:test";
import { en } from "../i18n/en.ts";
import { fr } from "../i18n/fr.ts";
import { sv } from "../i18n/sv.ts";
import { dispatchDocumentOf } from "../live/configDocs.ts";
import { SETTING_INFO } from "../ui/settingInfoTexts.ts";
import { OLD_POSITION_SECONDS_DEFAULT, OLD_POSITION_SECONDS_RANGE, oldPositionSecondsIssues, oldPositionSecondsOf, oldPositionSecondsPart } from "./oldPosition.ts";
import { defaultZone, zoneIssues } from "./rules.ts";

/**
 * Contract v0.18.219 (contract.json#oldPositionOffers; owner chose both A and B after v0.18.218): the admin setting
 * DispatchDocument.exclusive.oldPositionSeconds (per zone, 5-30, default 8) on Dispatch › Exclusive.
 */

test("v0.18.219: the default and range are the contract's; a stored value outside them reads as 8", () => {
  assert.deepEqual([OLD_POSITION_SECONDS_DEFAULT, OLD_POSITION_SECONDS_RANGE.min, OLD_POSITION_SECONDS_RANGE.max], [8, 5, 30]);
  assert.deepEqual([undefined, null, 4, 31, 7.5, "8", 5, 12, 30].map(oldPositionSecondsOf), [8, 8, 8, 8, 8, 8, 5, 12, 30]);
});

test("v0.18.219: a value outside 5-30 stops the save (only while Exclusive is on)", () => {
  assert.deepEqual(oldPositionSecondsIssues(undefined), []);
  assert.deepEqual(oldPositionSecondsIssues(8), []);
  for (const bad of [4, 31, 7.5]) assert.equal(oldPositionSecondsIssues(bad).length, 1, String(bad));
  const zone = defaultZone({ id: "Z001", kind: "operating" });
  const text = "Exclusive: time to accept with an old position must be 5 to 30 whole seconds.";
  assert.ok(!zoneIssues(zone).includes(text));
  assert.ok(zoneIssues({ ...zone, exclusive: { ...zone.exclusive, oldPositionSeconds: 31 } }).includes(text));
  assert.ok(!zoneIssues({ ...zone, exclusive: { ...zone.exclusive, on: false, oldPositionSeconds: 31 } }).includes(text));
});

const exclusiveOf = (doc: Record<string, unknown>) => doc["exclusive"] as Record<string, unknown>;

test("v0.18.219: the dispatch document — the default is not written on a document that never had it; a set value and a stored key are", () => {
  const zone = defaultZone({ id: "Z001", kind: "operating" });
  assert.equal("oldPositionSeconds" in exclusiveOf(dispatchDocumentOf(zone, "Z001", null)), false, "a server before 0.18.219 gets the same document as before");
  assert.equal(exclusiveOf(dispatchDocumentOf({ ...zone, exclusive: { ...zone.exclusive, oldPositionSeconds: 12 } }, "Z001", null))["oldPositionSeconds"], 12);
  // Back to the default on a document that has it: written as 8.
  assert.equal(exclusiveOf(dispatchDocumentOf({ ...zone, exclusive: { ...zone.exclusive, oldPositionSeconds: 8 } }, "Z001", { exclusive: { oldPositionSeconds: 12 } }))["oldPositionSeconds"], 8);
  assert.deepEqual([oldPositionSecondsPart(undefined, undefined), oldPositionSecondsPart(8, undefined), oldPositionSecondsPart(12, undefined), oldPositionSecondsPart(8, 12)], [{}, {}, { oldPositionSeconds: 12 }, { oldPositionSeconds: 8 }]);
});

test("v0.18.219: the texts are translated (sv / fr) and the setting has its 'i' text", () => {
  for (const key of ["Time to accept with an old position", "Exclusive time with an old position"]) {
    assert.equal(en[key as keyof typeof en], key);
    assert.ok(sv[key as keyof typeof sv] && sv[key as keyof typeof sv] !== key, `sv: ${key}`);
    assert.ok(fr[key as keyof typeof fr] && fr[key as keyof typeof fr] !== key, `fr: ${key}`);
  }
  const info = SETTING_INFO["dispatch.offer.oldPositionSeconds"]!;
  assert.match(info.range, /5 to 30/);
  assert.match(info.default, /^8\./);
});
