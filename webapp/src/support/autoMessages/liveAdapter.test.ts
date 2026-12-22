import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { ApiError } from "../../api/httpClient.ts";
import { DEFAULT_MESSAGES } from "./defaults.ts";
import { liveAdapter } from "./liveAdapter.ts";
import { AutoMessagesConflict, FREE_AFTER_DEFAULT, FREE_LIMITS, MESSAGES_MAX, SECTIONS, TEXT_MAX, WAIT_LIMITS, isAdded, saveBody } from "./model.ts";

const read = (file: string) => readFileSync(new URL(`../../../../contracts/${file}`, import.meta.url), "utf8");
const desk = (JSON.parse(read("contract.json")) as { supportDesk: { autoMessages: { when: string[]; limits: string; defaults: { id: string; when: string; on: boolean; minutes?: number; text: Record<string, string> }[] } } }).supportDesk;

test("contract v0.18.231: the same whens, ids, times and approved texts; everything ships OFF", () => {
  const plain = (m: { id: string; when: string; minutes?: number | null; text: Record<string, string> }) => [m.id, m.when, m.minutes ?? null, m.text.en, m.text.sv, m.text.fr];
  assert.deepEqual(desk.autoMessages.defaults.map(plain), DEFAULT_MESSAGES.map(plain));
  assert.deepEqual(desk.autoMessages.defaults.map((m) => m.on), [false, false, false, false, false]);
  assert.deepEqual(desk.autoMessages.when, SECTIONS.flatMap((section) => [...section.whens]));
  assert.equal(DEFAULT_MESSAGES.some(isAdded), false);
});

test("contract v0.18.231: the page's limits are the contract's", () => {
  for (const words of [`At most ${MESSAGES_MAX} messages`, `text 1-${TEXT_MAX} characters`, `minutes ${WAIT_LIMITS.min}-${WAIT_LIMITS.max}`]) assert.ok(desk.autoMessages.limits.includes(words), words);
  const free = /\n {8}autoFreeMinutes:\n {10}type: integer\n {10}minimum: (\d+)\n {10}maximum: (\d+)\n {10}default: (\d+)/.exec(read("openapi.yaml"));
  assert.deepEqual(free?.slice(1).map(Number), [FREE_LIMITS.min, FREE_LIMITS.max, FREE_AFTER_DEFAULT]);
});

const stored = () => ({
  country: "SE", rev: 4, agents: [{ adminId: "A2", name: "Erik Ek" }], updatedBy: "A2", deletionFollowUpDays: 45,
  topics: [{ code: "help", on: true, firstReplyMin: 60, solveHours: 24, assignTo: "A2" }], replies: [{ id: "r1", lang: "sv", title: "Hej", text: "Hej!" }],
  autoMessages: structuredClone([...DEFAULT_MESSAGES]).map((m) => ({ ...m, on: false })), autoFreeMinutes: 60,
});
function server(settings: Record<string, unknown>, put: (body: Record<string, unknown>) => unknown = (body) => ({ ...settings, ...body, rev: 5 })) {
  const puts: Record<string, unknown>[] = [];
  const client = {
    json: async <T,>() => structuredClone(settings) as T,
    put: async <T,>(_path: string, body: unknown) => { puts.push(body as Record<string, unknown>); return put(body as Record<string, unknown>) as T; },
  };
  return { adapter: liveAdapter(client), puts };
}

test("a save sends the stored topics, ready replies and follow-up days back unchanged, with one shared rev", async () => {
  const { adapter, puts } = server(stored());
  const loaded = await adapter.load("SE");
  assert.deepEqual([loaded.rev, loaded.autoFreeMinutes, loaded.messages.length], [4, 60, 5]);
  const next = await adapter.save(saveBody("SE", loaded.rev, { ...loaded, autoFreeMinutes: 30 }, true));
  const { topics, replies, deletionFollowUpDays, autoMessages } = stored();
  assert.deepEqual(puts, [{ country: "SE", expectedRev: 4, topics, replies, deletionFollowUpDays, autoMessages, autoFreeMinutes: 30 }]);
  assert.equal(next.rev, 5);
});

test("not a Super admin: the save has no autoFreeMinutes at all", async () => {
  const { adapter, puts } = server(stored());
  await adapter.save(saveBody("SE", 4, await adapter.load("SE"), false));
  assert.equal("autoFreeMinutes" in puts[0]!, false);
});

test("something in Settings was saved meanwhile: a conflict, and nothing is sent", async () => {
  const { adapter, puts } = server(stored());
  const loaded = await adapter.load("SE");
  await assert.rejects(adapter.save(saveBody("SE", 3, loaded, true)), AutoMessagesConflict);
  assert.deepEqual(puts, []);
});

test("the server's own 409 is a conflict too; another refusal stays what it is", async () => {
  const refuse = (status: number) => server(stored(), () => { throw new ApiError(status, "no"); }).adapter;
  const loaded = await server(stored()).adapter.load("SE");
  await assert.rejects(refuse(409).save(saveBody("SE", 4, loaded, true)), AutoMessagesConflict);
  await assert.rejects(refuse(403).save(saveBody("SE", 4, loaded, true)), ApiError);
});

test("an older server without the fields: said so, never filled in by the panel", async () => {
  const older = Object.fromEntries(Object.entries(stored()).filter(([key]) => !key.startsWith("auto")));
  await assert.rejects(server(older).adapter.load("SE"), /does not have automatic messages yet/);
});

// B11 (row L-AUTO-MESSAGES-OWN-SAVE): the admin's own save of the support settings (topics, replies, follow-up days;
// the PUT without autoMessages keeps the stored list) must not make the same admin's unsaved automatic messages a
// conflict. A save by anybody else in between still is.
test("B11: after my own support settings save, my automatic messages still save, on the new rev", async () => {
  const { noteOwnSettingsSave } = await import("./drafts.ts");
  const { adapter, puts } = server({ ...stored(), country: "FR", rev: 6 });
  noteOwnSettingsSave("FR", 4, 5);
  noteOwnSettingsSave("FR", 5, 6);
  const saved = await adapter.save(saveBody("FR", 4, { messages: [...DEFAULT_MESSAGES], autoFreeMinutes: null }, false));
  assert.equal(puts.length, 1);
  assert.equal(puts[0]!.expectedRev, 6, "sent on the version my own saves made");
  assert.equal(saved.rev, 5);
});

test("B11: a save by another admin in between is still 'Somebody else saved first', also after my own", async () => {
  const { noteOwnSettingsSave } = await import("./drafts.ts");
  const other = server({ ...stored(), country: "TN", rev: 7 });
  noteOwnSettingsSave("TN", 4, 5); // mine; 5 → 6 and 6 → 7 were somebody else's
  await assert.rejects(other.adapter.save(saveBody("TN", 4, { messages: [...DEFAULT_MESSAGES], autoFreeMinutes: null }, false)), AutoMessagesConflict);
  assert.equal(other.puts.length, 0);
  noteOwnSettingsSave("TN", 6, 7); // a later own save does not hide the other admin's 5 → 6
  await assert.rejects(other.adapter.save(saveBody("TN", 4, { messages: [...DEFAULT_MESSAGES], autoFreeMinutes: null }, false)), AutoMessagesConflict);
  assert.equal(other.puts.length, 0);
});

test("B11: the support settings page tells the automatic messages about its own saves", () => {
  const page = readFileSync(new URL("../../live/LiveSupport.tsx", import.meta.url), "utf8");
  assert.match(page, /noteOwnSettingsSave\(c, saved\.data\?\.rev \?\? 1, done\.rev\)/);
});
