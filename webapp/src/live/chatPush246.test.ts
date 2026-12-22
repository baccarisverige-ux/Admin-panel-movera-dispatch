import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { AWAY_PUSH_FIELDS, CHAT_DEFAULTS, chatSettingsLines, chatSettingsOf, type ChatSettings } from "../config/chatSettings.ts";
import { completeCountrySettings, defaultCountrySettings } from "../config/countrySettings.ts";
import { en } from "../i18n/en.ts";
import { fr } from "../i18n/fr.ts";
import { sv } from "../i18n/sv.ts";
import { countryRulesOf, type ConfigHttp, type Doc } from "./configDocs.ts";
import { createLiveSettings } from "./liveSettings.ts";

// L-CHAT-PUSH (contract v0.18.246, CountryRules.chat.awayPush { driver, rider }): two switches per country, both off,
// for the notice of a new chat message while the app is closed. A server from before it is not offered them.
const OLD = "0.18.245";
const NEW = "0.18.246";
const DRIVER = "Notify the driver of a new chat message when the app is closed";
const RIDER = "Notify the rider of a new chat message when the app is closed";
const HELP = "Only the first name is shown, never the message.";
const REFUSED = "Chat notification: the server must be updated before you can change these switches. Nothing was saved.";

type Zone = Record<string, unknown> & { chat: ChatSettings; tips: Array<{ amount: number }> };
type Book = { draftRev: number; countries: Record<string, { chat: ChatSettings }>; zones: Record<string, Zone> };

/** A server that keeps the Standard's country rules; `contract.now` is what it says it runs, read at each request. */
function server(chat: Doc | undefined, contract: { now: string | null }) {
  const input = { tips: [10, 20], raiseSteps: [50], driverBonus: { defaultLimit: 200, hardMax: 1000 } };
  const row = { version: 2, liveVersion: 1, document: { ...countryRulesOf("SE", "SEK", input, null), ...(chat ? { chat } : {}) } as Doc };
  const writes: Doc[] = [];
  const http: ConfigHttp = {
    json: async <T,>(path: string) => {
      const url = new URL(`http://x${path}`);
      const mine = url.pathname.split("/")[3] === "country_rules" && url.searchParams.get("country") === "SE";
      if (!mine) throw Object.assign(new Error("config_not_found"), { status: 404, reason: "config_not_found" });
      return structuredClone(row) as T;
    },
    put: async <T,>(path: string, body: unknown) => {
      if (path.includes("country_rules")) { row.document = structuredClone((body as { document: Doc }).document); writes.push(row.document); row.version += 1; }
      return { version: row.version } as T;
    },
    post: async <T,>() => { row.liveVersion += 1; row.version += 1; return { version: row.liveVersion } as T; },
    serverContract: async () => contract.now,
  };
  return { http, writes };
}

async function open(chat: Doc | undefined, now: string | null) {
  const contract = { now };
  const fake = server(chat, contract);
  const settings = createLiveSettings(fake.http, () => "2026-12-22T08:00:00Z");
  const countries = (await settings.readSlice("countrySettings", { draftRev: 0, countries: {} })) as Book;
  const zones = (await settings.readSlice("countrySettingsZones", {})) as Book["zones"];
  const save = async (change: (zone: Zone) => Zone) => settings.command("admin.pricing.saveCountry", { targetId: "SE tips and limits", value: { ...countries, draftRev: 1, zones: { ...zones, "standard-SE": change(zones["standard-SE"]!) } }, scope: "standard-SE" });
  return { ...fake, contract, countries, shown: zones["standard-SE"]!.chat, save };
}
const sentChat = (writes: Doc[]) => writes.at(-1)!["chat"] as Doc;
const older = { keepDays: 60 };

test("both switches are off from the start, and anything but true or false reads as off", () => {
  assert.deepEqual(CHAT_DEFAULTS.awayPush, { driver: false, rider: false });
  assert.deepEqual(chatSettingsOf(undefined).awayPush, { driver: false, rider: false });
  assert.deepEqual(chatSettingsOf({ awayPush: { driver: true } }).awayPush, { driver: true, rider: false });
  assert.deepEqual(chatSettingsOf({ awayPush: { driver: "yes", rider: 1 } }).awayPush, { driver: false, rider: false });
  assert.deepEqual(defaultCountrySettings("FR").chat.awayPush, { driver: false, rider: false });
  assert.equal(completeCountrySettings("SE", { chat: { awayPush: null } }).chat.awayPush, null, "'the server does not know it' survives a pass through the book");
});

