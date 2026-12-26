import assert from "node:assert/strict";
import { test } from "node:test";
import { registerDictionary, setLanguage, trSentences } from "../i18n/core.ts";
import { fr } from "../i18n/fr.ts";
import { sv } from "../i18n/sv.ts";
import { ApiError } from "../api/httpClient.ts";
import { createLiveAdminApi } from "./liveAdminApi.ts";
import { forgetMoneyKeys } from "./moneyKey.ts";
import { reservationCall, type ServerReservation } from "./reservations.ts";
import * as sa from "./secondApproval.ts";
import type { LiveClient } from "./session.ts";

/**
 * M24 + R14 (contract 0.18.298 adminApproval.partB.bonusInside): a driver bonus typed inside assign or send to radar
 * meets the same second-admin limit as the Driver bonus button. The action runs at once; the bonus may wait.
 */
const WAITS = "Over the limit: waiting for a second admin.";
const bonusApproval = { status: "pending_approval", approvalId: "apr_1", action: "money.driver_bonus", targetId: "trp_1", requestedAt: "2026-12-25T10:00:00.000Z" };
const trip = { tripId: "trp_1", version: 7, status: "searching", fare: { amountMinor: 20_000, currency: "SEK" } };
type Post = { path: string; body: Record<string, unknown> };

function api(answer: unknown) {
  forgetMoneyKeys();
  const posts: Post[] = [];
  const client = {
    baseUrl: "https://api.example.test",
    state: () => ({ accessToken: "a" }),
    admin: () => ({ adminId: "adm_1" }),
    subscribe: () => () => undefined,
    json: async () => trip,
    post: async (path: string, body: Record<string, unknown>) => { posts.push({ path, body }); if (answer instanceof Error) throw answer; return answer; },
    put: async () => ({}),
    del: async () => ({}),
  } as unknown as LiveClient;
  return { api: createLiveAdminApi(client), posts };
}
const BONUS = { driverBonusMinor: 90_000, bonusScope: "exclusive", priority: true };
const run = (on: ReturnType<typeof api>, action: string, value: unknown, patch?: Record<string, string>) => on.api.command({ before: "", after: "", action, targetId: "trp_1", reason: "Helps", value, patch } as never);
const refusal = (reason: string, status = 403) => new ApiError(status, "server words", { code: "forbidden", reason, retryable: false });

test("assign, radar, cancel and reassign say approvalAware; the other trip steps do not", async () => {
  const on = api({ ...trip, status: "offered" });
  await run(on, "admin.trip.assign", { driverId: "D1", ...BONUS });
  await run(on, "admin.trip.assign", { driverId: "D1" });
  await run(on, "admin.trip.radarGroup", { groupId: "grp_1" });
  await run(on, "admin.trip.cancel", undefined, { cancelReasonCode: "admin_other" });
  await run(on, "admin.trip.reassign", undefined);
  await run(on, "admin.trip.noShow", undefined);
  assert.deepEqual(on.posts.map((post) => [post.path.split("/").pop(), post.body.approvalAware]), [["assign", true], ["assign", true], ["radar-group", true], ["cancel", true], ["reassign", true], ["no-show", undefined]]);
  for (const post of on.posts) assert.equal("secondFactor" in post.body, false);
  assert.equal("driverBonus" in on.posts[3]!.body || "driverBonus" in on.posts[4]!.body, false, "cancel and reassign carry no bonus");
});

test("a booked ride's assign, offer and cancel say approvalAware too", () => {
  const booked = { tripId: "trp_1", version: 4, status: "scheduled" } as unknown as ServerReservation;
  for (const action of ["assign", "offer", "cancel"] as const) assert.equal(reservationCall(action, booked, { driverId: "D1", reason: "Asked" }).body.approvalAware, true, action);
  assert.equal("approvalAware" in reservationCall("noShow", booked, { reason: "Asked" }).body, false);
});

