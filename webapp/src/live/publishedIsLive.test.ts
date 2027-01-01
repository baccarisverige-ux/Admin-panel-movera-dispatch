import { test, mock } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { withAppPaymentMethods } from "../config/appPaymentMethods.ts";
import { minVersionFieldsOf } from "../config/appUpdateMin.ts";
import { REQUEST_LIMIT_FIELDS, withRequestLimits } from "../config/requestLimits.ts";
import { ONBOARDING_SETTINGS_KEY, type SettingsBook } from "../drivers/onboardingSettings.ts";
import { emptyPricingStore, publishZones, zoneBook, type PricingStore, type ZoneBook } from "../pricing/zonePricing.ts";
import { withPromotionsEnabled } from "../riders/promotionForm/countrySetting.ts";
import { saveDeletionSetting } from "./accountDeletion.ts";
import { countryRulesOf, pricingDocumentOf, readPublished, savePublish, SettingsChanged, type ConfigHttp, type Doc } from "./configDocs.ts";
import { fakeConfigServer } from "./fakeConfigServer.ts";
import { createLiveAdminApi } from "./liveAdminApi.ts";
import { createLiveSettings } from "./liveSettings.ts";
import { scopeName } from "./appDocs.ts";
import { withMoveraCredit } from "./moveraCredit.ts";
import { saveMinVersion } from "./saveMinVersion.ts";
import type { LiveClient } from "./session.ts";
import { withTaximeterLine } from "./taximeterLine.ts";

/**
 * DEEP-ADMIN-PUBLISHED-NOT-LIVE: "Published" is judged against what is LIVE, a page shows and starts from the published
 * values, a press after a lost answer is the same press again, and a colleague's newer change is never written over.
 */
const NOW = "2026-12-31T10:00:00Z";
const CHANGED = /The settings changed since you opened them/;
const without = (document: Doc, ...keys: string[]): Doc => Object.fromEntries(Object.entries(document).filter(([key]) => !keys.includes(key)));
const sek = (kr: number) => ({ amountMinor: kr * 100, currency: "SEK" });
const sample = (name: string) => JSON.parse(readFileSync(new URL(`../../../contracts/fixtures/config/${name}.json`, import.meta.url), "utf8")) as Doc;
type Server = ReturnType<typeof fakeConfigServer>;
type Call = { method: string; path: string; body: Doc; key: string | undefined };

/** `lose`: "before" = the call never reaches the server; "after" = the server did it, its answer is lost. */
function line(server: Server) {
  const calls: Call[] = [];
  let lose: { method: string; tail: string; when: "before" | "after" } | null = null;
  const down = () => Object.assign(new Error("The connection was lost."), { status: 503 });
  const through = (method: "PUT" | "POST", run: (path: string, body: unknown, key?: string) => Promise<unknown>) => async <T,>(path: string, body: unknown, key?: string): Promise<T> => {
    calls.push({ method, path, body: body as Doc, key });
    const now = lose && lose.method === method && path.endsWith(lose.tail) ? lose : null;
    if (now) lose = null;
    if (now?.when === "before") throw down();
    const answer = (await run(path, body, key)) as T;
    if (now) throw down();
    return answer;
  };
  const http: ConfigHttp = { json: server.http.json, put: through("PUT", server.http.put), post: through("POST", server.http.post) };
  return {
    http,
    calls,
    loseSave: (when: "before" | "after") => void (lose = { method: "PUT", tail: "", when }),
    losePublish: (when: "before" | "after") => void (lose = { method: "POST", tail: "/publish", when }),
    of: (method: string) => calls.filter((call) => call.method === method),
  };
}

const withBase = (book: ZoneBook, value: number): ZoneBook => ({ ...book, prices: { ...book.prices, economy: { ...book.prices["economy"]!, base: value } } });
const withFee = (book: ZoneBook, value: number): ZoneBook => ({ ...book, prices: { ...book.prices, economy: { ...book.prices["economy"]!, appFeePct: value } } });
const base = (store: PricingStore, zone: string) => zoneBook(store, zone).prices["economy"]!.base;
const liveBase = (server: Server, id: string) => ((server.liveDocument(`pricing:${id}`)?.["categories"] as Record<string, Doc> | undefined)?.["economy"] as Doc | undefined)?.["base"];
const prices = (id: string, value: number) => pricingDocumentOf(withBase(zoneBook(emptyPricingStore(), id), value), id, null);
type Settings = ReturnType<typeof createLiveSettings>;
const open = async (settings: Settings) => (await settings.readSlice("zonePricing", null)) as PricingStore;
const edit = (store: PricingStore, books: Record<string, ZoneBook>) => publishZones(store, books, "A1", "Pricing update", NOW).store;
const publish = async (settings: Settings, value: PricingStore) => String(await settings.command("admin.pricing.publish", { targetId: "pricing", value }));
/** Time passes for the page's 10 s read window. */
async function later<T>(run: () => Promise<T>): Promise<T> {
  const at = Date.now() + 30_000;
  const now = mock.method(Date, "now", () => at);
  try { return await run(); } finally { now.mock.restore(); }
}

