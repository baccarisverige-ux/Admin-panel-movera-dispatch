import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { ApiError } from "../api/httpClient.ts";
import type { LiveClient } from "./session.ts";
import {
  CARD_DEBT_RETRY_DEFAULTS, KIND_LABEL, RESULT_LABEL, STATUS_LABEL, canPauseDebt, canResumeDebt, debtNotOpen, cardDebtRetryOf, cardDebtRetryProblem, cardDebtStatusText, cardDebtsOf, disputeAttempt, disputeErrorText, disputePath, reasonProblem, stopReasonText, triesText,
  WRITTEN_OFF_REASON_LABEL, writtenOffByReason, writtenOffReasonText,
} from "./cardDebts.ts";
import { en } from "../i18n/en.ts";
import { sv } from "../i18n/sv.ts";
import { fr } from "../i18n/fr.ts";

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

test("the contract copy is 0.18.229 and has what this page reads", () => {
  assert.equal(CONTRACT.version, "0.18.336.1");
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
  assert.deepEqual(STATUS_LABEL, { open: "Open: daily tries running", next_payment: "Waiting: next ride or Pay now", disputed: "Disputed: paused", paid: "Paid", waived: "Waived", written_off: "Written off" });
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
        throw new ApiError(503, "busy", { code: "unavailable" });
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
  assert.equal(disputeErrorText(new ApiError(409, "x", { code: "conflict", reason: "card_debt_not_open" })), "This debt is already closed (paid, waived or written off).");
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

/**
 * v0.18.230 L-ERASED-DEBT-WRITEOFF (contract.json#debtWallet.erasedRider.adminView / adminLabel; owner 2026-12-19
 * "Build now"): Payments › Card debts shows a written_off debt with "Written off", the date and who wrote it off, read
 * only (no Pause / Resume); an unknown status shows its raw word and the row stays listed.
 * Fails before this change: the written_off row was left out of the list.
 */
const WO = { ...NEW_SERVER.debts[1]!, tripId: "trp_wo", status: "written_off", disputedReason: null, writtenOffAt: "2026-12-19T03:00:00Z", writtenOffBy: "system:erased_rider" };
const dict = (d: unknown) => (key: string) => (d as Record<string, string>)[key] ?? key;
const day = (iso: string) => iso.slice(0, 10);

test("v0.18.230 Card debts: a written_off row is listed with writtenOffAt / writtenOffBy, read only; en / sv / fr words", () => {
  const CONTRACT_WO = (CONTRACT.debtWallet["erasedRider"] ?? {}) as { adminLabel?: Record<string, string> };
  const p = cardDebtsOf({ debts: [WO, NEW_SERVER.debts[0]] });
  assert.deepEqual(p.debts.map((d) => [d.tripId, d.status, d.writtenOffAt, d.writtenOffBy]), [["trp_wo", "written_off", "2026-12-19T03:00:00Z", "system:erased_rider"], ["trp_1", "next_payment", null, null]]);
  const wo = p.debts[0]!;
  assert.equal(cardDebtStatusText(wo, dict(en), day), "Written off · 2026-12-19 · By the system (rider erased)");
  assert.match(cardDebtStatusText(wo, dict(sv), day), /^Avskriven · 2026-12-19 · \S/);
  assert.match(cardDebtStatusText(wo, dict(fr), day), /^Passée en pertes · 2026-12-19 · \S/);
  for (const [lang, d] of [["en", en], ["sv", sv], ["fr", fr]] as const) assert.equal((d as Record<string, string>)["Written off"], CONTRACT_WO.adminLabel?.[lang], lang);
  assert.equal(cardDebtStatusText(p.debts[1]!, dict(en), day), "Waiting: next ride or Pay now");
  // Read only: no Pause (disputed) and no Resume on a written-off debt; the existing buttons are unchanged.
  assert.deepEqual([canPauseDebt(wo), canResumeDebt(wo)], [false, false]);
  assert.deepEqual([canPauseDebt(p.debts[1]!), canResumeDebt(p.debts[1]!)], [true, false]);
  const disputed = cardDebtsOf(NEW_SERVER).debts[1]!;
  assert.deepEqual([canPauseDebt(disputed), canResumeDebt(disputed)], [false, true]);
});

test("v0.18.230 Card debts: an unknown status keeps the row and shows the raw word; no buttons on it", () => {
  const p = cardDebtsOf({ debts: [{ ...WO, tripId: "trp_new", status: "sent_to_collector", writtenOffAt: null, writtenOffBy: null }, { ...WO, tripId: "trp_empty", status: "" }] });
  assert.deepEqual(p.debts.map((d) => [d.tripId, d.status, d.writtenOffAt, d.writtenOffBy]), [["trp_new", "sent_to_collector", null, null]]);
  assert.equal(cardDebtStatusText(p.debts[0]!, () => "TRANSLATED", day), "sent_to_collector");
  assert.deepEqual([canPauseDebt(p.debts[0]!), canResumeDebt(p.debts[0]!)], [false, false]);
});

test("v0.18.230 Fable F1: 409 card_debt_not_open says closed (paid, waived or written off), en / sv / fr; the page reloads the row", () => {
  const notOpen = new ApiError(409, "x", { code: "conflict", reason: "card_debt_not_open" });
  assert.equal(debtNotOpen(notOpen), true);
  for (const other of [new ApiError(409, "x", { code: "conflict", reason: "card_job_running" }), new ApiError(404, "x", { code: "not_found", reason: "card_debt_not_found" }), new Error("card_debt_not_open"), null]) assert.equal(debtNotOpen(other), false);
  const key = "This debt is already closed (paid, waived or written off).";
  for (const [lang, d] of [["en", en], ["sv", sv], ["fr", fr]] as const) {
    const text = (d as Record<string, string>)[key];
    assert.ok(text && (lang === "en" || text !== key), `${lang}: translated`);
    assert.ok("This debt is already paid or waived." in d, `${lang}: the old key is kept (Rule 21)`);
  }
});

/**
 * v0.18.234 (contract.json#debtWallet.erasedRider.writtenOffSums): CardMoneyOverview.writtenOff, what Movera wrote off:
 * one line per reason, each currency with its own amount and count (the server's, never added up here).
 * Fails before this change: the page did not read the list.
 */
const SUMS = [
  { currency: "EUR", reason: "under_minimum", count: 1, amount: { amountMinor: 35, currency: "EUR" } },
  { currency: "SEK", reason: "erased_rider", count: 2, amount: { amountMinor: 5000, currency: "SEK" } },
  { currency: "SEK", reason: "under_minimum", count: 3, amount: { amountMinor: 60, currency: "SEK" } },
];

test("v0.18.234 written off: one line per reason, the currencies apart; an unknown reason shows its raw word", () => {
  const sums = cardDebtsOf({ ...NEW_SERVER, writtenOff: SUMS }).writtenOff;
  assert.deepEqual(sums, SUMS);
  assert.deepEqual(writtenOffByReason(sums).map((r) => [r.reason, r.sums.map((s) => [s.currency, s.count, s.amount.amountMinor])]), [["under_minimum", [["EUR", 1, 35], ["SEK", 3, 60]]], ["erased_rider", [["SEK", 2, 5000]]]]);
  assert.deepEqual(["erased_rider", "under_minimum", "later_reason", "toString"].map((r) => writtenOffReasonText(r, dict(en))), ["Written off, rider erased", "Written off, under the smallest card charge", "later_reason", "toString"]);
});

test("v0.18.234 written off: nothing when the server sends none or an older server leaves it out; an unreadable row is left out", () => {
  for (const body of [NEW_SERVER, { ...NEW_SERVER, writtenOff: [] }, { ...NEW_SERVER, writtenOff: "x" }, null]) {
    assert.equal(cardDebtsOf(body).writtenOff, undefined);
    assert.deepEqual(writtenOffByReason(cardDebtsOf(body).writtenOff), []);
  }
  const bad = [{ ...SUMS[0], count: 0 }, { ...SUMS[0], count: 1.5 }, { ...SUMS[0], reason: "" }, { ...SUMS[0], currency: "SEK" }, { ...SUMS[0], amount: null }, null];
  assert.deepEqual(cardDebtsOf({ writtenOff: [...bad, SUMS[1]] }).writtenOff, [SUMS[1]]);
});

test("v0.18.234 written off: the words in en / sv / fr; the contract lists exactly these reasons", () => {
  for (const key of [...Object.values(WRITTEN_OFF_REASON_LABEL), "{0} (debts: {1})"]) {
    assert.equal((en as Record<string, string>)[key], key);
    for (const d of [sv, fr]) assert.ok((d as Record<string, string>)[key] && (d as Record<string, string>)[key] !== key, key);
  }
  const block = OPENAPI.slice(OPENAPI.indexOf("\n        writtenOff:\n"));
  const reasons = /reason:\n\s+type: string\n\s+enum:\n((?:\s+- \w+\n)+)/.exec(block)![1]!.match(/\w+/g);
  assert.deepEqual(reasons, Object.keys(WRITTEN_OFF_REASON_LABEL));
});
