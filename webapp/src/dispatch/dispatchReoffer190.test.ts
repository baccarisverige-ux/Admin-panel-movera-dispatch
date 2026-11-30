/**
 * Contract v0.18.190 (contract.json#dispatchReoffer; owner 2026-11-29 "Coming back to a driver", "what would happen",
 * "overview", 2026-11-30 "Yes, build"): the three additions to Dispatch › Radar · Exclusive. The defaults are the
 * server's behaviour before v0.18.190 and an untouched zone publishes no `reoffer`; the timeline follows the server's
 * planRound steps (movera-server src/dispatch/engine.ts).
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { zoneDefault, zoneIssues, changeLines, type ZoneDispatch } from "./rules.ts";
import { REOFFER_DEFAULT, reofferFromDoc, reofferIsDefault } from "./reoffer.ts";
import { comebackText, overviewOf, whatWillHappen } from "./whatWillHappen.ts";
import { dispatchDocumentOf } from "../live/configDocs.ts";
import { rulesOfDispatch } from "../live/dispatchDoc.ts";
import { en } from "../i18n/en.ts";

const src = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
const C = JSON.parse(src("../../../contracts/contract.json")) as { version: string; dispatchReoffer: { defaults: unknown } };
const zone = (patch: Partial<ZoneDispatch> = {}): ZoneDispatch => ({ ...zoneDefault("Z001"), ...patch });

test("the defaults are the contract's = the behaviour before v0.18.190", () => {
  assert.deepEqual(REOFFER_DEFAULT, C.dispatchReoffer.defaults);
  assert.deepEqual(zoneDefault("Z001").reoffer, { afterExclusive: true, afterRadar: true, as: "either", othersFirst: { on: false, drivers: 2 }, waitSeconds: 0 });
});

test("an untouched zone publishes no reoffer; a changed one does; a document reads back", () => {
  const z = zone();
  assert.equal("reoffer" in dispatchDocumentOf(z, "Z001", {}), false);
  const changed = zone({ reoffer: { ...z.reoffer, afterRadar: false, as: "radar", othersFirst: { on: true, drivers: 3 }, waitSeconds: 45 } });
  const doc = dispatchDocumentOf(changed, "Z001", {});
  assert.deepEqual(doc["reoffer"], { afterExclusive: true, afterRadar: false, as: "radar", othersFirst: { on: true, drivers: 3 }, waitSeconds: 45 });
  assert.deepEqual(rulesOfDispatch(doc, null, zone()).reoffer, changed.reoffer);
  // Once written, it stays written (back to the defaults is published as the defaults, not dropped).
  assert.ok("reoffer" in dispatchDocumentOf(z, "Z001", { reoffer: doc["reoffer"] }));
  assert.equal(reofferIsDefault(z.reoffer), true);
});

test("bad document values keep the defaults", () => {
  assert.deepEqual(reofferFromDoc({ as: "x", othersFirst: { on: "y", drivers: 99 }, waitSeconds: 601, afterExclusive: 1 }), REOFFER_DEFAULT);
});

test("checks: ranges", () => {
  const z = zone();
  assert.equal(zoneIssues(zone({ reoffer: { ...z.reoffer, othersFirst: { on: true, drivers: 11 } } })).some((i) => i.startsWith("Coming back to a driver")), true);
  assert.equal(zoneIssues(zone({ reoffer: { ...z.reoffer, waitSeconds: 700 } })).some((i) => i.startsWith("Coming back to a driver")), true);
  assert.equal(zoneIssues(z).some((i) => i.startsWith("Coming back to a driver")), false);
});

test("changes show labelled lines", () => {
  const z = zone();
  const lines = changeLines(z, zone({ reoffer: { ...z.reoffer, afterExclusive: false } }));
  assert.deepEqual(lines, ["Comes back after an Exclusive pass: on → off"]);
});

test("What will happen follows the server steps (fixture zone: Exclusive 3 × 15 s, widen then Radar, Radar then Exclusive)", () => {
  const z = zone({ start: { mode: "exclusive", nearKm: 2 }, exclusive: { ...zoneDefault("Z001").exclusive, on: true, drivers: 3, seconds: 15, then: "widen_then_radar" }, radar: { ...zoneDefault("Z001").radar, on: true, drivers: 5, seconds: 15, then: "widen_then_exclusive" }, radius: { ...zoneDefault("Z001").radius, steps: [3, 5, 8] } });
  const steps = whatWillHappen(z).map((s) => [s.atSec, s.kind, s.title.key, s.title.args ?? []]);
  assert.deepEqual(steps.slice(0, 5), [
    [0, "exclusive", "Exclusive to drivers {0}–{1}, one at a time", [1, 3]],
    [45, "exclusive", "Exclusive to drivers {0}–{1}, one at a time", [4, 6]],
    [90, "exclusive", "Exclusive to drivers {0}–{1}, one at a time", [7, 9]],
    [135, "radar", "Radar to {0} drivers at once", [5]],
    [150, "exclusive", "Exclusive to drivers {0}–{1}, one at a time", [10, 12]],
  ]);
  assert.equal(steps.at(-1)![1], "end");
  assert.ok(steps.some((s) => s[1] === "repeat"));
});

test("comeback sentence and overview reflect the card; every key has an English text", () => {
  const z = zone();
  assert.equal(comebackText(z).key, "Drivers who said no may come back");
  const set = zone({ reoffer: { afterExclusive: true, afterRadar: false, as: "radar", othersFirst: { on: true, drivers: 2 }, waitSeconds: 30 } });
  assert.deepEqual(comebackText(set), { key: "Drivers who said no to an Exclusive come back on Radar after {0} other drivers and {1} s", args: [2, 30] });
  assert.equal(comebackText(zone({ reoffer: { ...z.reoffer, afterExclusive: false, afterRadar: false } })).key, "Drivers who said no never get it again");
  for (const candidate of [z, set, zone({ radar: { ...z.radar, on: false } }), zone({ start: { mode: "both", nearKm: 2 } }), zone({ start: { mode: "byDistance", nearKm: 2 } })]) {
    for (const t of [...overviewOf(candidate), ...whatWillHappen(candidate).flatMap((s) => [s.title, s.detail])]) assert.ok(t.key in en, t.key);
  }
});
