import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { ApiError } from "../api/httpClient.ts";
import type { LiveClient } from "./session.ts";
import {
  CARD_DEBT_RETRY_DEFAULTS, KIND_LABEL, RESULT_LABEL, STATUS_LABEL, cardDebtRetryOf, cardDebtRetryProblem, cardDebtsOf, disputeAttempt, disputeErrorText, disputePath, reasonProblem, stopReasonText, triesText,
} from "./cardDebts.ts";

/**
 * v0.18.228 (contract.json#debtWallet.admin / disputed / settings; P3 step 7): the admin panel reads the card debts'
 * tries, stop reason, dispute and shown balance and the negative balances, pauses / resumes a debt with a reason, and
 * edits RiderAppConfig.cardDebtRetry. Fails before this change: no cardDebts module.
 */
const SEK = (amountMinor: number) => ({ amountMinor, currency: "SEK" });
const EUR = (amountMinor: number) => ({ amountMinor, currency: "EUR" });
const OPENAPI = readFileSync(new URL("../../../contracts/openapi.yaml", import.meta.url), "utf8");
const CONTRACT = JSON.parse(readFileSync(new URL("../../../contracts/contract.json", import.meta.url), "utf8")) as { version: string; debtWallet: Record<string, unknown> };

const NEW_SERVER = {
  debts: [
    {
      tripId: "trp_1", riderId: "rdr_1", amount: SEK(700), status: "next_payment", retries: 0, nextRetryAt: null, createdAt: "2026-12-14T08:00:00Z", paidAt: null,
      tries: [
        { n: 1, kind: "daily", result: "declined", declineCode: "insufficient_funds", adviceCode: null, paymentMethodLast4: "4242", at: "2026-12-15T08:00:00Z" },
        { n: 2, kind: "next_ride", result: "declined", declineCode: "generic_decline", adviceCode: "do_not_try_again", paymentMethodLast4: "4242", at: "2026-12-16T08:00:00Z" },
      ],
      maxTries: 8, stopReason: "do_not_try_again", disputedReason: null, shownBalance: SEK(-600),
    },
    { tripId: "trp_2", riderId: "rdr_1", amount: SEK(300), status: "disputed", retries: 0, nextRetryAt: null, createdAt: "2026-12-14T09:00:00Z", paidAt: null, tries: [], maxTries: 8, stopReason: null, disputedReason: "rider objects", shownBalance: SEK(-600) },
    { tripId: "trp_bad", riderId: "rdr_1", amount: "lots", status: "open" },
  ],
  negativeBalances: [
    { riderId: "rdr_1", currency: "SEK", realBalance: SEK(100), cardDebt: SEK(700), disputed: SEK(300), shownBalance: SEK(-600), oldestAt: "2026-12-14T08:00:00Z" },
    { riderId: "rdr_2", currency: "EUR", realBalance: EUR(0), cardDebt: EUR(1500), disputed: EUR(0), shownBalance: EUR(-1500), oldestAt: "2026-12-13T08:00:00Z" },
    { riderId: "rdr_3", currency: "SEK", realBalance: SEK(0), cardDebt: EUR(5), disputed: SEK(0), shownBalance: SEK(-5), oldestAt: "x" },
  ],
};

test("the contract copy is 0.18.228 and has what this page reads", () => {
  assert.equal(CONTRACT.version, "0.18.228");
  for (const needle of ["/admin/payments/card-debts/{tripId}/dispute:", "    CardDebtTry:", "    CardDebtDisputeCommand:", "    CardDebtRetrySettings:", "negativeBalances:"]) assert.ok(OPENAPI.includes(needle), needle);
  assert.match(String(CONTRACT.debtWallet["disputed"]), /finance\.edit/);
});

test("parser: the new fields; one bad row left out; each negative balance in its own currency, a mixed-currency row left out", () => {
  const p = cardDebtsOf(NEW_SERVER);
  assert.equal(p.serverHasTries, true);
  assert.deepEqual(p.debts.map((d) => [d.tripId, d.status, d.triesCount, d.maxTries, d.stopReason, d.disputedReason]), [["trp_1", "next_payment", 2, 8, "do_not_try_again", null], ["trp_2", "disputed", 0, 8, null, "rider objects"]]);
  assert.equal(p.debts[0]!.lastTryAt, "2026-12-16T08:00:00Z");
  assert.deepEqual(p.debts[0]!.tries[1], { n: 2, kind: "next_ride", result: "declined", declineCode: "generic_decline", adviceCode: "do_not_try_again", last4: "4242", at: "2026-12-16T08:00:00Z" });
  assert.deepEqual(p.debts[0]!.shownBalance, SEK(-600));
  assert.deepEqual(p.negativeBalances.map((n) => [n.riderId, n.currency, n.shownBalance.amountMinor]), [["rdr_1", "SEK", -600], ["rdr_2", "EUR", -1500]]);
});

test("parser: an older server (no tries / negativeBalances) = no new columns, no crash; garbage = empty", () => {
  const old = cardDebtsOf({ debts: [{ tripId: "trp_1", riderId: "rdr_1", amount: SEK(700), status: "open", retries: 1, nextRetryAt: null, createdAt: "2026-12-14T08:00:00Z", paidAt: null }], disputes: [] });
  assert.equal(old.serverHasTries, false);
  assert.deepEqual(old.negativeBalances, []);
  assert.deepEqual(old.debts.map((d) => [d.tripId, d.triesCount, d.maxTries, d.shownBalance]), [["trp_1", null, null, null]]);
  for (const junk of [null, 42, "x", { debts: "no" }, { debts: [null, 1] }]) assert.deepEqual(cardDebtsOf(junk), { debts: [], negativeBalances: [], serverHasTries: false });
});

