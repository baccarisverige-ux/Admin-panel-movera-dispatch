import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { emptyPricingStore, publishZones, zoneBook } from "../pricing/zonePricing.ts";
import { emptyDispatchBook, liveRules, publish, zoneDefault } from "../dispatch/rules.ts";
import { OWNED, SettingsChanged, bookOfPricing, countryRulesOf, dispatchDocumentOf, pricingDocumentOf, rulesOfDispatch, savePublish, withOwned, zoneFacts, type ConfigHttp, type Doc } from "./configDocs.ts";
import { type SettingsAnswer, createLiveSettings, standardMarks } from "./liveSettings.ts";

/** A settings command's words (a save of the dispatch tools answers with the slice too). */
const said = (answer: string | SettingsAnswer | null) => (typeof answer === "string" ? answer : answer?.message ?? "");

/** Contract v0.8.0 settings flow (owner 2026-10-27): exporters, the Standard per country, publish without a second admin. */

const sample = (name: string) => JSON.parse(readFileSync(new URL(`../../../contracts/fixtures/config/${name}.json`, import.meta.url), "utf8")) as Doc;

type Call = { method: string; path: string; body?: unknown };
function fakeServer(drafts: Record<string, Doc & { version: number; liveVersion: number; usesStandard?: boolean; document: Doc }>, options: { conflict?: boolean } = {}) {
  const calls: Call[] = [];
  const keyOf = (path: string) => {
    const url = new URL(`http://x${path}`);
    const doc = url.pathname.split("/")[3]!;
    return `${doc}:${url.searchParams.get("zoneId") ?? `standard-${url.searchParams.get("country")}`}`;
  };
  const http: ConfigHttp = {
    json: async <T,>(path: string) => {
      calls.push({ method: "GET", path });
      const found = drafts[keyOf(path)];
      if (!found) throw Object.assign(new Error("not found"), { status: 404 });
      return structuredClone(found) as T;
    },
    put: async <T,>(path: string, body: unknown) => {
      calls.push({ method: "PUT", path, body });
      if (options.conflict) throw Object.assign(new Error("changed"), { status: 409 });
      return { version: ((body as { expectedVersion: number }).expectedVersion) + 1 } as T;
    },
    post: async <T,>(path: string, body: unknown) => {
      calls.push({ method: "POST", path, body });
      return { version: 7 } as T;
    },
  };
  return { http, calls };
}

test("PricingDocument from the Pricing page: minor units, ONE seat fee on Child Seat only (v0.7.1), the contract sample's keys", () => {
  const store = emptyPricingStore();
  const book = zoneBook(store, "Z001");
  const doc = pricingDocumentOf(book, "Z001", { surge: { maxMultiplier: 3, notifyDrivers: true }, stopFreeWaitMin: 3 });
  const fixture = sample("pricing_document");
  // v0.7.1 (owner 2026-10-27): no free minutes at a stop and no separate surge maximum (the slider is the maximum).
  const gone = new Set(["stopFreeWaitMin"]);
  // v0.18.13 / v0.18.88 (contract.json#fleetShareRemoved, #fleetPayoutWhole): no fleetCommissionPct; the admin never sends it.
  assert.ok(!("fleetCommissionPct" in doc));
  assert.deepEqual(Object.keys(doc).sort(), Object.keys(fixture).filter((k) => !gone.has(k)).sort());
  assert.ok(!("stopFreeWaitMin" in doc));
  const surge = doc["surge"] as Doc;
  assert.ok(!("maxMultiplier" in surge));
  // v0.7.2 (owner 2026-10-28): no surge notice; an old notifyDrivers on the server is not written back.
  assert.ok(!("notifyDrivers" in surge));
  assert.deepEqual(Object.keys(surge).sort(), ["scheduled", "smart"]);
  const categories = doc["categories"] as Record<string, Doc>;
  assert.deepEqual(categories["economy"]!["base"], { amountMinor: Math.round(book.prices["economy"]!.base * 100), currency: "SEK" });
  for (const [id, category] of Object.entries(categories)) {
    assert.ok(!("babySeatFee" in category), `${id} has no baby seat fee`);
    assert.equal("childSeatFee" in category, id === "child_seat", `${id}: seat fee only on Child Seat`);
  }
  assert.deepEqual(categories["child_seat"]!["childSeatFee"], { amountMinor: 1500, currency: "SEK" });
  // The admin's contract copy is older (seat fees on every category there); the other keys match.
  const seat = new Set(["babySeatFee", "childSeatFee"]);
  // J5b (contract v0.18.86, supervisor must-fix 3): commissionSteps is optional in the contract sample; the admin always writes it ([] = none).
  assert.deepEqual(categories["economy"]!["commissionSteps"], []);
  assert.deepEqual(Object.keys(categories["economy"]!).filter((k) => k !== "commissionSteps").sort(), Object.keys((fixture["categories"] as Record<string, Doc>)["economy"]!).filter((k) => !seat.has(k)).sort());
  // Back to the page: the same book. v0.18.222 (contract.json#pickupLock): an untouched default pickupLock is not written,
  // and a document without it reads as "the server does not serve it" (an older server): pickupLock null.
  assert.equal("pickupLock" in doc, false);
  assert.deepEqual(bookOfPricing(doc, zoneBook(emptyPricingStore(), "Z001")), { ...book, fees: { ...book.fees, pickupLock: null }, version: 1 });
});

test("v0.18.33 (fix job 5, owner Q7): Dispatch › Exclusive 'Booked ride for a driver on a trip' (on, 60 min) goes to DispatchDocument.bookedNext and back (fail-before: not sent)", () => {
  const zone = zoneDefault("Z001");
  assert.deepEqual(zone.bookedNext, { on: true, withinMin: 60 });
  const doc = dispatchDocumentOf({ ...zone, bookedNext: { on: false, withinMin: 45 } }, "Z001", null);
  assert.deepEqual(doc["bookedNext"], { on: false, withinMin: 45 });
  assert.deepEqual(rulesOfDispatch(doc, {}, zoneDefault("Z001")).bookedNext, { on: false, withinMin: 45 });
  const bad = rulesOfDispatch({ ...doc, bookedNext: { on: "yes", withinMin: 999 } }, {}, zoneDefault("Z001"));
  assert.deepEqual(bad.bookedNext, { on: true, withinMin: 60 }, "a bad value reads as the default");
});

test("the Standard of a country is a scope of its own, in the country's money", () => {
  assert.deepEqual(zoneFacts("standard-FR"), { id: "standard-FR", currency: "EUR", country: "FR", timeZone: "Europe/Paris", factor: 100 });
  const doc = pricingDocumentOf(zoneBook(emptyPricingStore(), "standard-FR"), "standard-FR", null);
  assert.equal(doc["zoneId"], "standard-FR");
  assert.equal(doc["currency"], "EUR");
});

test("DispatchDocument from the zone's rules, the same keys as the contract sample, and back", () => {
  const zone = zoneDefault("Z001");
  const doc = dispatchDocumentOf(zone, "Z001", null);
  // v0.18.9: start, limits and neighbours are optional contract fields the sample (written before them) leaves out.
  assert.deepEqual(Object.keys(doc).sort(), [...Object.keys(sample("dispatch_document")), "start", "limits", "neighbours", "reaskLimit", "searchStopAfterMin"].sort());
  const back = rulesOfDispatch(doc, { offers: { autoOffline: { on: true, missedExclusive: 10 } }, cancelFees: { driverSharePct: 60 } }, zoneDefault("Z001"));
  assert.equal(back.autoOffline.after, 10);
  assert.equal(back.autoOffline.noFixMinutes, 5, "G3-R1: without the key the default 5 minutes stays");
  const fromServer = rulesOfDispatch(doc, { offers: { autoOffline: { on: true, missedExclusive: 10, noFixMinutes: 0 } } }, zoneDefault("Z001"));
  assert.equal(fromServer.autoOffline.noFixMinutes, 0, "G3-R1: 0 = never is read back from driver_app_config");
  assert.equal(back.riderCancel.driverSharePct, 60);
  assert.deepEqual(back.radar, zone.radar);
  // v0.18.7 (G5): the cancel-after-arrived switch and the pickup move limit come back from the driver document.
  assert.equal(back.pickupWait.cancelAfterArrivedIsNoShow, true, "default on");
  assert.equal(back.pickupMove.maxMeters, 300, "contract default 300 m (v0.18.160)");
  const g5 = rulesOfDispatch(doc, { waiting: { cancelAfterArrivedIsNoShow: false }, booking: { maxStops: 3, maxPickupMoveMeters: 350 } }, zoneDefault("Z001"));
  assert.equal(g5.pickupWait.cancelAfterArrivedIsNoShow, false);
  assert.equal(g5.pickupMove.maxMeters, 350);
  const bad = rulesOfDispatch(doc, { waiting: { cancelAfterArrivedIsNoShow: "yes" }, booking: { maxPickupMoveMeters: 5000 } }, zoneDefault("Z001"));
  assert.equal(bad.pickupWait.cancelAfterArrivedIsNoShow, true, "a bad value keeps the default");
  assert.equal(bad.pickupMove.maxMeters, 300, "outside 0–2000 keeps the default (300, v0.18.160)");
});

test("a page writes only its own parts of an app document; the waiting money stays the server's", () => {
  const server = { version: 4, offers: { radarSeconds: 15 }, texts: { byLanguage: { sv: { hi: "Hej" } } }, waiting: { perMin: { amountMinor: 1226, currency: "SEK" }, driverSharePct: 80 } };
  const built = { offers: { radarSeconds: 20 }, texts: { byLanguage: {} }, waiting: { perMin: { amountMinor: 1, currency: "SEK" }, driverSharePct: 70, driverShareWaitPct: 100 } };
  const next = withOwned(server, built, ["offers", "waiting"]);
  assert.deepEqual(next["offers"], { radarSeconds: 20 });
  assert.deepEqual(next["texts"], server.texts);
  assert.deepEqual((next["waiting"] as Doc)["perMin"], server.waiting.perMin);
  assert.equal((next["waiting"] as Doc)["driverSharePct"], 70);
  // v0.18.7 (G5 Q2): the admin's switch is written with the waiting part; the money still stays the server's.
  const withSwitch = withOwned({ ...server, waiting: { ...server.waiting, cancelAfterArrivedIsNoShow: true } }, { ...built, waiting: { ...built.waiting, cancelAfterArrivedIsNoShow: false } }, ["waiting"]);
  assert.equal((withSwitch["waiting"] as Doc)["cancelAfterArrivedIsNoShow"], false);
  assert.deepEqual((withSwitch["waiting"] as Doc)["perMin"], server.waiting.perMin);
});