test("a waiting bonus: the send is told as today, then the button's waiting words", async () => {
  const sent = await run(api({ ...trip, status: "offered", bonusApproval }), "admin.trip.assign", { driverId: "D1", ...BONUS });
  assert.equal(sent.status, "pending_approval");
  assert.equal(sent.message, `Exclusive offer sent. ${WAITS}`);
  const radar = await run(api({ groupId: "rg_1", offers: [{ groupId: "rg_1" }], bonusApproval }), "admin.trip.radarGroup", { groupId: "grp_1", ...BONUS });
  assert.equal(radar.status, "pending_approval");
  assert.equal(radar.message, `Sent to the radar group. ${WAITS}`);
  const nobody = await run(api({ groupId: "rg_1", offers: [], radarZoneSend: { active: true, seconds: 20 }, bonusApproval }), "admin.trip.radarGroup", { radarZoneId: "rz", ruleId: "rr", ...BONUS });
  assert.equal(nobody.message, `Nobody is free inside yet. The radar goes out again by itself. ${WAITS}`);
  assert.equal(nobody.status, "pending_approval");
  for (const action of ["admin.trip.cancel", "admin.trip.reassign"]) {
    const step = await run(api({ ...trip, bonusApproval }), action, undefined);
    assert.equal(step.status, "pending_approval", action);
    assert.ok(step.message.endsWith(` ${WAITS}`), step.message);
  }
});

test("a waiting bonus never says the price was raised for a driver who already saw the ride", async () => {
  const answer = { groupId: "rg_1", offers: [{ groupId: "old" }] };
  const held = await run(api({ ...answer, bonusApproval }), "admin.trip.radarGroup", { groupId: "grp_1", ...BONUS });
  assert.equal(held.notice, "1 driver already sees the ride and keeps the offer.");
  const paid = await run(api(answer), "admin.trip.radarGroup", { groupId: "grp_1", ...BONUS });
  assert.equal(paid.notice, "Price raised for 1 driver who already saw the ride.");
});

test("a bonus under the limit reads as today", async () => {
  const sent = await run(api({ ...trip, status: "offered" }), "admin.trip.assign", { driverId: "D1", ...BONUS });
  assert.deepEqual([sent.status, sent.message], ["committed", "Exclusive offer sent."]);
  const radar = await run(api({ groupId: "rg_1", offers: [{ groupId: "rg_1" }] }), "admin.trip.radarGroup", { groupId: "grp_1", ...BONUS });
  assert.deepEqual([radar.status, radar.message], ["committed", "Sent to the radar group."]);
});

test("the only admin: a refused send with a bonus asks for the code, and repeats with secondFactor", async () => {
  for (const [action, target] of [["admin.trip.assign", { driverId: "D1" }], ["admin.trip.radarGroup", { groupId: "grp_1" }]] as const) {
    sa.clearSecondFactorAsk();
    await assert.rejects(run(api(refusal("second_factor_required")), action, { ...target, ...BONUS }), (error: ApiError) => error.reason === "second_factor_required" && error.message === "This amount is over the limit. Enter your two-step sign-in code to approve it yourself.");
    assert.equal(sa.secondFactorAsked(), true, action);
    const again = api({ ...trip, status: "offered" });
    await run(again, action, { ...target, ...BONUS, secondFactor: { totpCode: "123456" } });
    assert.deepEqual(again.posts[0]!.body.secondFactor, { totpCode: "123456" });
    assert.deepEqual(again.posts[0]!.body.driverBonus, { amountMinor: 90_000, currency: "SEK" });
  }
  sa.clearSecondFactorAsk();
  await assert.rejects(run(api(refusal("admin_update_required", 409)), "admin.trip.assign", { driverId: "D1", ...BONUS }), /This amount needs a second admin\. Reload the page/);
  await assert.rejects(run(api(refusal("driver_on_trip", 409)), "admin.trip.assign", { driverId: "D1", ...BONUS }), (error: ApiError) => error.message !== "server words");
  assert.equal(sa.secondFactorAsked(), false, "another refusal never shows the field");
});

test("the sentences exist in sv and fr", () => {
  registerDictionary("sv", sv);
  registerDictionary("fr", fr);
  try {
    for (const language of ["sv", "fr"] as const) {
      setLanguage(language);
      for (const first of ["Exclusive offer sent.", "Sent to the radar group.", "Trip cancelled.", "The trip is looking for a new driver."]) {
        const text = trSentences(`${first} ${WAITS}`);
        assert.ok(!text.includes(first) && !text.includes(WAITS), text);
      }
    }
  } finally {
    setLanguage("en");
  }
});
