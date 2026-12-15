import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { emptyPricingStore, publishZones, zoneBook, type PricingStore, type ZoneBook } from "../pricing/zonePricing.ts";
import { pickupLockChange, pickupLockOfServed, type PickupLock } from "../pricing/pickupLock.ts";
import { setLiveMarketZones } from "../markets/markets.ts";
import { pricingDocumentOf, type ConfigHttp, type Doc } from "./configDocs.ts";
import { createLiveSettings } from "./liveSettings.ts";

/**
 * Fable 2 M11 (contract.json#pickupLock.adminRead / radius, configDocs.keptKeys.pricing): Pricing › Fees "Set pickup
 * circle" with "Follow country", and a pricing publish that sends pickupLock ONLY when the admin changed it in that
 * save. Before: the publish merged the admin's change over the server's document and sent the SERVED pickupLock
 * { meters, source } back, so a zone that followed its country got the country's value stored as its own.
 */

type Row = { version: number; liveVersion: number; usesStandard: boolean; document: Doc };
type Put = { scope: string; document: Doc; removeKeys?: string[] };

/**
 * A server with the contract's pickupLock rules: GET serves pickupLock { meters, source } resolved own → standard →
 * default 300; a PUT drops source, keeps the stored value when the key is left out, and removes it on removeKeys.
 */
function circleServer(rows: Record<string, Row>, stored: Record<string, { meters: number } | null>) {
  const puts: Put[] = [];
  const scopeOf = (path: string) => {
    const url = new URL(`http://x${path}`);
    return url.searchParams.get("zoneId") ?? `standard-${url.searchParams.get("country")}`;
  };
  const served = (scope: string): { meters: number; source: string } => {
    if (stored[scope]) return { meters: stored[scope]!.meters, source: "own" };
    const standard = scope.startsWith("standard-") ? null : stored["standard-SE"];
    return standard ? { meters: standard.meters, source: "standard" } : { meters: 300, source: "default" };
  };
  const notFound = () => Object.assign(new Error("not found"), { status: 404, reason: "zone_not_found" });
  const http: ConfigHttp = {
    json: async <T,>(path: string) => {
      if (!path.startsWith("/admin/config/pricing") || path.includes("/history")) throw notFound();
      const scope = scopeOf(path);
      const row = rows[scope];
      if (!row) throw notFound();
      return { ...structuredClone(row), document: { ...structuredClone(row.document), pickupLock: served(row.usesStandard ? "standard-SE" : scope) } } as T;
    },
    put: async <T,>(_path: string, body: unknown) => {
      const { document, expectedVersion, zoneId, country, removeKeys } = body as { document: Doc; expectedVersion: number; zoneId?: string; country?: string; removeKeys?: string[] };
      const scope = zoneId ?? `standard-${country}`;
      puts.push({ scope, document: structuredClone(document), ...(removeKeys ? { removeKeys } : {}) });
      const row = rows[scope]!;
      if (row.version !== expectedVersion) throw Object.assign(new Error("changed"), { status: 409 });
      const lock = document["pickupLock"] as { meters?: number } | undefined;
      if (lock && typeof lock.meters === "number") stored[scope] = { meters: lock.meters };
      else if (removeKeys?.includes("pickupLock")) stored[scope] = null;
      // A zone on the standard has no stored document: nothing kept.
      else if (row.usesStandard) stored[scope] = null;
      const { pickupLock: _drop, ...rest } = document;
      void _drop;
      rows[scope] = { ...row, version: row.version + 1, usesStandard: false, document: structuredClone(rest) };
      return { version: rows[scope].version } as T;
    },
    post: async <T,>(_path: string, body: unknown) => {
      const { zoneId, country } = body as { zoneId?: string; country?: string };
      const scope = zoneId ?? `standard-${country}`;
      const row = rows[scope]!;
      rows[scope] = { ...row, version: row.version + 1, liveVersion: row.liveVersion + 1 };
      return { version: rows[scope].version } as T;
    },
  };
  return { http, puts, stored };
}

const ZONE = "Z002";
const withFee = (book: ZoneBook, pct: number): ZoneBook => ({ ...book, prices: { ...book.prices, economy: { ...book.prices["economy"]!, appFeePct: pct } } });

