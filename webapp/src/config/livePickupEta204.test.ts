import assert from "node:assert/strict";
import test from "node:test";
import { dispatchDocumentOf, rulesOfDispatch, type Doc } from "../live/configDocs.ts";
import { zoneDefault, zoneIssues } from "../dispatch/rules.ts";
import { changeLines } from "../dispatch/rules/changes.ts";
import { LIVE_ETA_DEFAULTS, LIVE_ETA_RANGES, livePickupEtaOf, livePickupEtaProblems, livePickupEtaWarning, livePickupEtaServerError, LIVE_ETA_HELP } from "../dispatch/rules/livePickupEta.ts";
import { DISPATCH_ZONE_INFO } from "../ui/settingInfo/dispatchZone.ts";
import { en } from "../i18n/en.ts";
import { sv } from "../i18n/sv.ts";
import { fr } from "../i18n/fr.ts";

/**
 * v0.18.204 (contract.json#livePickupEta; Fable live ETA step 3): Dispatch › Rides "Live pickup time", the zone's
 * DispatchDocument.livePickupEta { on, pollAfterSeconds, staleAfterSeconds, freshFixSeconds }. Rule 36: fails on main.
 */
test("not set: off, 12 / 30 / 45 from the contract; nothing published until the admin sets it", () => {
  assert.deepEqual(LIVE_ETA_DEFAULTS, { on: false, pollAfterSeconds: 12, staleAfterSeconds: 30, freshFixSeconds: 45 });
  assert.deepEqual(LIVE_ETA_RANGES, { pollAfterSeconds: [5, 60], staleAfterSeconds: [10, 120], freshFixSeconds: [15, 120] });
  assert.deepEqual(livePickupEtaOf(zoneDefault("Z001")), LIVE_ETA_DEFAULTS);
  assert.equal((dispatchDocumentOf(zoneDefault("Z001"), "Z001", null) as Doc)["livePickupEta"], undefined);
});

test("the stored values are shown, published and read back; a bad stored value reads as its default (as the server)", () => {
  const set = { on: true, pollAfterSeconds: 10, staleAfterSeconds: 40, freshFixSeconds: 60 };
  const zone = { ...zoneDefault("Z001"), livePickupEta: set };
  assert.deepEqual(livePickupEtaOf(zone), set);
  const doc = dispatchDocumentOf(zone, "Z001", null) as Doc;
  assert.deepEqual(doc["livePickupEta"], set);
  assert.deepEqual(rulesOfDispatch(doc, null, zoneDefault("Z001")).livePickupEta, set);
  const bad = rulesOfDispatch({ ...doc, livePickupEta: { on: true, pollAfterSeconds: 3, staleAfterSeconds: 500 } }, null, zoneDefault("Z001")).livePickupEta;
  assert.deepEqual(bad, { on: true, pollAfterSeconds: 12, staleAfterSeconds: 30, freshFixSeconds: 45 });
  assert.equal(rulesOfDispatch({ ...doc, livePickupEta: undefined }, null, zoneDefault("Z001")).livePickupEta, undefined);
});

