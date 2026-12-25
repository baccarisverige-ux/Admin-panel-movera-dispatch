import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { emptyPricingStore, normalizeStore, publishZones, SLICE_KEY, zoneBook, type PricingStore, type ZoneBook } from "../pricing/zonePricing.ts";
import { DISPATCH_KEY, draftRules, emptyDispatchBook, liveRules, normalizeDispatchBook, publish as publishRules } from "../dispatch/rules.ts";
import { dispatchDocumentOf, pricingDocumentOf, type ConfigHttp, type Doc } from "./configDocs.ts";
import { fakeConfigServer } from "./fakeConfigServer.ts";
import { createLiveSettings } from "./liveSettings.ts";

/**
 * MONEY: Pricing › Pickup pay is the server's (DriverAppConfig.pickupPay, contracts/CONTRACT.md §3.2): the page shows
 * what the server has, a publish writes only what the admin changed, and what could not be read is never written.
 */
const sample = (name: string) => JSON.parse(readFileSync(new URL(`../../../contracts/fixtures/config/${name}.json`, import.meta.url), "utf8")) as Doc;
const sek = (amountMinor: number) => ({ amountMinor, currency: "SEK" });
const rate = (perKm: number, more: Doc = {}): Doc => ({ enabled: true, maxPerRide: null, ranges: [{ fromKm: 0, toKm: null, perKm: sek(perKm), perMin: sek(70) }], riderFee: { live: null, reservation: null }, ...more });
const PAY = {
  perKm: sek(111), perMin: sek(22), freeKm: 0, freeMin: 0, display: "total",
  offers: { radar: true, exclusive: false, exclusiveReservation: true, assigned: true, nextTrip: true },
  byCategory: { economy: rate(777), comfort: rate(888, { maxPerRide: sek(12300), keptByServer: 7 }) },
};
const NOTHING = "nothing set yet";
const driver = (pickupPay: unknown = PAY): Doc => {
  const doc: Doc = { ...sample("driver_app_config"), pickupPay };
  if (pickupPay === NOTHING) delete doc["pickupPay"];
  return doc;
};
const prices = (id: string) => pricingDocumentOf(zoneBook(emptyPricingStore(), id), id, null);

type Seed = Parameters<typeof fakeConfigServer>[0];
/** Sweden's Standard, Z001 on the Standard, Z002 with its own documents. */
const seed = (own: Doc = driver()): Seed => ({
  "pricing:standard-SE": { liveVersion: 1, document: prices("standard-SE") },
  "pricing:Z002": { liveVersion: 2, document: prices("Z002") },
  "driver_app_config:standard-SE": { liveVersion: 1, document: driver() },
  "driver_app_config:Z002": { liveVersion: 2, document: own },
});

function open(from: Seed = seed(), fail: (method: string, path: string, body?: unknown) => boolean = () => false) {
  const server = fakeConfigServer(from);
  const down = () => Object.assign(new Error("down"), { status: 503 });
  const http: ConfigHttp = {
    json: async (path) => { if (fail("GET", path)) throw down(); return server.http.json(path); },
    put: async (path, body) => { if (fail("PUT", path, body)) throw down(); return server.http.put(path, body); },
    post: async (path, body) => { if (fail("POST", path, body)) throw down(); return server.http.post(path, body); },
  };
  const settings = createLiveSettings(http, () => "2026-12-25T10:00:00Z");
  const read = async () => normalizeStore(await settings.readSlice(SLICE_KEY, emptyPricingStore()));
  return { server, read, settings };
}
async function publish(at: ReturnType<typeof open>, store: PricingStore, changes: Record<string, (book: ZoneBook) => void>) {
  const drafts = Object.fromEntries(Object.entries(changes).map(([id, change]) => { const book = structuredClone(zoneBook(store, id)); change(book); return [id, book]; }));
  const next = publishZones(store, drafts, "adm_1", "Pricing update", "2026-12-25T10:00:00Z");
  assert.equal(next.error, undefined);
  return String(await at.settings.command("admin.pricing.publish", { targetId: "pricing", value: next.store }));
}
const pay = (book: ZoneBook) => book.pickupPay.rates;
const readState = (store: PricingStore, id: string) => (zoneBook(store, id) as ZoneBook & { pickupRead?: unknown }).pickupRead;
const driverWrites = (at: ReturnType<typeof open>) => at.server.writes().filter((line) => line.includes("driver_app_config"));
const withoutStamps = (doc: Doc | null) => ({ ...doc, version: 0, publishedAt: "" });