test("v0.18.8 (G6): the stop free wait and the Rider PIN switch are read from and written to the driver document", () => {
  const doc = dispatchDocumentOf(zoneDefault("Z001"), "Z001", null);
  const read = rulesOfDispatch(doc, { waiting: { stopFreeWaitMin: 4 }, pickupPin: { required: true, maxAttempts: 3, lockMinutes: 10 } }, zoneDefault("Z001"));
  assert.equal(read.stops.freeWaitMin, 4);
  assert.deepEqual(read.pickupPin, { required: true, maxAttempts: 3, lockMinutes: 10 });
  const bad = rulesOfDispatch(doc, { waiting: { stopFreeWaitMin: 99 }, pickupPin: { required: "yes", maxAttempts: 50, lockMinutes: 0 } }, zoneDefault("Z001"));
  assert.equal(bad.stops.freeWaitMin, 0, "outside 0–20 keeps the zone's value (default 0, G7 decision 4)");
  assert.deepEqual(bad.pickupPin, { required: false, maxAttempts: 5, lockMinutes: 5 }, "bad values keep the defaults, never switch it on");
  const next = withOwned({ waiting: { perMin: { amountMinor: 1226, currency: "SEK" } } }, { waiting: { stopFreeWaitMin: 3 }, pickupPin: { required: true, maxAttempts: 5, lockMinutes: 5 } }, ["waiting", "pickupPin"]);
  assert.equal((next["waiting"] as Doc)["stopFreeWaitMin"], 3);
  assert.deepEqual(next["pickupPin"], { required: true, maxAttempts: 5, lockMinutes: 5 });
});

test("save and publish: nothing when equal, at once when changed (no second admin), a 409 asks to reload", async () => {
  const doc = pricingDocumentOf(zoneBook(emptyPricingStore(), "Z001"), "Z001", null);
  const same = fakeServer({});
  assert.equal(await savePublish(same.http, "pricing", "Z001", { version: 3, liveVersion: 2, document: doc, liveDocument: doc }, doc), null);
  assert.equal(same.calls.length, 0);
  // A draft that equals it is not live (DEEP-ADMIN-PUBLISHED-NOT-LIVE): it is published.
  const drafted = fakeServer({});
  assert.deepEqual(await savePublish(drafted.http, "pricing", "Z001", { version: 3, liveVersion: 2, document: doc, liveDocument: { ...doc, fleetCommissionPct: 9 } }, doc), { version: 7 });
  assert.deepEqual(await savePublish(fakeServer({}).http, "pricing", "Z001", { version: 3, liveVersion: 2, document: doc }, doc), { version: 7 });
  // A zone that uses the Standard gets its own document when the admin publishes it, even with equal values.
  const own = fakeServer({});
  assert.deepEqual(await savePublish(own.http, "pricing", "Z001", { version: 1, liveVersion: 0, usesStandard: true, document: doc }, doc), { version: 7 });
  assert.deepEqual(own.calls.map((c) => `${c.method} ${c.path}`), ["PUT /admin/config/pricing", "POST /admin/config/pricing/publish"]);
  assert.deepEqual(own.calls[1]!.body, { expectedVersion: 2, zoneId: "Z001" });
  const standard = fakeServer({});
  await savePublish(standard.http, "pricing", "standard-SE", null, { ...doc, zoneId: "standard-SE" });
  assert.deepEqual(standard.calls[1]!.body, { expectedVersion: 2, country: "SE" });
  const conflict = fakeServer({}, { conflict: true });
  await assert.rejects(savePublish(conflict.http, "pricing", "Z001", { version: 3, liveVersion: 2, document: doc }, { ...doc, fleetCommissionPct: 9 }), SettingsChanged);
});

test("country rules: tips, raise steps and the driver bonus limit in the country's money", () => {
  const doc = countryRulesOf("FR", "EUR", { tips: [1, 2.5], raiseSteps: [2], driverBonus: { defaultLimit: 20, hardMax: 95 } }, null);
  assert.deepEqual(doc["tips"], [{ amount: { amountMinor: 100, currency: "EUR" }, enabled: true }, { amount: { amountMinor: 250, currency: "EUR" }, enabled: true }]);
  assert.deepEqual(doc["driverBonus"], { defaultLimit: { amountMinor: 2000, currency: "EUR" }, hardMax: { amountMinor: 9500, currency: "EUR" } });
});

test("live Pricing: reading marks 'Uses standard'; publishing sends the changed zones at once; Go back to Standard", async () => {
  const z1 = pricingDocumentOf(zoneBook(emptyPricingStore(), "Z001"), "Z001", null);
  const server = fakeServer({
    "pricing:Z001": { version: 1, liveVersion: 0, usesStandard: true, document: z1 },
    "pricing:Z002": { version: 3, liveVersion: 2, usesStandard: false, document: { ...z1, zoneId: "Z002", fleetCommissionPct: 7 } },
  });
  const settings = createLiveSettings(server.http, () => "2026-10-27T10:00:00Z");
  const store = (await settings.readSlice("zonePricing", null)) as ReturnType<typeof emptyPricingStore>;
  assert.equal(standardMarks.get("pricing", "Z001"), true);
  assert.equal(standardMarks.get("pricing", "Z002"), false);
  // v0.18.88: an old document's fleetCommissionPct (7) is ignored when read and never written back.
  assert.ok(!("fleetCommissionPct" in store.zones["Z002"]!));
  const edited = { ...zoneBook(store, "Z002"), commission: { ...zoneBook(store, "Z002").commission, economy: 21 } };
  const published = publishZones(store, { Z002: edited }, "A1", "Pricing update", "2026-10-27T10:00:00Z");
  server.calls.length = 0;
  assert.equal(await settings.command("admin.pricing.publish", { targetId: "pricing", value: published.store }), "Published.");
  const put = server.calls.find((c) => c.method === "PUT")!;
  assert.ok(!("fleetCommissionPct" in (put.body as { document: Doc }).document), "an old fleetCommissionPct is not written back");
  assert.equal((put.body as { expectedVersion: number }).expectedVersion, 3);
  server.calls.length = 0;
  await settings.command("admin.config.useStandard", { targetId: "Z002", value: { docs: ["pricing"] } });
  assert.deepEqual(server.calls.at(-1), { method: "POST", path: "/admin/config/pricing/use-standard", body: { zoneId: "Z002", expectedVersion: 3 } });
  assert.equal(standardMarks.get("pricing", "Z002"), true);
});

test("live Dispatch publishes big changes at once: no second admin", () => {
  const book = emptyDispatchBook();
  const zone = { ...liveRules(book, "Z001"), choose: { ...liveRules(book, "Z001").choose, how: "manual" as const, main: "exclusive" as const } };
  const demo = publish(book, { Z001: zone }, {}, ["Z001"], "A1", "2026-10-27T10:00:00Z", "");
  const live = publish(book, { Z001: zone }, {}, ["Z001"], "A1", "2026-10-27T10:00:00Z", "", { direct: true });
  assert.deepEqual(live.waiting, []);
  assert.deepEqual(live.live, ["Z001"]);
  assert.equal(live.book.approvals.length, 0);
  // The demo keeps its second-admin step for the same change.
  assert.deepEqual(demo.waiting, ["Z001"]);
});

test("publish scope (owner 2026-10-27): only the zones chosen at the top; the Standard only when chosen", async () => {
  const { resolveScope, publishTargets, zoneAllowed } = await import("../markets/scope.ts");
  const all = { zones: "all" as const };
  assert.deepEqual(publishTargets(resolveScope(all, { scope: "Z002" })), ["Z002"]);
  const every = publishTargets(resolveScope(all, { country: "SE" }));
  assert.ok(every.includes("Z001") && every.includes("BMA") && !every.includes("standard-SE"));
  const withStandard = publishTargets(resolveScope(all, { scope: "all,standard-SE" }));
  assert.ok(withStandard.includes("standard-SE") && withStandard.includes("Z009"));
  assert.deepEqual(publishTargets(resolveScope(all, { scope: "standard-FR" })), ["standard-FR"]);
  // A zone admin of Sweden may work on Sweden's Standard, not on France's.
  assert.equal(zoneAllowed({ zones: ["Z001"] }, "standard-SE"), true);
  assert.equal(zoneAllowed({ zones: ["Z001"] }, "standard-FR"), false);
});

test("live Settings publishes only to the chosen zones; a chosen zone on the Standard gets its own", async () => {
  const doc = { ...sample("rider_app_config"), zoneId: "Z002" };
  const server = fakeServer({
    "rider_app_config:Z002": { version: 1, liveVersion: 0, usesStandard: true, document: doc },
    "driver_app_config:Z002": { version: 1, liveVersion: 0, usesStandard: true, document: { ...sample("driver_app_config"), zoneId: "Z002" } },
    "rider_app_config:Z003": { version: 2, liveVersion: 1, usesStandard: false, document: { ...doc, zoneId: "Z003" } },
  });
  const settings = createLiveSettings(server.http, () => "2026-10-27T10:00:00Z");
  await settings.command("admin.config.publish", { targetId: "configuration", value: null, scope: "Z002" });
  const written = server.calls.filter((c) => c.method !== "GET").map((c) => (c.body as { zoneId?: string }).zoneId);
  assert.ok(written.length > 0 && written.every((zone) => zone === "Z002"));
  await assert.rejects(settings.command("admin.config.publish", { targetId: "configuration", value: null, scope: "" })!);
});

