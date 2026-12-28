import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import test from "node:test";
import { bankPayoutsEditable, bankPayoutsOf, bankPayoutsRefusal, bankPayoutsRequest, bankPayoutsWaiting, loadBankPayouts, publishBankPayouts, undoBankPayouts, type BankPayoutsRead } from "./bankPayouts.ts";
import { en } from "../i18n/en.ts";
import { fr } from "../i18n/fr.ts";
import { sv } from "../i18n/sv.ts";
import { BANK_PAYOUTS_WORDS } from "./bankPayoutsWords.ts";
import type { ConfigHttp, Doc, Draft } from "./configDocs.ts";

/**
 * Contract v0.18.271, v0.18.272 and v0.18.300 (contract.json#bankPayouts): the switch for bank payouts per zone. The page shows what
 * the server has, never a value of its own; only a Super admin changes it, with a reason and a fresh code.
 */
const NEW = "0.18.300";
const draft = (document: Doc, patch: Partial<Draft> = {}): Draft => ({ version: 5, liveVersion: 4, usesStandard: false, document, ...patch });
const live = (bankPayouts?: unknown): Doc => ({ zoneId: "Z001", booking: { maxDaysAhead: 30 }, ...(bankPayouts === undefined ? {} : { bankPayouts }) });
const read = (value?: unknown) => bankPayoutsOf(draft(live(value)), live(value), NEW);
const ON: BankPayoutsRead = { state: "read", on: true };
const OFF: BankPayoutsRead = { state: "read", on: false };

test("the value is the live one; a zone without a value is off", () => {
  assert.deepEqual(read({ on: true }), ON);
  assert.deepEqual(read({ on: false }), OFF);
  assert.deepEqual(read(), OFF);
  assert.deepEqual(read({}), OFF);
});

test("a value that is not true or false is not read as off", () => {
  for (const wrong of ["yes", 1, null, []]) assert.deepEqual(read(wrong), { state: "unread" }, JSON.stringify(wrong));
  assert.deepEqual(read({ on: "true" }), { state: "unread" });
});

test("live that could not be read is not read, whatever the draft says", () => {
  assert.deepEqual(bankPayoutsOf(draft(live({ on: false })), undefined, NEW), { state: "unread" });
});

test("a server before the switch has no value to show", () => {
  for (const old of ["0.18.272", "0.18.271", "0.18.263"]) assert.deepEqual(bankPayoutsOf(draft(live()), live(), old), { state: "no_server" }, String(old));
});

test("a server that does not say its version is not read, never called old", () => {
  for (const unknown of [null, undefined, "new"]) assert.deepEqual(bankPayoutsOf(draft(live({ on: true })), live({ on: true }), unknown), { state: "unread" }, String(unknown));
});

test("a zone on the country's Standard is off, also when the Standard's document says on", () => {
  assert.deepEqual(bankPayoutsOf(draft(live({ on: true }), { liveVersion: 0, usesStandard: true }), null, NEW), { state: "standard" });
  assert.deepEqual(bankPayoutsOf(null, null, NEW), { state: "standard" });
});

test("a draft with other changes waiting is not published along with the switch", () => {
  const waiting = draft({ ...live({ on: false }), booking: { maxDaysAhead: 60 } });
  assert.deepEqual(bankPayoutsOf(waiting, live({ on: false }), NEW), { state: "draft_waiting", on: false });
});

test("only a Super admin, and only a value that was read, can be changed", () => {
  assert.equal(bankPayoutsEditable(OFF, "super"), true);
  assert.equal(bankPayoutsEditable(ON, "super"), true);
  for (const role of ["ops", "finance", "support", null, undefined]) assert.equal(bankPayoutsEditable(OFF, role), false, String(role));
  for (const state of [{ state: "unread" }, { state: "no_server" }, { state: "standard" }, { state: "draft_waiting", on: true }] as BankPayoutsRead[]) assert.equal(bankPayoutsEditable(state, "super"), false, state.state);
});

