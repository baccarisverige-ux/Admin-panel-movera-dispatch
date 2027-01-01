import { test, mock } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { COUNTRY_WIDE_FIELDS, STANDARD_ONLY_FIELDS, zoneValuesForSave, type CountrySettings, type CountrySettingsBook } from "../config/countrySettings.ts";
import { scopeName } from "./appDocs.ts";
import { countryRulesOf, type ConfigHttp, type Doc } from "./configDocs.ts";
import { fakeConfigServer } from "./fakeConfigServer.ts";
import { createLiveSettings } from "./liveSettings.ts";
import { parseSaveNote, shownDocuments, TIPS_LAST_SAVE_KEY, type TipsSave } from "./tipsUndo.ts";

/**
 * DEEP-ADMIN-TIPS-LIMITS-OVERWRITE (MONEY, SAFETY): a Tips & limits save makes live what is live now plus only the
 * values this admin changed. A colleague's newer value of anything else stays; the same value changed by both is refused
 * with the existing text and nothing is written.
 */
const NOW = "2026-12-31T10:00:00Z";
const CHANGED = /The settings changed since you opened them/;
const sek = (kr: number) => ({ amountMinor: kr * 100, currency: "SEK" });
const sample = (name: string) => JSON.parse(readFileSync(new URL(`../../../contracts/fixtures/config/${name}.json`, import.meta.url), "utf8")) as Doc;
type Server = ReturnType<typeof fakeConfigServer>;
type Settings = ReturnType<typeof createLiveSettings>;
type Patch = Partial<CountrySettings>;
const STANDARD = "standard-SE";
const numbers = (police: string) => [{ kind: "police", number: police, label: { sv: "Polis", fr: "Police", en: "Police" } }];
const rules = (): Doc => ({
  ...countryRulesOf("SE", "SEK", { tips: [10], raiseSteps: [20], driverBonus: { defaultLimit: 150, hardMax: 1000 }, walletCreditMax: 5000, maxRiderDebt: 300, driverOwesLimit: { enabled: false, max: 1000 }, sosContactsSms: false, emergencyNumbers: numbers("000-1") }, null),
  // What the panel does not know stays, whoever saves.
  madeLater: { on: true },
});
const rider = (): Doc => ({ ...sample("rider_app_config"), tipRules: { cashAfterTrip: false, customAmount: false, customMax: sek(200), cashInCarMinutes: 5 } });
const start = (more: Record<string, { liveVersion: number; document: Doc }> = {}) => fakeConfigServer({ [`country_rules:${STANDARD}`]: { liveVersion: 1, document: rules() }, [`rider_app_config:${STANDARD}`]: { liveVersion: 1, document: rider() }, ...more });
const page = (http: ConfigHttp) => createLiveSettings(http, () => NOW);
async function open(settings: Settings): Promise<CountrySettingsBook> {
  const book = (await settings.readSlice("countrySettings", { draftRev: 0, countries: {} })) as CountrySettingsBook;
  return { ...book, zones: (await settings.readSlice("countrySettingsZones", {})) as Record<string, CountrySettings> };
}
const save = async (settings: Settings, book: CountrySettingsBook, patch: Patch, targets: readonly string[] = [STANDARD]) =>
  String(await settings.command("admin.pricing.saveCountry", { targetId: "SE tips and limits", scope: targets.join(","), value: { ...book, draftRev: book.draftRev + 1, zones: { ...book.zones, ...Object.fromEntries(targets.map((id) => [id, { ...book.zones![id]!, ...patch }])) } } }));
/** Time passes for the page's 10 s read window. */
async function later<T>(run: () => Promise<T>): Promise<T> {
  const at = Date.now() + 30_000;
  const now = mock.method(Date, "now", () => at);
  try { return await run(); } finally { now.mock.restore(); }
}
const body = (doc: Doc | null) => Object.fromEntries(Object.entries(doc ?? {}).filter(([key]) => key !== "version" && key !== "publishedAt"));
const live = (server: Server, id = STANDARD) => ({ ...body(server.liveDocument(`country_rules:${id}`)), tipRules: server.liveDocument(`rider_app_config:${id}`)?.["tipRules"] }) as Doc;
const publishes = (server: Server) => server.writes().filter((line) => line.includes("/publish")).length;