test("a server on 0.18.246: the switches show what it stores; each is saved on its own", async () => {
  const page = await open({ ...older, awayPush: { driver: false, rider: true, later: 1 } }, NEW);
  assert.deepEqual(page.shown.awayPush, { driver: false, rider: true });
  assert.deepEqual(page.countries.countries["SE"]!.chat.awayPush, { driver: false, rider: true });
  await page.save((zone) => ({ ...zone, chat: { ...zone.chat, awayPush: { driver: true, rider: true } } }));
  assert.deepEqual(sentChat(page.writes)["awayPush"], { driver: true, rider: true, later: 1 });
});

test("a server on 0.18.246 that never stored them shows both off", async () => {
  assert.deepEqual((await open(older, NEW)).shown.awayPush, { driver: false, rider: false });
  assert.deepEqual((await open(undefined, "0.18.250")).shown.awayPush, { driver: false, rider: false });
});

for (const [name, contract] of [["an older server", OLD], ["a server that does not say", null]] as const) {
  test(`${name}: the switches are not offered, and a save of something else sends nothing about them`, async () => {
    const page = await open(older, contract);
    assert.equal(page.shown.awayPush, null);
    for (const country of Object.values(page.countries.countries)) assert.equal(country.chat.awayPush, null);
    await page.save((zone) => ({ ...zone, chat: { ...zone.chat, keepDays: 30 } }));
    assert.equal(sentChat(page.writes)["keepDays"], 30);
    assert.equal("awayPush" in sentChat(page.writes), false);
  });
}

test("the server became older after the page was read: a changed switch is refused before anything is written; another change still saves, without them", async () => {
  const page = await open(older, NEW);
  page.contract.now = OLD;
  await assert.rejects(page.save((zone) => ({ ...zone, chat: { ...zone.chat, awayPush: { driver: true, rider: false } } })), { message: REFUSED });
  assert.equal(page.writes.length, 0);
  await page.save((zone) => ({ ...zone, chat: { ...zone.chat, keepDays: 30 } }));
  assert.equal("awayPush" in sentChat(page.writes), false);
});

test("a value the server stores is never lost by a save that could not see it", async () => {
  const page = await open({ ...older, awayPush: { driver: true, rider: false } }, null);
  await page.save((zone) => ({ ...zone, chat: { ...zone.chat, keepDays: 30 } }));
  assert.deepEqual(sentChat(page.writes)["awayPush"], { driver: true, rider: false });
});

test("the save dialog names the switch that changed; none is named when the server does not know them", () => {
  const on: ChatSettings = { ...CHAT_DEFAULTS, awayPush: { driver: true, rider: false } };
  assert.deepEqual(chatSettingsLines(CHAT_DEFAULTS, on), [`${DRIVER}: Off → On`]);
  assert.deepEqual(chatSettingsLines(on, { ...on, awayPush: { driver: true, rider: true } }), [`${RIDER}: Off → On`]);
  assert.deepEqual(chatSettingsLines({ ...CHAT_DEFAULTS, awayPush: null }, { ...CHAT_DEFAULTS, awayPush: null }), []);
});

test("the words in sv, fr and en (Rules repo, job-chat-push-plan-fable-3.md point 4)", () => {
  const want: Record<string, [string, string]> = {
    [DRIVER]: ["Avisera föraren om nytt chattmeddelande när appen är stängd", "Prévenir le chauffeur d'un nouveau message quand l'application est fermée"],
    [RIDER]: ["Avisera resenären om nytt chattmeddelande när appen är stängd", "Prévenir le passager d'un nouveau message quand l'application est fermée"],
    [HELP]: ["Bara förnamnet visas, aldrig meddelandet.", "Seul le prénom est affiché, jamais le message."],
  };
  for (const [key, [inSv, inFr]] of Object.entries(want)) assert.deepEqual([(en as Doc)[key], (sv as Doc)[key], (fr as Doc)[key]], [key, inSv, inFr]);
  for (const dict of [en, sv, fr]) assert.ok((dict as Doc)[REFUSED]);
  assert.deepEqual(AWAY_PUSH_FIELDS.map((field) => [field.key, field.label]), [["driver", DRIVER], ["rider", RIDER]]);
});

test("the Chat card shows them only when the server knows them", () => {
  const card = readFileSync(new URL("../pricing/ChatSettingsCard.tsx", import.meta.url), "utf8");
  assert.match(card, /shown\.awayPush \? /);
  assert.ok(card.includes("chat-away-push-"));
});
