import { test } from "node:test";
import assert from "node:assert/strict";
import { ApiError } from "../api/httpClient.ts";
import { createLiveAdminApi } from "./liveAdminApi.ts";
import { resetLists } from "./liveLists.ts";
import type { LiveClient } from "./session.ts";
import { marketZoneIds } from "../markets/markets.ts";
import { keyMatches } from "./adminEvents.ts";

/**
 * Contract v0.18.312 (contract.json#payoutById): the payout address (/payouts/:id) reads that one payout, also one that
 * is not in the list, whatever the top bar has picked. An older server without the route keeps the list read.
 */
const BY_ID = "payoutById:";
const SE = marketZoneIds("SE");
const FR = marketZoneIds("FR")[0]!;
const payout = (payoutId: string, zoneId: string) => ({ payoutId, zoneId, driverId: `D-${payoutId}`, driverName: "Anna Berg", amount: { amountMinor: 41600, currency: "SEK" }, status: "pending", periodStart: "2026-10-19T22:00:00Z", periodEnd: "2026-10-26T23:00:00Z", source: "weekly", tripCount: 2, lines: [] });

function api(route: "new" | "old" | "down") {
  resetLists();
  const reads: string[] = [];
  const client = {
    baseUrl: "https://api.example.test", state: () => ({ accessToken: "a" }), admin: () => ({ adminId: "adm_1", role: "super", scope: { zones: "all" } }), subscribe: () => () => undefined,
    json: async (path: string) => {
      reads.push(path);
      const one = /^\/admin\/payouts\/([^/?]+)$/.exec(path);
      if (!one) return { items: [payout("PY1", SE[0]!)], nextCursor: null };
      if (route === "down") throw new ApiError(503, "Busy.", { code: "unavailable" });
      if (route === "old") throw new ApiError(404, "This operation is not enabled on this server.", { code: "not_found", reason: "operation_not_enabled" });
      if (one[1] === "PYFR") return payout("PYFR", FR);
      throw new ApiError(404, "No such payout.", { code: "not_found", reason: "payout_not_found" });
    },
    post: async () => ({}), put: async () => ({}), del: async () => ({}),
  } as unknown as LiveClient;
  return { api: createLiveAdminApi(client), reads };
}
const ids = (list: readonly { id: string }[]) => list.map((row) => row.id);

test("a payout read by its id is shown, also of another country than the one picked", async () => {
  const { api: admin, reads } = api("new");
  const found = await admin.list(`${BY_ID}PYFR`, SE);
  assert.deepEqual(ids(found), ["PYFR"]);
  assert.equal(found[0]!.zoneId, FR);
  assert.equal(found[0]!.fareOre, 41600);
  assert.deepEqual(reads, ["/admin/payouts/PYFR"], "one read, not the list");
});

test("a payout the server does not have: nothing; a failed read stays a failure", async () => {
  const { api: admin, reads } = api("new");
  assert.deepEqual(await admin.list(`${BY_ID}PYX`, SE), []);
  assert.deepEqual(reads, ["/admin/payouts/PYX"]);
  await assert.rejects(api("down").api.list(`${BY_ID}PYX`, SE), (error: unknown) => error instanceof ApiError && error.status === 503);
});

test("an older server without the route: the list is read, as before", async () => {
  const { api: admin, reads } = api("old");
  assert.deepEqual(ids(await admin.list(`${BY_ID}PY1`, SE)), ["PY1"]);
  assert.equal(reads.length, 2);
  assert.match(reads[1]!, /^\/admin\/payouts\?/);
});

test("a resync refreshes a payout read by its id", () => {
  assert.ok(keyMatches({ type: "resync" }, ["records", `${BY_ID}PY1`]));
});