test("live Tips & limits (v0.8.1, owner 2026-10-28): read per zone, saved only to the zones chosen at the top", async () => {
  const rules = (tip: number) => countryRulesOf("SE", "SEK", { tips: [tip], raiseSteps: [20], driverBonus: { defaultLimit: 150, hardMax: 1000 } }, null);
  const server = fakeServer({
    "country_rules:standard-SE": { version: 2, liveVersion: 1, usesStandard: false, document: rules(10) },
    "country_rules:Z001": { version: 1, liveVersion: 0, usesStandard: true, document: rules(10) },
    "country_rules:Z002": { version: 4, liveVersion: 3, usesStandard: false, document: rules(35) },
  });
  const settings = createLiveSettings(server.http, () => "2026-10-28T10:00:00Z");
  const countries = (await settings.readSlice("countrySettings", { draftRev: 0, countries: {} })) as { draftRev: number; countries: Record<string, { tips: Array<{ amount: number }> }> };
  // The zones' own are read only when the Tips & limits tab asks (the panel's first load does not wait for them).
  const zones = (await settings.readSlice("countrySettingsZones", {})) as Record<string, { tips: Array<{ amount: number }> }>;
  const book = { ...countries, zones };
  assert.equal(book.zones["Z002"]!.tips[0]!.amount, 35);
  assert.equal(book.zones["Z001"]!.tips[0]!.amount, 10);
  assert.equal(standardMarks.get("country_rules", "Z001"), true);
  assert.equal(standardMarks.get("country_rules", "Z002"), false);

  server.calls.length = 0;
  const shown = { ...book.zones["Z002"]!, tips: [{ id: "t1", amount: 40, enabled: true }] };
  const value = { ...book, draftRev: 1, zones: { ...book.zones, Z001: shown, Z002: shown } };
  assert.equal(await settings.command("admin.pricing.saveCountry", { targetId: "SE tips and limits", value, scope: "Z001,Z002" }), "Saved for the chosen zones.");
  const puts = server.calls.filter((c) => c.method === "PUT" && c.path.includes("country_rules"));
  assert.deepEqual(puts.map((c) => (c.body as { zoneId?: string }).zoneId), ["Z001", "Z002"]);
  // v0.18.10 (G8): the tip rules go to the same zones' rider documents (cash after the trip off, typed amount off, max 200 kr).
  const riderPuts = server.calls.filter((c) => c.method === "PUT" && c.path.includes("rider_app_config"));
  assert.deepEqual(riderPuts.map((c) => (c.body as { zoneId?: string }).zoneId), ["Z001", "Z002"]);
  assert.deepEqual(((riderPuts[0]!.body as { document: Doc }).document)["tipRules"], { cashAfterTrip: false, cashInCarMinutes: 5, customAmount: false, customMax: { amountMinor: 20000, currency: "SEK" } });
  assert.deepEqual(((puts[0]!.body as { document: Doc }).document)["tips"], [{ amount: { amountMinor: 4000, currency: "SEK" }, enabled: true }]);
  // Nothing went to the Standard or another zone, and nothing goes without a choice at the top.
  assert.equal(server.calls.some((c) => c.path.includes("country=SE") && c.method !== "GET"), false);
  await assert.rejects(Promise.resolve(settings.command("admin.pricing.saveCountry", { targetId: "x", value, scope: "" })), /Choose the zones/);
});

test("live Dispatch (owner 2026-10-28): Spara utkast keeps a server draft; Ångra puts the zone's version before back", async () => {
  const base = dispatchDocumentOf(liveRules(emptyDispatchBook(), "Z001"), "Z001", null);
  const calls: Array<{ method: string; path: string; body?: unknown }> = [];
  const history = [
    { version: 5, publishedAt: "2026-10-28T09:00:00Z", publishedBy: "A2", action: "publish", document: { ...base, version: 5 } },
    { version: 4, publishedAt: "2026-10-27T09:00:00Z", publishedBy: "A1", action: "publish", document: { ...base, version: 4 } },
  ];
  const http: ConfigHttp = {
    json: async <T,>(path: string) => {
      calls.push({ method: "GET", path });
      if (path.startsWith("/admin/config/dispatch/history?zoneId=Z001")) return { items: history } as T;
      if (path.startsWith("/admin/config/dispatch?zoneId=Z001")) return { version: 6, liveVersion: 5, usesStandard: false, document: { ...base, version: 5 } } as T;
      throw Object.assign(new Error("not found"), { status: 404 });
    },
    put: async <T,>(path: string, body: unknown) => {
      calls.push({ method: "PUT", path, body });
      return { version: 7 } as T;
    },
    post: async <T,>(path: string, body: unknown) => {
      calls.push({ method: "POST", path, body });
      return { version: 6 } as T;
    },
  };
  const settings = createLiveSettings(http, () => "2026-10-28T10:00:00Z");
  const book = (await settings.readSlice("dispatchRules", null)) as ReturnType<typeof emptyDispatchBook>;
  assert.deepEqual(book.versions.map((v) => [v.rev, v.zoneIds[0]]), [[2, "Z001"], [1, "Z001"]]);

  const edited = { ...book, draft: { Z001: { ...liveRules(book, "Z001"), radar: { ...liveRules(book, "Z001").radar, seconds: 33 } } } };
  calls.length = 0;
  assert.match(said(await settings.command("admin.dispatch.saveDraft", { targetId: "dispatch draft", value: edited })), /Draft saved/);
  assert.deepEqual(calls.filter((c) => c.method !== "GET").map((c) => `${c.method} ${c.path}`), ["PUT /admin/config/dispatch"]);

  calls.length = 0;
  assert.match(said(await settings.command("admin.dispatch.undo", { targetId: "version 2" })), /Undone/);
  assert.deepEqual(calls.at(-1), { method: "POST", path: "/admin/config/dispatch/restore", body: { zoneId: "Z001", version: 4, expectedVersion: 5 } });
  await assert.rejects(Promise.resolve(settings.command("admin.dispatch.undo", { targetId: "version 1" })), /no earlier version/);
});

// G3 (owner 2026-10-30: "every admin setting must work on live"). On live the zones' driver_app_config drafts were
// "version 3" against "live version 1": a draft that already held a change was compared with itself and skipped, a
// scope with nothing on the server was skipped, and a zone's own app document hid every Standard publish.
test("G3: app settings are published when they differ from what is LIVE, also when the draft already holds them", async () => {
  const { savePublishLive, unpublishedKeys } = await import("./configDocs.ts");
  const live: Doc = { ...sample("driver_app_config"), zoneId: "Z001" };
  const changed = { ...live, features: { ...(live["features"] as Doc), newThing: true } };
  const draft = { version: 3, liveVersion: 1, usesStandard: false, document: changed };
  const server = fakeServer({});
  assert.deepEqual(await savePublishLive(server.http, "driver_app_config", "Z001", draft, changed, live), { version: 7 }, "the draft holds the change, drivers still have v1: publish");
  assert.deepEqual(server.calls.map((c) => `${c.method} ${c.path}`), ["PUT /admin/config/driver_app_config", "POST /admin/config/driver_app_config/publish"]);
  assert.equal((server.calls[0]!.body as { expectedVersion: number }).expectedVersion, 3);
  const same = fakeServer({});
  assert.equal(await savePublishLive(same.http, "driver_app_config", "Z001", { ...draft, document: live }, live, live), null, "same as live: nothing sent");
  assert.deepEqual(unpublishedKeys(changed, live), ["features"]);
  assert.deepEqual(unpublishedKeys({ ...live, version: 9, publishedAt: "x" }, live), []);
});

test("G3: live Settings publish reaches a zone whose draft already holds the change and a scope with nothing on the server", async () => {
  const live = { ...sample("driver_app_config"), zoneId: "Z002" };
  // What the Settings exporter builds for Z002 is already the draft; live is still the older document.
  const probe = fakeServer({ "driver_app_config:Z002": { version: 1, liveVersion: 0, usesStandard: true, document: live } });
  await createLiveSettings(probe.http, () => "2026-10-27T10:00:00Z").command("admin.config.publish", { targetId: "configuration", value: null, scope: "Z002" });
  const built = (probe.calls.find((c) => c.method === "PUT" && c.path.includes("driver_app_config"))!.body as { document: Doc }).document;
  const server = fakeServer({ "driver_app_config:Z002": { version: 3, liveVersion: 1, usesStandard: false, document: built } });
  const http = { ...server.http, json: async <T,>(path: string) => (path.includes("/history") ? ({ items: [{ version: 1, publishedAt: "2026-10-25T23:13:11Z", action: "publish", document: { ...built, features: {} } }] } as T) : server.http.json<T>(path)) };
  await createLiveSettings(http, () => "2026-10-27T10:00:00Z").command("admin.config.publish", { targetId: "configuration", value: null, scope: "Z002" });
  assert.ok(server.calls.some((c) => c.method === "POST" && c.path === "/admin/config/driver_app_config/publish"), "published although the draft equals the built document");
  // Nothing on the server for the scope (not even a Standard): the admin's document is published, not skipped.
  const empty = fakeServer({});
  await createLiveSettings(empty.http, () => "2026-10-27T10:00:00Z").command("admin.config.publish", { targetId: "configuration", value: null, scope: "Z003" });
  assert.ok(empty.calls.some((c) => c.method === "POST" && c.path === "/admin/config/driver_app_config/publish"), "first document published");
});