test("ranges and stale > poll block the save and say why, per field; a pair the server would read as defaults cannot be saved", () => {
  const z = (s: Partial<typeof LIVE_ETA_DEFAULTS>) => ({ ...zoneDefault("Z001"), livePickupEta: { ...LIVE_ETA_DEFAULTS, on: true, ...s } });
  assert.deepEqual(livePickupEtaProblems(z({})), []);
  assert.deepEqual(livePickupEtaProblems(z({ pollAfterSeconds: 4 })).map((p) => p.field), ["pollAfterSeconds"]);
  assert.deepEqual(livePickupEtaProblems(z({ pollAfterSeconds: 61, staleAfterSeconds: 120 })).map((p) => p.field), ["pollAfterSeconds"]);
  assert.deepEqual(livePickupEtaProblems(z({ staleAfterSeconds: 121 })).map((p) => p.field), ["staleAfterSeconds"]);
  assert.deepEqual(livePickupEtaProblems(z({ freshFixSeconds: 14 })).map((p) => p.field), ["freshFixSeconds"]);
  assert.deepEqual(livePickupEtaProblems(z({ pollAfterSeconds: 12.5 })).map((p) => p.field), ["pollAfterSeconds"]);
  const pair = livePickupEtaProblems(z({ pollAfterSeconds: 30, staleAfterSeconds: 30 }));
  assert.deepEqual(pair.map((p) => p.field), ["staleAfterSeconds"]);
  assert.match(pair[0]!.message, /greater than/);
  // The zone's save checks carry them (RulesView shows zoneIssues and blocks the publish).
  assert.ok(zoneIssues(z({ pollAfterSeconds: 30, staleAfterSeconds: 30 })).some((l) => /Live pickup time/.test(l)));
  assert.ok(!zoneIssues(z({})).some((l) => /Live pickup time/.test(l)));
  assert.ok(!zoneIssues(zoneDefault("Z001")).some((l) => /Live pickup time/.test(l)));
});

test("a warning, not a block, when stale < poll + 10 (the 10 s cache makes the pulse flicker)", () => {
  const z = (poll: number, stale: number) => ({ ...zoneDefault("Z001"), livePickupEta: { ...LIVE_ETA_DEFAULTS, on: true, pollAfterSeconds: poll, staleAfterSeconds: stale } });
  assert.equal(livePickupEtaWarning(z(12, 30)), null);
  assert.match(livePickupEtaWarning(z(12, 21)) ?? "", /flicker/);
  assert.deepEqual(livePickupEtaProblems(z(12, 21)), []);
  assert.equal(livePickupEtaWarning(z(12, 22)), null);
});

test("a server 400 invalid_document about livePickupEta is put against its field", () => {
  assert.deepEqual(livePickupEtaServerError("The dispatch document is not valid: livePickupEta.staleAfterSeconds must be greater than pollAfterSeconds."), { field: "staleAfterSeconds", message: "livePickupEta.staleAfterSeconds must be greater than pollAfterSeconds" });
  assert.deepEqual(livePickupEtaServerError("The dispatch document is not valid: livePickupEta.pollAfterSeconds must be a whole number from 5 to 60."), { field: "pollAfterSeconds", message: "livePickupEta.pollAfterSeconds must be a whole number from 5 to 60" });
  assert.equal(livePickupEtaServerError("The dispatch document is not valid: reaskLimit."), null);
});

test("help text, i texts, change history labels and sv / fr texts", () => {
  assert.equal(LIVE_ETA_HELP, "Shows riders a live pickup time on Choose your ride, updated every few seconds from where free cars are right now. It uses distance and a fixed speed, like the price quote, not live traffic.");
  for (const key of ["dispatch.zone.livePickupEta", "dispatch.zone.livePickupEtaPoll", "dispatch.zone.livePickupEtaStale", "dispatch.zone.livePickupEtaFreshFix"]) assert.ok((DISPATCH_ZONE_INFO as Record<string, unknown>)[key], key);
  const before = zoneDefault("Z001");
  const lines = changeLines(before, { ...before, livePickupEta: { ...LIVE_ETA_DEFAULTS, on: true } });
  assert.ok(JSON.stringify(lines).includes("Live pickup time"), JSON.stringify(lines));
  const keys = Object.keys(en).filter((k) => /Live pickup time|live pickup time|pulse/.test(k) || k === LIVE_ETA_HELP);
  assert.ok(keys.length >= 6, String(keys.length));
  for (const k of keys) {
    assert.ok((sv as Record<string, string>)[k] && (sv as Record<string, string>)[k] !== k, "sv " + k);
    assert.ok((fr as Record<string, string>)[k] && (fr as Record<string, string>)[k] !== k, "fr " + k);
  }
});