const option = (amount: number) => [{ id: "t1", amount, enabled: true }];
/** Every value of the tab: what a colleague makes of it, and what this admin makes of the same one. */
const VALUES: Record<string, { theirs: (now: CountrySettings) => Patch; mine: (now: CountrySettings) => Patch }> = {
  tips: { theirs: () => ({ tips: option(25) }), mine: () => ({ tips: option(35) }) },
  raiseSteps: { theirs: () => ({ raiseSteps: option(25) }), mine: () => ({ raiseSteps: option(35) }) },
  driverBonusLimit: { theirs: () => ({ driverBonusLimit: 90 }), mine: () => ({ driverBonusLimit: 80 }) },
  driverPayChangeMax: { theirs: () => ({ driverPayChangeMax: 90 }), mine: () => ({ driverPayChangeMax: 80 }) },
  walletCreditMax: { theirs: () => ({ walletCreditMax: 100 }), mine: () => ({ walletCreditMax: 200 }) },
  bonusCampaignMax: { theirs: () => ({ bonusCampaignMax: 100 }), mine: () => ({ bonusCampaignMax: 200 }) },
  maxRiderDebt: { theirs: () => ({ maxRiderDebt: 50 }), mine: () => ({ maxRiderDebt: 60 }) },
  driverOwesLimit: { theirs: () => ({ driverOwesLimit: { enabled: true, max: 400 } }), mine: () => ({ driverOwesLimit: { enabled: false, max: 500 } }) },
  driverPayRequest: { theirs: (now) => ({ driverPayRequest: { ...now.driverPayRequest, dayOfMonth: 5 } }), mine: (now) => ({ driverPayRequest: { ...now.driverPayRequest, dayOfMonth: 6 } }) },
  riderFeeStripe: { theirs: () => ({ riderFeeStripe: true }), mine: () => ({ riderFeeStripe: true }) },
  emergencyNumbers: { theirs: () => ({ emergencyNumbers: numbers("000-2") as never }), mine: () => ({ emergencyNumbers: numbers("000-3") as never }) },
  sosContactsSms: { theirs: () => ({ sosContactsSms: true }), mine: () => ({ sosContactsSms: true }) },
  staleFixMaxMinutes: { theirs: () => ({ staleFixMaxMinutes: 10 }), mine: () => ({ staleFixMaxMinutes: 15 }) },
  smsSignIn: { theirs: (now) => ({ smsSignIn: { ...now.smsSignIn, dailyCap: 50 } }), mine: (now) => ({ smsSignIn: { ...now.smsSignIn, dailyCap: 60 } }) },
  smsSignInOther: { theirs: (now) => ({ smsSignInOther: { ...now.smsSignInOther!, dailyCap: 20 } }), mine: (now) => ({ smsSignInOther: { ...now.smsSignInOther!, dailyCap: 30 } }) },
  biometricSignIn: { theirs: (now) => ({ biometricSignIn: { ...now.biometricSignIn!, maxAgeDays: 20 } }), mine: (now) => ({ biometricSignIn: { ...now.biometricSignIn!, maxAgeDays: 30 } }) },
  personLimits: { theirs: (now) => ({ personLimits: { ...now.personLimits, savedPlacesPerPerson: 7 } }), mine: (now) => ({ personLimits: { ...now.personLimits, savedPlacesPerPerson: 8 } }) },
  onTripMinDonePct: { theirs: () => ({ onTripMinDonePct: 55 }), mine: () => ({ onTripMinDonePct: 60 }) },
  chainLateFreeCancelMin: { theirs: () => ({ chainLateFreeCancelMin: 7 }), mine: () => ({ chainLateFreeCancelMin: 8 }) },
  calls: { theirs: (now) => ({ calls: { ...now.calls, ringSeconds: 31 } }), mine: (now) => ({ calls: { ...now.calls, ringSeconds: 32 } }) },
  chat: { theirs: (now) => ({ chat: { ...now.chat, keepDays: 11 } }), mine: (now) => ({ chat: { ...now.chat, keepDays: 12 } }) },
  dontMatchAgain: { theirs: (now) => ({ dontMatchAgain: { ...now.dontMatchAgain, atStars: 2 } }), mine: (now) => ({ dontMatchAgain: { ...now.dontMatchAgain, atStars: 2 } }) },
  tipRules: { theirs: (now) => ({ tipRules: { ...now.tipRules, customMax: 90 } }), mine: (now) => ({ tipRules: { ...now.tipRules, customMax: 80 } }) },
};
/** Two values only: two admins who both change it made the same change. */
const SWITCHES = ["riderFeeStripe", "sosContactsSms", "dontMatchAgain"];

