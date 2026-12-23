import assert from "node:assert/strict";
import test from "node:test";
import { driverReview, IDENTITY_MAX_PAGES } from "./identityCheck.ts";
import type { LiveClient } from "./session.ts";

/**
 * Page job find 4d (owner 2026-12-23 19:28): driverReview read page after page with do/while (cursor) and no cap. A
 * server that always sends a nextCursor kept the driver page loading forever. When it stops at the cap without the
 * driver, "no check waiting" would be a guess, so it says it could not tell (an error) instead of null.
 */
function endless(): { client: LiveClient; calls: () => number } {
  let calls = 0;
  const client = { json: async () => { calls += 1; return { items: [{ driverId: "OTHER" }], nextCursor: `c${calls}` }; } } as unknown as LiveClient;
  return { client, calls: () => calls };
}

test("a cursor that never ends: driverReview stops at IDENTITY_MAX_PAGES and rejects (never null, never forever)", async () => {
  const { client, calls } = endless();
  await assert.rejects(driverReview(client, "D1"));
  assert.equal(calls(), IDENTITY_MAX_PAGES);
  assert.ok(IDENTITY_MAX_PAGES >= 10 && IDENTITY_MAX_PAGES <= 100);
});

test("found on page 2, or none at the end: as before", async () => {
  let n = 0;
  const found = { json: async () => (++n === 1 ? { items: [], nextCursor: "c" } : { items: [{ driverId: "D1", state: "waiting" }], nextCursor: null }) } as unknown as LiveClient;
  assert.equal((await driverReview(found, "D1"))?.driverId, "D1");
  const none = { json: async () => ({ items: [], nextCursor: null }) } as unknown as LiveClient;
  assert.equal(await driverReview(none, "D1"), null);
});