test("a change needs a reason of 3 to 300 letters and a code; nothing else is asked for", () => {
  const ask = (patch: Partial<{ read: BankPayoutsRead; role: string | null; on: boolean; reason: string; code: string }> = {}) => bankPayoutsRequest({ read: OFF, role: "super", on: true, reason: "Card payments start", code: "123 456", ...patch });
  assert.deepEqual(ask(), { ok: { on: true, note: "Card payments start", proof: { totpCode: "123456" } } });
  assert.deepEqual(ask({ read: ON, on: false, code: "abcde-fghij" }), { ok: { on: false, note: "Card payments start", proof: { recoveryCode: "abcde-fghij" } } });
  assert.deepEqual(ask({ reason: "  ab  " }), { refused: "reason" });
  assert.deepEqual(ask({ reason: "a".repeat(301) }), { refused: "reason" });
  assert.ok("ok" in ask({ reason: "a".repeat(300) }));
  for (const code of ["", "12345", "1234567", "abc"]) assert.deepEqual(ask({ code }), { refused: "code" }, code);
  assert.deepEqual(ask({ role: "ops" }), { refused: "not_editable" });
  assert.deepEqual(ask({ read: { state: "unread" } }), { refused: "not_editable" });
  assert.deepEqual(ask({ read: ON, on: true }), { refused: "same" });
});

function reader(answers: { draft: Draft | Error; live: Doc | null | Error; contract?: string | null | Error }) {
  const calls: string[] = [];
  const give = <T,>(value: unknown): T => { if (value instanceof Error) throw value; return value as T; };
  const write = async () => { throw new Error("a read never writes"); };
  const http: ConfigHttp = {
    json: async <T,>(path: string) => {
      calls.push(path);
      if (path.includes("/history")) { const document = give<Doc | null>(answers.live); return { items: document ? [{ document }] : [] } as T; }
      return give<T>(answers.draft);
    },
    put: write, post: write,
    serverContract: async () => give<string | null>(answers.contract === undefined ? NEW : answers.contract),
  };
  return { http, calls };
}

test("the page reads the zone's driver settings from the server; any failed read is 'not read'", async () => {
  const ok = reader({ draft: draft(live({ on: true })), live: live({ on: true }) });
  assert.deepEqual(await loadBankPayouts(ok.http, "Z001"), ON);
  assert.ok(ok.calls.every((path) => path.startsWith("/admin/config/driver_app_config") && path.includes("zoneId=Z001")));
  const down = new Error("down");
  assert.deepEqual(await loadBankPayouts(reader({ draft: down, live: live() }).http, "Z001"), { state: "unread" });
  assert.deepEqual(await loadBankPayouts(reader({ draft: draft(live()), live: down }).http, "Z001"), { state: "unread" });
  assert.deepEqual(await loadBankPayouts(reader({ draft: draft(live()), live: live(), contract: down }).http, "Z001"), { state: "unread" });
});

test("a country's Standard has no switch: it says so, and nothing is read for it", async () => {
  const none = reader({ draft: draft(live({ on: true })), live: null });
  assert.deepEqual(await loadBankPayouts(none.http, "standard-SE"), { state: "country" });
  assert.deepEqual(none.calls, []);
});

test("each refusal of the server has its own words", () => {
  const cases: [number, string, string][] = [
    [403, "super_admin_only", "superOnly"], [409, "bank_payouts_publish_only", "publishOnly"], [409, "bank_payouts_zone_only", "perZone"], [403, "invalid_totp_code", "wrongCode"],
    [403, "totp_not_enrolled", "notEnrolled"], [429, "sign_in_locked", "locked"], [400, "reason_required", "reasonNeeded"],
  ];
  for (const [status, reason, word] of cases) assert.equal(bankPayoutsRefusal({ status, reason }), word, reason);
  assert.equal(bankPayoutsRefusal({ status: 500, reason: "x" }), null);
  assert.equal(bankPayoutsRefusal(null), null);
});

