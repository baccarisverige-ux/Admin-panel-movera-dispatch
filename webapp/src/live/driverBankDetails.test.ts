import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { ApiError } from "../api/httpClient.ts";
import { en } from "../i18n/en.ts";
import { fr } from "../i18n/fr.ts";
import { sv } from "../i18n/sv.ts";
import { bankDetailsMode, bankDetailsModeChangeWaits } from "./bankDetailsMode.ts";
import type { ConfigHttp, Doc, Draft } from "./configDocs.ts";
import { BANK_DETAILS_WORDS, BANK_MODE_WORDS } from "./bankDetailsWords.ts";
import { bankDetailsRefusal, loadDriverBankDetails, revealDriverBank, revealRequest } from "./driverBankDetails.ts";

/**
 * Contract v0.18.281 (contract.json#driverBankDetails): the driver's typed bank on the driver page, masked, and the one reveal of a
 * Super admin with a reason and a fresh code; and the zone's bankDetails.mode, by the rule of the bank payouts switch.
 */
const SAVED = { status: "saved", kind: "se", country: "SE", last4: "2648", bankName: "SEB", changedAt: "2026-12-25T10:00:00Z", holdUntil: "2026-12-28T10:00:00Z", nameDiffers: false, history: [{ changedAt: "2026-12-25T10:00:00Z", kind: "se", last4: "2648", bankName: "SEB" }], notices: [{ channel: "app", status: "sent" }, { channel: "sms_old", status: "pending" }] };
const refusal = (status: number, reason: string) => new ApiError(status, "m", { reason });
const client = (answer: unknown) => {
  const calls: unknown[][] = [];
  const give = async (...call: unknown[]) => { calls.push(call); if (answer instanceof Error) throw answer; return answer; };
  return { calls, client: { json: (path: string) => give("get", path), post: (path: string, body: unknown) => give("post", path, body) } as never };
};

test("the masked bank is read for one driver; nothing saved, or a server without it, shows nothing", async () => {
  const saved = client(SAVED);
  assert.deepEqual(await loadDriverBankDetails(saved.client, "drv_1"), SAVED);
  assert.deepEqual(saved.calls, [["get", "/admin/drivers/drv_1/bank-details"]]);
  assert.equal(await loadDriverBankDetails(client({ status: "none", history: [], notices: [] }).client, "drv_1"), null);
  assert.equal(await loadDriverBankDetails(client(refusal(404, "operation_not_enabled")).client, "drv_1"), null);
  await assert.rejects(loadDriverBankDetails(client(refusal(500, "x")).client, "drv_1"));
});

test("a refused save to an old contact is shown although no bank is saved", async () => {
  const told = { status: "none", history: [], notices: [{ channel: "sms_old", status: "pending" }] };
  assert.deepEqual(await loadDriverBankDetails(client(told).client, "drv_1"), told);
});

test("a full number in the masked answer is never kept", async () => {
  const read = await loadDriverBankDetails(client({ ...SAVED, se: { accountNumber: "7312648" }, holderName: "Anna" }).client, "drv_1");
  assert.deepEqual(read, SAVED);
});

test("a reveal needs a Super admin, a reason and a code", () => {
  const ask = (role: string | null, reason: string, code: string) => revealRequest({ role, reason, code });
  assert.deepEqual(ask("super", " pay by hand ", "123 456"), { ok: { reason: "pay by hand", totpCode: "123456" } });
  assert.deepEqual(ask("super", "pay by hand", "abcde-fghij"), { ok: { reason: "pay by hand", recoveryCode: "abcde-fghij" } });
  assert.deepEqual(ask("super", "ab", "123456"), { refused: "reason" });
  assert.deepEqual(ask("super", "pay by hand", "12345"), { refused: "code" });
  for (const role of ["finance", "ops", null]) assert.deepEqual(ask(role, "pay by hand", "123456"), { refused: "role" });
});

test("a reveal is sent once, with the reason and the code, and its answer is given back", async () => {
  const full = { kind: "se", holderName: "Anna Svensson", se: { clearingNumber: "5491", accountNumber: "7312648" }, revealedAt: "2026-12-25T11:00:00Z", manualHold: false, nameDiffers: false };
  const server = client(full);
  assert.deepEqual(await revealDriverBank(server.client, "drv_1", { reason: "pay by hand", totpCode: "123456" }), full);
  assert.deepEqual(server.calls, [["post", "/admin/drivers/drv_1/bank-details/reveal", { reason: "pay by hand", totpCode: "123456" }]]);
});

test("each refusal of the server has its own words", () => {
  const cases: [number, string, keyof typeof BANK_DETAILS_WORDS][] = [[403, "super_admin_only", "superOnly"], [403, "invalid_totp_code", "wrongCode"], [403, "totp_not_enrolled", "notEnrolled"], [429, "sign_in_locked", "locked"], [429, "reveal_limit", "revealLimit"], [400, "reason_required", "reasonNeeded"], [503, "bank_storage_unavailable", "storageOff"]];
  for (const [status, reason, word] of cases) assert.equal(bankDetailsRefusal(refusal(status, reason)), word, reason);
  assert.equal(bankDetailsRefusal(refusal(500, "x")), null);
});