/* ---------------------------------------------------------------- Pricing: the proven faults */

test("D1a a price publish lost between save and publish: the second press that answers Published is live, with the same publish and no new save", async () => {
  const server = fakeConfigServer({ "pricing:Z001": { liveVersion: 2, document: prices("Z001", 45) } });
  const to = line(server);
  const settings = createLiveSettings(to.http, () => NOW);
  const value = edit(await open(settings), { Z001: withBase(zoneBook(await open(settings), "Z001"), 60) });
  to.losePublish("before");
  await assert.rejects(publish(settings, value));
  assert.deepEqual(liveBase(server, "Z001"), sek(45));
  assert.equal(await later(() => publish(settings, value)), "Published.");
  assert.deepEqual(liveBase(server, "Z001"), sek(60));
  assert.equal(to.of("PUT").length, 1);
  const [first, second] = to.of("POST");
  assert.equal(to.of("POST").length, 2);
  assert.deepEqual([second!.key, second!.body], [first!.key, first!.body]);
  assert.ok(first!.key);
});

test("D1b after that failure the page shows the price riders really pay, on a zone and on a country's Standard", async () => {
  for (const id of ["Z001", "standard-SE"]) {
    const server = fakeConfigServer({ [`pricing:${id}`]: { liveVersion: 2, document: prices(id, 45) } });
    const to = line(server);
    const settings = createLiveSettings(to.http, () => NOW);
    const read = await open(settings);
    to.losePublish("before");
    await assert.rejects(publish(settings, edit(read, { [id]: withBase(zoneBook(read, id), 60) })));
    assert.equal(base(await open(createLiveSettings(server.http)), id), 45, id);
    assert.equal(base(await later(() => open(settings)), id), 45, `${id}, the same page read again`);
  }
});

test("D1c a price saved but never published does not go live with another admin's change, saved before or after that page was opened", async () => {
  for (const opened of ["before", "after"]) {
    const server = fakeConfigServer({ "pricing:Z001": { liveVersion: 2, document: prices("Z001", 45) } });
    const to = line(server);
    const a = createLiveSettings(to.http, () => NOW);
    const b = createLiveSettings(server.http, () => NOW);
    const early = opened === "before" ? await open(b) : null;
    const aRead = await open(a);
    to.losePublish("before");
    await assert.rejects(publish(a, edit(aRead, { Z001: withBase(zoneBook(aRead, "Z001"), 450) })));
    const bRead = early ?? (await open(b));
    assert.equal(base(bRead, "Z001"), 45);
    assert.equal(await later(() => publish(b, edit(bRead, { Z001: withFee(zoneBook(bRead, "Z001"), 7) }))), "Published.");
    assert.deepEqual(liveBase(server, "Z001"), sek(45), opened);
    assert.equal(zoneBook(await open(createLiveSettings(server.http)), "Z001").prices["economy"]!.appFeePct, 7);
  }
});

test("D1a through the page's own API: the second press carries the first press's keys to the server", async () => {
  const server = fakeConfigServer({ "pricing:Z001": { liveVersion: 2, document: prices("Z001", 45) } });
  const to = line(server);
  const api = createLiveAdminApi(clientOf(to.http));
  const read = await api.readSlice<PricingStore>("zonePricing", emptyPricingStore());
  const press = () => api.command({ action: "admin.pricing.publish", targetId: "pricing", reason: "x", before: "", after: "", value: edit(read, { Z001: withBase(zoneBook(read, "Z001"), 60) }) } as never);
  for (const lose of [() => to.loseSave("after"), () => to.losePublish("before")]) {
    lose();
    await assert.rejects(press());
  }
  await press();
  assert.deepEqual(liveBase(server, "Z001"), sek(60));
  assert.equal(server.live("pricing:Z001"), 3);
  for (const method of ["PUT", "POST"]) assert.deepEqual([to.of(method).length, new Set(to.of(method).map((call) => call.key)).size, typeof to.of(method)[0]!.key], [2, 1, "string"], method);
});

/* ---------------------------------------------------------------- Pickup pay: published by the same press */

const DRIVER = "driver_app_config:Z001";
const withPickup = (book: ZoneBook, krPerKm: number): ZoneBook => ({ ...book, pickupPay: { ...book.pickupPay, rates: { ...book.pickupPay.rates, economy: { ...book.pickupPay.rates["economy"]!, ranges: book.pickupPay.rates["economy"]!.ranges.map((range) => ({ ...range, krPerKm })) } } } });
const driverPerKm = (server: Server) => at(server.liveDocument(DRIVER)!, "pickupPay.byCategory.economy.ranges") as Doc[];
const pickupServer = () => fakeConfigServer({ "pricing:Z001": { liveVersion: 2, document: prices("Z001", 45) }, [DRIVER]: { liveVersion: 2, document: { ...sample("driver_app_config"), zoneId: "Z001" } } });