for (const [name, { theirs, mine }] of Object.entries(VALUES)) {
  const other = (now: CountrySettings): Patch => (name === "tips" ? VALUES["raiseSteps"]! : VALUES["tips"]!).mine(now);

  test(`${name}: a colleague's newer value stays when this admin changed something else, in both directions`, async () => {
    for (const [first, second] of [[theirs, other], [other, theirs]] as const) {
      // What the two changes make one after the other, each on a fresh page.
      const alone = start();
      for (const patch of [first, second]) { const at = page(alone.http); const book = await open(at); await save(at, book, patch(book.zones![STANDARD]!)); }
      const server = start();
      const [a, b] = [page(server.http), page(server.http)];
      const [aBook, bBook] = [await open(a), await open(b)];
      await save(b, bBook, first(bBook.zones![STANDARD]!));
      assert.equal(await later(() => save(a, aBook, second(aBook.zones![STANDARD]!))), "Saved for the chosen zones.");
      assert.deepEqual(live(server), live(alone));
      assert.deepEqual(live(server)["madeLater"], { on: true });
      assert.notDeepEqual(live(server), live(start()));
    }
  });

  test(`${name}: changed by both: ${SWITCHES.includes(name) ? "the same change is simply live" : "refused with the existing text, nothing written"}`, async () => {
    const server = start();
    const [a, b] = [page(server.http), page(server.http)];
    const [aBook, bBook] = [await open(a), await open(b)];
    await save(b, bBook, theirs(bBook.zones![STANDARD]!));
    const [before, writes] = [live(server), server.writes().length];
    const press = () => later(() => save(a, aBook, mine(aBook.zones![STANDARD]!)));
    if (SWITCHES.includes(name)) assert.equal(await press(), "Saved for the chosen zones.");
    else {
      await assert.rejects(press(), CHANGED);
      // Also after the tab read again under the edit: it still began with the older values.
      await later(() => open(a));
      await assert.rejects(press(), CHANGED);
      assert.equal(server.writes().length, writes);
    }
    assert.deepEqual(live(server), before);
  });
}

test("two values of one block the older document did not have yet: both are live, and the same one is still refused", async () => {
  const bare = (): Server => {
    const less = (doc: Doc, name: string) => Object.fromEntries(Object.entries(doc).filter(([key]) => key !== name));
    return fakeConfigServer({ [`country_rules:${STANDARD}`]: { liveVersion: 1, document: less(rules(), "chat") }, [`rider_app_config:${STANDARD}`]: { liveVersion: 1, document: less(rider(), "tipRules") } });
  };
  const server = bare();
  const [a, b] = [page(server.http), page(server.http)];
  const [aBook, bBook] = [await open(a), await open(b)];
  const [mine, theirs] = [aBook.zones![STANDARD]!, bBook.zones![STANDARD]!];
  await save(b, bBook, { tipRules: { ...theirs.tipRules, customMax: 90 }, chat: { ...theirs.chat, keepDays: 11 } });
  await assert.rejects(later(() => save(a, aBook, { tipRules: { ...mine.tipRules, customMax: 80 } })), CHANGED);
  await assert.rejects(later(() => save(a, aBook, { chat: { ...mine.chat, keepDays: 12 } })), CHANGED);
  await later(() => save(a, aBook, { tipRules: { ...mine.tipRules, cashAfterTrip: true }, chat: { ...mine.chat, maxLength: 99 } }));
  const now = live(server);
  assert.deepEqual([(now["tipRules"] as Doc)["cashAfterTrip"], (now["tipRules"] as Doc)["customMax"]], [true, sek(90)]);
  assert.deepEqual([(now["chat"] as Doc)["maxLength"], (now["chat"] as Doc)["keepDays"]], [99, 11]);
});