test("G3: a Standard Dispatch publish reaches the drivers of zones that follow the Standard rules but have their own app document", async () => {
  const book0 = emptyDispatchBook();
  const book = { ...book0, draftRev: 9, versions: [{ rev: 9, at: "2026-10-30T10:00:00Z", actorId: "A1", note: "", zoneIds: ["standard-SE"], lines: [], live: book0.live, liveCountries: book0.liveCountries }, ...book0.versions] };
  const rules = (id: string) => dispatchDocumentOf(liveRules(book0, id), id, null);
  const app = (id: string) => ({ ...sample("driver_app_config"), zoneId: id });
  const server = fakeServer({
    "dispatch:standard-SE": { version: 2, liveVersion: 1, document: rules("standard-SE") },
    "driver_app_config:standard-SE": { version: 4, liveVersion: 2, document: { ...app("standard-SE"), offers: { changed: true } } },
    "dispatch:Z001": { version: 1, liveVersion: 0, usesStandard: true, document: rules("Z001") },
    "driver_app_config:Z001": { version: 3, liveVersion: 1, usesStandard: false, document: app("Z001") },
    "dispatch:Z002": { version: 2, liveVersion: 1, usesStandard: false, document: rules("Z002") },
    "driver_app_config:Z002": { version: 3, liveVersion: 1, usesStandard: false, document: app("Z002") },
  });
  const settings = createLiveSettings(server.http, () => "2026-10-30T10:00:00Z");
  await settings.command("admin.dispatch.publish", { targetId: "dispatch", value: book });
  const published = server.calls.filter((c) => c.method === "POST").map((c) => `${c.path} ${JSON.stringify(c.body)}`);
  assert.ok(published.some((line) => line.startsWith("/admin/config/driver_app_config/publish") && line.includes('"country":"SE"')), published.join("\n"));
  assert.ok(published.some((line) => line.startsWith("/admin/config/driver_app_config/publish") && line.includes('"zoneId":"Z001"')), "Z001 follows the Standard rules: its drivers get them");
  assert.ok(!published.some((line) => line.includes('"zoneId":"Z002"')), "Z002 has its own rules: untouched");
});

test("G3: a Settings publish to the Standard names the zones that keep their own driver app settings", async () => {
  const app = (id: string) => ({ ...sample("driver_app_config"), zoneId: id });
  const server = fakeServer({
    "driver_app_config:standard-SE": { version: 4, liveVersion: 2, document: app("standard-SE") },
    "rider_app_config:standard-SE": { version: 4, liveVersion: 2, document: { ...sample("rider_app_config"), zoneId: "standard-SE" } },
    "driver_app_config:Z001": { version: 3, liveVersion: 1, usesStandard: false, document: app("Z001") },
    "driver_app_config:Z002": { version: 1, liveVersion: 0, usesStandard: true, document: app("Z002") },
  });
  const message = said((await createLiveSettings(server.http, () => "2026-10-30T10:00:00Z").command("admin.config.publish", { targetId: "configuration", value: null, scope: "standard-SE" }))!);
  assert.match(message, /own driver app settings and did not get it: Norrmalm\./);
  assert.ok(!/Södermalm/.test(message), "Z002 uses the Standard: it got the change");
});

test("G3: reading Dispatch tells which parts of a zone's driver app settings are saved but not live", async () => {
  const { unpublishedMarks } = await import("./liveSettings.ts");
  const live = { ...sample("driver_app_config"), zoneId: "Z001" };
  const server = fakeServer({
    "dispatch:Z001": { version: 2, liveVersion: 1, usesStandard: false, document: dispatchDocumentOf(liveRules(emptyDispatchBook(), "Z001"), "Z001", null) },
    "driver_app_config:Z001": { version: 3, liveVersion: 1, usesStandard: false, document: { ...live, offers: { changed: true } } },
    "driver_app_config:Z002": { version: 3, liveVersion: 1, usesStandard: false, document: { ...live, zoneId: "Z002" } },
    "dispatch:Z002": { version: 2, liveVersion: 1, usesStandard: false, document: dispatchDocumentOf(liveRules(emptyDispatchBook(), "Z002"), "Z002", null) },
  });
  const http = { ...server.http, json: async <T,>(path: string) => {
    if (path.startsWith("/admin/config/driver_app_config/history?zoneId=Z001")) return { items: [{ version: 1, publishedAt: "2026-10-25T23:13:11Z", action: "publish", document: live }] } as T;
    if (path.startsWith("/admin/config/driver_app_config/history?zoneId=Z002")) return { items: [{ version: 1, publishedAt: "2026-10-25T23:13:11Z", action: "publish", document: { ...live, zoneId: "Z002" } }] } as T;
    return server.http.json<T>(path);
  } };
  await createLiveSettings(http, () => "2026-10-30T10:00:00Z").readSlice("dispatchRules", null);
  assert.deepEqual(unpublishedMarks.get("driver_app_config", "Z001"), ["offers"]);
  assert.deepEqual(unpublishedMarks.get("driver_app_config", "Z002"), [], "draft version 3 vs live 1 with the same content: nothing waiting");
});

test("G3: Publish to drivers publishes the zone's saved driver app draft as it is", async () => {
  const { unpublishedMarks } = await import("./liveSettings.ts");
  const server = fakeServer({ "driver_app_config:Z001": { version: 3, liveVersion: 1, usesStandard: false, document: { ...sample("driver_app_config"), zoneId: "Z001" } } });
  const settings = createLiveSettings(server.http, () => "2026-10-30T10:00:00Z");
  assert.match(said(await settings.command("admin.config.publishAppDraft", { targetId: "Z001" })), /Published/);
  assert.deepEqual(server.calls.filter((c) => c.method !== "GET"), [{ method: "POST", path: "/admin/config/driver_app_config/publish", body: { expectedVersion: 3, zoneId: "Z001" } }]);
  assert.deepEqual(unpublishedMarks.get("driver_app_config", "Z001"), []);
  await assert.rejects(Promise.resolve(settings.command("admin.config.publishAppDraft", { targetId: "standard-SE" })));
});

// Owner G3-D8 (2026-10-30): "Keep each zone own setting and add copy all zone botton".
test("G3-D8: Copy to all zones copies the driver app settings to every zone of the country and publishes; zones keep their own", async () => {
  const live = await import("./liveSettings.ts");
  const app = (id: string, extra: Doc = {}) => ({ ...sample("driver_app_config"), zoneId: id, ...extra });
  const server = fakeServer({
    // L-COPY-ALL-ZONES: the copy also reads each zone's Dispatch rules.
    "dispatch:Z001": { version: 3, liveVersion: 2, usesStandard: false, document: { ...sample("dispatch_document"), zoneId: "Z001" } },
    "dispatch:Z002": { version: 3, liveVersion: 2, usesStandard: false, document: { ...sample("dispatch_document"), zoneId: "Z002" } },
    "dispatch:Z003": { version: 3, liveVersion: 2, usesStandard: false, document: { ...sample("dispatch_document"), zoneId: "Z003" } },
    "rider_app_config:Z001": { version: 1, liveVersion: 1, usesStandard: false, document: { ...sample("rider_app_config"), zoneId: "Z001" } },
    "driver_app_config:standard-SE": { version: 1, liveVersion: 1, document: app("") },
    "driver_app_config:Z001": { version: 3, liveVersion: 1, usesStandard: false, document: app("Z001", { offers: { source: true }, features: { wallet: false } }) },
    "driver_app_config:Z002": { version: 3, liveVersion: 1, usesStandard: false, document: app("Z002") },
    "driver_app_config:Z003": { version: 1, liveVersion: 0, usesStandard: true, document: app("Z003") },
    // E2: each zone's riders' document is read for its card value (a zone whose riders cannot be read is skipped).
    "rider_app_config:Z002": { version: 2, liveVersion: 1, usesStandard: false, document: { ...sample("rider_app_config"), zoneId: "Z002" } },
    "rider_app_config:Z003": { version: 1, liveVersion: 0, usesStandard: true, document: { ...sample("rider_app_config"), zoneId: "" } },
    "rider_app_config:standard-SE": { version: 1, liveVersion: 1, document: { ...sample("rider_app_config"), zoneId: "" } },
  });
  // History: here the live document of a scope is its row's.
  const row = server.http.json;
  server.http.json = async <T,>(path: string) => {
    const found = await row<T>(path);
    return path.includes("/history") ? ({ items: [{ version: 1, document: (found as { document: Doc }).document }] } as T) : found;
  };
  const settings = createLiveSettings(server.http, () => "2026-10-30T10:00:00Z");
  assert.ok(live.copyTargets("Z001").includes("Z002") && !live.copyTargets("Z001").includes("Z001") && !live.copyTargets("Z001").includes("FR-PC"));
  assert.match(said(await settings.command("admin.config.copyAppToZones", { targetId: "Z001" })), /Copied/);
  const puts = server.calls.filter((c) => c.method === "PUT" && c.path === "/admin/config/driver_app_config").map((c) => c.body as { zoneId: string; document: Doc });
  for (const zone of ["Z002", "Z003"]) {
    const sent = puts.find((b) => b.zoneId === zone)!;
    assert.deepEqual([sent.document["offers"], sent.document["features"], sent.document["zoneId"]], [{ source: true }, { wallet: false }, zone]);
  }
  assert.ok(!puts.some((b) => b.zoneId === "Z001"));
  assert.ok(server.calls.some((c) => c.method === "POST" && (c.body as { zoneId?: string }).zoneId === "Z003"), "published to the drivers");
  assert.ok(!server.calls.some((c) => c.path.includes("use-standard")), "no zone is set back to the Standard");
});