test("prices and pickup pay in one press: the server writes the driver document again in between, and both go live", async () => {
  const server = pickupServer();
  const http: ConfigHttp = { ...server.http, post: async <T,>(path: string, body: unknown, key?: string): Promise<T> => {
    const answer = await server.http.post<T>(path, body, key);
    if (path === "/admin/config/pricing/publish") {
      // movera-server rewriteAppDocs: a pricing publish saves the driver document again, as its next draft and live version.
      const now = await server.http.json<{ version: number; document: Doc }>("/admin/config/driver_app_config?zoneId=Z001");
      const saved = await server.http.put<{ version: number }>("/admin/config/driver_app_config", { expectedVersion: now.version, zoneId: "Z001", document: { ...now.document, waiting: { ...(now.document["waiting"] as Doc), freeWaitMin: 9 } } });
      await server.http.post("/admin/config/driver_app_config/publish", { expectedVersion: saved.version, zoneId: "Z001" });
    }
    return answer;
  } };
  const a = createLiveSettings(http);
  const read = await open(a);
  assert.equal(await publish(a, edit(read, { Z001: withPickup(withBase(zoneBook(read, "Z001"), 60), 7) })), "Published.");
  assert.deepEqual(liveBase(server, "Z001"), sek(60));
  assert.deepEqual(driverPerKm(server)[0]!["perKm"], sek(7));
  assert.equal(at(server.liveDocument(DRIVER)!, "waiting.freeWaitMin"), 9, "the server's own words in it stay");
});

test("another admin changed the pickup pay since: nothing is written over it, not even the prices of the same press", async () => {
  const server = pickupServer();
  const a = createLiveSettings(server.http);
  const b = createLiveSettings(server.http);
  const [aRead, bRead] = [await open(a), await open(b)];
  await publish(b, edit(bRead, { Z001: withPickup(zoneBook(bRead, "Z001"), 9) }));
  await assert.rejects(publish(a, edit(aRead, { Z001: withPickup(withBase(zoneBook(aRead, "Z001"), 60), 7) })), CHANGED);
  assert.deepEqual(driverPerKm(server)[0]!["perKm"], sek(9));
  assert.deepEqual(liveBase(server, "Z001"), sek(45));
});

test("two admins changed the pickup pay of different car types: both are live", async () => {
  const server = pickupServer();
  const a = createLiveSettings(server.http);
  const b = createLiveSettings(server.http);
  const [aRead, bRead] = [await open(a), await open(b)];
  const comfort = (book: ZoneBook): ZoneBook => ({ ...book, pickupPay: { ...book.pickupPay, rates: { ...book.pickupPay.rates, comfort: { ...book.pickupPay.rates["comfort"]!, maxPerRide: 99 } } } });
  await publish(b, edit(bRead, { Z001: comfort(zoneBook(bRead, "Z001")) }));
  assert.equal(await publish(a, edit(aRead, { Z001: withPickup(zoneBook(aRead, "Z001"), 7) })), "Published.");
  assert.deepEqual(driverPerKm(server)[0]!["perKm"], sek(7));
  assert.deepEqual(at(server.liveDocument(DRIVER)!, "pickupPay.byCategory.comfort.maxPerRide"), sek(99));
});

/* ---------------------------------------------------------------- Pricing: the neighbouring cases */

test("b the save's answer is lost (done or not done): the second press is the same save, and it goes live once", async () => {
  for (const when of ["before", "after"] as const) {
    const server = fakeConfigServer({ "pricing:Z001": { liveVersion: 2, document: prices("Z001", 45) } });
    const to = line(server);
    const settings = createLiveSettings(to.http, () => NOW);
    const read = await open(settings);
    const value = edit(read, { Z001: withBase(zoneBook(read, "Z001"), 60) });
    to.loseSave(when);
    await assert.rejects(publish(settings, value));
    assert.equal(to.of("POST").length, 0);
    assert.equal(await later(() => publish(settings, value)), "Published.");
    assert.deepEqual(liveBase(server, "Z001"), sek(60));
    assert.equal(server.live("pricing:Z001"), 3);
    const [first, second] = to.of("PUT");
    assert.deepEqual([to.of("PUT").length, second!.key, second!.body], [2, first!.key, first!.body]);
  }
});

