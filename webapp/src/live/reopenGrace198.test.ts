import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { CONFIG_DEFAULTS } from "../config/zoneDefaults.ts";
import { appConfigState, driverAppConfig } from "../config/appConfigs.ts";
import { zoneDefault } from "../dispatch/rules.ts";
import { zoneIssues } from "../dispatch/rules/checks.ts";
import { dispatchDocumentOf, rulesOfDispatch } from "./configDocs.ts";
import { DISPATCH_OFFERS_INFO } from "../ui/settingInfo/dispatchOffers.ts";
import { svA6OP as sv } from "../i18n/sv/a6-o-p.ts";
import { frA6OP as fr } from "../i18n/fr/a6-o-p.ts";

/**
 * v0.18.198 (owner 2026-12-03 "Stay online if quick", contract.json#reopenGrace): per zone
 * DriverAppConfig.offers.autoOffline.reopenGraceSeconds (0-600, default 120, 0 = always offline after a restart),
 * set in Dispatch › Offers next to "Set offline after minutes without position" (saved with the reason-required
 * Dispatch save / publish, both audited).
 */
const contract = JSON.parse(readFileSync(new URL("../../../contracts/contract.json", import.meta.url), "utf8"));

test("v0.18.198: the default is the contract's (120 s, range 0-600)", () => {
  assert.equal(CONFIG_DEFAULTS.reopenGraceSeconds, contract.configDefaults.reopenGraceSeconds);
  assert.equal(CONFIG_DEFAULTS.reopenGraceSeconds, 120);
  assert.deepEqual(contract.reopenGrace.range, [0, 600]);
  assert.equal(zoneDefault("Z001").autoOffline.reopenGraceSeconds, 120);
  assert.equal(zoneDefault("FR-PC").autoOffline.reopenGraceSeconds, 120);
});

test("v0.18.198: read back from driver_app_config; a bad value keeps the default", () => {
  const zone = zoneDefault("Z001");
  const doc = dispatchDocumentOf(zone, "Z001", null);
  assert.equal(rulesOfDispatch(doc, { offers: { autoOffline: { on: true, missedExclusive: 10, reopenGraceSeconds: 0 } } }, zoneDefault("Z001")).autoOffline.reopenGraceSeconds, 0);
  assert.equal(rulesOfDispatch(doc, { offers: { autoOffline: { on: true, missedExclusive: 10, reopenGraceSeconds: 300 } } }, zoneDefault("Z001")).autoOffline.reopenGraceSeconds, 300);
  assert.equal(rulesOfDispatch(doc, { offers: { autoOffline: { on: true, missedExclusive: 10, reopenGraceSeconds: 601 } } }, zoneDefault("Z001")).autoOffline.reopenGraceSeconds, 120);
  assert.equal(rulesOfDispatch(doc, { offers: { autoOffline: { on: true, missedExclusive: 10 } } }, zoneDefault("Z001")).autoOffline.reopenGraceSeconds, 120);
});

test("v0.18.198: written into DriverAppConfig.offers.autoOffline for each zone", () => {
  for (const zoneId of ["Z001", "FR-PC"]) {
    const doc = driverAppConfig(zoneId, appConfigState({ now: "2026-12-03T08:00:00Z" })) as unknown as { offers: { autoOffline: Record<string, unknown> } };
    assert.equal(doc.offers.autoOffline["reopenGraceSeconds"], 120, zoneId);
  }
});

test("v0.18.198: 0-600 whole seconds only", () => {
  const zone = zoneDefault("Z001");
  const issue = (s: number) => zoneIssues({ ...zone, autoOffline: { ...zone.autoOffline, reopenGraceSeconds: s } }).some((i) => i.startsWith("Stay online after an app restart"));
  assert.equal(issue(0), false);
  assert.equal(issue(600), false);
  assert.equal(issue(601), true);
  assert.equal(issue(-1), true);
  assert.equal(issue(1.5), true);
});

test("v0.18.198: the row's info and texts in sv / fr", () => {
  assert.ok(DISPATCH_OFFERS_INFO["dispatch.offer.stayOnlineAfterAppRestart"]);
  for (const dict of [sv, fr] as unknown as Record<string, string>[]) {
    assert.ok(dict["Stay online after an app restart (seconds)"] && dict["Stay online after an app restart (seconds)"] !== "Stay online after an app restart (seconds)");
  }
});
