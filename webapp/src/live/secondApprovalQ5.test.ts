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

/** A7 (v0.18.226 P1 step 4): the palette commands, the fee refund and the payouts runner never say done for a 202. */
const heldClient = (answer: unknown) => {
  const posts: Array<{ path: string; body: unknown }> = [];
  const trip = { tripId: "trp_1", version: 7, status: "completed", fare: { amountMinor: 250_000, currency: "SEK" }, zoneId: "SE-STO" };
  const client = {
    baseUrl: "https://api.example.test",
    state: () => ({ accessToken: "a" }),
    admin: () => ({ adminId: "adm_1" }),
    subscribe: () => () => undefined,
    json: async () => trip,
    post: async (path: string, body: unknown) => { posts.push({ path, body }); return answer; },
    put: async () => ({}),
    del: async () => ({}),
  } as unknown as LiveClient;
  return { client, posts };
};
const HELD = { status: "pending_approval", approvalId: "apr_1" };

test("A7: palette refund and mark-paid answer pending_approval on a 202, done otherwise", async () => {
  const { createLiveAdminApi } = await import("./liveAdminApi.ts");
  for (const [action, doneText] of [["admin.trip.refund", "Refunded."], ["admin.refund.markPaid", "Marked as paid."]] as const) {
    const held = await createLiveAdminApi(heldClient(HELD).client).command({ before: "", after: "", action, targetId: "trp_1", reason: "Long way", patch: { reasonCode: "goodwill" } });
    assert.equal(held.status, "pending_approval", action);
    assert.equal(held.message, "Waiting for a second admin to approve.");
    const made = await createLiveAdminApi(heldClient({ refundId: "RF1", status: "done" }).client).command({ before: "", after: "", action, targetId: "trp_1", reason: "Long way", patch: { reasonCode: "goodwill" } });
    assert.equal(made.status, "committed", action);
    assert.equal(made.message, doneText);
  }
});

test("A7: fee refund — 202 gives the waiting text, not the done text; secondFactor is sent only when given", async () => {
  const { refundFeePayment } = await import("./stripeFeePayments.ts");
  const done = "Refund sent. The money goes back to the card.";
  const held = heldClient(HELD);
  assert.equal(sa.refundAnswerText(await refundFeePayment(held.client, "rd_1", "trp_1", "twice"), done), "Over the limit: waiting for a second admin.");
  assert.deepEqual(held.posts[0]!.body, { approvalAware: true, reason: "twice" });
  const made = heldClient({ refunded: true });
  assert.equal(sa.refundAnswerText(await refundFeePayment(made.client, "rd_1", "trp_1", "twice", { totpCode: "123456" }), done), done);
  assert.deepEqual(made.posts[0]!.body, { approvalAware: true, reason: "twice", secondFactor: { totpCode: "123456" } });
});

test("A7: payouts runner — a held answer carries its own notice; a done answer none", () => {
  assert.equal(sa.heldNoticeOf(sa.heldMark(HELD)), "Over the limit: waiting for a second admin.");
  assert.equal(sa.heldNoticeOf(sa.heldMark({ refundId: "RF9", payoutStatus: "paid" })), null);
  assert.equal(sa.heldNoticeOf(undefined), null);
});

test("A7: a 403 second_factor_required / totp_not_enrolled reads as what to do, never 'Your role cannot do that.'", async () => {
  const { errorText } = await import("./format.ts");
  assert.equal(errorText(new ApiError(403, "x", { code: "forbidden", reason: "second_factor_required" })), "This amount is over the limit. Enter your two-step sign-in code to approve it yourself.");
  assert.equal(errorText(new ApiError(403, "x", { code: "forbidden", reason: "totp_not_enrolled" })), "Set up two-step sign-in to approve amounts over the limit.");
  assert.equal(errorText(new ApiError(403, "x", { code: "forbidden" })), "Your role cannot do that.");
});