test("c the publish was done and its answer lost: no second revision; a colleague's later price is not said to be this one", async () => {
  const start = () => fakeConfigServer({ "pricing:Z001": { liveVersion: 2, document: prices("Z001", 45) } });
  /** As the server serves it (contract.json#pickupLock.adminRead): the distance riders get, also when it is only the default. */
  const serving = (http: ConfigHttp): ConfigHttp => ({ ...http, json: async <T,>(path: string): Promise<T> => {
    const row = await http.json<Doc>(path);
    const withLock = (doc: unknown) => (doc ? { ...(doc as Doc), pickupLock: { meters: 300, source: "default" } } : doc);
    return (path.startsWith("/admin/config/pricing?") ? { ...row, document: withLock(row["document"]), ...(row["liveDocument"] ? { liveDocument: withLock(row["liveDocument"]) } : {}) } : row) as T;
  } });
  const server = start();
  const to = line(server);
  const settings = createLiveSettings(serving(to.http), () => NOW);
  const read = await open(settings);
  const value = edit(read, { Z001: withBase(zoneBook(read, "Z001"), 60) });
  to.losePublish("after");
  await assert.rejects(publish(settings, value));
  assert.equal(await later(() => publish(settings, value)), "Published.");
  assert.equal(server.live("pricing:Z001"), 3);
  assert.equal(server.history("pricing:Z001").length, 2);

  const other = start();
  const lossy = line(other);
  const a = createLiveSettings(lossy.http, () => NOW);
  const aRead = await open(a);
  const aValue = edit(aRead, { Z001: withBase(zoneBook(aRead, "Z001"), 60) });
  lossy.losePublish("after");
  await assert.rejects(publish(a, aValue));
  const b = createLiveSettings(other.http, () => NOW);
  const bRead = await open(b);
  await publish(b, edit(bRead, { Z001: withBase(zoneBook(bRead, "Z001"), 50) }));
  await assert.rejects(later(() => publish(a, aValue)), CHANGED);
  assert.deepEqual(liveBase(other, "Z001"), sek(50));
});

test("a lost answer, then another price typed: the earlier one is not sent again, and never said to be live", async () => {
  for (const when of ["before", "after"] as const) {
    const server = fakeConfigServer({ "pricing:Z001": { liveVersion: 2, document: prices("Z001", 45) } });
    const to = line(server);
    const settings = createLiveSettings(to.http, () => NOW);
    const read = await open(settings);
    to.losePublish(when);
    await assert.rejects(publish(settings, edit(read, { Z001: withBase(zoneBook(read, "Z001"), 60) })));
    const second = later(() => publish(settings, edit(read, { Z001: withBase(zoneBook(read, "Z001"), 55) })));
    if (when === "before") {
      assert.equal(await second, "Published.");
      assert.deepEqual(liveBase(server, "Z001"), sek(55));
    } else {
      await assert.rejects(second, CHANGED);
      assert.deepEqual(liveBase(server, "Z001"), sek(60));
    }
  }
});

test("d two admins changed different prices: both are live, and a draft nobody published is not", async () => {
  for (const id of ["Z001", "standard-SE"]) {
    const server = fakeConfigServer({ [`pricing:${id}`]: { liveVersion: 2, document: prices(id, 45) } });
    const to = line(server);
    const a = createLiveSettings(server.http, () => NOW);
    const b = createLiveSettings(to.http, () => NOW);
    const aRead = await open(a);
    const bRead = await open(b);
    await publish(b, edit(bRead, { [id]: withBase(zoneBook(bRead, id), 50) }));
    const again = await later(() => open(b));
    to.losePublish("before");
    await assert.rejects(publish(b, edit(again, { [id]: withBase(zoneBook(again, id), 450) })));
    assert.equal(await later(() => publish(a, edit(aRead, { [id]: withFee(zoneBook(aRead, id), 7) }))), "Published.");
    assert.deepEqual(liveBase(server, id), sek(50), id);
    assert.equal(zoneBook(await open(createLiveSettings(server.http)), id).prices["economy"]!.appFeePct, 7);
  }
});

test("d both changed the same price: refused with the existing text, nothing written, also after the page read again; the same new price is simply live", async () => {
  for (const id of ["Z001", "standard-SE"]) {
    const server = fakeConfigServer({ [`pricing:${id}`]: { liveVersion: 2, document: prices(id, 45) }, "pricing:Z002": { liveVersion: 2, document: prices("Z002", 45) } });
    const a = createLiveSettings(server.http, () => NOW);
    const b = createLiveSettings(server.http, () => NOW);
    const aRead = await open(a);
    const bRead = await open(b);
    await publish(b, edit(bRead, { [id]: withBase(zoneBook(bRead, id), 50) }));
    const writes = server.writes().length;
    // Another zone in the same press, and another value of this one: nothing of the press is written.
    const value = edit(aRead, { Z002: withBase(zoneBook(aRead, "Z002"), 46), [id]: withFee(withBase(zoneBook(aRead, id), 60), 7) });
    await assert.rejects(later(() => publish(a, value)), CHANGED);
    // The page reads again by itself after the refusal: the edit still began with the older copy.
    assert.equal(base(await later(() => open(a)), id), 50);
    await assert.rejects(later(() => publish(a, value)), CHANGED);
    assert.equal(server.writes().length, writes);
    assert.deepEqual(liveBase(server, id), sek(50));
    assert.equal(await later(() => publish(a, edit(aRead, { [id]: withBase(zoneBook(aRead, id), 50) }))), "Published.");
    assert.equal(server.writes().length, writes, "already live: nothing sent");
  }
});