test("the words are there in three languages, short and without a dash", () => {
  for (const [word, key] of Object.entries(BANK_PAYOUTS_WORDS)) {
    for (const [language, dictionary] of Object.entries({ en, sv, fr })) {
      const text = dictionary[key];
      assert.ok(text?.trim(), `${language} ${word}`);
      assert.doesNotMatch(text, /[—–]/, `${language} ${word}`);
      if (language !== "en") assert.notEqual(text, en[key], `${language} ${word} is not translated`);
    }
  }
});

/* A saved change of the switch that is not published yet (contract.json#bankPayouts.pendingDraft). */
const waits = (value: unknown, liveValue: unknown, others: Doc = {}) => bankPayoutsOf(draft({ ...live(value), ...others }), live(liveValue), NEW);

test("a saved change of the switch alone is shown as waiting, with the live value and the asked one", () => {
  assert.deepEqual(waits({ on: true }, undefined), { state: "change_waiting", on: false, asked: true, others: false });
  assert.deepEqual(waits({ on: false }, { on: true }), { state: "change_waiting", on: true, asked: false, others: false });
  assert.deepEqual(waits({ on: true }, { on: false }, { booking: { maxDaysAhead: 60 } }), { state: "change_waiting", on: false, asked: true, others: true });
  assert.deepEqual(waits({ on: "yes" }, { on: false }), { state: "unread" });
});

test("a draft without the value keeps the live one: never a change, never off", () => {
  assert.deepEqual(waits(undefined, { on: true }), ON);
  assert.deepEqual(waits({ on: false }, undefined), OFF);
});

test("a waiting change is published or undone by a Super admin only; with other changes waiting it is only undone", () => {
  const alone: BankPayoutsRead = { state: "change_waiting", on: false, asked: true, others: false };
  assert.deepEqual(bankPayoutsWaiting(alone, "super"), { publish: true, undo: true });
  assert.deepEqual(bankPayoutsWaiting({ ...alone, others: true }, "super"), { publish: false, undo: true });
  for (const role of ["ops", "finance", null, undefined]) assert.deepEqual(bankPayoutsWaiting(alone, role), { publish: false, undo: false }, String(role));
  assert.deepEqual(bankPayoutsWaiting(OFF, "super"), { publish: false, undo: false });
  const ask = (read: BankPayoutsRead, on: boolean) => bankPayoutsRequest({ read, role: "super", on, reason: "Card payments start", code: "123456" });
  assert.ok("ok" in ask(alone, true));
  assert.deepEqual(ask(alone, false), { refused: "same" });
  assert.deepEqual(ask({ ...alone, others: true }, true), { refused: "not_editable" });
});

/** A server that keeps the zone's draft and live documents and writes down what it is sent. */
function server(start: { draft: Doc; live: Doc | null; refuse?: { path: string; error: unknown } }) {
  const sent: { how: string; path: string; body: Record<string, unknown> }[] = [];
  let kept = draft(start.draft);
  const take = async <T,>(how: string, path: string, body: unknown): Promise<T> => {
    sent.push({ how, path, body: body as Record<string, unknown> });
    if (start.refuse && path.endsWith(start.refuse.path)) throw start.refuse.error;
    if (how === "put") kept = { ...kept, version: kept.version + 1, document: (body as { document: Doc }).document };
    return { ...kept } as T;
  };
  const http: ConfigHttp = {
    json: async <T,>(path: string) => (path.includes("/history") ? { items: start.live ? [{ document: start.live }] : [] } : kept) as T,
    put: (path, body) => take("put", path, body), post: (path, body) => take("post", path, body),
    serverContract: async () => NEW,
  };
  return { http, sent };
}
const CHANGE = { on: true, note: "Card payments start", proof: { totpCode: "123456" } };
const PUT = "/admin/config/driver_app_config";
const PUBLISH = `${PUT}/publish`;