test("R1: the page shows the pickup pay the server has, a zone's own and through the Standard", async () => {
  const store = await open(seed(driver({ ...PAY, byCategory: { ...PAY.byCategory, comfort: rate(999) } }))).read();
  assert.equal(pay(zoneBook(store, "Z002")).comfort!.ranges[0]!.krPerKm, 9.99);
  assert.equal(pay(zoneBook(store, "Z001")).comfort!.ranges[0]!.krPerKm, 8.88);
  assert.equal(pay(zoneBook(store, "standard-SE")).comfort!.maxPerRide, 123);
  assert.equal(zoneBook(store, "Z002").pickupPay.offers.exclusive, false);
  assert.equal(pay(zoneBook(store, "Z002")).premium!.enabled, false, "a category the server does not list has no pickup pay");
});

test("R3: a change of pickup pay is written to the driver document, only the changed keys", async () => {
  const at = open();
  const store = await at.read();
  await publish(at, store, { Z002: (book) => { pay(book).comfort!.ranges[0]!.krPerKm = 9; book.pickupPay.offers.exclusive = true; } });
  const expected = structuredClone(driver()) as { pickupPay: typeof PAY };
  (expected.pickupPay.byCategory.comfort["ranges"] as Array<{ perKm: unknown }>)[0]!.perKm = sek(900);
  expected.pickupPay.offers.exclusive = true;
  assert.deepEqual(withoutStamps(at.server.liveDocument("driver_app_config:Z002")), withoutStamps(expected));
  assert.deepEqual(driverWrites(at), ["PUT /admin/config/driver_app_config Z002", "POST /admin/config/driver_app_config/publish Z002"]);
  assert.equal(at.server.live("pricing:Z002"), 2, "the prices did not change, so they are not published again");
});

test("R3: a category the server does not list yet is written whole when the admin turns it on", async () => {
  const at = open();
  const store = await at.read();
  await publish(at, store, { Z002: (book) => { pay(book).premium!.enabled = true; pay(book).premium!.ranges[0]!.krPerKm = 5; } });
  const made = (at.server.liveDocument("driver_app_config:Z002")!["pickupPay"] as typeof PAY).byCategory as Record<string, Doc>;
  assert.deepEqual(made["premium"], { enabled: true, maxPerRide: null, ranges: [{ fromKm: 0, toKm: null, perKm: sek(500), perMin: sek(0) }], riderFee: { live: null, reservation: null } });
  assert.deepEqual(made["comfort"], PAY.byCategory.comfort);
});

test("R3: the rider's pickup fee is the pricing document's; the driver document is not written for it", async () => {
  const at = open();
  const store = await at.read();
  await publish(at, store, { Z002: (book) => { pay(book).comfort!.riderFee.live = { on: true, amount: 12 }; } });
  assert.deepEqual(driverWrites(at), []);
  assert.equal(at.server.live("pricing:Z002"), 3);
});

test("R4: a publish of another price does not write the driver document, also when pickup pay changed on the server meanwhile", async () => {
  const at = open();
  const old = await at.read();
  const live = at.server.liveDocument("driver_app_config:Z002")!;
  (live["pickupPay"] as typeof PAY).byCategory.economy = rate(555);
  await at.read();
  await publish(at, old, { Z002: (book) => { book.prices.economy!.base += 5; } });
  assert.deepEqual(driverWrites(at), []);
  assert.equal(at.server.live("pricing:Z002"), 3);
});

for (const [name, own, fail] of [
  ["the read fails", driver(), (method: string, path: string) => method === "GET" && path.includes("driver_app_config") && path.includes("Z002")],
  ["the shape is not understood", driver({ perKm: sek(250) }), () => false],
  ["an amount is in another currency", driver({ ...PAY, byCategory: { economy: rate(1, { maxPerRide: { amountMinor: 1, currency: "EUR" } }) } }), () => false],
] as const) {
  test(`R2: ${name}: the zone's pickup pay is unread and a change of it is refused before anything is written`, async () => {
    const at = open(seed(own), fail);
    const store = await at.read();
    assert.equal(readState(store, "Z002"), null);
    assert.equal(Object.values(pay(zoneBook(store, "Z002"))).some((item) => item.enabled || item.ranges.some((range) => range.krPerKm > 0)), false, "no built-in numbers");
    await assert.rejects(publish(at, store, { "standard-SE": (book) => { book.prices.economy!.base += 1; }, Z002: (book) => { pay(book).comfort!.enabled = true; } }), /Could not be read from the server/);
    assert.deepEqual(at.server.writes(), []);
    await publish(at, store, { Z002: (book) => { book.prices.economy!.base += 1; } });
    assert.deepEqual(driverWrites(at), []);
  });
}

test("R2: a zone without a driver document is unread", async () => {
  const from = seed();
  delete from["driver_app_config:standard-SE"];
  const at = open(from);
  const store = await at.read();
  assert.equal(readState(store, "Z001"), null);
  await assert.rejects(publish(at, store, { Z001: (book) => { pay(book).comfort!.enabled = true; } }), /Could not be read from the server/);
  assert.deepEqual(at.server.writes(), []);
});

