import assert from "node:assert/strict";
import test from "node:test";
import { appConfigState, riderAppConfig } from "../config/appConfigs.ts";
import { OWNED, dispatchOwnedFor, patchChanged, type Doc } from "../live/configDocs.ts";
import { rulesOfDispatch } from "../live/dispatchDoc.ts";
import { zoneDefault } from "./rules.ts";
import { changeLines } from "./rules/changes.ts";
import { WALK_MAX_METERS, WALK_MIN_METERS, topRatedRowOf, walkToPickupOf } from "./walkTopRated.ts";

/**
 * Owner decision 180, Rule 0 (leading 11:30; contract 0.18.257, D's names): two per-zone settings in the rider document.
 * RiderAppConfig.walkToPickup { on, maxMeters 100–5000 } (default on, 2000 m) and RiderAppConfig.topRatedRow { on }
 * (default on). Absent (an older server) = the default. Dispatch › Safety owns both, like shareTrip.
 */
const NOW = "2026-12-23T12:00:00Z";
const rider = (zoneId: string, patch: Record<string, unknown> = {}) =>
  riderAppConfig(zoneId, appConfigState({ now: NOW, dispatch: { live: { [zoneId]: { ...zoneDefault(zoneId), ...patch } } } } as never)) as unknown as Doc;

test("defaults: on and 2000 m, top-rated row on, in the rules and in the rider document of every country", () => {
  for (const zoneId of ["Z001", "FR-PC", "TN-TC"]) {
    assert.deepEqual(zoneDefault(zoneId).walkToPickup, { on: true, maxMeters: 2000 }, zoneId);
    assert.deepEqual(zoneDefault(zoneId).topRatedRow, { on: true }, zoneId);
    assert.deepEqual(rider(zoneId)["walkToPickup"], { on: true, maxMeters: 2000 }, zoneId);
    assert.deepEqual(rider(zoneId)["topRatedRow"], { on: true }, zoneId);
  }
});

test("reading: absent or a bad value = the default, as the server; 100–5000 whole meters only", () => {
  assert.deepEqual(walkToPickupOf(undefined), { on: true, maxMeters: 2000 });
  assert.deepEqual(walkToPickupOf({ on: false, maxMeters: 800 }), { on: false, maxMeters: 800 });
  assert.deepEqual(walkToPickupOf({ on: false }), { on: false, maxMeters: 2000 });
  for (const bad of [99, 5001, 1500.5, "800", null]) assert.deepEqual(walkToPickupOf({ on: true, maxMeters: bad }), { on: true, maxMeters: 2000 }, String(bad));
  assert.deepEqual(topRatedRowOf(undefined), { on: true });
  assert.deepEqual(topRatedRowOf({ on: false }), { on: false });
  assert.deepEqual(topRatedRowOf({ on: "no" }), { on: true });
  assert.equal(WALK_MIN_METERS, 100);
  assert.equal(WALK_MAX_METERS, 5000);
});

test("save: Dispatch owns both in the rider document; off and 800 m are published; nothing changed = nothing written", () => {
  assert.ok(OWNED.dispatch.rider.includes("walkToPickup"));
  assert.ok(OWNED.dispatch.rider.includes("topRatedRow"));
  const before = rider("Z001");
  const after = rider("Z001", { walkToPickup: { on: false, maxMeters: 800 }, topRatedRow: { on: false } });
  const server: Doc = { zoneId: "Z001", tips: ["server"] };
  const sent = patchChanged(server, before, after, OWNED.dispatch.rider);
  assert.deepEqual(sent["walkToPickup"], { on: false, maxMeters: 800 });
  assert.deepEqual(sent["topRatedRow"], { on: false });
  assert.deepEqual(sent["tips"], ["server"]);
  assert.equal(patchChanged({ zoneId: "Z001" }, before, before, OWNED.dispatch.rider)["walkToPickup"], undefined);
  // A rider document that could not be read: neither is published (the page shows only the browser's values).
  const unread = dispatchOwnedFor(false).rider;
  assert.ok(!unread.includes("walkToPickup") && !unread.includes("topRatedRow"));
});

test("read back: the rider document's values fill the zone; a document without them reads the defaults", () => {
  const read = rulesOfDispatch(null, null, zoneDefault("Z001"), { zoneId: "Z001", walkToPickup: { on: false, maxMeters: 1200 }, topRatedRow: { on: false } });
  assert.deepEqual(read.walkToPickup, { on: false, maxMeters: 1200 });
  assert.deepEqual(read.topRatedRow, { on: false });
  const old = rulesOfDispatch(null, null, { ...zoneDefault("Z001"), walkToPickup: { on: false, maxMeters: 900 }, topRatedRow: { on: false } }, { zoneId: "Z001" });
  assert.deepEqual(old.walkToPickup, { on: true, maxMeters: 2000 });
  assert.deepEqual(old.topRatedRow, { on: true });
});

test("history lines name each change", () => {
  const lines = changeLines(zoneDefault("Z001"), { ...zoneDefault("Z001"), walkToPickup: { on: true, maxMeters: 1500 }, topRatedRow: { on: false } });
  assert.equal(lines.length, 2, lines.join(" | "));
  assert.ok(lines.some((l) => l.startsWith("Longest walk to the pickup: ")), lines.join(" | "));
  assert.ok(lines.some((l) => l.startsWith("Top-rated drivers row: ")), lines.join(" | "));
});

test("Q62 (leading 11:49): French says « ligne », never « rangée »", async () => {
  const fr = (await import("../i18n/fr/c103-server-words.ts")).frC103ServerWords as Record<string, string>;
  assert.equal(fr["Top-rated drivers row"], "Ligne des chauffeurs les mieux notés");
  assert.equal(fr["Show the top-rated drivers row"], "Afficher la ligne des chauffeurs les mieux notés");
  for (const [key, value] of Object.entries(fr)) assert.doesNotMatch(value, /rangée/i, key);
});
