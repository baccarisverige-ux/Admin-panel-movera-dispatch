import assert from "node:assert/strict";
import test from "node:test";
import { en } from "../i18n/en.ts";
import { fr } from "../i18n/fr.ts";
import { sv } from "../i18n/sv.ts";
import { dispatchDocumentOf } from "../live/configDocs.ts";
import { rulesOfDispatch } from "../live/dispatchDoc.ts";
import { SETTING_INFO } from "../ui/settingInfoTexts.ts";
import { defaultZone, zoneDefault, zoneIssues } from "./rules.ts";
import { silentFromDoc, silentPart } from "./silent.ts";

/** Contract v0.18.303 (contract.json#silentOnRide.settings): offers.autoOffline.silentRideOn (default off) and silentRideMinutes (2-15, default 3). */
test("v0.18.303: the silent ride switch and its minutes are read from the zone's document; a bad value is not set", () => {
  assert.deepEqual(silentFromDoc({ silentRideOn: true, silentRideMinutes: 5 }), { silentRideOn: true, silentRideMinutes: 5 });
  assert.deepEqual(silentFromDoc({ silentRideOn: "true", silentRideMinutes: 16 }), {});
  const read = rulesOfDispatch(dispatchDocumentOf(zoneDefault("Z001"), "Z001", null), { offers: { autoOffline: { on: true, missedExclusive: 10, silentRideOn: true, silentRideMinutes: 4 } } }, zoneDefault("Z001")).autoOffline;
  assert.deepEqual([read.silentRideOn, read.silentRideMinutes], [true, 4]);
});

test("v0.18.303: written only when the zone has it set; off is written as off", () => {
  assert.deepEqual(silentPart({}), {});
  assert.deepEqual(silentPart({ silentRideOn: false }), { silentRideOn: false });
  assert.deepEqual(silentPart({ silentRideOn: true, silentRideMinutes: 5 }), { silentRideOn: true, silentRideMinutes: 5 });
  assert.equal(defaultZone({ id: "Z001", kind: "operating" }).autoOffline.silentRideOn, undefined);
});

test("v0.18.303: minutes outside 2 to 15 stop the save", () => {
  const zone = defaultZone({ id: "Z001", kind: "operating" });
  const line = "Tell staff and the rider when the phone is silent before pickup: must be 2 to 15 whole minutes.";
  for (const silentRideMinutes of [1, 16, 2.5]) assert.ok(zoneIssues({ ...zone, autoOffline: { ...zone.autoOffline, silentRideMinutes } }).includes(line), String(silentRideMinutes));
  assert.ok(!zoneIssues({ ...zone, autoOffline: { ...zone.autoOffline, silentRideMinutes: 2 } }).includes(line));
});

test("v0.18.303: the texts are there in sv and fr, and the setting has its 'i' text", () => {
  for (const key of ["Tell staff and the rider when the phone is silent before pickup", "Minutes without position before pickup"]) {
    assert.equal(en[key as keyof typeof en], key);
    assert.ok(sv[key as keyof typeof sv] && sv[key as keyof typeof sv] !== key, `sv: ${key}`);
    assert.ok(fr[key as keyof typeof fr] && fr[key as keyof typeof fr] !== key, `fr: ${key}`);
  }
  assert.match(SETTING_INFO["dispatch.offer.silentRide"]!.default, /^Off/);
});