test("a change saves the server's own document with only the switch changed, then publishes once with the reason and the code", async () => {
  const doc = { ...live(), longRide: { mode: "on" }, somethingNew: [1, 2] };
  const { http, sent } = server({ draft: doc, live: doc });
  await publishBankPayouts(http, "Z001", CHANGE);
  assert.deepEqual(sent, [
    { how: "put", path: PUT, body: { expectedVersion: 5, zoneId: "Z001", document: { ...doc, bankPayouts: { on: true } } } },
    { how: "post", path: PUBLISH, body: { expectedVersion: 6, zoneId: "Z001", note: "Card payments start", totpCode: "123456" } },
  ]);
});

test("the code is never sent with the draft save", async () => {
  const { http, sent } = server({ draft: live(), live: live() });
  await publishBankPayouts(http, "Z001", { ...CHANGE, proof: { recoveryCode: "abcde-fghij" } });
  assert.doesNotMatch(JSON.stringify(sent[0]), /totpCode|recoveryCode|abcde/);
  assert.equal(sent[1]?.body["recoveryCode"], "abcde-fghij");
});

test("a change that already waits is published without a second save", async () => {
  const { http, sent } = server({ draft: live({ on: true }), live: live() });
  await publishBankPayouts(http, "Z001", CHANGE);
  assert.deepEqual(sent.map((item) => item.path), [PUBLISH]);
});

test("nothing is sent when the server's value is not the one the admin saw, is not read, or other changes wait", async () => {
  const already = live({ on: true });
  const cases = [{ draft: already, live: already }, { draft: { ...live(), booking: { maxDaysAhead: 60 } }, live: live() }, { draft: { ...live({ on: true }), booking: { maxDaysAhead: 60 } }, live: live() }, { draft: live({ on: "x" }), live: live({ on: "x" }) }, { draft: live({ on: false }), live: live({ on: true }) }];
  for (const [index, start] of cases.entries()) {
    const { http, sent } = server(start);
    await assert.rejects(publishBankPayouts(http, "Z001", CHANGE), String(index));
    assert.deepEqual(sent, [], String(index));
  }
});

test("a refused publish is told as it is and is not sent again", async () => {
  const refusal = { status: 403, reason: "invalid_totp_code" };
  const { http, sent } = server({ draft: live(), live: live(), refuse: { path: "/publish", error: refusal } });
  await assert.rejects(publishBankPayouts(http, "Z001", CHANGE), (error: unknown) => bankPayoutsRefusal(error) === "wrongCode");
  assert.equal(sent.filter((item) => item.path === PUBLISH).length, 1);
});

test("undo stores the live value again, keeps the other saved changes and publishes nothing", async () => {
  const other = { booking: { maxDaysAhead: 60 } };
  const had = server({ draft: { ...live({ on: false }), ...other }, live: live({ on: true }) });
  await undoBankPayouts(had.http, "Z001");
  assert.deepEqual(had.sent, [{ how: "put", path: PUT, body: { expectedVersion: 5, zoneId: "Z001", document: { ...live({ on: true }), ...other } } }]);
  const none = server({ draft: live({ on: true }), live: live() });
  await undoBankPayouts(none.http, "Z001");
  assert.deepEqual(none.sent, [{ how: "put", path: PUT, body: { expectedVersion: 5, zoneId: "Z001", document: live(), removeKeys: ["bankPayouts"] } }]);
  const nothing = server({ draft: live(), live: live() });
  await assert.rejects(undoBankPayouts(nothing.http, "Z001"));
  assert.deepEqual(nothing.sent, []);
});