/** Step 5 (v0.18.226 finish.refund.reasons, Fable Q3): who carries the money is always a person's pick. */
test("step 5: the palette refund without a reasonCode sends NOTHING and says to use the trip page; with one it sends it", async () => {
  const { createLiveAdminApi } = await import("./liveAdminApi.ts");
  const none = heldClient({ refundId: "RF1", status: "done" });
  await assert.rejects(createLiveAdminApi(none.client).command({ before: "", after: "", action: "admin.trip.refund", targetId: "trp_1", reason: "Long way" }), (error: unknown) => error instanceof ApiError && error.message === "Pick who carries the refund on the trip page.");
  await assert.rejects(createLiveAdminApi(none.client).command({ before: "", after: "", action: "admin.trip.refund", targetId: "trp_1", reason: "Long way", patch: { reasonCode: "nobody" } }));
  assert.deepEqual(none.posts, []);
  const picked = heldClient({ refundId: "RF1", status: "done" });
  await createLiveAdminApi(picked.client).command({ before: "", after: "", action: "admin.trip.refund", targetId: "trp_1", reason: "Long way", patch: { reasonCode: "driver_fault" } });
  assert.deepEqual(picked.posts[0]!.body, { approvalAware: true, expectedVersion: 7, amount: { amountMinor: 250_000, currency: "SEK" }, reason: "Long way", reasonCode: "driver_fault" });
});

test("step 5: the queue reads the reason; the errors read as what happened", async () => {
  assert.equal(sa.approvalItemOf({ approvalId: "apr_1", action: "trip.refund", status: "pending_approval", reasonCode: "driver_fault" })!.reasonCode, "driver_fault");
  assert.equal(sa.approvalItemOf({ approvalId: "apr_1", action: "trip.refund", status: "pending_approval", reasonCode: "x" })!.reasonCode, undefined);
  const { errorText } = await import("./format.ts");
  assert.equal(errorText(new ApiError(409, "x", { code: "conflict", reason: "trip_disputed" })), "The bank is handling a dispute for this ride. Refund after it is decided.");
  assert.equal(errorText(new ApiError(400, "x", { code: "invalid_request", reason: "reason_conflict" })), "The reason and \"take from the driver\" do not match.");
  for (const [dict, key] of [[sv, "The bank is handling a dispute for this ride. Refund after it is decided."], [fr, "The bank is handling a dispute for this ride. Refund after it is decided."]] as const) assert.ok((dict as Record<string, string>)[key]);
});

test("a decision says what the server answered: a request it rejected at Approve is never said as approved", async () => {
  const { createLiveAdminApi } = await import("./liveAdminApi.ts");
  for (const [action, status, text] of [["approve", "rejected", "Not approved: it changed since it was asked. The requester must ask again."], ["approve", "approved", "Approved."], ["reject", "rejected", "Rejected."]] as const) {
    const { client } = heldClient({ approvalId: "apr_1", action: "money.payout_create", status, ...(status === "rejected" ? { decisionNote: action === "approve" ? "payout_changed: The payout changed since it was asked. Ask again." : "no" } : {}) });
    const said = await createLiveAdminApi(client).command({ before: "", after: "", action: `admin.approval.${action}`, targetId: "apr_1", reason: "checked" });
    assert.equal(said.message, text, `${action} answered ${status}`);
  }
});

test("a waiting fee refund the server ended because its payment changed: the same sentence for who decides and who asked, never the server's own line", () => {
  const line = "refund_changed: fee_payment T9 amount 20000 to 15000";
  const sentence = "Not approved: it changed since it was asked. The requester must ask again.";
  assert.equal(sa.decidedText({ status: "rejected", decisionNote: line }), sentence);
  assert.equal(sa.decisionNoteText(line), sentence);
  assert.equal(sa.decisionNoteText("refund_changed:"), sentence, "also without a line after the word");
  // As before: the payout's and the run's own sentence, and a colleague's note as written, also when it speaks of a change.
  assert.equal(sa.decisionNoteText("payout_changed: The payout changed since it was asked. Ask again."), "The payout changed since it was asked. Ask again.");
  assert.equal(sa.decisionNoteText("run_changed: The run changed since it was asked. Ask again."), "The run changed since it was asked. Ask again.");
  for (const note of ["no", "see refund_changed: ask me", "Refund changed"]) {
    assert.equal(sa.decisionNoteText(note), note);
    assert.equal(sa.decidedText({ status: "rejected", decisionNote: note }), "Rejected.");
  }
});
