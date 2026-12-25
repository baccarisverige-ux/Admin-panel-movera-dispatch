import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { bankPayoutsEditable, bankPayoutsOf, bankPayoutsRefusal, bankPayoutsRequest, loadBankPayouts, type BankPayoutsRead } from "./bankPayouts.ts";
import { en } from "../i18n/en.ts";
import { fr } from "../i18n/fr.ts";
import { sv } from "../i18n/sv.ts";
import { BANK_PAYOUTS_WORDS } from "./bankPayoutsWords.ts";
import type { ConfigHttp, Doc, Draft } from "./configDocs.ts";

/**
 * Contract v0.18.271 and v0.18.272 (contract.json#bankPayouts): the switch for bank payouts per zone. The page shows what
 * the server has, never a value of its own; only a Super admin changes it, with a reason and a fresh code.
 */
const NEW = "0.18.272";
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
  for (const old of ["0.18.271", "0.18.263"]) assert.deepEqual(bankPayoutsOf(draft(live()), live(), old), { state: "no_server" }, String(old));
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

test("a country's Standard has no switch and nothing is read for it", async () => {
  const none = reader({ draft: draft(live({ on: true })), live: null });
  assert.deepEqual(await loadBankPayouts(none.http, "standard-SE"), { state: "standard" });
  assert.deepEqual(none.calls, []);
});

test("each refusal of the server has its own words", () => {
  const cases: [number, string, string][] = [
    [403, "super_admin_only", "superOnly"], [409, "bank_payouts_publish_only", "publishOnly"], [403, "invalid_totp_code", "wrongCode"],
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

test("the card shows the switch to everybody and sends nothing by itself", () => {
  const card = readFileSync(new URL("../dispatch/BankPayoutsCard.tsx", import.meta.url), "utf8");
  assert.match(card, /bankPayoutsEditable\(/);
  assert.match(card, /bankPayoutsRequest\(/);
  assert.match(card, /autoComplete="one-time-code"/);
  assert.doesNotMatch(card, /\.put\(|\.post\(/);
});