test("G4 live fix: the dispatch tools read for one admin are forgotten on forget() (sign-out, another admin), and reused within 10 s otherwise", async () => {
  const { DISPATCH_KEY, emptyDispatchBook: empty } = await import("../dispatch/rules.ts");
  let groups = [{ groupId: "grp_se", country: "SE", name: "SE night", driverIds: [], version: 1 }];
  let reads = 0;
  const http: ConfigHttp = {
    json: async <T,>(path: string) => {
      if (path === "/admin/dispatch/groups") { reads += 1; return { items: groups } as T; }
      if (path.startsWith("/admin/dispatch/")) return { items: [] } as T;
      throw Object.assign(new Error("not found"), { status: 404 });
    },
    put: async <T,>() => ({}) as T,
    post: async <T,>() => ({}) as T,
    del: async () => undefined,
  };
  const settings = createLiveSettings(http, () => "2026-10-31T10:00:00Z");
  const first = (await settings.readSlice(DISPATCH_KEY, empty())) as { groups: { id: string }[] };
  assert.deepEqual(first.groups.map((g) => g.id), ["grp_se"]);
  // A second read right after reuses the state (the page's re-read after a save).
  await settings.readSlice(DISPATCH_KEY, empty());
  assert.equal(reads, 1);
  // The next admin must not see it.
  groups = [{ groupId: "grp_fr", country: "FR", name: "Paris nuit", driverIds: [], version: 1 }];
  settings.forget();
  const next = (await settings.readSlice(DISPATCH_KEY, empty())) as { groups: { id: string }[] };
  assert.equal(reads, 2);
  assert.deepEqual(next.groups.map((g) => g.id), ["grp_fr"]);
});

test("checker HIGH (live 2026-11-01): a zone loaded with Exclusive off and 0 s gets the defaults, a note, and publishes", async () => {
  const { rulesOfDispatch } = await import("./configDocs.ts");
  const { zoneIssues } = await import("../dispatch/rules.ts");
  const base = liveRules(emptyDispatchBook(), "Z001");
  const loaded = rulesOfDispatch({ radar: { ...base.radar, seconds: 0 }, exclusive: { ...base.exclusive, on: false, seconds: 0 } } as never, null, base);
  assert.equal(loaded.exclusive.seconds, 30);
  assert.equal(loaded.radar.seconds, 15);
  assert.deepEqual(loaded.secondsDefaulted, ["radar", "exclusive"]);
  assert.deepEqual(zoneIssues(loaded).filter((issue) => /seconds/.test(issue)), []);
  // The strict check stays while the mode is on.
  assert.ok(zoneIssues({ ...loaded, exclusive: { ...loaded.exclusive, on: true, seconds: 3 } }).some((issue) => issue.startsWith("Exclusive:")));
  assert.ok(!zoneIssues({ ...loaded, exclusive: { ...loaded.exclusive, on: false, seconds: 3 } }).some((issue) => issue.startsWith("Exclusive:")));
});

test("v0.18.9 (G7): ride check, route change and max stops are read from the driver document; bad values keep the zone's", () => {
  const doc = dispatchDocumentOf(zoneDefault("Z001"), "Z001", null);
  const read = rulesOfDispatch(doc, { rideCheck: { on: false, stopMinutes: 4, offRouteKm: 3, endFarMeters: 800, noAnswerSeconds: 90, repeatMinutes: 15, noAnswerAlarm: true }, routeChange: { on: false, driverCanRefuse: false, answerSeconds: 45, beforePickup: false, fixedPriceTrips: "switch_to_normal" }, booking: { maxStops: 2 } }, zoneDefault("Z001"));
  assert.deepEqual([read.rideCheck.on, read.rideCheck.stopMinutes, read.rideCheck.routeKm, read.rideCheck.endFarMeters, read.rideCheck.noAnswerSeconds, read.rideCheck.repeatMinutes, read.rideCheck.noAnswerAlarm], [false, 4, 3, 800, 90, 15, true]);
  assert.deepEqual([read.stops.changeDuring, read.stops.driverCanRefuse, read.stops.answerSeconds, read.stops.beforePickup, read.stops.fixedPriceTrips, read.stops.max], [false, false, 45, false, "switch_to_normal", 2]);
  const bad = rulesOfDispatch(doc, { rideCheck: { stopMinutes: 99, endFarMeters: 1 }, routeChange: { answerSeconds: 5, fixedPriceTrips: "meter" } }, zoneDefault("Z001"));
  assert.deepEqual([bad.rideCheck.stopMinutes, bad.rideCheck.endFarMeters, bad.stops.answerSeconds, bad.stops.fixedPriceTrips], [15, 5000, 60, "block"]);
  const next = withOwned({}, { rideCheck: { on: true }, routeChange: { on: true } }, OWNED.dispatch.driver);
  assert.deepEqual([next["rideCheck"], next["routeChange"]], [{ on: true }, { on: true }]);
});

test("v0.18.11 dispatch start & order: defaults keep today's behaviour; start, own steps, limits and neighbours publish and read back (SE + FR)", () => {
  for (const zoneId of ["Z001", "FR-PC"]) {
    const base = zoneDefault(zoneId);
    const plain = dispatchDocumentOf(base, zoneId, null) as Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any -- test reads the document
    // v0.18.39 §63: the far reach (contract default 12 km) is always written.
    assert.deepEqual(plain.start, { mode: "auto", nearKm: 2 });
    assert.deepEqual(plain.limits, { maxPickupEtaMin: 0, farReachKm: 12 });
    assert.deepEqual(plain.neighbours, { on: false, zoneIds: [] });
    assert.equal(plain.radar.steps, undefined);
    assert.equal(plain.exclusive.steps, undefined);
    const zone = { ...base, start: { mode: "both" as const, nearKm: 1.5 }, exclusive: { ...base.exclusive, steps: [1, 2] }, limits: { maxPickupKm: 6, maxPickupEtaMin: 12, farReachKm: 12 }, neighbours: { on: true, zoneIds: ["Z002"], afterStep: 2 } };
    const doc = dispatchDocumentOf(zone, zoneId, null);
    const back = rulesOfDispatch(doc, null, zoneDefault(zoneId));
    assert.deepEqual(back.start, zone.start);
    assert.deepEqual(back.exclusive.steps, [1, 2]);
    assert.equal(back.radar.steps, undefined);
    assert.deepEqual(back.limits, zone.limits);
    assert.deepEqual(back.neighbours, zone.neighbours);
    // A document from before v0.18.9 (no start / limits / neighbours) reads as today's behaviour.
    const old = sample("dispatch_document");
    const read = rulesOfDispatch(old, null, zoneDefault(zoneId));
    assert.deepEqual(read.start, { mode: "auto", nearKm: 2 });
    assert.deepEqual(read.limits, { maxPickupKm: 0, maxPickupEtaMin: 0, farReachKm: 12 });
    assert.equal(read.neighbours.on, false);
  }
});

test("G7 live fix 2: a slow server's unreadable live document never skips the publish (it said Published, drivers did not get it)", async () => {
  const doc = { ...sample("driver_app_config"), zoneId: "Z001" };
  const server = fakeServer({ "driver_app_config:Z001": { version: 1, liveVersion: 3, usesStandard: false, document: doc } });
  // The history read times out: the live document is unknown (undefined).
  const { savePublishLive } = await import("./configDocs.ts");
  const answer = await savePublishLive(server.http, "driver_app_config", "Z001", { version: 1, liveVersion: 3, usesStandard: false, document: doc } as never, doc, undefined);
  assert.ok(answer, "published");
  assert.ok(server.calls.some((c) => c.method === "POST" && c.path === "/admin/config/driver_app_config/publish"));
  // The same document already live (read fine): still skipped.
  const same = fakeServer({});
  assert.equal(await savePublishLive(same.http, "driver_app_config", "Z001", { version: 4, liveVersion: 3, usesStandard: false, document: doc } as never, doc, doc), null);
  assert.equal(same.calls.length, 0);
});

test("G8 (v0.18.10): payment methods go to the server per country (no Google Pay); early-end km / min round-trip through the driver document", async () => {
  const { emptyCountrySettingsBook } = await import("../config/countrySettings.ts");
  const { appConfigState, driverAppConfig } = await import("../config/appConfigs.ts");
  const server = fakeServer({});
  const settings = createLiveSettings(server.http, () => "2026-11-01T10:00:00Z");
  const book = emptyCountrySettingsBook();
  const value = { ...book, draftRev: 2, countries: { ...book.countries, FR: { ...book.countries.FR, paymentMethods: { cash: true, card: false, apple_pay: true, google_pay: false } } } };
  assert.equal(await settings.command("admin.config.saveCountry", { targetId: "payment methods and languages", value, scope: "" }), "Payment methods published to every zone.");
  const puts = server.calls.filter((c) => c.method === "PUT");
  assert.ok(puts.length > 0);
  for (const put of puts) assert.equal(JSON.stringify(put.body).includes("google_pay"), false, "never Google Pay");
  const paris = puts.find((c) => c.path.includes("rider_app_config") && (c.body as { zoneId?: string }).zoneId === "FR-PC");
  assert.deepEqual(((paris!.body as { document: Doc }).document)["paymentMethods"], ["cash", "apple_pay"]);
  // Dispatch › Cancellation: the driver's early end re-prices only over BOTH numbers (defaults 2 km / 10 min, v0.18.33 fix job 5).
  const zone = zoneDefault("Z001");
  assert.deepEqual(zone.riderCancel.earlyEnd, { repriceOverKm: 2, repriceOverMin: 10, arrivedWithinMeters: 300, airportArrivedWithinMeters: 1000 });
  const back = rulesOfDispatch(null, { cancelFees: { earlyEnd: { repriceOverKm: 5, repriceOverMin: 999 } } }, zone);
  assert.deepEqual(back.riderCancel.earlyEnd, { repriceOverKm: 5, repriceOverMin: 10, arrivedWithinMeters: 300, airportArrivedWithinMeters: 1000 }, "out of range reads as the default");
  // Checker (2): the pay-change cap per country goes into the country rules (default SE 1000 kr).
  assert.deepEqual(countryRulesOf("SE", "SEK", { tips: [10], raiseSteps: [50], driverBonus: { defaultLimit: 200, hardMax: 1000 }, driverPayChangeMax: 1000 }, null)["driverPayChangeMax"], { amountMinor: 100000, currency: "SEK" });
  const state = appConfigState({ now: "2026-11-01T10:00:00Z" });
  assert.deepEqual((driverAppConfig("Z001", state) as unknown as { cancelFees: { earlyEnd: unknown } }).cancelFees.earlyEnd, { repriceOverKm: 2, repriceOverMin: 10, arrivedWithinMeters: 300, airportArrivedWithinMeters: 1000 });
});

