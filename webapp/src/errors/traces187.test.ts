import assert from "node:assert/strict";
import test from "node:test";
import contract from "../../../contracts/contract.json" with { type: "json" };
import { en } from "../i18n/en.ts";
import { sv } from "../i18n/sv.ts";
import { fr } from "../i18n/fr.ts";
import { COMMANDS } from "../commands/registry.ts";
import { createDemoTraces, fieldsText, isAlarm, offsetText, settingProblem, timeline, TRACE_AREAS, TRACE_DEFAULTS, TRACE_REASONS, traceSwitchPath, tracesPath, type TraceArea } from "./traces.ts";

/**
 * Contract v0.18.193 (contract.json#diagnosticTrace; owner 2026-11-29 "I want bug log for each functionality of both
 * apps", a global on/off switch next to the per-person one): the admin Bug traces — list query, timeline filter and
 * order, the settings limits (keep days at most 30), the per-person switch (default 24 h), the commands and the sv/fr/en
 * texts. Rule 36: fails on main — there is no traces.ts, no admin.traces.* command and no c76 texts.
 */
const dt = (contract as unknown as { diagnosticTrace: { areas: Record<string, string[]>; triggers: Record<string, string>; texts: Record<string, { en: string; sv: string; fr: string }> } }).diagnosticTrace;

test("the areas and reasons are the contract's", () => {
  assert.deepEqual([...TRACE_AREAS], Object.keys(dt.areas));
  assert.deepEqual([...TRACE_REASONS], Object.keys(dt.triggers));
});

test("the list query sends only the set filters and never a non-id person", () => {
  assert.equal(tracesPath({}), "/admin/traces?limit=100");
  assert.equal(tracesPath({ app: "driver", reason: "suspicious", subjectId: " drv_1 " }), "/admin/traces?limit=100&app=driver&reason=suspicious&subjectId=drv_1");
  assert.equal(tracesPath({ subjectId: "anna@example.se" }), "/admin/traces?limit=100");
  assert.equal(traceSwitchPath("rider", "rdr_1"), "/admin/traces/switches/rider/rdr_1");
});

test("the timeline is in monotonic order and filters by area; alarms are marked", () => {
  const demo = createDemoTraces(() => Date.UTC(2026, 10, 29, 10));
  const trace = demo.get(demo.list({ reason: "suspicious" }).items[0]!.traceId);
  const all = timeline(trace.events, new Set());
  assert.equal(all.length, trace.events.length);
  assert.ok(all.every((e, i) => i === 0 || all[i - 1]!.m <= e.m));
  const sounds = timeline(trace.events, new Set<TraceArea>(["sound", "trace"]));
  assert.deepEqual(sounds.map((e) => `${e.a}.${e.n}`), ["sound.play", "sound.play", "sound.player_state", "trace.suspicious"]);
  assert.equal(trace.events.filter(isAlarm).length, 2);
  assert.equal(offsetText(1000, 1000), "+0 ms");
  assert.equal(offsetText(1000, 2141), "+1.1 s");
  assert.equal(fieldsText({ source: "tap", ms: 3 }), "source=tap · ms=3");
});

test("settings: defaults, limits (keep days 1-30), the global switch", () => {
  assert.deepEqual(TRACE_DEFAULTS, { enabled: true, apps: { rider: true, driver: true, admin: true }, keepDays: 30, everyMinutes: 10, defaultHours: 24 });
  assert.equal(settingProblem("keepDays", 31), true);
  assert.equal(settingProblem("keepDays", 0), true);
  assert.equal(settingProblem("keepDays", 7), false);
  assert.equal(settingProblem("everyMinutes", 61), true);
  assert.equal(settingProblem("defaultHours", 168), false);
  const demo = createDemoTraces();
  assert.equal(demo.putSettings({ enabled: false }).enabled, false);
  assert.equal(demo.settings().keepDays, 30);
  assert.deepEqual(demo.putSettings({ apps: { admin: false } }).apps, { rider: true, driver: true, admin: false });
});

test("clear separation: each tab lists its own traces; a crash group opens its own bug log", () => {
  const demo = createDemoTraces();
  assert.deepEqual(demo.list({ app: "admin", reason: "error" }).items.map((i) => i.app), ["admin"]);
  assert.deepEqual(demo.list({ app: "driver", other: true }).items.map((i) => i.reason), ["suspicious"]);
  assert.deepEqual(demo.list({ app: "rider", other: true }).items, []);
  assert.deepEqual(demo.list({ app: "driver", errorId: "ERR-1001" }).items.map((i) => i.subjectId), ["drv_demo_2"]);
  assert.equal(tracesPath({ app: "driver", errorId: "ERR-1001" }), "/admin/traces?limit=100&app=driver&errorId=ERR-1001");
  assert.equal(tracesPath({ app: "rider", other: true }), "/admin/traces?limit=100&app=rider&other=true");
});

test("the per-person switch is on for the default hours, then off", () => {
  const now = Date.UTC(2026, 10, 29, 10);
  const demo = createDemoTraces(() => now);
  assert.deepEqual(demo.switchOf("driver", "drv_1"), { actor: "driver", subjectId: "drv_1", on: false, until: null });
  assert.equal(demo.switchOn("driver", "drv_1").until, "2026-11-30T10:00:00.000Z");
  assert.equal(demo.switchOff("driver", "drv_1").on, false);
});

test("the two new commands need settings.publish", () => {
  for (const id of ["admin.traces.settings", "admin.traces.switch"]) {
    const command = COMMANDS.find((c) => c.id === id);
    assert.equal(command?.permission, "settings.publish", id);
  }
});

test("the contract texts are in sv, fr and en", () => {
  const pairs: [string, string][] = [
    ["Bug traces", "adminTraces"],
    ["Bug traces on", "adminTraceGlobal"],
    ["Trace this person", "adminTracePerson"],
    ["Keep traces (days)", "adminTraceKeepDays"],
    ["Send every N minutes", "adminTraceEvery"],
    ["On for (hours)", "adminTraceHours"],
  ];
  for (const [key, id] of pairs) {
    const t = dt.texts[id]!;
    assert.equal((en as Record<string, string>)[key], t.en, key);
    assert.equal((sv as Record<string, string>)[key], t.sv, key);
    assert.equal((fr as Record<string, string>)[key], t.fr, key);
  }
  assert.equal((sv as Record<string, string>)["On until {0}"], "På till {0}");
});
