import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { appConfigState, riderAppConfig, tabBarOf } from "../config/appConfigs.ts";
import { CONFIG_DEFAULTS } from "../config/zoneDefaults.ts";
import { OWNED, dispatchDocumentOf, dispatchOwnedFor, patchChanged, rulesOfDispatch, type Doc } from "./configDocs.ts";
import { zoneDefault } from "../dispatch/rules.ts";
import { changeLines } from "../dispatch/rules/changes.ts";
import { en } from "../i18n/en.ts";
import { fr } from "../i18n/fr.ts";
import { sv } from "../i18n/sv.ts";

/**
 * v0.18.207 (contract.json#tabBarSwitch; owner 2026-12-07 "Add switch", APPLEBAR off-switch): Dispatch › Safety
 * "Native iOS tab bar (iOS 26)", per zone (and the country standard), default on, published as the rider document's
 * tabBar { nativeIos }. Fails before 0.18.207 (no tabBarOf, no card, no default).
 */
const ZONE_TAB = readFileSync(new URL("../dispatch/ZoneSettings.tsx", import.meta.url), "utf8");
const contract = JSON.parse(readFileSync(new URL("../../../contracts/contract.json", import.meta.url), "utf8")) as { configDefaults: { tabBarNativeIosOn: boolean } };
const NOW = "2026-12-07T08:00:00Z";

test("default on, from the contract; a missing or bad value reads on", () => {
  assert.equal(contract.configDefaults.tabBarNativeIosOn, true);
  assert.equal(CONFIG_DEFAULTS.tabBarNativeIosOn, contract.configDefaults.tabBarNativeIosOn);
  assert.deepEqual(zoneDefault("Z001").tabBar, { nativeIos: true });
  assert.deepEqual(tabBarOf({ ...zoneDefault("Z001"), tabBar: undefined }), { nativeIos: true });
  assert.deepEqual(tabBarOf({ ...zoneDefault("Z001"), tabBar: { nativeIos: "no" as never } }), { nativeIos: true });
  assert.deepEqual(tabBarOf({ ...zoneDefault("Z001"), tabBar: { nativeIos: false } }), { nativeIos: false });
});

test("publish: the rider document carries tabBar; read back from it; the change line names it", () => {
  assert.ok(OWNED.dispatch.rider.includes("tabBar"));
  assert.ok(!OWNED.dispatch.driver.includes("tabBar"), "the driver document has no tabBar");
  assert.ok(!dispatchOwnedFor(false).rider.includes("tabBar"), "not written when the rider document could not be read");
  const zone = zoneDefault("Z001");
  const changed = { ...zone, tabBar: { nativeIos: false } };
  const before = riderAppConfig("Z001", appConfigState({ now: NOW })) as unknown as Doc;
  const after = riderAppConfig("Z001", appConfigState({ now: NOW, dispatch: { live: { Z001: changed } } } as never)) as unknown as Doc;
  assert.deepEqual(before["tabBar"], { nativeIos: true });
  const sent = patchChanged({ zoneId: "Z001" }, before, after, OWNED.dispatch.rider);
  assert.deepEqual(sent["tabBar"], { nativeIos: false });
  const doc = dispatchDocumentOf(zone, "Z001", null);
  assert.equal(rulesOfDispatch(doc, null, zone, { tabBar: { nativeIos: false } }).tabBar?.nativeIos, false);
  assert.equal(rulesOfDispatch(doc, null, zone, {}).tabBar?.nativeIos, true, "a rider document published before v0.18.207 reads on");
  const lines = changeLines(zone, changed);
  assert.ok(lines.some((l) => l.startsWith("Native iOS tab bar (iOS 26)")), lines.join(" | "));
});

test("the switch is on the Safety tab with the owner's label and help, translated", () => {
  for (const key of ["iPhone tab bar", "Native iOS tab bar (iOS 26)", "Off = all riders get the classic bar at their next app start.", "This zone only. Other zones keep their own value."]) {
    assert.ok(ZONE_TAB.includes(`tr("${key}")`), key);
    assert.ok(key in en && key in sv && key in fr, `${key} translated`);
  }
  assert.ok(ZONE_TAB.includes('info="dispatch.zone.nativeIosTabBar"'));
  const DOC = readFileSync(new URL("./dispatchDoc.ts", import.meta.url), "utf8");
  assert.ok(DOC.includes("nativeIos ?? CONFIG_DEFAULTS.tabBarNativeIosOn"), "the read default comes from the contract");
});