test("live G8 6c: Payment methods read back what the zones serve, not only the country's Standard (Save could not turn a method back on)", async () => {
  const { COUNTRY_SETTINGS_KEY, emptyCountrySettingsBook } = await import("../config/countrySettings.ts");
  const rider = (methods: string[], zoneId?: string) => ({ ...sample("rider_app_config"), ...(zoneId ? { zoneId } : {}), paymentMethods: methods });
  // Apple Pay was turned off: the zone serves cash + card, the Standard still lists Apple Pay.
  const server = fakeServer({
    "country_rules:standard-SE": { version: 2, liveVersion: 2, document: {} },
    "rider_app_config:standard-SE": { version: 3, liveVersion: 3, document: rider(["cash", "card", "apple_pay"]) },
    "rider_app_config:Z001": { version: 4, liveVersion: 4, usesStandard: false, document: rider(["cash", "card"], "Z001") },
  });
  const settings = createLiveSettings(server.http);
  const book = (await settings.readSlice(COUNTRY_SETTINGS_KEY, emptyCountrySettingsBook())) as ReturnType<typeof emptyCountrySettingsBook>;
  assert.deepEqual(book.countries.SE.paymentMethods, { cash: true, card: true, apple_pay: false, google_pay: false }, "Apple Pay is off, as the riders get it");
  // Every zone following the Standard: the Standard is what is served.
  const follows = fakeServer({ "country_rules:standard-SE": { version: 2, liveVersion: 2, document: {} }, "rider_app_config:standard-SE": { version: 3, liveVersion: 3, document: rider(["cash"]) } });
  const back = (await createLiveSettings(follows.http).readSlice(COUNTRY_SETTINGS_KEY, emptyCountrySettingsBook())) as ReturnType<typeof emptyCountrySettingsBook>;
  assert.deepEqual(back.countries.SE.paymentMethods, { cash: true, card: false, apple_pay: false, google_pay: false });
});

test("live G8 6c: Payment methods save a few zones at a time, and the zones that failed are named so Save can send them again", async () => {
  const { emptyCountrySettingsBook } = await import("../config/countrySettings.ts");
  const { METHODS_AT_ONCE } = await import("./liveSettings.ts");
  const base = fakeServer({});
  let running = 0;
  let most = 0;
  const slow = <T,>(work: () => Promise<T>) => async () => {
    running += 1;
    most = Math.max(most, running);
    await new Promise((resolve) => setTimeout(resolve, 5));
    try {
      return await work();
    } finally {
      running -= 1;
    }
  };
  const http: ConfigHttp = {
    json: <T,>(path: string) => slow(() => base.http.json<T>(path))(),
    post: <T,>(path: string, body: unknown) => slow(() => base.http.post<T>(path, body))(),
    put: <T,>(path: string, body: unknown) => slow<T>(() => {
      if ((body as { zoneId?: string }).zoneId === "Z004") return Promise.reject(Object.assign(new Error("Server error"), { status: 500 }));
      return base.http.put<T>(path, body);
    })(),
  };
  const settings = createLiveSettings(http);
  // The page reads before it saves (the save's baseline); only the save itself is counted.
  await settings.readSlice((await import("../config/countrySettings.ts")).COUNTRY_SETTINGS_KEY, null);
  most = 0;
  const book = emptyCountrySettingsBook();
  const value = { ...book, draftRev: 2, countries: { ...book.countries, SE: { ...book.countries.SE, paymentMethods: { cash: true, card: true, apple_pay: false, google_pay: false } } } };
  const started = Date.now();
  await assert.rejects(settings.command("admin.config.saveCountry", { targetId: "payment methods and languages", value, scope: "" })!, (error: Error) => {
    assert.match(error.message, /^Some zones were not updated\. Press Save again to update them\. /);
    assert.equal(error.message.split(". ").pop(), "Kungsholmen", "only the failed zone is named");
    return true;
  });
  assert.ok(most > 1 && most <= METHODS_AT_ONCE, `in parallel, at most ${METHODS_AT_ONCE} (was ${most})`);
  // Every other zone was still published.
  const published = new Set(base.calls.filter((c) => c.method === "POST" && c.path.endsWith("/publish")).map((c) => (c.body as { zoneId?: string; country?: string }).zoneId ?? `standard-${(c.body as { country?: string }).country}`));
  assert.ok(published.has("Z001") && published.has("Z005") && !published.has("Z004"));
  assert.ok(Date.now() - started < 5000);
});

test("live G8 fix 1 (decision driver-g8.md #2): zones of a country that disagree read as mixed, naming the zones where it is off", async () => {
  const { COUNTRY_SETTINGS_KEY, emptyCountrySettingsBook } = await import("../config/countrySettings.ts");
  const rider = (methods: string[], zoneId?: string) => ({ ...sample("rider_app_config"), ...(zoneId ? { zoneId } : {}), paymentMethods: methods });
  const server = fakeServer({
    "country_rules:standard-SE": { version: 2, liveVersion: 2, document: {} },
    "rider_app_config:standard-SE": { version: 3, liveVersion: 3, document: rider(["cash", "card"]) },
    "rider_app_config:Z004": { version: 4, liveVersion: 4, usesStandard: false, document: rider(["cash"], "Z004") },
    "rider_app_config:Z005": { version: 4, liveVersion: 4, usesStandard: false, document: rider(["cash"], "Z005") },
  });
  const settings = createLiveSettings(server.http);
  const book = (await settings.readSlice(COUNTRY_SETTINGS_KEY, emptyCountrySettingsBook())) as ReturnType<typeof emptyCountrySettingsBook>;
  assert.deepEqual(book.countries.SE.paymentMethods, { cash: true, card: false, apple_pay: false, google_pay: false });
  assert.deepEqual(book.countries.SE.mixedMethods, { card: ["Z004", "Z005"] }, "card is on in the other zones: mixed, off in Z004 and Z005");
  // Live G8 round 3 item 2: a language-only save writes the languages, and every zone keeps its own payment methods.
  const before = server.calls.length;
  const value = { ...book, draftRev: 2, countries: { ...book.countries, SE: { ...book.countries.SE, languages: { ...book.countries.SE.languages, rider: "fr" as const } } } };
  assert.equal(await settings.command("admin.config.saveCountry", { targetId: "x", value, scope: "" }), "Languages published to every zone.");
  const langPuts = server.calls.slice(before).filter((c) => c.method === "PUT");
  assert.ok(langPuts.length > 0, "the language is written");
  const z004lang = langPuts.find((c) => c.path.includes("rider_app_config") && (c.body as { zoneId?: string }).zoneId === "Z004");
  assert.deepEqual(((z004lang!.body as { document: Doc }).document)["paymentMethods"], ["cash"], "Z004 keeps its own payment methods");
  assert.equal((((z004lang!.body as { document: Doc }).document)["languages"] as { default: { rider: string } }).default.rider, "fr");
  assert.equal(langPuts.some((c) => String((c.body as { zoneId?: string }).zoneId ?? "").startsWith("FR-")), false, "France is not touched");
  // Saving with nothing changed never says saved.
  await assert.rejects(settings.command("admin.config.saveCountry", { targetId: "x", value: { ...value, draftRev: 3 }, scope: "" })!, /Nothing to save/);
  const langDoc = (lang: string) => ({ ...sample("rider_app_config"), paymentMethods: ["cash"], languages: { available: ["en", "fr", "sv"], default: { rider: lang, driver: "sv", admin: "sv" } } });
  const reread = createLiveSettings(fakeServer({ "country_rules:standard-SE": { version: 2, liveVersion: 2, document: {} }, "rider_app_config:standard-SE": { version: 5, liveVersion: 5, document: langDoc("fr") } }).http);
  const back = (await reread.readSlice(COUNTRY_SETTINGS_KEY, null)) as ReturnType<typeof emptyCountrySettingsBook>;
  assert.equal(back.countries.SE.languages.rider, "fr", "the language reads back from what the zones serve");
  // Setting the mixed method makes it the same in the whole country (only SE is sent).
  const afterLanguages = server.calls.length;
  const se = { ...book.countries.SE };
  delete se.mixedMethods;
  const set = { ...book, draftRev: 4, countries: { ...book.countries, SE: { ...se, languages: value.countries.SE.languages, paymentMethods: { ...se.paymentMethods, card: true } } } };
  assert.equal(await settings.command("admin.config.saveCountry", { targetId: "x", value: set, scope: "" }), "Payment methods published to every zone.");
  const puts = server.calls.slice(afterLanguages).filter((c) => c.method === "PUT");
  const z004 = puts.find((c) => c.path.includes("rider_app_config") && (c.body as { zoneId?: string }).zoneId === "Z004");
  assert.deepEqual(((z004!.body as { document: Doc }).document)["paymentMethods"], ["cash", "card"]);
  assert.equal(puts.some((c) => String((c.body as { zoneId?: string }).zoneId ?? "").startsWith("FR-")), false, "France is not touched");
});

test("live G8 fix 1: a failed Standard is named by its country, translated (never \"Standard SE\")", async () => {
  const { emptyCountrySettingsBook } = await import("../config/countrySettings.ts");
  const base = fakeServer({});
  const http: ConfigHttp = {
    json: <T,>(path: string) => base.http.json<T>(path),
    post: <T,>(path: string, body: unknown) => base.http.post<T>(path, body),
    put: <T,>(path: string, body: unknown) => (path.includes("standard-SE") || (body as { zoneId?: string; country?: string }).country === "SE" && !(body as { zoneId?: string }).zoneId ? Promise.reject(Object.assign(new Error("Server error"), { status: 500 })) : base.http.put<T>(path, body)),
  };
  const settings = createLiveSettings(http);
  const book = emptyCountrySettingsBook();
  const value = { ...book, draftRev: 2, countries: { ...book.countries, SE: { ...book.countries.SE, paymentMethods: { cash: true, card: true, apple_pay: false, google_pay: false } } } };
  await assert.rejects(settings.command("admin.config.saveCountry", { targetId: "x", value, scope: "" })!, (error: Error) => {
    assert.match(error.message, /Standard Sweden/);
    assert.doesNotMatch(error.message, /Standard SE/);
    return true;
  });
});