test("one press for the Standard, a zone on it and a zone with its own: each keeps the colleague's other values; the same value in one of them writes none", async () => {
  const own = { ...rules(), zoneId: "Z002" };
  const server = start({ "country_rules:Z002": { liveVersion: 1, document: own } });
  const [a, b] = [page(server.http), page(server.http)];
  const [aBook, bBook] = [await open(a), await open(b)];
  await save(b, bBook, { maxRiderDebt: 50 });
  await save(b, bBook, { onTripMinDonePct: 55 }, ["Z002"]);
  const targets = [STANDARD, "Z001", "Z002"];
  const said = await later(() => save(a, aBook, { tips: option(15) }, targets));
  assert.match(said, /^Saved\. These zones use the Standard/);
  assert.equal(server.live("country_rules:Z001"), 0, "a zone on the Standard gets no copy");
  for (const id of [STANDARD, "Z002"]) assert.deepEqual(live(server, id)["tips"], [{ amount: sek(15), enabled: true }], id);
  assert.deepEqual(live(server)["maxRiderDebt"], sek(50));
  assert.equal((live(server, "Z002")["onTripOffers"] as Doc)["minRouteDonePct"], 55);

  const again = await later(() => open(a));
  await later(async () => save(b, await open(b), { tips: option(25) }, ["Z002"]));
  const writes = server.writes().length;
  await assert.rejects(later(() => later(() => save(a, again, { tips: option(35) }, targets))), CHANGED);
  assert.equal(server.writes().length, writes, "nothing of the press is written, not the Standard either");
});

test("a zone on the Standard gets its own rules from the Standard as it is now, without the Standard's own keys", async () => {
  const server = start();
  const [a, b] = [page(server.http), page(server.http)];
  const [aBook, bBook] = [await open(a), await open(b)];
  await save(b, bBook, { onTripMinDonePct: 55, maxRiderDebt: 50 });
  await later(() => save(a, aBook, { tips: option(15) }, ["Z001"]));
  const zone = live(server, "Z001");
  assert.deepEqual(zone["tips"], [{ amount: sek(15), enabled: true }]);
  assert.equal((zone["onTripOffers"] as Doc)["minRouteDonePct"], 55);
  for (const name of ["walletCreditMax", "maxRiderDebt", "driverOwesLimit", "emergencyNumbers", "sosContactsSms", "riderFeeStripe", "usesStandard"]) assert.equal(name in zone, false, name);
  assert.deepEqual(live(server)["tips"], [{ amount: sek(10), enabled: true }]);
});

test("a save nobody published does not go live with it: the rules go over it, other rider app settings are refused and stay", async () => {
  const draftOf = async (server: Server, doc: string, change: Doc) => {
    const row = await server.http.json<{ version: number; document: Doc }>(`/admin/config/${doc}?country=SE`);
    await server.http.put(`/admin/config/${doc}`, { expectedVersion: row.version, country: "SE", document: { ...row.document, ...change } });
  };
  const server = start();
  const a = page(server.http);
  const book = await open(a);
  await draftOf(server, "country_rules", { maxRiderDebt: sek(9) });
  assert.equal((await open(page(server.http))).zones![STANDARD]!.maxRiderDebt, 300, "the tab shows what is live");
  await later(() => save(a, book, { tips: option(15) }));
  assert.deepEqual(live(server)["maxRiderDebt"], sek(300));

  const other = start();
  const c = page(other.http);
  const cBook = await open(c);
  await draftOf(other, "rider_app_config", { paymentMethods: ["card"] });
  await assert.rejects(later(() => save(c, cBook, { tipRules: { ...cBook.zones![STANDARD]!.tipRules, customMax: 90 } })), /other app settings are saved but not published/);
  assert.equal(publishes(other), 0);
  // The tip rules not changed: the rules are saved, and that draft is neither published nor lost.
  assert.equal(await later(() => save(c, cBook, { tips: option(15) })), "Saved for the chosen zones.");
  assert.notDeepEqual(other.liveDocument(`rider_app_config:${STANDARD}`)!["paymentMethods"], ["card"]);
  assert.deepEqual((await other.http.json<{ document: Doc }>("/admin/config/rider_app_config?country=SE")).document["paymentMethods"], ["card"]);
});

test("Undo after such a save puts back what it changed: the colleague's value stays", async () => {
  const server = start();
  const [a, b] = [page(server.http), page(server.http)];
  const [aBook, bBook] = [await open(a), await open(b)];
  await save(b, bBook, { maxRiderDebt: 50 });
  await later(() => save(a, aBook, { tips: option(15) }));
  const last = (await a.readSlice(`${TIPS_LAST_SAVE_KEY}:SE`, null)) as TipsSave;
  await a.command("admin.tipsLimits.undo", { targetId: last.saveId, scope: "SE", value: { shown: shownDocuments(last) } });
  assert.deepEqual(live(server)["tips"], [{ amount: sek(10), enabled: true }]);
  assert.deepEqual(live(server)["maxRiderDebt"], sek(50));
});

