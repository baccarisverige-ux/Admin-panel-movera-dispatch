import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import contract from "../../../contracts/contract.json" with { type: "json" };
import { ROLE_PERMISSIONS, type Role } from "../auth/permissions.ts";
import { ACT_PERMISSION, mayActOnAlert } from "./act.ts";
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

// Contract 0.18.246 alertDesk.permissions.ticketOpen (server M12, live): an admin with support.reply may TAKE a
// ticket_open alert, nothing more; solve by hand, snooze and pass still need riders.block or alerts.manage.
test("0.18.246: the support role may take a support ticket alert, only take, and only that kind", async () => {
  const { mayOnlyTake } = await import("./act.ts");
  assert.equal(mayOnlyTake("support", "ticket_open"), true);
  assert.equal(mayActOnAlert("support", "ticket_open"), false, "solve, snooze and pass stay refused");
  assert.equal(mayOnlyTake("super", "ticket_open"), false, "a role that may act gets every button, not take only");
  for (const def of KINDS.filter((kind) => kind.id !== "ticket_open")) assert.equal(mayOnlyTake("support", def.id), false, def.id);
  const source = readFileSync(new URL("./AlertActions.tsx", import.meta.url), "utf8");
  assert.match(source, /const takeOnly = Boolean\(agent && mayOnlyTake\(agent\.role, alert\.kind\)\) && !alert\.owner;/);
});