/** Values that are written as a whole or beside the patch: a stale page must not put the old one back. */
const SPECIAL: Array<{ name: string; start: Doc; theirs: (book: ZoneBook) => ZoneBook; mine: (book: ZoneBook) => ZoneBook; path: string; live: unknown }> = [
  { name: "the PIN distance", start: { pickupLock: { meters: 300 } }, path: "pickupLock.meters", live: 500,
    theirs: (book) => ({ ...book, fees: { ...book.fees, pickupLock: { ...book.fees.pickupLock!, meters: 500 } } }), mine: (book) => ({ ...book, fees: { ...book.fees, pickupLock: { ...book.fees.pickupLock!, meters: 700 } } }) },
  { name: "cleaning claims", start: {}, path: "fees.cleaningClaims.askWithinHours", live: 48,
    theirs: (book) => ({ ...book, fees: { ...book.fees, cleaningClaims: { ...book.fees.cleaningClaims!, askWithinHours: 48 } } }), mine: (book) => ({ ...book, fees: { ...book.fees, cleaningClaims: { ...book.fees.cleaningClaims!, askWithinHours: 72 } } }) },
  { name: "the commission steps, one list", start: {}, path: "categories.economy.base.amountMinor", live: 4500,
    theirs: (book) => ({ ...book, commissionSteps: { ...book.commissionSteps, economy: [{ upToMinor: 10000, pct: 15 }, { upToMinor: null, pct: 10 }] } }), mine: (book) => ({ ...book, commissionSteps: { ...book.commissionSteps, economy: [{ upToMinor: 20000, pct: 12 }, { upToMinor: null, pct: 8 }] } }) },
];
for (const item of SPECIAL) test(`d ${item.name}: a colleague's newer value stays when this admin changed something else, and refuses when it is the same one`, async () => {
  const doc = prices("Z001", 45);
  const server = fakeConfigServer({ "pricing:Z001": { liveVersion: 2, document: { ...doc, ...item.start, fees: { ...(doc["fees"] as Doc), cleaningClaims: { on: false, chargeOn: false, askWithinHours: 24 } } } } });
  const [a, b] = [createLiveSettings(server.http, () => NOW), createLiveSettings(server.http, () => NOW)];
  const [aRead, bRead] = [await open(a), await open(b)];
  await publish(b, edit(bRead, { Z001: item.theirs(zoneBook(bRead, "Z001")) }));
  const theirs = server.liveDocument("pricing:Z001")!;
  await assert.rejects(later(() => publish(a, edit(aRead, { Z001: item.mine(zoneBook(aRead, "Z001")) }))), CHANGED);
  const claimsOn = (book: ZoneBook): ZoneBook => ({ ...book, fees: { ...book.fees, cleaningClaims: { ...book.fees.cleaningClaims!, on: true } } });
  await later(() => publish(a, edit(aRead, { Z001: withFee(claimsOn(zoneBook(aRead, "Z001")), 7) })));
  const live = server.liveDocument("pricing:Z001")!;
  assert.equal(at(live, item.path), item.live);
  assert.equal(at(live, "fees.cleaningClaims.on"), true);
  const economy = (from: Doc) => without((from["categories"] as Record<string, Doc>)["economy"]!, "appFeePct");
  assert.deepEqual(economy(live), economy(theirs));
});

test("g a zone on the Standard: a leftover draft is not shown, the Standard's price is, and a Standard changed since is not copied back", async () => {
  const server = fakeConfigServer({ "pricing:standard-SE": { liveVersion: 2, document: prices("standard-SE", 45) } });
  const leftover = (await server.http.put("/admin/config/pricing", { expectedVersion: 1, zoneId: "Z001", document: prices("Z001", 450) })) as { version: number };
  assert.equal(leftover.version, 2);
  const a = createLiveSettings(server.http, () => NOW);
  const read = await open(a);
  assert.equal(base(read, "Z001"), 45);
  assert.equal(await publish(a, edit(read, { Z001: withFee(zoneBook(read, "Z001"), 7) })), "Published.");
  assert.deepEqual(liveBase(server, "Z001"), sek(45));

  const stale = createLiveSettings(server.http, () => NOW);
  const old = await open(stale);
  const b = createLiveSettings(server.http, () => NOW);
  const bRead = await open(b);
  await publish(b, edit(bRead, { "standard-SE": withBase(zoneBook(bRead, "standard-SE"), 50) }));
  // Its own document starts from the Standard as it is now; the value both changed is refused.
  const writes = server.writes().length;
  await assert.rejects(later(() => publish(stale, edit(old, { Z003: withBase(zoneBook(old, "Z003"), 60) }))), CHANGED);
  assert.equal(server.writes().length, writes);
  assert.equal(await later(() => publish(stale, edit(old, { Z003: withFee(zoneBook(old, "Z003"), 7) }))), "Published.");
  assert.deepEqual(liveBase(server, "Z003"), sek(50));
});

