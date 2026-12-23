import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { ADJUSTMENT_TYPES, adjustmentBody, adjustmentPath, driverPayoutsPath, minorOf } from "./payoutAdjustments.ts";
import { COMMANDS } from "../commands/registry.ts";
import { en } from "../i18n/en.ts";
import { fr } from "../i18n/fr.ts";
import { sv } from "../i18n/sv.ts";

/**
 * DRIVER-WALLET-PAYOUT-DETAILS (owner 2026-12-14): the driver page lists his weekly payouts with the server's lines and
 * "Add or take money" (+/−, reason, optional trip) after a confirm dialog; the money goes into his next payout.
 */
const UI = readFileSync(new URL("./LiveDriverPayouts.tsx", import.meta.url), "utf8");
const PAGE = readFileSync(new URL("../pages/DriverDetailPage.tsx", import.meta.url), "utf8");
const draft = { sign: "add" as const, amount: "50", currency: "SEK", type: "bonus" as const, reason: "Helgbonus", tripId: "" };

test("amount text → minor units; nothing above 0 or too many decimals is refused", () => {
  assert.equal(minorOf("12,50"), 1250);
  assert.equal(minorOf(" 1 200 "), 120000);
  assert.equal(minorOf("5.250", 3), 5250);
  for (const bad of ["", "0", "-5", "1,234", "abc", "1e3"]) assert.equal(minorOf(bad), null, bad);
});

test("add is positive, take is negative; the trip is sent only when typed", () => {
  assert.deepEqual(adjustmentBody(draft), { type: "bonus", amount: { amountMinor: 5000, currency: "SEK" }, reason: "Helgbonus" });
  assert.deepEqual(adjustmentBody({ ...draft, sign: "take", type: "dispute", amount: "30", tripId: " T12 " }), {
    type: "dispute", amount: { amountMinor: -3000, currency: "SEK" }, reason: "Helgbonus", tripId: "T12",
  });
});

test("a missing amount or reason is never sent", () => {
  assert.deepEqual(adjustmentBody({ ...draft, amount: "" }), { problem: "Type an amount above 0." });
  assert.deepEqual(adjustmentBody({ ...draft, reason: " a " }), { problem: "Write a reason (3 to 300 characters)." });
  assert.deepEqual(adjustmentBody({ ...draft, reason: "x".repeat(301) }), { problem: "Write a reason (3 to 300 characters)." });
});

test("paths and types match the contract draft", () => {
  assert.equal(adjustmentPath("D 1"), "/admin/drivers/D%201/payout-adjustments");
  assert.equal(driverPayoutsPath("D1"), "/admin/payouts?driverId=D1&limit=12");
  assert.deepEqual([...ADJUSTMENT_TYPES].sort(), ["bonus", "correction", "dispute"]);
});

test("the save goes through the confirm dialog, idempotent, finance.edit", () => {
  assert.match(UI, /<DecisionDialog[\s\S]*command="admin\.server\.payoutAdjustment"[\s\S]*onConfirm=\{send\}/);
  // Supervisor's NO on 2e842038: one kept key per driver's adjustment until the server answers (moneyKey.ts), also for the own-code path.
  assert.equal((UI.match(/moneyPost<unknown>\(live!\.client, `payout-adjustment:\$\{driverId\}`, adjustmentPath\(driverId\)/g) ?? []).length, 2);
  assert.doesNotMatch(UI, /client\.json<unknown>\(adjustmentPath/);
  assert.match(UI, /onClick=\{ask\}/);
  assert.doesNotMatch(UI, /onClick=\{send\}/);
  const command = COMMANDS.find((c) => c.id === "admin.server.payoutAdjustment");
  assert.equal(command?.permission, "finance.edit");
  assert.match(PAGE, /<LiveDriverPayouts driverId=\{driver\.id\}/);
});

test("every new text in en, sv and fr", () => {
  for (const key of ["Weekly payouts", "Add or take money", "Add money (+)", "Take money (−)", "Trip (optional)", "Dispute", "Correction", "Rides and tips"]) {
    assert.ok(key in en, key);
    assert.notEqual((sv as Record<string, string>)[key], undefined, `sv ${key}`);
    assert.notEqual((fr as Record<string, string>)[key], undefined, `fr ${key}`);
  }
  assert.equal((sv as Record<string, string>)["Add or take money"], "Lägg till eller dra pengar");
});