test("live G8 fix 2: Payment methods are read from the server when the page asks with no fallback (it threw, every box showed ticked)", async () => {
  const { COUNTRY_SETTINGS_KEY } = await import("../config/countrySettings.ts");
  const rider = (methods: string[]) => ({ ...sample("rider_app_config"), paymentMethods: methods });
  const server = fakeServer({ "country_rules:standard-SE": { version: 2, liveVersion: 2, document: {} }, "rider_app_config:standard-SE": { version: 3, liveVersion: 3, document: rider(["cash", "card"]) } });
  const book = (await createLiveSettings(server.http).readSlice(COUNTRY_SETTINGS_KEY, null)) as { countries: Record<string, { paymentMethods: Record<string, boolean> }> };
  assert.deepEqual(book.countries.SE.paymentMethods, { cash: true, card: true, apple_pay: false, google_pay: false });
  assert.ok(server.calls.some((c) => c.method === "GET" && c.path.includes("rider_app_config")), "rider_app_config is read");
});

test("live G8 fix 2: a country Movera is not open in (Tunisia) is never said to be saved without a write", async () => {
  const { emptyCountrySettingsBook } = await import("../config/countrySettings.ts");
  const server = fakeServer({});
  const settings = createLiveSettings(server.http);
  const book = emptyCountrySettingsBook();
  const value = { ...book, draftRev: 2, countries: { ...book.countries, TN: { ...book.countries.TN, paymentMethods: { cash: true, card: true, apple_pay: false, google_pay: false } } } };
  await assert.rejects(settings.command("admin.config.saveCountry", { targetId: "x", value, scope: "" })!, /Not saved: Movera is not open in Tunisia yet/);
  assert.equal(server.calls.filter((c) => c.method !== "GET").length, 0, "nothing is written");
  // Sweden changed in the same save: still nothing is sent (no half save).
  const both = { ...value, countries: { ...value.countries, SE: { ...book.countries.SE, paymentMethods: { cash: true, card: false, apple_pay: true, google_pay: false } } } };
  await assert.rejects(settings.command("admin.config.saveCountry", { targetId: "x", value: both, scope: "" })!, /Tunisia/);
  assert.equal(server.calls.filter((c) => c.method !== "GET").length, 0);
});

test("live G8 round 3 item 1: tip rules read back from what the zones serve (a zone save is not lost after a reload)", async () => {
  const { COUNTRY_SETTINGS_KEY, ZONE_RULES_KEY } = await import("../config/countrySettings.ts");
  const rider = (zoneId: string | undefined, customAmount: boolean) => ({ ...sample("rider_app_config"), ...(zoneId ? { zoneId } : {}), paymentMethods: ["cash"], ...(customAmount ? { tipRules: { cashAfterTrip: false, customAmount: true, customMax: { amountMinor: 2000, currency: "EUR" } } } : {}) });
  const server = fakeServer({
    "country_rules:standard-FR": { version: 2, liveVersion: 2, document: {} },
    "country_rules:FR-PC": { version: 1, liveVersion: 1, usesStandard: false, document: {} },
    "rider_app_config:standard-FR": { version: 3, liveVersion: 3, document: rider(undefined, false) },
    "rider_app_config:FR-PC": { version: 4, liveVersion: 4, usesStandard: false, document: rider("FR-PC", true) },
  });
  const settings = createLiveSettings(server.http);
  const book = (await settings.readSlice(COUNTRY_SETTINGS_KEY, null)) as { countries: Record<string, { tipRules: { customAmount: boolean; customMax: number }; mixedTipRules?: Record<string, string[]> }> };
  // The Standard alone has it off; FR-PC serves it on: the country is mixed, naming the zones where it is off.
  assert.equal(book.countries.FR!.tipRules.customAmount, false);
  assert.ok(book.countries.FR!.mixedTipRules?.customAmount?.length, "mixed when the zones differ");
  assert.ok(!book.countries.FR!.mixedTipRules?.customAmount?.includes("FR-PC"), "FR-PC is not named as off");
  const zones = (await settings.readSlice(ZONE_RULES_KEY, null)) as Record<string, { tipRules: { customAmount: boolean; customMax: number } }>;
  assert.equal(zones["FR-PC"]!.tipRules.customAmount, true, "the zone that was saved reads back ticked");
  assert.equal(zones["FR-PC"]!.tipRules.customMax, 20);
  assert.equal(zones["standard-FR"]!.tipRules.customAmount, false);
});

test("live sweep 2026-11-02 H1: patchChanged writes only what changed between before and after over the server's document", async () => {
  const { patchChanged } = await import("./configDocs.ts");
  const server = { version: 4, booking: { maxStops: 3, bookingHorizonDays: 14 }, cancelReasons: [{ code: "own" }], drivingLimits: { restMinutes: 30 }, raisePrice: { maxFactor: 2 }, waiting: { perMin: 5, driverSharePct: 50 } };
  // The admin's model holds defaults where the page shows nothing (7 days, 360 min, default reasons).
  const before = { version: 1, booking: { maxStops: 3, bookingHorizonDays: 7 }, cancelReasons: [{ code: "default" }], drivingLimits: { restMinutes: 360 }, raisePrice: { maxFactor: 2 }, waiting: { perMin: 0, driverSharePct: 50 } };
  const after = { ...before, raisePrice: { maxFactor: 2.5 }, booking: { maxStops: 4, bookingHorizonDays: 7 }, waiting: { perMin: 9, driverSharePct: 60 } };
  const next = patchChanged(server, before, after);
  assert.deepEqual(next, { version: 4, booking: { maxStops: 4, bookingHorizonDays: 14 }, cancelReasons: [{ code: "own" }], drivingLimits: { restMinutes: 30 }, raisePrice: { maxFactor: 2.5 }, waiting: { perMin: 5, driverSharePct: 60 } });
  // Nothing changed: the server's document comes back as it is; keys limit what may be written.
  assert.deepEqual(patchChanged(server, before, before), server);
  assert.deepEqual(patchChanged(server, before, after, ["raisePrice"]).booking, server.booking);
});

test("checker #204 HIGH 1: a Dispatch draft saved before Publish still reaches the app documents, and only the edited field changes", async () => {
  const { DISPATCH_KEY } = await import("../dispatch/rules.ts");
  const rider = { ...sample("rider_app_config"), zoneId: "Z002", cancelReasons: [{ code: "own", title: "Own" }] };
  const driver = { ...sample("driver_app_config"), zoneId: "Z002" };
  const server = fakeServer({
    "dispatch:Z002": { version: 2, liveVersion: 2, usesStandard: false, document: dispatchDocumentOf(liveRules(emptyDispatchBook(), "Z002"), "Z002", null) },
    "rider_app_config:Z002": { version: 3, liveVersion: 3, usesStandard: false, document: rider },
    "driver_app_config:Z002": { version: 3, liveVersion: 3, usesStandard: false, document: driver },
  });
  const settings = createLiveSettings(server.http, () => "2026-11-02T10:00:00Z");
  const book = (await settings.readSlice(DISPATCH_KEY, emptyDispatchBook())) as ReturnType<typeof emptyDispatchBook>;
  const zone = liveRules(book, "Z002");
  const working = { Z002: { ...zone, stops: { ...zone.stops, on: true, max: 4 } } };
  // Save draft first: it overwrites the session's Dispatch slot with the edited book.
  await settings.command("admin.dispatch.saveDraft", { targetId: "dispatch draft", value: { ...book, draft: working } });
  // A tools save hands the page's whole book (here one whose rules already show the edit): the slot is overwritten again.
  await settings.command("admin.dispatch.preset", { targetId: "preset", value: { ...book, live: { ...book.live, ...working } } });
  const published = publish({ ...book, draft: working }, working, {}, ["Z002"], "A1", "2026-11-02T10:00:00Z", "test", { direct: true }).book;
  server.calls.length = 0;
  await settings.command("admin.dispatch.publish", { targetId: "dispatch", value: published });
  const put = (doc: string) => (server.calls.find((c) => c.method === "PUT" && c.path.endsWith(`/${doc}`))?.body as { document: Doc } | undefined)?.document;
  const riderNow = put("rider_app_config");
  assert.ok(riderNow, "the rider document gets the change");
  assert.equal((riderNow!["booking"] as { maxStops: number }).maxStops, 4);
  assert.equal((riderNow!["booking"] as { bookingHorizonDays: number }).bookingHorizonDays, ((rider as Record<string, unknown>)["booking"] as { bookingHorizonDays: number }).bookingHorizonDays, "not shown on the page: the server's (v0.18.227 sample: 6)");
  assert.deepEqual(riderNow!["cancelReasons"], rider.cancelReasons);
  const driverNow = put("driver_app_config");
  assert.ok(driverNow, "the driver document gets the change");
  assert.equal((driverNow!["drivingLimits"] as { restMinutes: number }).restMinutes, 30);
});