test("wording: statuses, tries, stop reasons, kinds, results", () => {
  assert.deepEqual(STATUS_LABEL, { open: "Open: daily tries running", next_payment: "Waiting: next ride or Pay now", disputed: "Disputed: paused", paid: "Paid", waived: "Waived" });
  assert.equal(triesText(3, 8), "3 of 8");
  assert.equal(triesText(null, null), "—");
  assert.equal(stopReasonText(null), "—");
  assert.equal(stopReasonText("max_tries"), "Max tries used");
  assert.equal(stopReasonText("authentication_required"), "The bank asks the rider");
  assert.equal(stopReasonText("authentication_not_handled"), "The bank asks the rider");
  assert.equal(stopReasonText("lost_card"), "Card stopped: lost_card");
  assert.deepEqual(KIND_LABEL, { daily: "Daily", next_ride: "Next ride", pay_now: "Pay now" });
  assert.deepEqual(RESULT_LABEL, { paid: "Paid", declined: "Declined", action_required: "Bank asks the rider" });
});

test("dispute: reason 3-500 (trimmed); one Idempotency-Key per confirm, the same on its retry; the body the server takes", async () => {
  assert.equal(reasonProblem("  ab "), "Write a reason (3 to 500 characters).");
  assert.equal(reasonProblem("x".repeat(501)), "Write a reason (3 to 500 characters).");
  assert.equal(reasonProblem("  checked  "), null);
  assert.equal(disputePath("trp 1/x"), "/admin/payments/card-debts/trp%201%2Fx/dispute");
  const sent: Array<{ path: string; init: { method?: string; body?: string; idempotencyKey?: string } }> = [];
  let fail = true;
  const client = {
    json: async (path: string, init: { method?: string; body?: string; idempotencyKey?: string }) => {
      sent.push({ path, init });
      if (fail) {
        fail = false;
        throw new ApiError(503, "busy", { code: "unavailable", reason: null });
      }
      return { tripId: "trp_1", status: "disputed" };
    },
  } as unknown as LiveClient;
  const attempt = disputeAttempt("trp_1", true, "  rider objects ");
  await assert.rejects(attempt.send(client));
  await attempt.send(client);
  assert.equal(sent.length, 2);
  assert.equal(sent[0]!.init.idempotencyKey, sent[1]!.init.idempotencyKey);
  assert.equal(sent[0]!.init.method, "POST");
  assert.deepEqual(JSON.parse(sent[0]!.init.body!), { disputed: true, reason: "rider objects" });
  const other = disputeAttempt("trp_1", false, "checked");
  await other.send(client);
  assert.notEqual(sent[2]!.init.idempotencyKey, sent[0]!.init.idempotencyKey);
  await assert.rejects(disputeAttempt("trp_1", true, "no").send(client), /3 to 500/);
});

test("dispute: the server's errors in words", () => {
  assert.equal(disputeErrorText(new ApiError(409, "x", { code: "conflict", reason: "card_job_running" })), "A payment is being made right now. Try again in a moment.");
  assert.equal(disputeErrorText(new ApiError(409, "x", { code: "conflict", reason: "card_debt_not_open" })), "This debt is already paid or waived.");
  assert.equal(disputeErrorText(new ApiError(404, "x", { code: "not_found", reason: "card_debt_not_found" })), "This debt was not found (or it is in a zone you do not cover).");
  assert.equal(disputeErrorText(new ApiError(403, "No.", { code: "forbidden" })), "Your role cannot do this.");
  assert.equal(disputeErrorText(new Error("boom")), "boom");
});

test("settings: defaults when missing; the server's rules mirrored; the document shape", () => {
  assert.deepEqual(CARD_DEBT_RETRY_DEFAULTS, { enabled: true, triesPerDay: 1, maxTries: 8 });
  assert.deepEqual(cardDebtRetryOf(undefined), { enabled: true, triesPerDay: 1, maxTries: 8 });
  assert.deepEqual(cardDebtRetryOf({ enabled: false, triesPerDay: 2 }), { enabled: false, triesPerDay: 2, maxTries: 8 });
  assert.deepEqual(cardDebtRetryOf({ triesPerDay: 9, maxTries: "x" }), { enabled: true, triesPerDay: 1, maxTries: 8 });
  for (const bad of [{ triesPerDay: 0 }, { triesPerDay: 4 }, { triesPerDay: 1.5 }, { maxTries: 0 }, { maxTries: 9 }]) {
    assert.notEqual(cardDebtRetryProblem({ ...CARD_DEBT_RETRY_DEFAULTS, ...bad }), null, JSON.stringify(bad));
  }
  assert.equal(cardDebtRetryProblem({ enabled: false, triesPerDay: 3, maxTries: 1 }), null);
  assert.equal(cardDebtRetryProblem({ ...CARD_DEBT_RETRY_DEFAULTS, enabled: "yes" as never }), "Card debt retries: on or off.");
});

test("no 'secure and encrypted' wording; no e-mail address in this page's texts", () => {
  const code = readFileSync(new URL("./cardDebts.ts", import.meta.url), "utf8");
  assert.doesNotMatch(code, /secure and encrypted/i);
  assert.doesNotMatch(code, /[\w.+-]+@[\w-]+\.[\w.]+/);
});
