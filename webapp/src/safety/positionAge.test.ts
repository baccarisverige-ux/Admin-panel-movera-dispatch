import assert from "node:assert/strict";
import test from "node:test";
import { incidentRecord } from "../live/incidents.ts";
import * as cases from "./cases.ts";
import { emptySafety } from "./ops.ts";

/**
 * An SOS case shows two positions: the phone that sent the SOS and the car. Each has its own age, so an old phone
 * position is never shown with the fresh age of the car (or the other way round).
 */
const NOW = Date.parse("2026-12-01T10:20:00Z");
const ago = (seconds: number) => new Date(NOW - seconds * 1000).toISOString();
const at = (phone: string | null | undefined, car: string | null | undefined) => {
  const point = { lat: 59.33, lng: 18.06 };
  const record = incidentRecord({
    incidentId: "i1", kind: "sos", status: "open", version: 1, raisedBy: "rider", zoneId: "Z001", openedAt: ago(1200), updatedAt: ago(1200),
    ...(phone === undefined ? {} : { position: { ...point, ...(phone ? { at: phone } : {}) } }),
    ...(car === undefined ? {} : { driverPosition: { ...point, ...(car ? { measuredAt: car } : {}) } }),
  } as never);
  return cases.positions(cases.caseOf(record, emptySafety(), cases.emptyIncidentOps(), NOW), NOW);
};
const parts = (phone: string | null | undefined, car: string | null | undefined, limit = 120) => cases.positionParts(at(phone, car), limit).map((part) => [part.id, part.text, part.late]);

test("phone 20 min old, car 5 s old: each has its own age, and only the phone is late", () => {
  const where = at(ago(1200), ago(5));
  assert.equal(where.phoneSecondsAgo, 1200);
  assert.equal(where.carSecondsAgo, 5);
  assert.equal(where.secondsAgo, 5, "the old field is kept");
  assert.deepEqual(parts(ago(1200), ago(5)), [["phone", "Phone position 20 min ago, older than 120 s: call to check", true], ["car", "car position 5 s ago", false]]);
});

test("car 20 min old, phone 5 s old: only the car is late", () => {
  assert.deepEqual(parts(ago(5), ago(1200)), [["phone", "Phone position 5 s ago", false], ["car", "car position 20 min ago, older than 120 s: call to check", true]]);
});

test("only a position that exists is named", () => {
  assert.deepEqual(parts(ago(30), undefined), [["phone", "Phone position 30 s ago", false]]);
  assert.deepEqual(parts(undefined, ago(30)), [["car", "Car position 30 s ago", false]]);
  assert.equal(at(undefined, ago(30)).phoneSecondsAgo, undefined);
});

test("seconds up to 90 s, then minutes; the zone's own limit decides late", () => {
  assert.equal(parts(ago(90), undefined)[0]![1], "Phone position 90 s ago");
  assert.equal(parts(ago(120), undefined)[0]![1], "Phone position 2 min ago");
  assert.equal(parts(ago(120), undefined)[0]![2], false);
  assert.equal(parts(ago(121), undefined)[0]![2], true);
  assert.equal(parts(ago(121), undefined, 300)[0]![2], false);
});

test("a position without a time is never shown as fresh", () => {
  assert.deepEqual(parts(null, ago(5)), [["phone", "Phone position: time not known, call to check", true], ["car", "car position 5 s ago", false]]);
});