test("R2: nothing set yet: every category and offer is shown off with 0, and only what the admin typed is written", async () => {
  const at = open(seed(driver(NOTHING)));
  const store = await at.read();
  assert.notEqual(readState(store, "Z002"), null);
  const book = zoneBook(store, "Z002");
  assert.equal(Object.values(pay(book)).some((item) => item.enabled || item.ranges.some((range) => range.krPerKm > 0 || range.krPerMinute > 0)), false);
  assert.equal(Object.values(book.pickupPay.offers).some(Boolean), false);
  await publish(at, store, { Z002: (draft) => { pay(draft).comfort!.enabled = true; pay(draft).comfort!.ranges[0]!.krPerKm = 4; draft.pickupPay.offers.radar = true; } });
  assert.deepEqual(at.server.liveDocument("driver_app_config:Z002")!["pickupPay"], {
    display: "total",
    offers: { radar: true, exclusive: false, exclusiveReservation: false, assigned: false, nextTrip: false },
    byCategory: { comfort: { enabled: true, maxPerRide: null, ranges: [{ fromKm: 0, toKm: null, perKm: sek(400), perMin: sek(0) }], riderFee: { live: null, reservation: null } } },
  });
});

test("R5: opening the page, and a publish with no change, write nothing", async () => {
  const at = open();
  const store = await at.read();
  await at.settings.command("admin.pricing.publish", { targetId: "pricing", value: store });
  assert.deepEqual(at.server.writes(), []);
  assert.notEqual(readState(store, "Z002"), undefined);
});

test("R6: a write that fails is never said to be published; the part and the zone are named", async () => {
  const at = open(seed(), (method, path, body) => method === "PUT" && path.includes("driver_app_config") && (body as { zoneId?: string }).zoneId === "Z002");
  const store = await at.read();
  await assert.rejects(publish(at, store, { Z002: (book) => { book.prices.economy!.base += 1; pay(book).comfort!.maxPerRide = 50; } }), /Not saved: Pickup pay · .+\./);
});

test("R6: a draft that was saved but not published is not shown as what drivers get, and the next publish repairs it", async () => {
  let broken = true;
  const at = open(seed(), (method, path) => broken && method === "POST" && path.includes("driver_app_config"));
  const change = (book: ZoneBook) => { pay(book).comfort!.maxPerRide = 50; };
  await assert.rejects(publish(at, await at.read(), { Z002: change }));
  broken = false;
  const store = await at.read();
  assert.equal(pay(zoneBook(store, "Z002")).comfort!.maxPerRide, 123);
  await publish(at, store, { Z002: change });
  assert.deepEqual((at.server.liveDocument("driver_app_config:Z002")!["pickupPay"] as typeof PAY).byCategory.comfort["maxPerRide"], sek(5000));
});

test("R4: driver settings another admin saved but did not publish are not made live by a pickup pay publish", async () => {
  const from = seed();
  const at = open({ ...from, "driver_app_config:Z002": { liveVersion: 2, document: driver() } });
  const store = await at.read();
  await at.server.http.put("/admin/config/driver_app_config", { expectedVersion: 3, zoneId: "Z002", document: { ...driver(), drivingLimits: { maxHoursPerDay: 1 } } });
  const before = at.server.writes().length;
  await assert.rejects(publish(at, store, { Z002: (book) => { pay(book).comfort!.maxPerRide = 50; } }), /saved but not published/);
  assert.equal(at.server.writes().length, before);
});

test("the Standard's pickup pay reaches a zone on the Standard without a copy of its own", async () => {
  const at = open();
  const store = await at.read();
  const change = (book: ZoneBook) => { pay(book).comfort!.maxPerRide = 50; };
  await publish(at, store, { "standard-SE": change, Z001: change });
  assert.deepEqual(driverWrites(at), ["PUT /admin/config/driver_app_config country=SE", "POST /admin/config/driver_app_config/publish country=SE"]);
  assert.equal(at.server.live("driver_app_config:Z001"), 0);
  assert.equal(at.server.live("pricing:Z001"), 0);
});

test("R2: a driver document made new by another page holds no pickup pay (never the built-in amounts)", async () => {
  const at = open({ "dispatch:standard-SE": { liveVersion: 1, document: dispatchDocumentOf(liveRules(emptyDispatchBook(), "standard-SE"), "standard-SE", null) } });
  const book = normalizeDispatchBook(await at.settings.readSlice(DISPATCH_KEY, emptyDispatchBook()));
  const zone = structuredClone(draftRules(book, "standard-SE"));
  zone.radar.drivers += 1;
  const next = publishRules(book, { "standard-SE": zone }, {}, ["standard-SE"], "adm_1", "2026-12-25T10:00:00Z", "", { direct: true });
  await at.settings.command("admin.dispatch.publish", { targetId: "dispatch rules", value: next.book });
  const made = at.server.liveDocument("driver_app_config:standard-SE");
  assert.ok(made?.["offers"], "the document is made");
  assert.equal(made["pickupPay"], undefined);
});