// G2 (trip-pin-check 2026-11-27): features.pin now follows Dispatch pickupPin.required, so this uses the wallet switch.
test("checker #204 HIGH 2: a Settings publish reaches every target, also one published to after another", async () => {
  const { emptyConfig } = await import("../config/book.ts");
  const doc = (id: string) => ({ ...sample("rider_app_config"), zoneId: id, features: { ...(sample("rider_app_config")["features"] as Doc), wallet: true, serverOnly: "keep" }, booking: { maxStops: 3, bookingHorizonDays: 21, maxPickupMoveMeters: 200 } });
  const server = fakeServer({
    "rider_app_config:Z001": { version: 2, liveVersion: 2, usesStandard: false, document: doc("Z001") },
    "rider_app_config:Z002": { version: 2, liveVersion: 2, usesStandard: false, document: doc("Z002") },
    "driver_app_config:Z001": { version: 2, liveVersion: 2, usesStandard: false, document: { ...sample("driver_app_config"), zoneId: "Z001" } },
    "driver_app_config:Z002": { version: 2, liveVersion: 2, usesStandard: false, document: { ...sample("driver_app_config"), zoneId: "Z002" } },
  });
  // The server's History: the newest row of a zone is its live document.
  const http = { ...server.http, json: async <T,>(path: string) => { const found = await server.http.json<{ liveVersion: number; document: Doc }>(path); return (path.includes("/history") ? { items: [{ version: found.liveVersion, document: found.document }] } : found) as T; } };
  const settings = createLiveSettings(http, () => "2026-11-02T10:00:00Z");
  const start = emptyConfig();
  await settings.readSlice("config", start);
  const value = { ...start, published: { ...start.published, switches: start.published.switches.map((item) => (item.app === "rider" && item.id === "wallet" ? { ...item, on: false } : item)) } };
  for (const scope of ["Z001", "Z002"]) await settings.command("admin.config.publish", { targetId: "configuration", value, scope });
  for (const id of ["Z001", "Z002"]) {
    const put = server.calls.find((c) => c.method === "PUT" && c.path.endsWith("/rider_app_config") && (c.body as { zoneId?: string }).zoneId === id);
    assert.ok(put, `${id} gets the change`);
    assert.equal(((put!.body as { document: Doc }).document["features"] as { wallet: boolean }).wallet, false);
    assert.equal(((put!.body as { document: Doc }).document["features"] as { serverOnly?: string }).serverOnly, "keep", `${id}: a feature the page does not know stays`);
    assert.equal(((put!.body as { document: Doc }).document["booking"] as { bookingHorizonDays: number }).bookingHorizonDays, 21, `${id}: not a Settings field`);
  }
  // Signing out forgets every baseline.
  settings.forget();
});

test("checker #204 MED 3/4: a missing before patches leaves (server fields kept); keyed lists change item by item", async () => {
  const { patchChanged } = await import("./configDocs.ts");
  const server = { waiting: { perMin: 5, noShowFee: 10 }, cancelReasons: [{ code: "a", title: "A" }, { code: "own", title: "Own" }], steps: [{ id: "s1", min: 1 }, { id: "s2", min: 2 }] };
  const before = { cancelReasons: [{ code: "a", title: "A" }, { code: "b", title: "B" }], steps: [{ id: "s1", min: 1 }, { id: "s2", min: 2 }] };
  const after = { waiting: { driverSharePct: 60 }, cancelReasons: [{ code: "a", title: "A2" }, { code: "b", title: "B" }], steps: [{ id: "s1", min: 1 }, { id: "s2", min: 5 }, { id: "s3", min: 9 }] };
  const next = patchChanged(server, before, after);
  assert.deepEqual(next["waiting"], { perMin: 5, noShowFee: 10, driverSharePct: 60 }, "the server's waiting money is kept");
  assert.deepEqual(next["cancelReasons"], [{ code: "a", title: "A2" }, { code: "own", title: "Own" }], "only the edited reason changes; the server's own reason stays");
  assert.deepEqual(next["steps"], [{ id: "s1", min: 1 }, { id: "s2", min: 5 }, { id: "s3", min: 9 }]);
});

test("checker #204: a reordered keyed list follows the admin's order; repeated keys never merge two items", async () => {
  const { patchChanged } = await import("./configDocs.ts");
  const a = { code: "a", label: "A" };
  const b = { code: "b", label: "B" };
  const c = { code: "c", label: "C" };
  const server = { reasons: [a, b, c] };
  const reordered = patchChanged(server, { reasons: [a, b, c] }, { reasons: [c, a, b] });
  assert.deepEqual((reordered.reasons as { code: string }[]).map((item) => item.code), ["c", "a", "b"]);
  const fee1 = { kind: "late", amount: 10 };
  const fee2 = { kind: "late", amount: 20 };
  const fees = patchChanged({ fees: [fee1, fee2] }, { fees: [fee1, fee2] }, { fees: [fee1, { kind: "late", amount: 25 }] });
  assert.equal((fees.fees as unknown[]).length, 2);
  assert.deepEqual(fees.fees, [fee1, { kind: "late", amount: 25 }]);
});

// v0.18.17 Book later: on live, Dispatch › Reservations reads back what the server keeps (before: never read back, so a
// reload showed the defaults again).
test("v0.18.17: Dispatch › Reservations is read back from the zone's driver document", () => {
  const fallback = zoneDefault("Z001");
  const driver = { reservations: { minAheadMin: 20, maxAheadDays: 60, soonBeforeMin: 40, noticeOn: false, noDriverAlertMin: 12, freeChangeBeforeMin: 90, maxTripKm: 70, listTo: "group", listGroupId: "grp_1", homePopup: false, exclusiveBeforeMin: 25, rideTypes: { normal: { onlineBeforeMin: 30, spareMin: 10, reminderMin: [120, 20] } }, maxAheadDaysTypo: 1 } };
  const zone = rulesOfDispatch(null, driver, fallback);
  assert.deepEqual(zone.reservation.booking, { ...fallback.reservation.booking, minAheadMin: 20, maxAheadDays: 60, soonBeforeMin: 40, noticeOn: false, noDriverAlertMin: 12, freeChangeBeforeMin: 90, maxTripKm: 70 });
  assert.equal(zone.reservation.listTo, "group");
  assert.equal(zone.reservation.listGroupId, "grp_1");
  assert.equal(zone.reservation.homePopup, false);
  assert.equal(zone.reservation.exclusiveBeforeMin, 25);
  assert.deepEqual(zone.reservation.types.normal, { onlineBeforeMin: 30, spareMin: 10, remindFirstMin: 120, remindLastMin: 20 });
  const bad = rulesOfDispatch(null, { reservations: { minAheadMin: -4, listTo: "everyone" } }, fallback);
  assert.equal(bad.reservation.booking.minAheadMin, 15, "a bad value keeps the default");
  assert.equal(bad.reservation.listTo, fallback.reservation.listTo);
});

test("v0.18.33 (owner 2026-11-05): 'Offers on a trip from (% of the route)' goes to CountryRules.onTripOffers (default 70) (fail-before: never sent)", () => {
  const input = { tips: [10], raiseSteps: [50], driverBonus: { defaultLimit: 200, hardMax: 1000 } };
  assert.equal(countryRulesOf("SE", "SEK", input, null)["onTripOffers"], undefined, "nothing set: the server default 70");
  assert.deepEqual(countryRulesOf("SE", "SEK", { ...input, onTripMinDonePct: 80 }, null)["onTripOffers"], { minRouteDonePct: 80, lateFreeCancelMin: 10 });
  // Owner Q5: the next trip's free cancel after (min), default 10.
  assert.deepEqual(countryRulesOf("SE", "SEK", { ...input, onTripMinDonePct: 70, chainLateFreeCancelMin: 15 }, null)["onTripOffers"], { minRouteDonePct: 70, lateFreeCancelMin: 15 });
});

test("v0.18.29 A2 (fix job 0) (owner G12 Q-D): the wallet credit limit goes into CountryRules in the country's money (SE, FR)", () => {
  const se = countryRulesOf("SE", "SEK", { tips: [10], raiseSteps: [20], driverBonus: { defaultLimit: 150, hardMax: 1000 }, walletCreditMax: 2900 }, null);
  assert.deepEqual(se["walletCreditMax"], { amountMinor: 290_000, currency: "SEK" });
  const fr = countryRulesOf("FR", "EUR", { tips: [1], raiseSteps: [2], driverBonus: { defaultLimit: 20, hardMax: 95 }, walletCreditMax: 250 }, null);
  assert.deepEqual(fr["walletCreditMax"], { amountMinor: 25_000, currency: "EUR" });
  assert.equal(countryRulesOf("FR", "EUR", { tips: [1], raiseSteps: [2], driverBonus: { defaultLimit: 20, hardMax: 95 } }, null)["walletCreditMax"], undefined);
});

test("v0.18.58 §80: Cancellation › Ended early keeps the counts-as-arrived distances (300 / 1000 m), range-checked, airport never below normal", async () => {
  const { zoneIssues } = await import("../dispatch/rules/checks.ts");
  const zone = zoneDefault("Z001");
  const back = rulesOfDispatch(null, { cancelFees: { earlyEnd: { repriceOverKm: 2, repriceOverMin: 10, arrivedWithinMeters: 400, airportArrivedWithinMeters: 1500 } } }, zone);
  assert.deepEqual(back.riderCancel.earlyEnd, { repriceOverKm: 2, repriceOverMin: 10, arrivedWithinMeters: 400, airportArrivedWithinMeters: 1500 });
  const broken = rulesOfDispatch(null, { cancelFees: { earlyEnd: { arrivedWithinMeters: 40, airportArrivedWithinMeters: 5000 } } }, zone);
  assert.deepEqual(broken.riderCancel.earlyEnd, { repriceOverKm: 2, repriceOverMin: 10, arrivedWithinMeters: 300, airportArrivedWithinMeters: 1000 }, "out of range reads as the default");
  const issues = (earlyEnd: Record<string, number>) => zoneIssues({ ...zone, riderCancel: { ...zone.riderCancel, earlyEnd: { ...zone.riderCancel.earlyEnd!, ...earlyEnd } } }).filter((t) => t.startsWith("Ended early"));
  assert.deepEqual(issues({}), []);
  assert.equal(issues({ arrivedWithinMeters: 49 }).length, 1);
  assert.equal(issues({ airportArrivedWithinMeters: 3001 }).length, 1);
  assert.deepEqual(issues({ arrivedWithinMeters: 800, airportArrivedWithinMeters: 500 }), ["Ended early: the airport distance must not be below the normal one."]);
});
