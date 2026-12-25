import assert from "node:assert/strict";
import test from "node:test";
import { appConfigState, riderAppConfig } from "../config/appConfigs.ts";
import { OWNED, dispatchOwnedFor, patchChanged, type Doc } from "../live/configDocs.ts";
import { rulesOfDispatch } from "../live/dispatchDoc.ts";
import { zoneDefault } from "./rules.ts";
import { changeLines } from "./rules/changes.ts";
import { topRatedRowOf } from "./topRatedRow.ts";

test("top-rated drivers row: the saved value; absent (an older server) or a bad value = on, as the rider app reads it", () => {
  assert.deepEqual(topRatedRowOf({ on: false }), { on: false });
  assert.deepEqual(topRatedRowOf({ on: true }), { on: true });
  for (const raw of [undefined, null, {}, "off", { on: "no" }, { on: 0 }]) assert.deepEqual(topRatedRowOf(raw), { on: true }, JSON.stringify(raw));
});

const NOW = "2026-12-25T12:00:00Z";
const rider = (zoneId: string, patch: Record<string, unknown> = {}) =>
  riderAppConfig(zoneId, appConfigState({ now: NOW, dispatch: { live: { [zoneId]: { ...zoneDefault(zoneId), ...patch } } } } as never)) as unknown as Doc;

test("top-rated drivers row: on by default in the rules and the rider document of every country", () => {
  for (const zoneId of ["Z001", "FR-PC", "TN-TC"]) {
    assert.deepEqual(zoneDefault(zoneId).topRatedRow, { on: true }, zoneId);
    assert.deepEqual(rider(zoneId)["topRatedRow"], { on: true }, zoneId);
  }
});

test("top-rated drivers row: read back from the rider document; a document without it is on, whatever the browser held", () => {
  const read = (doc: Doc) => rulesOfDispatch(null, null, { ...zoneDefault("Z001"), topRatedRow: { on: false } }, doc).topRatedRow;
  assert.deepEqual(read({ zoneId: "Z001", topRatedRow: { on: false } }), { on: false });
  assert.deepEqual(read({ zoneId: "Z001" }), { on: true });
});

test("top-rated drivers row: publishing off sends only it; nothing changed = not sent; the way to walk is never sent", () => {
  const before = rider("Z001");
  const server: Doc = { zoneId: "Z001", tips: ["server"], walkToPickup: { on: true, maxMeters: 700 } };
  assert.deepEqual(patchChanged(server, before, rider("Z001", { topRatedRow: { on: false } }), OWNED.dispatch.rider), { ...server, topRatedRow: { on: false } });
  assert.deepEqual(patchChanged(server, before, before, OWNED.dispatch.rider), server);
});

test("top-rated drivers row: a rider document that could not be read is never written with it", () => {
  assert.ok(OWNED.dispatch.rider.includes("topRatedRow"));
  assert.ok(!dispatchOwnedFor(false).rider.includes("topRatedRow"));
});

test("top-rated drivers row: the history names the change", () => {
  const lines = changeLines(zoneDefault("Z001"), { ...zoneDefault("Z001"), topRatedRow: { on: false } });
  assert.equal(lines.length, 1, lines.join(" | "));
  assert.ok(lines[0]!.startsWith("Top-rated drivers row: "), lines[0]);
});
