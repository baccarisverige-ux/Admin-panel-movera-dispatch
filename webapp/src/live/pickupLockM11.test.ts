import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { emptyPricingStore, publishZones, zoneBook, type PricingStore, type ZoneBook } from "../pricing/zonePricing.ts";
import { pickupLockOf, pickupLockOutgoing, type PickupLockState } from "../pricing/pickupLock.ts";
import { setLiveMarketZones } from "../markets/markets.ts";
import { pricingDocumentOf, type ConfigHttp, type Doc } from "./configDocs.ts";
import { createLiveSettings } from "./liveSettings.ts";

/**
 * Fable 2 M11 (contract.json#pickupLock.adminRead / radius, configDocs.keptKeys.pricing), moved onto the released
 * pickup circle (pricing/pickupLock.ts, ZoneBook.fees.pickupLock { meters, source, served, useStandard }; admin
 * decision 2026-12-15, option A). The rules that hold: a pricing publish never sends pickupLock for a zone whose
 * value is "standard" or "default" unless the admin edited the number; a value is re-sent only when it is the
 * document's own ("own"), as { meters } (source is served only); "Use country standard" = no key + removeKeys
 * ["pickupLock"]; typing back the served value is no change; an older server (no pickupLock served) is never sent it.
 */

type Row = { version: number; liveVersion: number; usesStandard: boolean; document: Doc };
type Put = { scope: string; document: Doc; removeKeys?: string[] };

/**
 * A server with the contract's pickupLock rules: GET serves pickupLock { meters, source } resolved own → standard →
 * default 300 (none at all with served: false, an older server); a PUT drops source, keeps the stored value when the
 * key is left out, and removes it on removeKeys.
 */
