import { test } from "node:test";
import assert from "node:assert/strict";
import { DISPATCH_KEY, draftRules, emptyDispatchBook, liveRules, normalizeDispatchBook, publish } from "../dispatch/rules.ts";
import { BANK_PAYOUTS_WORDS } from "./bankPayoutsWords.ts";
import { dispatchDocumentOf, type Doc } from "./configDocs.ts";
import { fakeConfigServer } from "./fakeConfigServer.ts";
import { createLiveSettings } from "./liveSettings.ts";

/**
 * contract.json#bankPayouts.pendingDraft: while a change of the switch is saved but not live, a Dispatch publish of that
 * zone says why it stops, before anything is written. Without one, a publish leaves the switch as the server has it.
 */
const rules = (id: string) => dispatchDocumentOf(liveRules(emptyDispatchBook(), id), id, null);
const driver = (more: Doc = {}): Doc => ({ zoneId: "Z002", booking: { maxDaysAhead: 30 }, waiting: { driverSharePct: 65 }, ...more });

async function publishZone(live: Doc, saved?: Doc) {
  const server = fakeConfigServer({
    "dispatch:standard-SE": { liveVersion: 1, document: rules("standard-SE") }, "dispatch:Z002": { liveVersion: 2, document: rules("Z002") },
    "driver_app_config:standard-SE": { liveVersion: 1, document: driver() }, "driver_app_config:Z002": { liveVersion: 2, document: live },
    "rider_app_config:standard-SE": { liveVersion: 1, document: { zoneId: "Z002" } }, "rider_app_config:Z002": { liveVersion: 2, document: { zoneId: "Z002" } },
  });
  if (saved) await server.http.put("/admin/config/driver_app_config", { expectedVersion: ((await server.http.json("/admin/config/driver_app_config?zoneId=Z002")) as { version: number }).version, zoneId: "Z002", document: saved });
  const settings = createLiveSettings(server.http, () => "2026-12-25T10:00:00Z");
  const book = normalizeDispatchBook(await settings.readSlice(DISPATCH_KEY, emptyDispatchBook()));
  const zone = structuredClone(draftRules(book, "Z002"));
  zone.offerCard = { ...zone.offerCard, riderRating: !zone.offerCard.riderRating };
  zone.radar.drivers += 1;
  const made = publish(book, { Z002: zone }, {}, ["Z002"], "adm_1", "2026-12-25T10:00:00Z", "test", { direct: true });
  assert.equal(made.error, undefined);
  const before = server.writes().length;
  const run = settings.command("admin.dispatch.publish", { targetId: "dispatch rules", value: made.book });
  assert.ok(run);
  return { run, server, written: () => server.writes().slice(before) };
}

test("a waiting change of the switch stops the zone's Dispatch publish with its own words and nothing is written", async () => {
  for (const [live, saved] of [[driver(), driver({ bankPayouts: { on: true } })], [driver({ bankPayouts: { on: true } }), driver({ bankPayouts: { on: false } })]] as const) {
    const { run, written } = await publishZone(live, saved);
    await assert.rejects(run, (error: Error) => error.message.includes(BANK_PAYOUTS_WORDS.changeWaitsElsewhere));
    assert.deepEqual(written(), []);
  }
});

test("a Dispatch publish keeps the switch exactly as the server has it", async () => {
  for (const part of [{ bankPayouts: { on: true } }, { bankPayouts: { on: false } }, {}]) {
    const { run, server, written } = await publishZone(driver(part));
    await run;
    assert.ok(written().some((line) => line.startsWith("PUT /admin/config/driver_app_config")));
    assert.deepEqual((server.liveDocument("driver_app_config:Z002") as Doc)["bankPayouts"], (part as Doc)["bankPayouts"]);
  }
});
