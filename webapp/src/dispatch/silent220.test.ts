import assert from "node:assert/strict";
import test from "node:test";
import { appConfigState, driverAppConfig } from "../config/appConfigs.ts";
import { en } from "../i18n/en.ts";
import { fr } from "../i18n/fr.ts";
import { sv } from "../i18n/sv.ts";
import { SETTING_INFO } from "../ui/settingInfoTexts.ts";
import { dispatchDocumentOf } from "../live/configDocs.ts";
import { rulesOfDispatch } from "../live/dispatchDoc.ts";
import { defaultZone, zoneDefault, zoneIssues } from "./rules.ts";
import { seenText } from "../dashboard/live.ts";
import { SILENT_RANGES, silentFromDoc, silentIssues, silentPart, silentValue } from "./silent.ts";

/**
 * Contract v0.18.220 (contract.json#silentWhileOnline): the admin settings silentExcludeSeconds (20-120, default 35)
 * and silentPushSeconds (40-300, default 75) on Dispatch, beside "Set offline after minutes without position".
 */

test("v0.18.220: defaults and ranges are the contract's; the form shows the default while the zone has none", () => {
  assert.deepEqual(SILENT_RANGES, { silentExcludeSeconds: { min: 20, max: 120, default: 35 }, silentPushSeconds: { min: 40, max: 300, default: 75 } });
  assert.equal(silentValue({}, "silentExcludeSeconds"), 35);
  assert.equal(silentValue({}, "silentPushSeconds"), 75);
  assert.equal(silentValue({ silentExcludeSeconds: 50 }, "silentExcludeSeconds"), 50);
});

test("v0.18.220: read from the stored document only when stored and valid", () => {
  assert.deepEqual(silentFromDoc(undefined), {});
  assert.deepEqual(silentFromDoc({ noFixMinutes: 5 }), {});
  assert.deepEqual(silentFromDoc({ silentExcludeSeconds: 45, silentPushSeconds: 90 }), { silentExcludeSeconds: 45, silentPushSeconds: 90 });
  assert.deepEqual(silentFromDoc({ silentExcludeSeconds: 19, silentPushSeconds: "75" }), {});
});

test("v0.18.220: what stops a save — out of range, or the push not later than the exclude", () => {
  assert.deepEqual(silentIssues({}), []);
  assert.deepEqual(silentIssues({ silentExcludeSeconds: 20, silentPushSeconds: 40 }), []);
  assert.equal(silentIssues({ silentExcludeSeconds: 19 }).length, 1);
  assert.equal(silentIssues({ silentPushSeconds: 301 }).length, 1);
  assert.match(silentIssues({ silentExcludeSeconds: 80 })[0]!, /later than/);
  assert.match(silentIssues({ silentExcludeSeconds: 60, silentPushSeconds: 60 })[0]!, /later than/);
  const zone = defaultZone({ id: "Z001", kind: "operating" });
  assert.ok(!zoneIssues(zone).some((line) => line.includes("without position: must be 20")));
  assert.ok(zoneIssues({ ...zone, autoOffline: { ...zone.autoOffline, silentExcludeSeconds: 121 } }).includes("Leave out of offers without position: must be 20 to 120 whole seconds."));
});

test("v0.18.220: the driver document carries a key only when the zone has it set", () => {
  assert.deepEqual(silentPart({}), {});
  assert.deepEqual(silentPart({ silentExcludeSeconds: 45 }), { silentExcludeSeconds: 45 });
  const built = driverAppConfig("Z001", appConfigState({ now: "2026-12-11T08:00:00Z" })) as unknown as { offers: { autoOffline: Record<string, unknown> } };
  assert.equal("silentExcludeSeconds" in built.offers.autoOffline, false, "a server before 0.18.220 gets the same document as before");
  assert.equal("silentPushSeconds" in built.offers.autoOffline, false);
  // Read back from the server's document into the zone's rules (live/dispatchDoc.ts).
  const zone = zoneDefault("Z001");
  const doc = dispatchDocumentOf(zone, "Z001", null);
  const read = rulesOfDispatch(doc, { offers: { autoOffline: { on: true, missedExclusive: 10, noFixMinutes: 5, silentExcludeSeconds: 45, silentPushSeconds: 90 } } }, zoneDefault("Z001")).autoOffline;
  assert.deepEqual([read.silentExcludeSeconds, read.silentPushSeconds, read.noFixMinutes], [45, 90, 5]);
  const none = rulesOfDispatch(doc, { offers: { autoOffline: { on: true, missedExclusive: 10, silentExcludeSeconds: 500 } } }, zoneDefault("Z001")).autoOffline;
  assert.equal(none.silentExcludeSeconds, undefined, "a bad stored value is not set (the form shows the default)");
});

test("v0.18.220: the texts are translated (sv / fr) and both settings have their 'i' text", () => {
  for (const key of ["Leave out of offers after seconds without position", "Remind by push after seconds without position"]) {
    assert.equal(en[key as keyof typeof en], key);
    assert.ok(sv[key as keyof typeof sv] && sv[key as keyof typeof sv] !== key, `sv: ${key}`);
    assert.ok(fr[key as keyof typeof fr] && fr[key as keyof typeof fr] !== key, `fr: ${key}`);
  }
  assert.match(SETTING_INFO["dispatch.offer.silentExcludeSeconds"]!.range, /20 to 120/);
  assert.match(SETTING_INFO["dispatch.offer.silentExcludeSeconds"]!.default, /^35\./);
  assert.match(SETTING_INFO["dispatch.offer.silentPushSeconds"]!.range, /40 to 300/);
  assert.match(SETTING_INFO["dispatch.offer.silentPushSeconds"]!.default, /^75\./);
});

test("v0.18.220: the live map — a driver the server marks stale after 35 s is never called live", () => {
  assert.equal(seenText({ state: "stale", lastSeenMin: 0, oldPositionMin: null }), " · no position for under a minute");
  assert.equal(seenText({ state: "stale", lastSeenMin: 3, oldPositionMin: null }), " · last GPS 3 min ago");
  assert.equal(seenText({ state: "free", lastSeenMin: 0, oldPositionMin: null }), " · live");
  assert.equal(sv[" · no position for under a minute" as keyof typeof sv], " · ingen position på under en minut");
});
