import assert from "node:assert/strict";
import test from "node:test";
import { createLiveAdminApi } from "./liveAdminApi.ts";
import type { LiveClient } from "./session.ts";

/**
 * M17 (contract.json#adminApproval.partB; POST /admin/trips/{tripId}/adjust): "Save driver pay" on a running ride says
 * the panel can show a held request (approvalAware), as the driver bonus and the change on an ended ride do. A held
 * answer (202) reads "Waiting for a second admin to approve."; the amount and every other field are the same as before,
 * and within the maximum the call is one POST that answers "Driver pay saved. The rider pays the same."
 */
const TRIP = { tripId: "trp_1", version: 7, status: "rider_onboard", fare: { amountMinor: 30_000, currency: "TND" }, zoneId: "TN-TC" };

function fake(answer: unknown) {
  const posts: Array<{ path: string; body: Record<string, unknown> }> = [];
  const client = {
    baseUrl: "https://api.example.test",
    state: () => ({ accessToken: "a" }),
    admin: () => ({ adminId: "adm_1" }),
    subscribe: () => () => undefined,
    json: async () => TRIP,
    post: async (path: string, body: Record<string, unknown>) => { posts.push({ path, body }); return answer; },
    put: async () => ({}),
    del: async () => ({}),
  } as unknown as LiveClient;
  const save = () => createLiveAdminApi(client).command({ before: "", after: "", action: "admin.trip.adjust", targetId: "trp_1", reason: " Long detour ", patch: { driverPayMinor: 32_000 } });
  return { posts, save };
}

test("M17: the driver pay of a running ride tells the server that the panel shows a held request", async () => {
  const { posts, save } = fake({ ...TRIP, version: 8 });
  await save();
  assert.equal(posts[0]!.body["approvalAware"], true);
});

test("M17: a held driver pay reads as waiting, never as saved", async () => {
  const { posts, save } = fake({ status: "pending_approval", approvalId: "apr_1" });
  const result = await save();
  assert.equal(result.status, "pending_approval");
  assert.equal(result.message, "Waiting for a second admin to approve.");
  assert.equal(posts.length, 1);
});

test("M17: the amount and every other field are unchanged; within the maximum it is one call and saved", async () => {
  const { posts, save } = fake({ ...TRIP, version: 8 });
  const result = await save();
  assert.equal(result.status, "committed");
  assert.equal(result.message, "Driver pay saved. The rider pays the same.");
  assert.equal(posts.length, 1);
  assert.equal(posts[0]!.path, "/admin/trips/trp_1/adjust");
  const rest = { ...posts[0]!.body };
  delete rest["approvalAware"];
  assert.deepEqual(rest, { expectedVersion: 7, driverPay: { amountMinor: 32_000, currency: "TND" }, reason: "Long detour" });
});