test("h two zones in one press and the second is lost: the message names what is not live; the next press sends only that", async () => {
  const server = fakeConfigServer({ "pricing:Z001": { liveVersion: 2, document: prices("Z001", 45) }, "pricing:Z002": { liveVersion: 2, document: prices("Z002", 45) } });
  const to = line(server);
  const settings = createLiveSettings({ ...to.http, post: async (path, body, key) => { if ((body as Doc)["zoneId"] === "Z002" && to.of("POST").length === 1) to.losePublish("before"); return to.http.post(path, body, key); } }, () => NOW);
  const read = await open(settings);
  const value = edit(read, { Z001: withBase(zoneBook(read, "Z001"), 60), Z002: withBase(zoneBook(read, "Z002"), 61) });
  await assert.rejects(publish(settings, value), (error: Error) => error.message.endsWith(`Not saved: Prices · ${scopeName("Z002")}.`));
  assert.deepEqual([liveBase(server, "Z001"), liveBase(server, "Z002")], [sek(60), sek(45)]);
  // As on the page: read again, only the zone that is not live still differs.
  const again = await later(() => open(settings));
  assert.deepEqual([base(again, "Z001"), base(again, "Z002")], [60, 45]);
  assert.equal(await later(() => publish(settings, edit(again, { Z002: withBase(zoneBook(again, "Z002"), 61) }))), "Published.");
  assert.deepEqual([liveBase(server, "Z001"), liveBase(server, "Z002")], [sek(60), sek(61)]);
  assert.deepEqual([server.live("pricing:Z001"), server.live("pricing:Z002")], [3, 3]);
});

test("a server that does not say what is live: pages work as before, and a draft is never taken for live", async () => {
  const server = fakeConfigServer({ "pricing:Z001": { liveVersion: 2, document: prices("Z001", 45) } }, { liveDocument: false });
  const to = line(server);
  const settings = createLiveSettings(to.http, () => NOW);
  const read = await open(settings);
  assert.equal(base(read, "Z001"), 45);
  const value = edit(read, { Z001: withBase(zoneBook(read, "Z001"), 60) });
  to.losePublish("before");
  await assert.rejects(publish(settings, value));
  // Another tab: the same value is typed, the server's draft holds it, riders do not.
  const row = await readPublished(server.http, "pricing", "Z001");
  assert.ok(await savePublish(server.http, "pricing", "Z001", row, row!.document));
  assert.deepEqual(liveBase(server, "Z001"), sek(60));
});

/* ---------------------------------------------------------------- f: every other page that publishes at once */

const rules = (): Doc => ({ ...countryRulesOf("SE", "SEK", { tips: [10], raiseSteps: [20], driverBonus: { defaultLimit: 150, hardMax: 1000 } } as never, null, { standard: true }), moveraCredit: { enabled: true }, payoutMode: "automatic", payoutSchedule: { frequency: "weekly", day: "monday", time: "08:00" }, walletCreditMax: sek(5000) });
const clientOf = (http: ConfigHttp) => ({ baseUrl: "https://api.example.test", state: () => ({ accessToken: "a" }), admin: () => ({ adminId: "adm_1" }), subscribe: () => () => undefined, del: async () => ({}), json: http.json, put: http.put, post: http.post }) as unknown as LiveClient;

