/**
 * Job dispatch-comeback (contract v0.18.190, owner 2026-11-29 "Add only to current admin screen what would happen ...
 * Also add overview", 2026-11-30 "Yes, build"; admin #417 ecd3ed06). "Coming back to a driver" is on main already
 * (job 34, v0.18.241, ComebackCard). Still missing: the Overview and What will happen cards on Dispatch › Radar ·
 * Exclusive. Both are read-only, computed from the zone draft; nothing new is sent to the server.
 * The timeline follows the server's planRound (movera-server src/dispatch/engine.ts) when every driver lets the offer pass.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { zoneDefault, type ZoneDispatch } from "./rules.ts";
import { clock, comebackText, overviewOf, whatWillHappen } from "./whatWillHappen.ts";
import { en } from "../i18n/en.ts";
import { sv } from "../i18n/sv.ts";
import { fr } from "../i18n/fr.ts";

const src = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
const base = zoneDefault("Z001");
const zone = (patch: Partial<ZoneDispatch> = {}): ZoneDispatch => ({ ...base, ...patch });

test("What will happen follows the server steps (Exclusive 3 × 15 s, widen then Radar; Radar widen then Exclusive)", () => {
  const z = zone({ start: { mode: "exclusive", nearKm: 2 }, exclusive: { ...base.exclusive, on: true, drivers: 3, seconds: 15, then: "widen_then_radar", steps: undefined }, radar: { ...base.radar, on: true, drivers: 5, seconds: 15, then: "widen_then_exclusive", steps: undefined }, radius: { ...base.radius, steps: [3, 5, 8] } });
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

test("both modes off: no offers go out, in the overview and in the timeline", () => {
  const z = zone({ radar: { ...base.radar, on: false }, exclusive: { ...base.exclusive, on: false } });
  assert.deepEqual(overviewOf(z), [{ key: "Radar and Exclusive are off: no offers go out" }]);
  assert.equal(whatWillHappen(z).length, 1);
  assert.equal(whatWillHappen(z)[0]!.kind, "end");
});

test("the overview ends with the come-back sentence (main's ComebackCard values) and the ask limit", () => {
  const z = zone({ reoffer: { afterExclusive: true, afterRadar: false, as: "radar", othersFirst: { on: true, drivers: 2 }, waitSeconds: 30 } });
  assert.deepEqual(comebackText(z), { key: "Drivers who said no to an Exclusive come back on Radar after {0} other drivers and {1} s", args: [2, 30] });
  const chips = overviewOf(z);
  assert.ok(chips.some((c) => c.key === "Max {0} times per driver" && c.args?.[0] === z.reaskLimit));
  assert.deepEqual(chips[chips.findIndex((c) => c.key === "Max {0} times per driver") - 1], comebackText(z));
  assert.equal(comebackText(zone({ reoffer: { ...base.reoffer, afterExclusive: false, afterRadar: false } })).key, "Drivers who said no never get it again");
});

test("the no-driver-nearby step sits in time order", () => {
  const z = zone({ noDriverNearby: { ...base.noDriverNearby, on: true, afterSec: 60 } });
  const times = whatWillHappen(z).map((s) => s.atSec).filter((t): t is number => t !== null);
  assert.deepEqual(times, [...times].sort((a, b) => a - b));
  assert.ok(whatWillHappen(z).some((s) => s.kind === "nearby" && s.atSec === 60));
});

test("clock writes m:ss", () => {
  assert.equal(clock(0), "0:00");
  assert.equal(clock(135), "2:15");
});

test("every text has en, sv and fr words, for every comeback combination and start mode", () => {
  const variants: ZoneDispatch[] = [];
  for (const afterExclusive of [true, false]) for (const afterRadar of [true, false]) for (const as of ["either", "exclusive", "radar"] as const)
    for (const othersFirst of [{ on: false, drivers: 2 }, { on: true, drivers: 3 }]) for (const waitSeconds of [0, 45])
      variants.push(zone({ reoffer: { afterExclusive, afterRadar, as, othersFirst, waitSeconds } }));
  for (const mode of ["auto", "radar", "exclusive", "both", "byDistance"] as const) variants.push(zone({ start: { mode, nearKm: 2 } }));
  variants.push(zone({ radar: { ...base.radar, on: false } }), zone({ exclusive: { ...base.exclusive, on: false } }), zone({ noDriverNearby: { ...base.noDriverNearby, on: true } }));
  const keys = new Set<string>(["Overview", "What will happen", "end", "What is on in this zone now, in one line.", "Computed from this zone's values now, if every driver lets the offer pass. Changes here update it at once."]);
  for (const z of variants) for (const t of [...overviewOf(z), ...whatWillHappen(z).flatMap((s) => [s.title, s.detail])]) keys.add(t.key);
  for (const key of keys) {
    assert.ok(key in en, `en: ${key}`);
    assert.ok((sv as Record<string, string>)[key], `sv: ${key}`);
    assert.ok((fr as Record<string, string>)[key], `fr: ${key}`);
  }
});

test("Radar and Exclusive tabs show Overview and What will happen above the start order; Coming back stays main's card", () => {
  const sections = src("./OfferSections.tsx");
  for (const tab of ["RadarRules", "ExclusiveRules"]) {
    const body = sections.slice(sections.indexOf(`export function ${tab}`));
    const start = body.indexOf("<StartOrderCard");
    assert.ok(body.indexOf("<OverviewCard") > -1 && body.indexOf("<OverviewCard") < start, tab);
    assert.ok(body.indexOf("<WhatWillHappenCard") > -1 && body.indexOf("<WhatWillHappenCard") < start, tab);
  }
  assert.equal((sections.match(/<ComebackCard /g) ?? []).length, 1);
  assert.match(src("./OverviewCards.tsx"), /data-testid="dispatch-timeline"/);
});

/**
 * Supervisor NO on 599906cb (leading 03:55): since 22 December a live ride with no driver ends by itself after
 * searchStopAfterMin (contract.json#dispatch.searchStop, default 15, per zone); a booked ride stops
 * noDriverStopAfterMin after its pickup time. The timeline shows no step at or after that end ("No driver nearby"
 * included, rules/searchStop.ts nearbyNeverShown), ends with the real end, and says the start can differ.
 */