test("an answer lost in the middle: the list names what is not live, the second press publishes only that, and Undo finds the whole save", async () => {
  const server = start({ "country_rules:Z002": { liveVersion: 1, document: { ...rules(), zoneId: "Z002" } } });
  const down = () => Object.assign(new Error("The connection was lost."), { status: 503 });
  for (const when of ["before", "after"] as const) {
    let lose = true;
    const settings = page({ ...server.http, post: async <T,>(path: string, sent: unknown, key?: string): Promise<T> => {
      const hit = lose && path === "/admin/config/country_rules/publish" && (sent as { zoneId?: string }).zoneId === "Z002";
      if (hit) lose = false;
      if (hit && when === "before") throw down();
      const answer = await server.http.post<T>(path, sent, key);
      if (hit) throw down();
      return answer;
    } });
    const book = await open(settings);
    const from = { standard: server.live(`country_rules:${STANDARD}`), zone: server.live("country_rules:Z002") };
    const press = () => save(settings, book, { tips: option(when === "before" ? 15 : 16) }, [STANDARD, "Z002"]);
    await assert.rejects(press(), (error: Error) => error.message.endsWith(`Not saved: Tips & limits · ${scopeName("Z002")}.`));
    const between = publishes(server);
    assert.equal(await later(press), "Saved for the chosen zones.");
    assert.equal(publishes(server) - between, when === "before" ? 1 : 0, when);
    assert.deepEqual([server.live(`country_rules:${STANDARD}`), server.live("country_rules:Z002")], [from.standard + 1, Math.max(from.zone, from.standard + 1) + 1]);
    const ids = [STANDARD, "Z002"].map((id) => parseSaveNote(server.history(`country_rules:${id}`)[0]!.note)?.saveId);
    assert.ok(ids[0] && ids[0] === ids[1], "one save, one id");
  }
});

/**
 * FABLE APPS, point 1: with several zones chosen the page sends the values of the zone it SHOWS to all of them. What the
 * others get is what goes live in the shown zone, never the older copy the page held.
 */
const ZONES = ["Z002", "Z003"] as const;
const twoZones = (more: Record<string, Doc> = {}) => start(Object.fromEntries(ZONES.flatMap((id) => [[`country_rules:${id}`, { liveVersion: 1, document: { ...rules(), ...more[id], zoneId: id } }], [`rider_app_config:${id}`, { liveVersion: 1, document: { ...rider(), zoneId: id } }]])));
/** The page's own save (CountryExtrasPanel): the shown zone's values for every chosen one. */
const saveShown = async (settings: Settings, book: CountrySettingsBook, shownScope: string, patch: Patch, targets: readonly string[]) =>
  String(await settings.command("admin.pricing.saveCountry", { targetId: "SE tips and limits", scope: targets.join(","), value: { ...book, draftRev: book.draftRev + 1, shownScope, zones: { ...book.zones, ...zoneValuesForSave({ ...book.zones![shownScope]!, ...patch }, targets, (id) => book.zones![id]!, shownScope) } } }));
const zoneLive = (server: Server, id: string) => ({ ...live(server, id), zoneId: "" });

for (const [name, { theirs }] of Object.entries(VALUES).filter(([key]) => ![...COUNTRY_WIDE_FIELDS, ...STANDARD_ONLY_FIELDS, "driverPayRequest"].includes(key as never))) {
  test(`${name}: a colleague's newer value of the shown zone goes to the other chosen zone too, not the older copy`, async () => {
    const other = (now: CountrySettings): Patch => (name === "tips" ? VALUES["raiseSteps"]! : VALUES["tips"]!).mine(now);
    const server = twoZones();
    const [a, b] = [page(server.http), page(server.http)];
    const [aBook, bBook] = [await open(a), await open(b)];
    await save(b, bBook, theirs(bBook.zones!["Z002"]!), ["Z002"]);
    const older = zoneLive(server, "Z003");
    await later(() => saveShown(a, aBook, "Z002", other(aBook.zones!["Z002"]!), ZONES));
    const alone = twoZones();
    for (const patch of [theirs, other]) { const at = page(alone.http); const book = await open(at); await save(at, book, patch(book.zones!["Z002"]!), ["Z002"]); }
    assert.deepEqual(zoneLive(server, "Z002"), zoneLive(alone, "Z002"));
    assert.deepEqual(zoneLive(server, "Z003"), zoneLive(alone, "Z002"));
    assert.notDeepEqual(zoneLive(server, "Z003"), older);
  });
}

