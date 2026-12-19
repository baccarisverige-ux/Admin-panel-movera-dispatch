/**
 * v0.18.226 (contract.json#documentNumbers.todo; owner 2026-12-16 "Ok do it so": no new card, a red tag + a filter
 * "Licence number missing" inside the Onboarding list). Rule 36: written before the code.
 */
import assert from "node:assert/strict";
import test from "node:test";
import { ApiError } from "../api/httpClient.ts";
import { licenceFilterRows, licenceTagged, licenceTodoState, type LicenceTodo } from "./onboardingLicence.ts";

const item = (driverId: string, fleetName = `Company ${driverId}`) => ({ kind: "licence_number_missing" as const, documentId: `doc_${driverId}`, documentType: "taxi_traffic_permit", driverId, fleetId: `flt_${driverId}`, fleetName, country: "SE" });
const ready = (items: ReturnType<typeof item>[], total = items.length): LicenceTodo => ({ kind: "ready", items, total });

test("the to-do answer: ready with items and total; 404 operation_not_enabled or any failure = off (page as today)", () => {
  assert.deepEqual(licenceTodoState({ items: [item("d1")], total: 1 }, null), ready([item("d1")]));
  assert.deepEqual(licenceTodoState(undefined, new ApiError(404, "x", { code: "not_found", reason: "operation_not_enabled" })), { kind: "off" });
  assert.deepEqual(licenceTodoState(undefined, new ApiError(503, "busy", { code: "unavailable" })), { kind: "off" });
  assert.deepEqual(licenceTodoState(undefined, null), { kind: "off" });
});

test("the tag: only accounts in the to-do answer; nothing while off", () => {
  const todo = ready([item("d1"), item("d3")]);
  assert.equal(licenceTagged(todo, "d1"), true);
  assert.equal(licenceTagged(todo, "d2"), false);
  assert.equal(licenceTagged({ kind: "off" }, "d1"), false);
});

test("the filter view: one row per to-do item in the server's order, the loaded account joined, a not-loaded one kept", () => {
  const accounts = [{ id: "d3", name: "Bo" }, { id: "d9", name: "Other" }];
  const rows = licenceFilterRows(ready([item("d1"), item("d3")], 2), accounts);
  assert.deepEqual(rows.rows.map((row) => [row.item.driverId, row.account?.name ?? null]), [["d1", null], ["d3", "Bo"]]);
  assert.equal(rows.shown, 2);
  assert.equal(rows.total, 2);
  assert.equal(rows.more, false);
  // The server caps at 500 items; total counts them all.
  const capped = licenceFilterRows(ready([item("d1")], 700), accounts);
  assert.equal(capped.more, true);
  assert.equal(capped.total, 700);
  assert.deepEqual(licenceFilterRows({ kind: "off" }, accounts).rows, []);
});
