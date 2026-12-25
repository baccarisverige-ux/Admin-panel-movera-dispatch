import { test } from "node:test";
import assert from "node:assert/strict";
import { DISPATCH_KEY, emptyDispatchBook } from "../dispatch/rules.ts";
import { SLICE_KEY as PRICING_KEY, emptyPricingStore } from "../pricing/zonePricing.ts";
import { fakeConfigServer } from "./fakeConfigServer.ts";
import { createLiveSettings } from "./liveSettings.ts";
import { sharedReads } from "./sharedReads.ts";

/** Pages that show prices and rules (a trip, a reservation, payouts) read both books at once: no document is asked twice. */
test("reading Pricing and Dispatch together asks the server once for each app document and each history", async () => {
  const document = {};
  const server = fakeConfigServer(Object.fromEntries(["rider_app_config", "driver_app_config", "dispatch", "pricing"].flatMap((doc) => ["standard-SE", "standard-FR", "Z002"].map((id) => [`${doc}:${id}`, { liveVersion: 1, document }]))));
  const settings = createLiveSettings(server.http, () => "2026-12-25T10:00:00Z");
  await Promise.all([settings.readSlice(PRICING_KEY, emptyPricingStore()), settings.readSlice(DISPATCH_KEY, emptyDispatchBook())]);
  const reads = server.calls.map((call) => call.path).filter((path) => /\/(rider|driver)_app_config/.test(path));
  assert.deepEqual(reads.filter((path, index) => reads.indexOf(path) !== index), []);
});

test("a kept answer is for showing only: a write forgets it, a failed read is not kept, and callers cannot change it", async () => {
  let version = 1;
  let down = false;
  const { http, shown } = sharedReads({ json: async <T,>() => { if (down) throw new Error("down"); return { version } as T; }, put: async <T,>() => ({}) as T, post: async <T,>() => ({}) as T });
  const first = await shown.json<{ version: number }>("/a");
  first.version = 99;
  version = 2;
  assert.deepEqual(await shown.json("/a"), { version: 1 });
  assert.deepEqual(await http.json("/a"), { version: 2 }, "a publish always asks the server");
  await http.put("/a", {});
  assert.deepEqual(await shown.json("/a"), { version: 2 });
  down = true;
  await assert.rejects(shown.json("/b"));
  down = false;
  assert.deepEqual(await shown.json("/b"), { version: 2 });
});