test("the words are there in three languages, without a dash", () => {
  for (const [word, key] of [...Object.entries(BANK_DETAILS_WORDS), ...Object.entries(BANK_MODE_WORDS)]) {
    for (const [language, dictionary] of Object.entries({ en, sv, fr })) {
      const text = dictionary[key];
      assert.ok(text?.trim(), `${language} ${word}`);
      assert.doesNotMatch(text, /[—–]/, `${language} ${word}`);
    }
  }
});

test("the box keeps the full number only in the page: no query cache, no storage, and it hides it after 60 seconds", () => {
  const box = readFileSync(new URL("./LiveDriverBankDetails.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(box, /setQueryData|localStorage|sessionStorage|console\./);
  assert.match(box, /setTimeout\(\(\) => setFull\(null\), 60_000\)/);
  assert.match(box, /autoComplete="one-time-code"/);
  const page = readFileSync(new URL("../pages/DriverDetailPage.tsx", import.meta.url), "utf8");
  assert.match(page, /<LiveBankHold driverId=\{driver\.id\} \/> : null\}\s*\{\/\*[^]*?\*\/\}\s*\{liveData \? <LiveDriverBankDetails driverId=\{driver\.id\} \/> : null\}/);
});

/* The zone's mode: the bank payouts switch's rule, with stripe | typed. */
const NEW = "0.18.321";
const live = (part?: unknown): Doc => ({ zoneId: "Z001", booking: { maxDaysAhead: 30 }, ...(part === undefined ? {} : { bankDetails: part }) });
const draft = (document: Doc): Draft => ({ version: 5, liveVersion: 4, usesStandard: false, document });
const mode = (saved: unknown) => bankDetailsMode.of(draft(live(saved)), live(saved), NEW);

test("the mode is the live one: typed is on, stripe or nothing is off, anything else is not read", () => {
  assert.deepEqual(mode({ mode: "typed" }), { state: "read", on: true });
  assert.deepEqual(mode({ mode: "stripe" }), { state: "read", on: false });
  assert.deepEqual(mode(undefined), { state: "read", on: false });
  for (const wrong of [{ mode: "x" }, { mode: true }, "typed", null, []]) assert.deepEqual(mode(wrong), { state: "unread" }, JSON.stringify(wrong));
  assert.deepEqual(bankDetailsMode.of(draft(live()), live(), "0.18.280"), { state: "no_server" });
  // A server with the bank payouts switch only.
  assert.deepEqual(bankDetailsMode.of(draft(live()), live(), "0.18.300"), { state: "no_server" });
  assert.deepEqual(bankDetailsMode.of(draft(live({ mode: "typed" })), live(), NEW), { state: "change_waiting", on: false, asked: true, others: false });
  assert.equal(bankDetailsModeChangeWaits(draft(live({ mode: "typed" })), live()), true);
  assert.equal(bankDetailsModeChangeWaits(draft(live()), live({ mode: "typed" })), false);
});

test("a change saves the server's document with only the mode changed and publishes it once with the reason and the code; undo puts the live one back", async () => {
  const run = async (start: { draft: Doc; live: Doc }, act: (http: ConfigHttp) => Promise<void>) => {
    const sent: [string, string, unknown][] = [];
    const http: ConfigHttp = {
      json: async <T,>(path: string) => (path.includes("/history") ? { items: [{ document: start.live }] } : draft(start.draft)) as T,
      put: async <T,>(path: string, body: unknown) => { sent.push(["put", path, body]); return { ...draft(start.draft), version: 6 } as T; },
      post: async <T,>(path: string, body: unknown) => { sent.push(["post", path, body]); return {} as T; },
      serverContract: async () => NEW,
    };
    await act(http);
    return sent;
  };
  const PATH = "/admin/config/driver_app_config";
  assert.deepEqual(await run({ draft: live(), live: live() }, (http) => bankDetailsMode.publish(http, "Z001", { on: true, note: "typed banks", proof: { totpCode: "123456" } })), [
    ["put", PATH, { expectedVersion: 5, zoneId: "Z001", document: live({ mode: "typed" }) }],
    ["post", `${PATH}/publish`, { expectedVersion: 6, zoneId: "Z001", note: "typed banks", totpCode: "123456" }],
  ]);
  assert.deepEqual(await run({ draft: live({ mode: "typed" }), live: live() }, (http) => bankDetailsMode.undo(http, "Z001")), [["put", PATH, { expectedVersion: 5, zoneId: "Z001", document: live(), removeKeys: ["bankDetails"] }]]);
  assert.equal(bankDetailsMode.refusal({ status: 409, reason: "bank_details_publish_only" }), "publishOnly");
});

test("the mode card stands beside the bank payouts card, and a waiting change of it is named on the page's publish line", () => {
  assert.match(readFileSync(new URL("../dispatch/ZoneSettings.tsx", import.meta.url), "utf8"), /<LiveBankPayouts [^>]*\/>\s*<LiveBankDetailsMode zoneId=\{zone\.zoneId\} zoneName=\{zoneName\} \/>/);
  assert.match(readFileSync(new URL("./StandardBar.tsx", import.meta.url), "utf8"), /keys\.includes\("bankDetails"\)/);
  assert.match(readFileSync(new URL("./liveSettings.ts", import.meta.url), "utf8"), /bankDetailsModeChangeWaits\(/);
});
