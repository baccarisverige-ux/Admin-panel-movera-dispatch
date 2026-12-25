import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { createLiveAdminApi } from "./liveAdminApi.ts";
import { approveRunValue } from "./payoutRunGuard.ts";
import * as sa from "./secondApproval.ts";
import { auditActionText } from "./format.ts";
import type { LiveClient } from "./session.ts";
import { fr } from "../i18n/fr.ts";
import { sv } from "../i18n/sv.ts";

/**
 * v0.18.226 Part B (contract.json#adminApproval.partB; owner 2026-12-17 Q-A/Q-B1/Q-B2, Fable rulings): wallet credit,
 * payouts by hand, the weekly run, payout adjustments, driver pay, driver bonus and no-show reversal go over the second
 * approver too. The panel says approvalAware: true on every counted call, shows a 202 as waiting (never done), names
 * every action in the queue (en/sv/fr) and shows a run's count and total per currency.
 */
const ROOT = new URL("../../../", import.meta.url);
const CONTRACT = JSON.parse(readFileSync(new URL("contracts/contract.json", ROOT), "utf8")) as { adminApproval: { partB: { actions: Record<string, string> } } };
const src = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
const HELD = { status: "pending_approval", approvalId: "apr_1" };
const trip = { tripId: "trp_1", version: 7, status: "searching", fare: { amountMinor: 20_000, currency: "SEK" } };
function heldClient(answer: unknown) {
  const posts: Array<{ path: string; body: Record<string, unknown> }> = [];
  const client = {
    baseUrl: "https://api.example.test",
    state: () => ({ accessToken: "a" }),
    admin: () => ({ adminId: "adm_1" }),
    subscribe: () => () => undefined,
    json: async () => trip,
    post: async (path: string, body: Record<string, unknown>) => { posts.push({ path, body }); return answer; },
    put: async () => ({}),
    del: async () => ({}),
  } as unknown as LiveClient;
  return { client, posts };
}

test("refund.given_back has words for the second admin and in the audit list, in en, sv and fr", () => {
  const label = sa.ACTION_LABEL["refund.given_back"];
  assert.ok(label, "the queue");
  assert.ok((sv as Record<string, string>)[label!] && (fr as Record<string, string>)[label!], "sv and fr");
  assert.equal(auditActionText("refund.given_back"), label);
  assert.equal(auditActionText("refund.given_back.requested"), `${label} (waiting for a second admin)`);
});

test("Part B: every counted action has a queue label in en, sv and fr", () => {
  const actions = ["money.wallet_credit", "money.payout_create", "money.payout_run", "money.payout_adjustment", "money.driver_pay", "trip.adjust", "money.driver_bonus", "money.reverse_no_show"];
  for (const action of actions) {
    const label = sa.ACTION_LABEL[action];
    assert.ok(label, action);
    assert.ok(sv[label as keyof typeof sv] && sv[label as keyof typeof sv] !== label, `sv ${action}`);
    assert.ok(fr[label as keyof typeof fr] && fr[label as keyof typeof fr] !== label, `fr ${action}`);
  }
  assert.equal(Object.keys(CONTRACT.adminApproval.partB.actions).length, 7);
});

test("Part B: a weekly run's queue row keeps the count and every currency's total (never added)", () => {
  const item = sa.approvalItemOf({ approvalId: "apr_9", action: "money.payout_run", targetType: "payout", targetId: "SE:2026-12-14", status: "pending_approval", requestedBy: "adm_1", requestedAt: "2026-12-17T10:00:00.000Z", amount: { amountMinor: 900_000, currency: "TND" }, run: { count: 3, total: [{ amountMinor: 250_000, currency: "SEK" }, { amountMinor: 900_000, currency: "TND" }] } });
  assert.deepEqual(item?.run, { count: 3, total: [{ amountMinor: 250_000, currency: "SEK" }, { amountMinor: 900_000, currency: "TND" }] });
  assert.equal(sa.approvalItemOf({ approvalId: "apr_8", action: "trip.refund", status: "pending_approval" })?.run, undefined);
  assert.match(src("./LiveSecondApproval.tsx"), /data-testid="approval-run"/);
});

