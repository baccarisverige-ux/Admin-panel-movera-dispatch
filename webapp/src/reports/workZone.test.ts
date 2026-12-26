import { test } from "node:test";
import assert from "node:assert/strict";
import { auditRow } from "../live/liveAdminApi.ts";
import type { AuditEntry } from "../live/types.ts";
import * as engine from "./engine.ts";
import { adminSummaries, sectionOf, workEvents, type WorkEvent } from "./engine.ts";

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

test("the section is the first word of a server action, and the word after \"admin.\" of a panel command", () => {
  assert.deepEqual(["config.publish", "trip.refund", "ticket.reply", "legal.publish", "rider_group.update", "admin.role"].map(sectionOf), ["Settings", "Trips", "Tickets", "Legal", "Rider groups", "Team"]);
  assert.equal(sectionOf("card_debt.dispute"), "Card debt", "a section without a label reads as words");
  assert.deepEqual(["admin.dispatch.publish", "admin.config.saveCountry", "admin.ticket.solve"].map(sectionOf), ["Dispatch", "Settings", "Ticket"], "the panel's own commands read as before");
});

test("a zone that is no longer in the zone list: under its country when the id names it, else in every country with the mark", () => {
  type Shown = (events: readonly WorkEvent[], view: { country: string; shown: ReadonlySet<string>; known: ReadonlySet<string> | null; picked: boolean }) => WorkEvent[];
  const ofCountry = (engine as unknown as { eventsOfCountry?: Shown }).eventsOfCountry;
  assert.ok(ofCountry, "the report picks the changes of one country");
  const events = ["Z001", "FR-OLD", "Z099", "FR-PC", "standard-FR"].map((zoneId, index) => workEvents([auditRow(entry({ auditId: zoneId, zoneId, at: `2026-12-25T1${index}:00:00Z` }))], [], [], (action) => action)[0]!);
  const known = new Set(["Z001", "FR-PC"]);
  const list = (country: string, shown: string[], over: { known?: Set<string> | null; picked?: boolean } = {}) =>
    ofCountry(events, { country, shown: new Set(shown), known, picked: false, ...over }).map((event) => `${event.id}${event.zoneUnknown ? " marked" : ""}`);
  assert.deepEqual(list("SE", ["Z001"]), ["Z001", "Z099 marked"]);
  assert.deepEqual(list("FR", ["FR-PC"]), ["FR-OLD", "Z099 marked", "FR-PC", "standard-FR"]);
  assert.deepEqual(list("FR", [], { picked: true }), ["standard-FR"], "one zone picked in the top bar: it is not that zone");
  assert.deepEqual(list("SE", ["Z001"], { known: null }), ["Z001"], "no zone list yet: nothing is guessed");
});

test("a change of a zone's dispatch switch has the words of its command, in every language, and stands under Dispatch", async () => {
  const { auditActionText, auditValueText } = await import("../live/format.ts");
  const { registerDictionary, setLanguage } = await import("../i18n/core.ts");
  registerDictionary("sv", (await import("../i18n/sv.ts")).sv);
  registerDictionary("fr", (await import("../i18n/fr.ts")).fr);
  const words = { en: "Pause a zone or switch its mode", sv: "Pausa en zon eller byt dess läge", fr: "Mettre une zone en pause ou changer son mode" } as const;
  try {
    for (const code of ["en", "sv", "fr"] as const) {
      setLanguage(code);
      assert.equal(auditActionText("dispatch.control"), words[code]);
    }
  } finally {
    setLanguage("en");
  }
  assert.equal(sectionOf("dispatch.control"), "Dispatch");
  const row = auditRow(entry({ action: "dispatch.control", targetType: "zone", targetId: "Z001", zoneId: "Z001", reason: "Few drivers", after: { paused: false, mode: "radar", note: "Few drivers" } }));
  assert.equal(row.reason, "Few drivers");
  assert.match(auditValueText(row.after), /mode: radar/);
});
