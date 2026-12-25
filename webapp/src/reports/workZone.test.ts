import { test } from "node:test";
import assert from "node:assert/strict";
import { auditRow } from "../live/liveAdminApi.ts";
import type { AuditEntry } from "../live/types.ts";
import { adminSummaries, workEvents } from "./engine.ts";

/** Reports › Admin work reads the server's audit rows: contract 0.18.294 AuditEntry.zoneId (contract.json#auditZone). */
const entry = (over: Partial<AuditEntry> & { zoneId?: string }): AuditEntry => ({
  auditId: "9", at: "2026-12-25T10:00:00Z", actor: "admin", actorId: "adm_1", actorRole: "content", action: "config.publish", targetType: "config", targetId: "pricing", result: "committed", after: { version: 3 }, requestId: "9", ...over,
} as AuditEntry);
const eventOf = (over: Parameters<typeof entry>[0]) => workEvents([auditRow(entry(over))], [], [], (action) => action)[0];

test("an audit row with zoneId has that zone, on the row and in the work report", () => {
  assert.equal(auditRow(entry({ zoneId: "Z002" })).scope, "Z002");
  assert.equal(auditRow(entry({ zoneId: "Z002", after: { zoneId: "Z001" } })).scope, "Z002", "the server's own field comes first");
  assert.equal(eventOf({ zoneId: "Z002" })?.scope, "Z002");
});

test("a row without a zone is \"all\" in the work report and stays without a zone in the audit log; an older server's row keeps its zone from the change", () => {
  assert.equal(eventOf({})?.scope, "all");
  assert.equal(auditRow(entry({})).scope, "");
  assert.equal(auditRow(entry({ after: { zoneId: "Z001" } })).scope, "Z001");
  assert.equal(eventOf({ after: { zoneId: "Z001" } })?.scope, "Z001");
  assert.equal(auditRow(entry({ after: undefined })).scope, "");
});

test("the work report is about admins: a change made by the system is not listed; the role comes with the row", () => {
  assert.equal(eventOf({ actor: "system", actorId: "system", actorRole: undefined }), undefined);
  assert.equal(auditRow(entry({})).actorRole, "content");
  assert.ok(!("actorRole" in auditRow(entry({ actorRole: undefined }))), "an older row has no role, never a made-up one");
});

test("a change without a zone says so, and is counted apart; a change with a zone and the demo's \"all\" are not marked", () => {
  assert.equal(eventOf({})?.zoneUnknown, true);
  assert.ok(!eventOf({ zoneId: "Z001" })?.zoneUnknown);
  assert.ok(!eventOf({ zoneId: "standard-SE" })?.zoneUnknown);
  assert.ok(!workEvents([{ ...auditRow(entry({})), scope: "all" }], [], [], (action) => action)[0]?.zoneUnknown);
  const events = workEvents([auditRow(entry({})), auditRow(entry({ auditId: "10", zoneId: "Z001" }))], [], [], (action) => action);
  const day = Date.parse("2026-12-25T00:00:00Z");
  const [mine] = adminSummaries(events, [], day, day + 86_400_000, day + 86_400_000);
  assert.deepEqual([mine?.actions, mine?.zoneUnknown], [2, 1]);
});
