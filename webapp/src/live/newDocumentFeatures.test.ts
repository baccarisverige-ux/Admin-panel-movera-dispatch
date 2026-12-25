import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DISPATCH_KEY, draftRules, emptyDispatchBook, liveRules, normalizeDispatchBook, publish, type DispatchBook } from "../dispatch/rules.ts";
import { dispatchDocumentOf, type Doc } from "./configDocs.ts";
import { fakeConfigServer } from "./fakeConfigServer.ts";
import { createLiveSettings } from "./liveSettings.ts";

/**
 * The switches of Settings › Features (the rider's wallet, what drivers see of their own numbers) are set there only.
 * A Dispatch publish in a scope that has no app document yet makes one: it holds no switches nobody set.
 */
const sample = (name: string) => JSON.parse(readFileSync(new URL(`../../../contracts/fixtures/config/${name}.json`, import.meta.url), "utf8")) as Doc;
const rules = (id: string) => dispatchDocumentOf(liveRules(emptyDispatchBook(), id), id, null);

async function publishStops(seed: Parameters<typeof fakeConfigServer>[0], id: string) {
  const server = fakeConfigServer(seed);
  const settings = createLiveSettings(server.http, () => "2026-12-25T10:00:00Z");
  const book: DispatchBook = normalizeDispatchBook(await settings.readSlice(DISPATCH_KEY, emptyDispatchBook()));
  const zone = structuredClone(draftRules(book, id));
  zone.stops = { ...zone.stops, max: zone.stops.max === 2 ? 1 : 2 };
  zone.pickupPin = { ...zone.pickupPin, maxAttempts: zone.pickupPin.maxAttempts === 4 ? 3 : 4 };
  const made = publish(book, { [id]: zone }, {}, [id], "adm_1", "2026-12-25T10:00:00Z", "test", { direct: true });
  assert.equal(made.error, undefined);
  await settings.command("admin.dispatch.publish", { targetId: "dispatch rules", value: made.book });
  return (doc: string) => server.liveDocument(`${doc}:${id}`) as Doc;
}

for (const id of ["Z002", "standard-SE"]) {
  test(`${id} without app documents: the new ones hold what Dispatch sets and no feature switches`, async () => {
    const live = await publishStops({ [`dispatch:${id}`]: { liveVersion: 1, document: rules(id) } }, id);
    for (const [doc, own] of [["rider_app_config", "booking"], ["driver_app_config", "pickupPin"]] as const) {
      assert.ok(live(doc)?.[own], `${doc} was made, with its Dispatch parts`);
      assert.equal("features" in live(doc), false, `${doc} holds no features`);
    }
  });
}

test("app documents the zone already has keep their switches", async () => {
  const rider = sample("rider_app_config"), driver = sample("driver_app_config");
  const riderFeatures = { ...(rider["features"] as Doc), wallet: false }, driverFeatures = { ...(driver["features"] as Doc), showRating: false, kept: true };
  const live = await publishStops({
    "dispatch:Z002": { liveVersion: 1, document: rules("Z002") },
    "rider_app_config:Z002": { liveVersion: 1, document: { ...rider, features: riderFeatures } },
    "driver_app_config:Z002": { liveVersion: 1, document: { ...driver, features: driverFeatures } },
  }, "Z002");
  assert.equal((live("rider_app_config")["features"] as Doc)["wallet"], false);
  assert.deepEqual(live("driver_app_config")["features"], driverFeatures);
});
