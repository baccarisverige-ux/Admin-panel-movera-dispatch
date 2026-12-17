import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { ApiError } from "../api/httpClient.ts";
import { COMMANDS } from "../commands/registry.ts";
import { fr } from "../i18n/fr.ts";
import { sv } from "../i18n/sv.ts";
import * as sa from "./secondApproval.ts";
import type { LiveClient } from "./session.ts";

/**
 * v0.18.226 (contract.json#adminApproval; fix plan 13b, owner Q5 + P1 4a): Payments › Rules shows the second approver
 * setting (super admin: on / off, maximum per currency, reason + own code) and the approvals queue; a 202 answer is
 * "waiting for a second admin", never a done refund.
 */
const ROOT = new URL("../../../", import.meta.url);
const CONTRACT = JSON.parse(readFileSync(new URL("contracts/contract.json", ROOT), "utf8")) as { adminApproval: { setting: string; failClosed: string; errorTexts: Record<string, Record<string, string>> } };
const src = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
const fakeClient = (answer: unknown) => {
  const calls: Array<{ method: string; path: string; body?: unknown }> = [];
  const client = {
    json: async (path: string) => (calls.push({ method: "GET", path }), answer),
    post: async (path: string, body: unknown) => (calls.push({ method: "POST", path, body }), answer),
    put: async (path: string, body: unknown) => (calls.push({ method: "PUT", path, body }), answer),
  } as unknown as LiveClient;
  return { client, calls };
};

test("Q5: setting read, save in minor units with reason + code; a 202 is pending; queue items carry the amount", async () => {
  const setting = { on: true, maxMinor: { SEK: 200000, EUR: 18000 }, defaults: { on: true, maxMinor: { SEK: 200000, EUR: 18000 } } };
  assert.deepEqual(sa.approvalSettingOf(setting), setting);
  const a = fakeClient(setting);
  await assert.rejects(sa.saveApprovalSetting(a.client, true, { SEK: "2000" }, "x", "123456", sa.minorDigitsOf));
  await sa.saveApprovalSetting(a.client, true, { SEK: "2000", EUR: "180", TND: "600" }, "raise for winter", "123456", sa.minorDigitsOf);
  assert.deepEqual(a.calls.at(-1), { method: "PUT", path: "/admin/payments/second-approval", body: { on: true, maxMinor: { SEK: 200000, EUR: 18000, TND: 600000 }, reason: "raise for winter", totpCode: "123456" } });
  await assert.rejects(sa.saveApprovalSetting(a.client, true, { SEK: "0" }, "zero test", "123456", sa.minorDigitsOf));
  assert.deepEqual(sa.pendingOf({ status: "pending_approval", approvalId: "apr_1" }), { approvalId: "apr_1" });
  assert.equal(sa.pendingOf({ refundId: "r1" }), null);
  assert.deepEqual(sa.approvalItemOf({ approvalId: "apr_1", action: "trip.refund", status: "pending_approval", targetId: "trp_1", requestedBy: "A1", requestedAt: "2026-12-17T10:00:00Z", amount: { amountMinor: 250000, currency: "SEK" } })?.amount, { amountMinor: 250000, currency: "SEK" });
  const q = fakeClient(null);
  await sa.decide(q.client, "apr/1", "reject", " not agreed ");
  assert.deepEqual(q.calls, [{ method: "POST", path: "/admin/approvals/apr%2F1/reject", body: { note: "not agreed" } }]);
});

test("Q5: errors in en / sv / fr; the contract's texts match; mounted on Payments › Rules; commands registered", () => {
  for (const reason of ["second_factor_required", "own_request", "totp_not_enrolled"]) {
    const text = sa.approvalErrorText(new ApiError(403, "x", { code: "forbidden", reason, retryable: false }));
    assert.ok(text, reason);
    for (const dict of [sv, fr] as Array<Record<string, string>>) assert.ok(dict[text!], `${reason} sv/fr`);
  }
  assert.equal(sa.approvalErrorText(new ApiError(403, "x", { code: "forbidden", reason: "second_factor_required", retryable: false })), CONTRACT.adminApproval.errorTexts["second_factor_required"]!["en"]);
  assert.match(src("../pages/PaymentsPage.tsx"), /<LiveSecondApproval \/>/);
  assert.doesNotMatch(src("../pages/PaymentsPage.tsx"), /One admin is enough for every refund on live/);
  assert.match(CONTRACT.adminApproval.failClosed, /held at every amount/);
  for (const id of ["admin.server.secondApprovalSave", "admin.server.approvalApprove", "admin.server.approvalReject", "admin.server.selfApprove"]) assert.ok(COMMANDS.some((c) => c.id === id), id);
});