test("Part B: the run approve and the driver bonus send approvalAware and show a 202 as waiting, not done", async () => {
  const run = { country: "SE", periodEnd: "2026-12-14T07:00:00.000Z" };
  const held = heldClient(HELD);
  const api = createLiveAdminApi(held.client);
  const ran = await api.command({ before: "", after: "", action: "admin.payout.approveRun", targetId: "SE", reason: "Bank file checked", value: approveRunValue(run, [{ amount: { amountMinor: 10_000, currency: "SEK" } }], null) });
  assert.equal(ran.status, "pending_approval");
  assert.equal(held.posts[0]!.body.approvalAware, true);
  const bonus = await api.command({ before: "", after: "", action: "admin.trip.driverBonus", targetId: "trp_1", reason: "", value: { amountMinor: 900_000, priority: true, bonusScope: "both" } });
  assert.equal(bonus.status, "pending_approval");
  assert.equal(held.posts[1]!.path, "/admin/trips/trp_1/driver-bonus");
  assert.equal(held.posts[1]!.body.approvalAware, true);
});

test("Part B: every counted screen mounts the only admin's code field and says approvalAware", () => {
  for (const file of ["../trips/ReverseNoShow.tsx", "../dispatch/DriverBonusBox.tsx", "./LivePayouts.tsx", "./LiveDriverPayouts.tsx", "./LiveWalletCredit.tsx"]) {
    const text = src(file);
    assert.match(text, /<SelfApproveCode/, file);
    assert.match(text, /approvalAware: true, secondFactor/, file);
  }
  // A 202 on the bonus box and the run approve shows the waiting text.
  assert.match(src("../dispatch/DriverBonusBox.tsx"), /pending_approval[^\n]*Over the limit: waiting for a second admin\./);
  assert.match(src("./LivePayouts.tsx"), /pending_approval" \? tr\("Over the limit: waiting for a second admin\."\)/);
});

test("Part B (Fable condition): the only admin's code field appears only after the server asked (403 second_factor_required), and goes once used", async () => {
  const { ApiError } = await import("../api/httpClient.ts");
  sa.clearSecondFactorAsk();
  assert.equal(sa.secondFactorAsked(), false);
  assert.equal(sa.approvalErrorText(new ApiError(403, "x", { code: "forbidden", reason: "own_request", retryable: false })), "A second admin must approve your own request.");
  assert.equal(sa.secondFactorAsked(), false, "another refusal never shows the field");
  let told = 0;
  const stop = sa.onSecondFactorAsk(() => { told += 1; });
  assert.ok(sa.approvalErrorText(new ApiError(403, "x", { code: "forbidden", reason: "second_factor_required", retryable: false })));
  assert.equal(sa.secondFactorAsked(), true);
  await Promise.resolve();
  assert.equal(told, 1, "listeners run after the render, not inside it");
  assert.equal(sa.secondFactorAsked(Date.now() + 11 * 60_000), false, "10 minutes, then hidden again");
  sa.clearSecondFactorAsk();
  assert.equal(sa.secondFactorAsked(), false);
  stop();
  const money = src("./LiveTripMoney.tsx");
  assert.match(money, /driver-pay`, \{ \.\.\.driverPayBody\(t, payMinor!, currency, payWhy\), approvalAware: true \}/);
  assert.match(money, /driver-pay`, \{ \.\.\.driverPayBody\(t, payMinor!, currency, payWhy\), approvalAware: true, secondFactor \}/);
  assert.match(src("./LiveSecondApproval.tsx"), /if \(\(!asked \|\| disabled\) && !notice\) return null;/);
});
