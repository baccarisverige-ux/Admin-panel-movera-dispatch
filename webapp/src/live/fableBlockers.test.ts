import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

/**
 * Fable rounds 1-5 (route-eta-2026-12-01): every admin BLOCKER has a named regression test. This index fails if one
 * is renamed or deleted, so a blocker never loses its guard silently; the behaviour is asserted in the named test.
 */
const UNIT = "./tripLive.test.ts";
const E2E = "../../e2e/live-route-eta.spec.ts";
const BLOCKERS: Array<[string, string, string]> = [
  ["R1-1 trip page drew no booked line for list trips", E2E, "the server road lines are drawn"],
  ["R1-2 the e2e asserted nothing about lines", E2E, 'toHaveAttribute("data-drawn-path", "10")'],
  ["R4 Safety car at a made-up route fraction (live)", UNIT, "round 4: the Safety ride-check car in live mode is where the driver is, never a route fraction"],
  ["R4 along([]) put a car at [0, 0]", UNIT, "review round 3: along() never throws on an empty or one-point path"],
  ["R4 dashboard card aged the ETA differently", UNIT, "round 4: dashboard card and trip page age the ETA the same way (stop at the 120 s stale limit)"],
  ["R5 no car on the rider's position", UNIT, "round 5: live with no driver position: no car (never on the rider)"],
  ["R5 invented zone-centre position (live)", UNIT, "round 5: live case with no position: position unknown, no zone-centre point"],
  ["R5 dashboard card did not mark a stale ETA", UNIT, "round 5: the dashboard card marks a stale ETA"],
  ["E2E whole trip scenario (trip page)", E2E, "e2e trip scenario: road lines and the server ETA after every step"],
  ["E2E whole trip scenario (dashboard card)", UNIT, "e2e trip scenario (dashboard card): the server number aged after every ETA tick, marked stale past 120 s"],
];

for (const [blocker, file, title] of BLOCKERS) {
  test(blocker, () => {
    const src = readFileSync(new URL(file, import.meta.url), "utf8");
    const at = src.indexOf(title);
    assert.ok(at > -1, `${file} must keep: ${title}`);
    // Fable round 6: the named test runs (not .skip / .todo / { skip }) and asserts something.
    const line = src.slice(src.lastIndexOf("\n", at) + 1, src.indexOf("\n", at));
    assert.ok(!/\.(skip|todo|fixme)\(|\{\s*skip|test\.fail\(/.test(line), `${title}: not skipped`);
    const rest = src.slice(at);
    const next = rest.slice(1).search(/\n(test| {2}test|for \(const)[ (.]/);
    const body = next === -1 ? rest : rest.slice(0, next + 1);
    assert.ok(/\b(assert(\.\w+)?|expect(\.poll)?)\(/.test(body), `${title}: at least 1 assertion`);
  });
}