function circleServer(rows: Record<string, Row>, stored: Record<string, { meters: number } | null>, { served: serves = true, standardAsOwn = false } = {}) {
  const puts: Put[] = [];
  const scopeOf = (path: string) => {
    const url = new URL(`http://x${path}`);
    return url.searchParams.get("zoneId") ?? `standard-${url.searchParams.get("country")}`;
  };
  const served = (scope: string, usesStandard: boolean): { meters: number; source: string } => {
    if (!usesStandard && stored[scope]) return { meters: stored[scope]!.meters, source: "own" };
    // standardAsOwn: a zone on its country standard is served the standard document as it is (its own value, "own").
    if (usesStandard && standardAsOwn && stored["standard-SE"]) return { meters: stored["standard-SE"]!.meters, source: "own" };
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
      const document = { ...structuredClone(row.document), ...(serves ? { pickupLock: served(scope, row.usesStandard) } : {}) };
      return { ...structuredClone(row), document } as T;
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
const withLock = (book: ZoneBook, lock: PickupLockState | null): ZoneBook => ({ ...book, fees: { ...book.fees, pickupLock: lock } });

async function open(zoneStored: { meters: number } | null, standardStored: { meters: number } | null, options: { usesStandard?: boolean; served?: boolean; standardAsOwn?: boolean } = {}) {
  setLiveMarketZones([{ id: ZONE, name: "Södermalm", city: "Stockholm", kind: "operating", center: [0, 0], country: "SE" }]);
  const doc = pricingDocumentOf(zoneBook(emptyPricingStore(), ZONE), ZONE, null);
  const server = circleServer(
    {
      [ZONE]: { version: 4, liveVersion: 2, usesStandard: options.usesStandard ?? false, document: doc },
      "standard-SE": { version: 2, liveVersion: 1, usesStandard: false, document: pricingDocumentOf(zoneBook(emptyPricingStore(), "standard-SE"), "standard-SE", null) },
    },
    { [ZONE]: zoneStored, "standard-SE": standardStored },
    { served: options.served ?? true, standardAsOwn: options.standardAsOwn ?? false },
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

const zonePut = (puts: Put[]) => puts.find((put) => put.scope === ZONE);

test("M11 rule 1: an untouched whole save of a zone with its own value re-sends the stored value as { meters } only (no source)", async () => {
  try {
    const { read, publish, puts, stored } = await open({ meters: 0 }, { meters: 150 });
    assert.deepEqual(zoneBook(read, ZONE).fees.pickupLock, { meters: 0, source: "own", served: 0 }, "off (0) is read as 0, never the default");
    await publish(withFee(zoneBook(read, ZONE), 12));
    const put = zonePut(puts);
    assert.ok(put, "the price change was saved");
    assert.deepEqual(put.document["pickupLock"], { meters: 0 }, "the stored value, never source");
    assert.equal(put.removeKeys, undefined);
    assert.deepEqual(stored[ZONE], { meters: 0 }, "the server keeps the stored 0");
  } finally {
    setLiveMarketZones(null);
  }
});

test("M11 rule 2: an untouched save of a zone that follows its country sends no pickupLock (an inherited value stays inherited)", async () => {
  try {
    const { read, publish, puts, stored } = await open(null, { meters: 150 });
    assert.deepEqual(zoneBook(read, ZONE).fees.pickupLock, { meters: 150, source: "standard", served: 150 }, "the zone shows the country's 150 m");
    await publish(withFee(zoneBook(read, ZONE), 12));
    const put = zonePut(puts);
    assert.ok(put, "the price change was saved");
    assert.equal("pickupLock" in put.document, false, "the served pickupLock is not sent back");
    assert.equal(put.removeKeys, undefined);
    assert.equal(stored[ZONE], null, "the zone still has no own value: it follows the country");
  } finally {
    setLiveMarketZones(null);
  }
});

test("M11 rule 3: an untouched save of a zone on the built-in default (300) sends no pickupLock", async () => {
  try {
    const { read, publish, puts, stored } = await open(null, null);
    assert.deepEqual(zoneBook(read, ZONE).fees.pickupLock, { meters: 300, source: "default", served: 300 });
    await publish(withFee(zoneBook(read, ZONE), 12));
    const put = zonePut(puts);
    assert.ok(put);
    assert.equal("pickupLock" in put.document, false);
    assert.equal(put.removeKeys, undefined);
    assert.equal(stored[ZONE], null);
  } finally {
    setLiveMarketZones(null);
  }
});

test("M11 rule 4: Use country standard sends no pickupLock and removeKeys [\"pickupLock\"]; the zone then reads the country's value", async () => {
  try {
    const { read, publish, puts, settings, stored } = await open({ meters: 500 }, { meters: 0 });
    const lock = zoneBook(read, ZONE).fees.pickupLock!;
    assert.deepEqual(lock, { meters: 500, source: "own", served: 500 });
    const store = await publish(withLock(zoneBook(read, ZONE), { ...lock, useStandard: true }));
    const put = zonePut(puts)!;
    assert.equal("pickupLock" in put.document, false, "Use country standard sends no value");
    assert.deepEqual(put.removeKeys, ["pickupLock"], "contract.json#pickupLock.radius.useStandard");
    assert.equal(stored[ZONE], null);
    const again = (await settings.readSlice("zonePricing", store)) as PricingStore;
    assert.deepEqual(zoneBook(again, ZONE).fees.pickupLock, { meters: 0, source: "standard", served: 0 }, "the country's 0 (off) applies");
  } finally {
    setLiveMarketZones(null);
  }
});

test("M11 rule 5: editing the number on a zone that follows its country sends { meters } only; read back, the value is the zone's own", async () => {
  try {
    const { read, publish, puts, settings } = await open(null, { meters: 150 });
    const store = await publish(withLock(zoneBook(read, ZONE), { ...zoneBook(read, ZONE).fees.pickupLock!, meters: 200 }));
    const put = zonePut(puts)!;
    assert.deepEqual(put.document["pickupLock"], { meters: 200 }, "only meters: source is served-only");
    assert.equal(put.removeKeys, undefined);
    const again = (await settings.readSlice("zonePricing", store)) as PricingStore;
    assert.deepEqual(zoneBook(again, ZONE).fees.pickupLock, { meters: 200, source: "own", served: 200 });
  } finally {
    setLiveMarketZones(null);
  }
});

test("M11 rule 6: an older server that serves no pickupLock: no setting on the page and nothing sent", async () => {
  try {
    const { read, publish, puts } = await open({ meters: 120 }, { meters: 150 }, { served: false });
    assert.equal(zoneBook(read, ZONE).fees.pickupLock, null, "no setting to edit");
    await publish(withFee(zoneBook(read, ZONE), 12));
    const put = zonePut(puts)!;
    assert.equal("pickupLock" in put.document, false);
    assert.equal(put.removeKeys, undefined);
  } finally {
    setLiveMarketZones(null);
  }
});

/**
 * Fable 2 follow-up B: a value the admin "typed back" to what the zone (or the Standard) already gets was sent as the
 * zone's own. The typed value is compared with the SERVED one: equal = nothing sent, the zone keeps following.
 */
test("B: a zone that types its country's served value (400, then 150 again) sends no pickupLock and keeps following the country", async () => {
  try {
    const { read, publish, puts, stored, settings } = await open(null, { meters: 150 });
    const served = zoneBook(read, ZONE).fees.pickupLock!;
    const typed = { ...{ ...served, meters: 400 }, meters: 150 };
    const store = await publish(withLock(withFee(zoneBook(read, ZONE), 12), typed));
    const put = zonePut(puts)!;
    assert.equal("pickupLock" in put.document, false, "the typed value equals the served one: not sent");
    assert.equal(put.removeKeys, undefined);
    assert.equal(stored[ZONE], null, "the zone still follows the country");
    const again = (await settings.readSlice("zonePricing", store)) as PricingStore;
    assert.deepEqual(zoneBook(again, ZONE).fees.pickupLock, { meters: 150, source: "standard", served: 150 });
  } finally {
    setLiveMarketZones(null);
  }
});

test("B: a Standard on the built-in 300 typed back to 300 is no change (nothing stored); 300 → 250 is", () => {
  const served: PickupLockState = { meters: 300, source: "default", served: 300 };
  assert.deepEqual(pickupLockOutgoing({ ...served, meters: 300 }), { write: null, remove: false });
  assert.deepEqual(pickupLockOutgoing({ ...served, meters: 250 }), { write: { meters: 250 }, remove: false });
});

test("M11: what a save does with pickupLock per state, and the contract's served fixtures read as they are served", () => {
  const state = (meters: number, source: PickupLockState["source"], served = meters): PickupLockState => ({ meters, source, served });
  assert.deepEqual(pickupLockOutgoing(state(150, "own")), { write: { meters: 150 }, remove: false }, "own: re-sent as stored");
  assert.deepEqual(pickupLockOutgoing(state(150, "standard")), { write: null, remove: false }, "standard untouched: nothing");
  assert.deepEqual(pickupLockOutgoing(state(300, "default")), { write: null, remove: false }, "default untouched: nothing");
  assert.deepEqual(pickupLockOutgoing(state(200, "standard", 150)), { write: { meters: 200 }, remove: false }, "a different value becomes the zone's own");
  assert.deepEqual(pickupLockOutgoing(state(0, "own", 150)), { write: { meters: 0 }, remove: false });
  assert.deepEqual(pickupLockOutgoing({ ...state(150, "own"), useStandard: true }), { write: null, remove: true });
  assert.deepEqual(pickupLockOutgoing(null), { write: null, remove: false }, "an older server: nothing sent");
  const fixtures = JSON.parse(readFileSync(new URL("../../../contracts/fixtures/pickup_lock.json", import.meta.url), "utf8")) as { radius: { cases: { name: string; meters: number; source: string }[] } };
  for (const item of fixtures.radius.cases) {
    assert.deepEqual(pickupLockOf({ pickupLock: { meters: item.meters, source: item.source } }), { meters: item.meters, source: item.source, served: item.meters }, item.name);
  }
  assert.equal(pickupLockOf({}), null);
});

/**
 * Hardening (admin 2026-12-15): a zone on its country standard (usesStandard) follows the country and is never shown
 * as its own value, even when a server serves it the standard document's own pickupLock as "own" (the real server
 * serves "standard" there). Before: read as "own" and re-sent on any whole save, storing the country's value as the
 * zone's own.
 */
test("M11: a zone on its country standard follows the country (never its own value), even when served as own; a save sends no pickupLock", async () => {
  try {
    const { read, publish, puts, stored } = await open(null, { meters: 250 }, { usesStandard: true, standardAsOwn: true });
    assert.deepEqual(zoneBook(read, ZONE).fees.pickupLock, { meters: 250, source: "standard", served: 250 });
    await publish(withFee(zoneBook(read, ZONE), 12));
    const put = zonePut(puts)!;
    assert.equal("pickupLock" in put.document, false, "the country's value is not stored as the zone's own");
    assert.equal(put.removeKeys, undefined);
    assert.equal(stored[ZONE], null);
  } finally {
    setLiveMarketZones(null);
  }
});