type Page = { name: string; doc: string; id: string; start: () => Doc; /** Opens the page; the answer is its save button. */ open: (http: ConfigHttp) => Promise<() => Promise<unknown>>; changed: (live: Doc) => unknown; to: unknown; /** A published key the page does not own. */ other: (doc: Doc, value: number) => Doc };
const tips = (doc: Doc, value: number): Doc => ({ ...doc, walletCreditMax: sek(value) });
const country = (name: string, patch: (doc: Doc) => Doc, changed: (live: Doc) => unknown, to: unknown): Page => ({
  name, doc: "country_rules", id: "standard-SE", start: rules, changed, to, other: tips,
  open: async (http) => { const copy = await readPublished(http, "country_rules", "standard-SE"); return () => savePublish(http, "country_rules", "standard-SE", copy, patch(copy!.document)); },
});
const at = (doc: Doc, path: string): unknown => path.split(".").reduce<unknown>((value, part) => (value as Doc | undefined)?.[part], doc);
const minVersion = (doc: "rider_app_config" | "driver_app_config"): Page => ({
  name: `Minimum app version (${doc})`, doc, id: "Z001", start: () => sample(doc), changed: (live) => at(live, "appUpdate.minVersion.ios"), to: "2.3.4", other: (found, value) => ({ ...found, appUpdate: { ...(found["appUpdate"] as Doc), noticeDays: value } }),
  open: async (http) => { const copy = await readPublished(http, doc, "Z001"); const fields = minVersionFieldsOf(copy!.document); return () => saveMinVersion(http, doc, "Z001", copy, { ...fields, minVersion: { ...fields.minVersion, ios: "2.3.4" } }); },
});
const PAGES: Page[] = [
  { name: "Payout settings", doc: "country_rules", id: "standard-SE", start: rules, changed: (live) => live["payoutMode"], to: "manual", other: tips, open: async (http) => {
    const seen = await readPublished(http, "country_rules", "standard-SE");
    const api = createLiveAdminApi(clientOf(http));
    return () => api.command({ action: "admin.payout.settings", targetId: "standard-SE", reason: "x", before: "", after: "", value: { country: "SE", mode: "manual", schedule: { frequency: "weekly", day: "monday", time: "08:00" }, seen } } as never).then((answer) => assert.equal(answer.message, "Payout settings published."));
  } },
  { name: "Account deletion", doc: "country_rules", id: "standard-SE", start: rules, changed: (live) => at(live, "accountDeletion.eraseAfterDays"), to: 45, other: tips, open: async (http) => { const seen = await readPublished(http, "country_rules", "standard-SE"); return () => saveDeletionSetting(http, "SE", { eraseEnabled: true, eraseAfterDays: 45 }, seen); } },
  country("Pay in the app", (doc) => withAppPaymentMethods(doc, { approveWaitSeconds: 300 }), (live) => JSON.stringify(live["appPaymentMethods"]), JSON.stringify(withAppPaymentMethods(rules(), { approveWaitSeconds: 300 })["appPaymentMethods"])),
  country("Promotions in this country", (doc) => withPromotionsEnabled(doc, true) as Doc, (live) => at(live, "promotions.enabled"), true),
  country("Movera credit", (doc) => withMoveraCredit(doc, false), (live) => at(live, "moveraCredit.enabled"), false),
  country("Taximeter line", (doc) => (withTaximeterLine(doc, true) as { doc: Doc }).doc, (live) => JSON.stringify(live["moveraCredit"]), JSON.stringify((withTaximeterLine(rules(), true) as { doc: Doc }).doc["moveraCredit"])),
  country("Request limits", (doc) => withRequestLimits(doc, { [REQUEST_LIMIT_FIELDS[0]]: 7 }) as Doc, (live) => JSON.stringify(live["limits"]), JSON.stringify((withRequestLimits(rules(), { [REQUEST_LIMIT_FIELDS[0]]: 7 }) as Doc)["limits"])),
  minVersion("rider_app_config"),
  minVersion("driver_app_config"),
];
const seeded = (page: Page) => fakeConfigServer({ [`${page.doc}:${page.id}`]: { liveVersion: 2, document: page.start() } });
const scope = (page: Page) => (page.id.startsWith("standard-") ? { country: page.id.slice(9) } : { zoneId: page.id });
async function colleague(server: Server, page: Page, document: Doc, alsoPublish: boolean) {
  const now = await server.http.json<{ version: number }>(`/admin/config/${page.doc}?${new URLSearchParams(scope(page) as never)}`);
  const saved = await server.http.put<{ version: number }>(`/admin/config/${page.doc}`, { expectedVersion: now.version, ...scope(page), document });
  if (alsoPublish) await server.http.post(`/admin/config/${page.doc}/publish`, { expectedVersion: saved.version, ...scope(page) });
}