async function open(zoneStored: { meters: number } | null, standardStored: { meters: number } | null, usesStandard = false) {
  setLiveMarketZones([{ id: ZONE, name: "Södermalm", city: "Stockholm", kind: "operating", center: [0, 0], country: "SE" }]);
  const doc = pricingDocumentOf(zoneBook(emptyPricingStore(), ZONE), ZONE, null);
  const server = circleServer(
    {
      [ZONE]: { version: 4, liveVersion: 2, usesStandard, document: doc },
      "standard-SE": { version: 2, liveVersion: 1, usesStandard: false, document: pricingDocumentOf(zoneBook(emptyPricingStore(), "standard-SE"), "standard-SE", null) },
    },
    { [ZONE]: zoneStored, "standard-SE": standardStored },
  );
  const settings = createLiveSettings(server.http, () => "2026-12-15T10:00:00Z");
  const read = (await settings.readSlice("zonePricing", null)) as PricingStore;
  const publish = async (book: ZoneBook) => {
    const published = publishZones(read, { [ZONE]: book }, "A1", "Pricing update", "2026-12-15T10:00:00Z");
    assert.equal(published.error, undefined);
    assert.equal(await settings.command("admin.pricing.publish", { targetId: "pricing", value: published.store }), "Published.");
    return published.store;
  };
  return { ...server, settings, read, publish };
}

const zonePuts = (puts: Put[]) => puts.filter((put) => put.scope === ZONE);

test("M11: an untouched pricing save no longer sends pickupLock (an inherited country value stays inherited)", async () => {
  try {
    const { read, publish, puts, stored } = await open(null, { meters: 150 });
    await publish(withFee(zoneBook(read, ZONE), 12));
    const [put] = zonePuts(puts);
    assert.ok(put, "the price change was saved");
    assert.equal("pickupLock" in put.document, false, "the served pickupLock is not sent back");
    assert.equal(put.removeKeys, undefined);
    assert.equal(stored[ZONE], null, "the zone still has no own value: it follows the country");
    assert.deepEqual(zoneBook(read, ZONE).pickupLock, { meters: 150, source: "standard" }, "the zone shows the country's 150 m");
  } finally {
    setLiveMarketZones(null);
  }
});

test("M11: an untouched save of a zone with its own value leaves it to the server (kept), never re-sent", async () => {
  try {
    const { read, publish, puts, stored } = await open({ meters: 0 }, { meters: 150 });
    assert.deepEqual(zoneBook(read, ZONE).pickupLock, { meters: 0, source: "own" }, "off (0) is read as 0, never the default");
    await publish(withFee(zoneBook(read, ZONE), 12));
    assert.equal("pickupLock" in zonePuts(puts)[0]!.document, false);
    assert.deepEqual(stored[ZONE], { meters: 0 }, "the server keeps the stored 0");
  } finally {
    setLiveMarketZones(null);
  }
});

test("M11: the pickup circle control round-trips: a new value is sent as { meters } only and read back as the zone's own", async () => {
  try {
    const { read, publish, puts, settings } = await open(null, { meters: 150 });
    const next: PickupLock = { meters: 200, source: "own" };
    const store = await publish({ ...zoneBook(read, ZONE), pickupLock: next });
    const [put] = zonePuts(puts);
    assert.deepEqual(put!.document["pickupLock"], { meters: 200 }, "only meters: source is served-only");
    assert.equal(put!.removeKeys, undefined);
    const again = (await settings.readSlice("zonePricing", store)) as PricingStore;
    assert.deepEqual(zoneBook(again, ZONE).pickupLock, { meters: 200, source: "own" });
  } finally {
    setLiveMarketZones(null);
  }
});