test("the card in every state: what it says and which buttons it has", async () => {
  const dir = mkdtempSync(join(tmpdir(), "bank-payouts-"));
  const out = join(dir, "card.mjs");
  try {
    const { build } = await import("esbuild");
    await build({
      stdin: { contents: `import { createElement } from "react"; import { renderToStaticMarkup } from "react-dom/server"; import { BankPayoutsCard } from "../dispatch/BankPayoutsCard.tsx"; export const render = (props) => renderToStaticMarkup(createElement(BankPayoutsCard, props));`, resolveDir: fileURLToPath(new URL(".", import.meta.url)), loader: "tsx" },
      bundle: true, format: "esm", platform: "node", outfile: out, jsx: "automatic", logLevel: "silent", define: { "import.meta.env": "{}" }, loader: { ".css": "empty" }, banner: { js: `import { createRequire } from "node:module"; const require = createRequire(import.meta.url); globalThis.self ??= globalThis;` },
      plugins: [{ name: "exact", setup(b) { b.onResolve({ filter: /^\.\.?\// }, (args) => { const exact = join(args.resolveDir, `${args.path}.ts`); return existsSync(exact) ? { path: exact } : undefined; }); } }],
    });
    const { render } = (await import(pathToFileURL(out).href)) as { render: (props: Record<string, unknown>) => string };
    const card = (state: BankPayoutsRead, role: string | null) => render({ read: state, role, zoneName: "Stockholm", send: async () => {}, undo: async () => {} });
    const W = BANK_PAYOUTS_WORDS;
    const buttons = (html: string) => [W.turnOn, W.turnOff, W.publishWaiting, W.undoWaiting].filter((word) => html.includes(`>${word}</button>`));
    const waiting: BankPayoutsRead = { state: "change_waiting", on: false, asked: true, others: false };
    assert.deepEqual(buttons(card(OFF, "super")), [W.turnOn]);
    assert.deepEqual(buttons(card(ON, "super")), [W.turnOff]);
    assert.deepEqual(buttons(card(waiting, "super")), [W.publishWaiting, W.undoWaiting]);
    assert.deepEqual(buttons(card({ ...waiting, others: true }, "super")), [W.undoWaiting]);
    for (const state of [OFF, ON, waiting]) assert.deepEqual(buttons(card(state, "ops")), [], state.state);
    for (const state of [{ state: "unread" }, { state: "no_server" }, { state: "standard" }, { state: "draft_waiting", on: true }] as BankPayoutsRead[]) assert.deepEqual(buttons(card(state, "super")), [], state.state);
    // A country's Standard (the owner, 25 Dec 2026): only the sentence that it is done per zone, for every role.
    for (const role of ["super", "ops"]) {
      const country = card({ state: "country" }, role);
      assert.ok(country.includes("Bank payouts to drivers are switched on or off in each zone, not here. Open the zone."), role);
      assert.deepEqual(buttons(country), []);
      assert.ok(!country.includes(W.superOnly) && !country.includes(W.standard) && !country.includes("bank-payouts-state"), role);
    }
    assert.ok(card(waiting, "ops").includes(W.changeWaits));
    assert.ok(card(waiting, "super").includes(W.changeWaits));
    assert.ok(card({ ...waiting, others: true }, "super").includes(W.othersWait));
    // The value shown is the live one, also while a change waits; a value that was not read is not shown.
    assert.ok(card(waiting, "super").includes(`<b>${W.off}</b>`));
    assert.doesNotMatch(card({ state: "unread" }, "super"), /bank-payouts-state/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("the card is on Dispatch, Rides & stops, and the zone's publish line names a waiting change of the switch", () => {
  const page = readFileSync(new URL("../dispatch/ZoneSettings.tsx", import.meta.url), "utf8");
  assert.match(page, /<CardPaymentsCard [^>]*\/>\s*<LiveBankPayouts zoneId=\{zone\.zoneId\} zoneName=\{zoneName\} \/>/);
  const bar = readFileSync(new URL("./StandardBar.tsx", import.meta.url), "utf8");
  assert.match(bar, /keys\.includes\("bankPayouts"\)/);
});

test("the card shows the switch to everybody and sends nothing by itself", () => {
  const card = readFileSync(new URL("../dispatch/BankPayoutsCard.tsx", import.meta.url), "utf8");
  assert.match(card, /bankPayoutsEditable\(/);
  assert.match(card, /bankPayoutsRequest\(/);
  assert.match(card, /autoComplete="one-time-code"/);
  assert.doesNotMatch(card, /\.put\(|\.post\(/);
});
