import assert from "node:assert/strict";
import test from "node:test";
import * as sa from "./secondApproval.ts";
import { fr } from "../i18n/fr.ts";
import { sv } from "../i18n/sv.ts";

/**
 * Contract v0.18.319 (contract.json#adminApproval.moneyDirection): a waiting request says added or taken. The queue shows
 * it for add / take money with the words of the add / take form. Without the field (an older server) the line is unchanged.
 */
const VALUES = ["added", "taken"];
const item = (action: string, moneyDirection?: unknown) =>
  sa.approvalItemOf({ approvalId: "apr_1", action, targetType: "driver", targetId: "D1", status: "pending_approval", requestedBy: "A2", requestedAt: "2026-12-25T09:00:00Z", amount: { amountMinor: 250000, currency: "SEK" }, ...(moneyDirection === undefined ? {} : { moneyDirection }) })!;

test("the item keeps added / taken; anything else counts as not sent", () => {
  for (const way of VALUES) assert.equal(item("money.payout_adjustment", way).moneyDirection, way);
  for (const other of [undefined, null, "", "up", 1]) assert.equal("moneyDirection" in item("money.payout_adjustment", other), false);
});

test("add / take money: the words of the form, in en, sv and fr", () => {
  assert.equal(sa.directionLabel(item("money.payout_adjustment", "added")), "Add money (+)");
  assert.equal(sa.directionLabel(item("money.payout_adjustment", "taken")), "Take money (−)");
  assert.equal(sa.directionLabel(item("money.payout_adjustment")), null);
  for (const key of ["Add money (+)", "Take money (−)"]) assert.ok((fr as Record<string, string>)[key] && (sv as Record<string, string>)[key], key);
});

test("the two driver pay kinds show nothing yet: how it looks is not decided", () => {
  for (const action of ["money.driver_pay", "trip.adjust"]) for (const way of ["added", "taken"]) assert.equal(sa.directionLabel(item(action, way)), null);
});