test("M11: Follow country sends no pickupLock and removeKeys [\"pickupLock\"]; the zone then reads the country's value", async () => {
  try {
    const { read, publish, puts, settings, stored } = await open({ meters: 500 }, { meters: 0 });
    assert.deepEqual(zoneBook(read, ZONE).pickupLock, { meters: 500, source: "own" });
    const store = await publish({ ...zoneBook(read, ZONE), pickupLock: { meters: 500, source: "standard" } });
    const [put] = zonePuts(puts);
    assert.equal("pickupLock" in put!.document, false, "Follow country sends no value");
    assert.deepEqual(put!.removeKeys, ["pickupLock"], "contract.json#pickupLock.radius.useStandard");
    assert.equal(stored[ZONE], null);
    const again = (await settings.readSlice("zonePricing", store)) as PricingStore;
    assert.deepEqual(zoneBook(again, ZONE).pickupLock, { meters: 0, source: "standard" }, "the country's 0 (off) applies");
  } finally {
    setLiveMarketZones(null);
  }
});

test("M11: a zone on its country standard follows the country (never shown as its own value)", async () => {
  try {
    const { read } = await open(null, { meters: 250 }, true);
    assert.deepEqual(zoneBook(read, ZONE).pickupLock, { meters: 250, source: "standard" });
  } finally {
    setLiveMarketZones(null);
  }
});

test("M11: what a save does with pickupLock (no change / value / follow), and the served shape read as the contract's fixtures", () => {
  const own = (meters: number): PickupLock => ({ meters, source: "own" });
  assert.equal(pickupLockChange(own(150), own(150)), null);
  assert.equal(pickupLockChange({ meters: 150, source: "standard" }, { meters: 150, source: "standard" }), null);
  // B (Fable 2 follow-up): typing the value the zone already gets from its country is NOT a change (compared with the served value).
  assert.equal(pickupLockChange({ meters: 150, source: "standard" }, own(150)), null, "the inherited value typed again stays inherited");
  assert.deepEqual(pickupLockChange({ meters: 150, source: "standard" }, own(200)), { meters: 200 }, "a different value becomes the zone's own");
  assert.deepEqual(pickupLockChange(own(150), own(0)), { meters: 0 });
  assert.equal(pickupLockChange(own(150), { meters: 150, source: "standard" }), "follow");
  assert.equal(pickupLockChange(undefined, undefined), null, "an older server: nothing sent");
  const fixtures = JSON.parse(readFileSync(new URL("../../../contracts/fixtures/pickup_lock.json", import.meta.url), "utf8")) as { radius: { cases: { name: string; meters: number; source: string }[] } };
  for (const item of fixtures.radius.cases) assert.deepEqual(pickupLockOfServed({ meters: item.meters, source: item.source }), { meters: item.meters, source: item.source }, item.name);
  assert.equal(pickupLockOfServed(undefined), undefined);
  assert.equal(pickupLockOfServed({ meters: 1001, source: "own" }), undefined, "out of the contract's range");
});

/**
 * Fable 2 follow-up B: a value the admin "typed back" to what the zone (or the Standard) already gets was sent as the
 * zone's own: a zone following its country's 150 m stored 150 as its own, and a Standard on the built-in 300 stored 300.
 * The typed value is now compared with the SERVED one: equal = nothing sent, the zone keeps following.
 */
test("B: a zone that types its country's served value (150) sends no pickupLock and keeps following the country", async () => {
  try {
    const { read, publish, puts, stored, settings } = await open(null, { meters: 150 });
    const store = await publish({ ...withFee(zoneBook(read, ZONE), 12), pickupLock: { meters: 150, source: "own" } });
    const [put] = zonePuts(puts);
    assert.ok(put, "the price change was saved");
    assert.equal("pickupLock" in put!.document, false, "the typed value equals the served one: not sent");
    assert.equal(put!.removeKeys, undefined);
    assert.equal(stored[ZONE], null, "the zone still follows the country");
    const again = (await settings.readSlice("zonePricing", store)) as PricingStore;
    assert.deepEqual(zoneBook(again, ZONE).pickupLock, { meters: 150, source: "standard" });
  } finally {
    setLiveMarketZones(null);
  }
});

test("B: a Standard on the built-in 300 typed back to 300 is no change (nothing stored); 300 → 250 is", () => {
  const served: PickupLock = { meters: 300, source: "default" };
  assert.equal(pickupLockChange(served, { meters: 300, source: "own" }), null);
  assert.deepEqual(pickupLockChange(served, { meters: 250, source: "own" }), { meters: 250 });
});