test("the other zone had its own value: it gets the shown zone's live one; its own cash-tip time and the Standard's own limits stay", async () => {
  const server = twoZones({ Z003: { driverBonus: { defaultLimit: sek(200), hardMax: sek(1000) } } });
  const [b, a] = [page(server.http), page(server.http)];
  const first = await open(b);
  await save(b, first, { tipRules: { ...first.zones!["Z003"]!.tipRules, cashInCarMinutes: 9 } }, ["Z003"]);
  const [aBook, bBook] = [await later(() => open(a)), await later(() => open(b))];
  await later(() => save(b, bBook, { driverBonusLimit: 90, tipRules: { ...bBook.zones!["Z002"]!.tipRules, cashInCarMinutes: 7 } }, ["Z002"]));
  const mixed = { mixedCashInCar: { Z002: 5, Z003: 9 } };
  await later(() => later(() => saveShown(a, aBook, "Z002", { tips: option(15), ...mixed }, [STANDARD, ...ZONES])));
  for (const id of [STANDARD, ...ZONES]) assert.deepEqual((live(server, id)["driverBonus"] as Doc)["defaultLimit"], sek(90), id);
  assert.deepEqual(ZONES.map((id) => (live(server, id)["tipRules"] as Doc)["cashInCarMinutes"]), [7, 9]);
  assert.deepEqual([live(server)["maxRiderDebt"], live(server)["walletCreditMax"], live(server)["emergencyNumbers"]], [sek(300), sek(5000), numbers("000-1")]);
});

test("a colleague changed the same value in both zones to different numbers: refused, nothing written", async () => {
  const server = twoZones();
  const [a, b] = [page(server.http), page(server.http)];
  const [aBook, bBook] = [await open(a), await open(b)];
  await save(b, bBook, { driverBonusLimit: 90 }, ["Z002"]);
  await save(b, bBook, { driverBonusLimit: 70 }, ["Z003"]);
  const writes = server.writes().length;
  await assert.rejects(later(() => saveShown(a, aBook, "Z002", { tips: option(15) }, ZONES)), CHANGED);
  assert.equal(server.writes().length, writes);
});

test("the shown zone uses the Standard: the other zone gets what is live there now", async () => {
  const server = twoZones();
  const [a, b] = [page(server.http), page(server.http)];
  const [aBook, bBook] = [await open(a), await open(b)];
  await save(b, bBook, { driverBonusLimit: 90 });
  await later(() => saveShown(a, aBook, "Z001", { tips: option(15) }, ["Z001", "Z002"]));
  for (const id of ["Z001", "Z002"]) assert.deepEqual([(live(server, id)["driverBonus"] as Doc)["defaultLimit"], live(server, id)["tips"]], [sek(90), [{ amount: sek(15), enabled: true }]], id);
});

test("the answer for the shown zone is lost: the second press gives the other zone the live value too, and publishes the first only once", async () => {
  const server = twoZones();
  let lose = true;
  const http = { ...server.http, post: async (path: string, sent: unknown, ...rest: unknown[]) => {
    const answer = await (server.http.post as (...all: unknown[]) => Promise<unknown>)(path, sent, ...rest);
    if (lose && path === "/admin/config/country_rules/publish" && (sent as { zoneId?: string }).zoneId === "Z002") { lose = false; throw new TypeError("Failed to fetch"); }
    return answer;
  } } as ConfigHttp;
  const [a, b] = [page(http), page(server.http)];
  const [aBook, bBook] = [await open(a), await open(b)];
  await save(b, bBook, { driverBonusLimit: 90 }, ["Z002"]);
  const press = () => later(() => saveShown(a, aBook, "Z002", { tips: option(15) }, ZONES));
  await assert.rejects(press());
  const once = server.live("country_rules:Z002");
  await press();
  assert.equal(server.live("country_rules:Z002"), once);
  for (const id of ZONES) assert.deepEqual([(live(server, id)["driverBonus"] as Doc)["defaultLimit"], live(server, id)["tips"]], [sek(90), [{ amount: sek(15), enabled: true }]], id);
});
