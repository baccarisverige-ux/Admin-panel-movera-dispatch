import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import contract from "../../../contracts/contract.json" with { type: "json" };
import { ROLE_PERMISSIONS, type Role } from "../auth/permissions.ts";
import { ACT_PERMISSION, mayActOnAlert } from "./act.ts";
import { en } from "../i18n/en.ts";
import { fr } from "../i18n/fr.ts";
import { sv } from "../i18n/sv.ts";
import { alertsFromServer, followsIncident, KINDS, type FoundAlert } from "./engine.ts";

// L-SUPPORT-ROLE-ALERT (contract.json#alertDesk.permissions): the server lets an admin act on an alert (take, solved,
// snooze, pass) only with the act permission of the alert's group, or alerts.manage. The panel showed the buttons to
// everyone who saw the alert, so the support role got a refusal on every click.
const DESK = contract.alertDesk as unknown as { kindGroups: Record<string, string>; permissions: { act: Record<string, string> } };

test("the act permission of every kind is the contract's", () => {
  for (const def of KINDS) assert.equal(ACT_PERMISSION[def.group], DESK.permissions.act[DESK.kindGroups[def.id]!], def.id);
  assert.equal(ACT_PERMISSION.rules, DESK.permissions.act["rules"]);
});

test("who may act on a support ticket alert today: the roles the server lets through, not the support role", () => {
  const allowed = (Object.keys(ROLE_PERMISSIONS) as Role[]).filter((role) => mayActOnAlert(role, "ticket_open"));
  const server = (Object.keys(ROLE_PERMISSIONS) as Role[]).filter((role) => ["*", "riders.block", "alerts.manage"].some((permission) => (ROLE_PERMISSIONS[role] as readonly string[]).includes(permission)));
  assert.deepEqual(allowed, server);
  assert.equal(allowed.includes("support"), false);
  assert.equal(allowed.includes("super"), true);
});

test("an alert rule, and a kind this panel does not know, need alerts.manage", () => {
  assert.equal(mayActOnAlert("super", "rule"), true);
  assert.equal(mayActOnAlert("support", "rule"), false);
});

test("the support ticket alert opens its own ticket, not only the list", () => {
  const found = { alertId: "ticket_open:tck_1.k1", kind: "ticket_open", level: "critical", title: "x", country: "SE", since: "2026-12-22T08:00:00Z", state: "open", ref: { ticketId: "tck_1" } } as unknown as FoundAlert;
  assert.equal(alertsFromServer([found], [])[0]!.path, "/tickets/tck_1");
  assert.equal(alertsFromServer([{ ...found, ref: {} } as FoundAlert], [])[0]!.path, "/support");
});

test("the incident kinds keep their own buttons (Incidents), the others ask mayActOnAlert", () => {
  assert.equal(followsIncident("sos"), true);
  assert.match(readFileSync(new URL("./AlertActions.tsx", import.meta.url), "utf8"), /mayActOnAlert\(agent\.role, alert\.kind\)/);
});

test("the solved words of a ticket: the new sentence, and the old one for an older server", () => {
  const words = (key: string) => [en, sv, fr].map((dictionary) => (dictionary as Record<string, string>)[key]);
  assert.deepEqual(words("Answered in Support {0}"), ["Answered in Support {0}", "Besvarad i Support {0}", "Réponse envoyée dans Support {0}"]);
  assert.deepEqual(words("Taken or answered in Support {0}"), ["Taken or answered in Support {0}", "Tagen eller besvarad i Support {0}", "Pris ou répondu dans Support {0}"]);
});