const END = "A live ride with no driver ends by itself after {0} min, no fee. A booked ride stops {1} min after its pickup time.";
const START_CAN_DIFFER = "When it is busy, at a set hour, or with a choice made in Live, the search can start differently.";

for (const minutes of [5, 15]) {
  test(`the search ends after ${minutes} min: the last line says so and nothing is shown at or after it`, () => {
    const z = zone({ searchStopAfterMin: minutes, noDriverNearby: { ...base.noDriverNearby, on: true, afterSec: 300 }, reservation: { ...base.reservation, booking: { ...base.reservation.booking, noDriverStopAfterMin: 20 } } });
    const steps = whatWillHappen(z);
    const end = steps.at(-1)!;
    assert.deepEqual([end.kind, end.atSec, end.title.key, end.detail], ["end", minutes * 60, "End of the search", { key: END, args: [minutes, 20] }]);
    for (const step of steps.slice(0, -1)) assert.ok(step.atSec !== null && step.atSec < minutes * 60, `${step.title.key} at ${step.atSec}`);
    assert.equal(steps.some((s) => s.kind === "nearby"), minutes === 15, "No driver nearby at 5:00 shows only before the end");
  });
}

test("the end line and the start-can-differ sentence have en, sv and fr", () => {
  const want = {
    [END]: ["En resa nu utan förare avslutas av sig själv efter {0} min, utan avgift. En bokad resa avslutas {1} min efter upphämtningstiden.", "Une course immédiate sans chauffeur se termine d’elle-même après {0} min, sans frais. Une course programmée s’arrête {1} min après l’heure de prise en charge."],
  } as Record<string, [string, string]>;
  assert.ok(END in en && START_CAN_DIFFER in en);
  assert.deepEqual([(sv as Record<string, string>)[END], (fr as Record<string, string>)[END]], want[END]);
  assert.notEqual((sv as Record<string, string>)[START_CAN_DIFFER], START_CAN_DIFFER);
  assert.notEqual((fr as Record<string, string>)[START_CAN_DIFFER], START_CAN_DIFFER);
  assert.match(src("./OverviewCards.tsx"), /When it is busy, at a set hour, or with a choice made in Live, the search can start differently\./);
});

test("Overview: no \"No driver nearby\" chip at or after the search end (rules/searchStop.ts nearbyNeverShown)", () => {
  const chip = (searchStopAfterMin: number, afterSec: number) => overviewOf(zone({ searchStopAfterMin, noDriverNearby: { ...base.noDriverNearby, on: true, afterSec } })).some((c) => c.key === "No driver nearby after {0} min");
  assert.deepEqual([chip(5, 300), chip(5, 360), chip(15, 300), chip(5, 240)], [false, false, true, true]);
});