for (const page of PAGES) {
  const key = `${page.doc}:${page.id}`;
  test(`f ${page.name}: a lost publish and a second press: live, by the same publish, with one save`, async () => {
    const server = seeded(page);
    const to = line(server);
    const save = await page.open(to.http);
    to.losePublish("before");
    await assert.rejects(save());
    assert.notDeepEqual(page.changed(server.liveDocument(key)!), page.to);
    await save();
    assert.deepEqual(page.changed(server.liveDocument(key)!), page.to);
    assert.deepEqual([to.of("PUT").length, to.of("POST").length, new Set(to.of("POST").map((call) => call.key)).size], [1, 2, 1]);
  });
  test(`f ${page.name}: a colleague published meanwhile: refused with the existing text, nothing written`, async () => {
    const server = seeded(page);
    const save = await page.open(server.http);
    const theirs = page.other(page.start(), 100);
    await colleague(server, page, theirs, true);
    const writes = server.writes().length;
    await assert.rejects(save(), CHANGED);
    assert.equal(server.live(key), 3);
    // Only the refused save reached the server.
    assert.ok(server.writes().slice(writes).every((call) => call.startsWith("PUT")));
    assert.deepEqual(without(server.liveDocument(key)!, "version"), without(theirs, "version"));
  });
  test(`f ${page.name}: a draft nobody published never goes live with it`, async () => {
    const server = seeded(page);
    await colleague(server, page, page.other(page.start(), 100), false);
    const save = await page.open(server.http);
    if (page.doc === "country_rules") await save();
    else await assert.rejects(save(), /other app settings are saved but not published/);
    const live = server.liveDocument(key)!;
    assert.deepEqual(page.doc === "country_rules" ? live["walletCreditMax"] : at(live, "appUpdate.noticeDays"), page.doc === "country_rules" ? sek(5000) : at(page.start(), "appUpdate.noticeDays"));
  });
}

test("f a kept key that only the unpublished draft holds is named to go: the server would keep it and publish it", async () => {
  const bare = without(rules(), "payoutMode", "payoutSchedule");
  const server = fakeConfigServer({ "country_rules:standard-SE": { liveVersion: 2, document: bare } });
  const page = PAGES.find((item) => item.name === "Movera credit")!;
  for (const opened of ["after", "before"]) {
    const to = line(server);
    let save = opened === "before" ? await page.open(to.http) : null;
    await colleague(server, page, { ...bare, payoutMode: "manual" }, false);
    save ??= await page.open(to.http);
    await save();
    assert.deepEqual(to.of("PUT").at(-1)!.body["removeKeys"], ["payoutMode"], opened);
    assert.equal("payoutMode" in server.liveDocument("country_rules:standard-SE")!, false);
    await colleague(server, page, bare, true);
  }
});

test("f onboarding settings: lost publish and second press; a colleague's publish; a draft nobody published", async () => {
  const start = async () => {
    const book = (await createLiveSettings(fakeConfigServer({}).http).readSlice(ONBOARDING_SETTINGS_KEY, null)) as SettingsBook;
    return book.countries.SE.document as unknown as Doc;
  };
  const document = await start();
  const daysOf = (doc: Doc) => at(doc, "signUpReminders.stuckAfterDays") as number;
  const change = (book: SettingsBook, value: number) => ({ ...book, countries: { ...book.countries, SE: { ...book.countries.SE, document: { ...book.countries.SE.document, signUpReminders: { ...book.countries.SE.document.signUpReminders, stuckAfterDays: value } } } } });
  const press = (settings: Settings, value: unknown) => settings.command("admin.onboarding.publishSettings", { targetId: "SE", value }) as Promise<string>;
  const read = async (settings: Settings) => (await settings.readSlice(ONBOARDING_SETTINGS_KEY, null)) as SettingsBook;
  const was = daysOf(document);
  const live = (server: Server) => daysOf(server.liveDocument("onboarding:standard-SE")!);

  const server = fakeConfigServer({ "onboarding:standard-SE": { liveVersion: 2, document } });
  const to = line(server);
  const a = createLiveSettings(to.http, () => NOW);
  const mine = change(await read(a), was + 1);
  to.losePublish("before");
  await assert.rejects(press(a, mine));
  assert.equal(daysOf((await read(createLiveSettings(server.http))).countries.SE.document as unknown as Doc), was, "another tab shows what is live");
  assert.equal(await press(a, mine), "Published.");
  assert.equal(live(server), was + 1);
  assert.equal(to.of("PUT").length, 1);

  const b = createLiveSettings(server.http, () => NOW);
  const older = change(await read(b), was + 5);
  await press(a, change(await read(a), was + 2));
  await assert.rejects(press(b, older), CHANGED);
  assert.equal(live(server), was + 2);
});

test("f every page that publishes at once shows the published copy: none of them reads the draft for itself", () => {
  for (const file of ["../config/AppPaymentMethodsPanel.tsx", "../config/PromotionsCountryPanel.tsx", "../config/RequestLimitsPanel.tsx", "../config/AppUpdatePanel.tsx", "./LiveMoveraCredit.tsx", "./LivePayoutSettings.tsx", "./LiveDeletionRequests.tsx", "./accountDeletion.ts", "./liveAdminApi.ts"]) {
    const source = readFileSync(new URL(file, import.meta.url), "utf8");
    assert.match(source, /readPublished\(/, file);
    assert.doesNotMatch(source, /readDraft\(/, file);
  }
  assert.match(readFileSync(new URL("./LivePayoutSettings.tsx", import.meta.url), "utf8"), /seen: draft\.data/);
  assert.ok(new SettingsChanged() instanceof Error);
});
