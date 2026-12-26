import { expect, test, type Page } from "@playwright/test";
import { ADMIN, TICKETS, fakeTripServer, signIn } from "./live-fake";

/**
 * The AI in the support chat (contract v0.18.323, contract.json#supportDesk.aiFirst) against a stand-in server: the
 * settings of a Super admin, and what the staff see of a conversation the AI had. Everything is off at the start.
 */
type Json = Record<string, unknown>;
const PERMISSIONS = [...ADMIN.permissions, "support.reply", "settings.read", "settings.edit"];
const HEADERS = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*" };
const START = { rev: 3, countries: { SE: false, FR: false, TN: false }, model: null, limits: null, ready: false, missing: ["key", "danger_words", "model", "limits"], models: ["model-a", "model-b"], testers: [] as Json[] };
const LIMITS: [string, string][] = [
  ["Answers in one conversation", "6"], ["Answers to one person in 24 hours", "20"], ["Most for one day (US dollars)", "1.5"], ["Most for one month (US dollars)", "30"],
  ["Longest message (characters)", "900"], ["Wait for an answer (seconds)", "15"], ["Pause after errors in a row", "4"], ["Length of the pause (minutes)", "12"],
];

/** The server's rules for these settings (src/support/ai/settings.ts), as far as the page meets them. */
async function openSettings(page: Page, options: { role?: string; start?: Json; status?: number } = {}) {
  const state = await fakeTripServer(page, { admin: { ...ADMIN, role: options.role ?? "super", permissions: PERMISSIONS } });
  let stored: Json = { ...START, ...options.start };
  const calls: { method: string; path: string; body: Json | null }[] = [];
  await page.route("**/api/v1/admin/support/ai**", async (route) => {
    const request = route.request();
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers: HEADERS });
    const path = new URL(request.url()).pathname.replace("/api/v1", "");
    const body = request.postDataJSON() as Json | null;
    calls.push({ method: request.method(), path, body });
    const refuse = (status: number, code: string, more: Json = {}) => route.fulfill({ status, headers: HEADERS, json: { code, message: "English of the server.", requestId: "r1", retryable: false, ...more } });
    if (options.status) return refuse(options.status, options.status === 404 ? "not_found" : "internal");
    const testers = stored["testers"] as Json[];
    if (path.endsWith("/testers") && body) {
      if (body["personId"] === "R404") return refuse(404, "not_found", { reason: "rider_not_found" });
      stored = { ...stored, testers: [...testers, { ...body, addedBy: ADMIN.adminId, addedAt: "2026-10-26T09:00:00Z" }] };
    } else if (path.endsWith("/testers/remove") && body) {
      stored = { ...stored, testers: testers.filter((one) => one["personId"] !== body["personId"]) };
    } else if (request.method() === "PUT" && body) {
      if (body["expectedRev"] !== stored["rev"]) return refuse(409, "version_mismatch");
      const missing = ["key", "danger_words"].filter((part) => (stored["missing"] as string[]).includes(part)).concat(body["model"] ? [] : "model", body["limits"] ? [] : "limits");
      if (missing.length && Object.values(body["countries"] as Json).includes(true)) return refuse(409, "invalid_transition", { reason: "ai_not_ready", details: missing });
      const { expectedRev, ...rest } = body;
      stored = { ...stored, ...rest, rev: Number(expectedRev) + 1, missing, ready: !missing.length };
    }
    return route.fulfill({ status: 200, headers: HEADERS, json: stored });
  });
  await signIn(page);
  await page.goto("/support");
  await page.getByRole("button", { name: "Settings" }).first().click();
  await expect(page.getByTestId("live-support-settings")).toBeVisible();
  return { state, calls, box: page.getByTestId("support-ai-settings"), change: (next: Json) => { stored = { ...stored, ...next }; }, writes: () => calls.filter((call) => call.method !== "GET") };
}

test("settings: everything is off and empty, what is missing is said in words, and no number is filled in", async ({ page }) => {
  const { box } = await openSettings(page);
  for (const country of ["Sweden", "France", "Tunisia"]) await expect(box.getByRole("switch", { name: `${country} on` })).not.toBeChecked();
  await expect(box.getByTestId("support-ai-missing")).toHaveText("Missing: the key on the server, the list of danger words, AI model, Limits.");
  await expect(box.getByLabel("AI model")).toHaveValue("");
  await expect(box.getByLabel("AI model").locator("option")).toHaveText(["Choose", "model-a", "model-b"]);
  for (const [name] of LIMITS) await expect(box.getByLabel(name)).toHaveValue("");
  await expect(box.getByTestId("support-ai-testers")).toContainText("Nobody");
  await expect(box.getByRole("button", { name: "Save settings" })).toBeDisabled();
});

test("settings: only a Super admin sees them, and nobody else's page asks for them", async ({ page }) => {
  const { box, calls } = await openSettings(page, { role: "support" });
  await expect(box).toHaveCount(0);
  expect(calls).toEqual([]);
});

test("settings: the model, the eight limits and one country are saved in one step, with the version that was read", async ({ page }) => {
  const { box, writes } = await openSettings(page, { start: { missing: ["model", "limits"] } });
  await box.getByLabel("AI model").selectOption("model-b");
  for (const [name, value] of LIMITS) await box.getByLabel(name).fill(value);
  await box.getByRole("switch", { name: "France on" }).check();
  await box.getByRole("button", { name: "Save settings" }).click();
  await expect(box.getByRole("status")).toHaveText("Saved.");
  expect(writes()).toEqual([{ method: "PUT", path: "/admin/support/ai", body: { expectedRev: 3, countries: { SE: false, FR: true, TN: false }, model: "model-b", limits: { answersPerTicket: 6, answersPerPersonDay: 20, usdPerDay: 1.5, usdPerMonth: 30, maxMessageChars: 900, answerSeconds: 15, pauseAfterErrors: 4, pauseMinutes: 12 } } }]);
  await expect(box.getByRole("switch", { name: "France on" })).toBeChecked();
  await expect(box.getByTestId("support-ai-missing")).toHaveCount(0);
});

test("settings: a wrong number is said and nothing is sent; Undo changes puts back what is stored", async ({ page }) => {
  const { box, writes } = await openSettings(page);
  await box.getByLabel("Answers in one conversation").fill("51");
  await expect(box.getByRole("alert")).toHaveText("Answers in one conversation: A whole number from 1 to 50.");
  await expect(box.getByRole("button", { name: "Save settings" })).toBeDisabled();
  await box.getByLabel("Answers in one conversation").fill("5");
  await expect(box.getByRole("alert")).toHaveText("Missing: Answers to one person in 24 hours, Most for one day (US dollars), Most for one month (US dollars), Longest message (characters), Wait for an answer (seconds), Pause after errors in a row, Length of the pause (minutes).");
  await box.getByRole("button", { name: "Undo changes" }).click();
  await expect(box.getByLabel("Answers in one conversation")).toHaveValue("");
  await expect(box.getByRole("alert")).toHaveCount(0);
  expect(writes()).toEqual([]);
});

test("settings: the server says it is not ready, and the switch stays off", async ({ page }) => {
  const { box, writes } = await openSettings(page);
  await box.getByRole("switch", { name: "Sweden on" }).check();
  await box.getByRole("button", { name: "Save settings" }).click();
  await expect(box.getByRole("alert")).toHaveText("Missing: the key on the server, the list of danger words, AI model, Limits.");
  expect(writes()).toHaveLength(1);
  await page.reload();
  await page.getByRole("button", { name: "Settings" }).first().click();
  await expect(box.getByRole("switch", { name: "Sweden on" })).not.toBeChecked();
});

test("settings: somebody else saved first: nothing is overwritten, the typed words stay until Undo changes", async ({ page }) => {
  const { box, change } = await openSettings(page);
  await box.getByLabel("AI model").selectOption("model-a");
  change({ rev: 4, model: "model-b" });
  await box.getByRole("button", { name: "Save settings" }).click();
  await expect(box.getByRole("alert")).toContainText("Somebody else saved first. Your changes are still here.");
  await expect(box.getByLabel("AI model")).toHaveValue("model-a");
  await box.getByRole("button", { name: "Undo changes" }).click();
  await expect(box.getByLabel("AI model")).toHaveValue("model-b");
});

test("test list: a rider or a driver is added and taken away at once, apart from the rest of the form", async ({ page }) => {
  const { box, writes } = await openSettings(page);
  const list = box.getByTestId("support-ai-testers");
  await box.getByLabel("AI model").selectOption("model-a");
  await list.getByLabel("Rider id").fill(" R1001 ");
  await list.getByRole("button", { name: "Add" }).click();
  await expect(list.getByRole("listitem")).toContainText(["Rider · R1001"]);
  await expect(list.getByRole("listitem").first()).toContainText("By Nora Lind");
  await expect(list.getByLabel("Rider id")).toHaveValue("");
  await list.getByRole("combobox").selectOption("driver");
  await list.getByLabel("Driver id").fill("D1001");
  await list.getByRole("button", { name: "Add" }).click();
  await expect(list.getByRole("listitem")).toHaveCount(2);
  await list.getByRole("button", { name: "Remove R1001" }).click();
  await expect(list.getByRole("listitem")).toHaveCount(1);
  expect(writes()).toEqual([
    { method: "POST", path: "/admin/support/ai/testers", body: { person: "rider", personId: "R1001" } },
    { method: "POST", path: "/admin/support/ai/testers", body: { person: "driver", personId: "D1001" } },
    { method: "POST", path: "/admin/support/ai/testers/remove", body: { person: "rider", personId: "R1001" } },
  ]);
  // What was typed above is still there, not saved and not lost.
  await expect(box.getByLabel("AI model")).toHaveValue("model-a");
  await list.getByRole("combobox").selectOption("rider");
  await list.getByLabel("Rider id").fill("R404");
  await list.getByRole("button", { name: "Add" }).click();
  await expect(list.getByRole("alert")).toHaveText("This rider was not found.");
  await expect(list.getByLabel("Rider id")).toHaveValue("R404");
});

test("the older support settings and the AI's do not touch each other, both ways", async ({ page }) => {
  const { state, box, writes } = await openSettings(page);
  const old = page.getByTestId("live-support-settings");
  await old.getByLabel("Deletion follow-up alert after (days)").fill("40");
  await old.getByRole("button", { name: "Save settings" }).click();
  await expect(old).toContainText("Support settings saved.");
  expect(writes()).toEqual([]);
  const saves = () => state.calls.filter((call) => call.method === "PUT" && call.path.startsWith("/api/v1/admin/support/settings"));
  expect(JSON.stringify(saves()[0]!.body)).not.toMatch(/model|testers|limits|countries/);
  await box.getByLabel("AI model").selectOption("model-a");
  await box.getByRole("button", { name: "Save settings" }).click();
  await expect(box.getByRole("status")).toHaveText("Saved.");
  expect(saves()).toHaveLength(1);
});

test("settings: a server without the AI says that it is not there yet; the other settings work", async ({ page }) => {
  const { box } = await openSettings(page, { status: 404 });
  await expect(box).toContainText("Not available yet");
  await expect(box.getByRole("switch")).toHaveCount(0);
  await expect(page.getByTestId("live-support-settings").getByRole("button", { name: "Save settings" })).toBeVisible();
});

const at = (minute: string) => `2026-10-26T09:${minute}:00Z`;
const AI_CHAT = [
  { messageId: "M1", from: "rider", text: "Why did I pay more?", at: at("00") },
  { messageId: "M2", from: "support", auto: "ai", text: "The address was changed, so the price followed.\n\nIs your problem solved?", at: at("01") },
  { messageId: "M3", from: "rider", text: "No", at: at("02") },
];
const HANDED = [...AI_CHAT, { messageId: "M4", from: "support", auto: "ai_handed", text: "I understand. I am passing you to an agent.", at: at("03") }];
const base = { ...TICKETS[0], tripId: undefined, feedback: undefined, person: { firstName: "Anna" }, assignedTo: { adminId: ADMIN.adminId, name: "Nora" } };
async function openTicket(page: Page, ticket: Json) {
  const messages = ticket["messages"] as Json[];
  const state = await fakeTripServer(page, { admin: { ...ADMIN, permissions: PERMISSIONS }, tickets: [{ ...base, lastMessage: messages.at(-1), ...ticket }] as never });
  await signIn(page);
  await page.goto("/support");
  const row = page.getByTestId("live-ticket-list").locator("li").first();
  return { state, row, open: async () => { await row.getByRole("button").click(); await expect(page.getByTestId("chat-pop")).toBeVisible(); return page.getByTestId("chat-pop"); } };
}

test("chat: the AI's words carry the AI's name, the hand-over is the server's line, and the staff see when and why", async ({ page }) => {
  const { row, open } = await openTicket(page, { messages: HANDED, aiState: "handed", handedAt: at("03"), handedReason: "not_solved" });
  await expect(row.locator(".sp-words")).toHaveText("I understand. I am passing you to an agent.");
  const chat = await open();
  await expect(chat.locator("li.us")).toHaveCount(1);
  await expect(chat.locator("li.us small")).toContainText("Movera AI assistant · ");
  await expect(chat.locator("li.joined")).toHaveText("I understand. I am passing you to an agent.");
  const why = chat.getByTestId("chat-ai-handed");
  await expect(why).toContainText("Handed over by the AI");
  await expect(why).toContainText("They said that the problem is not solved");
  await expect(chat).not.toContainText("Automatic message");
  // Right before the server's line, after his "No".
  expect(await chat.locator(".chat-lines > li:not(.chat-day)").evaluateAll((all) => all.map((one) => (one.getAttribute("data-testid") === "chat-ai-handed" ? "why" : one.className)))).toEqual(["them", "us", "them", "why", "joined"]);
  await expect(chat.getByTestId("chat-ai-now")).toHaveCount(0);
});

test("chat: the emergency line stands without a name; while the AI has the chat it says so, in the list too", async ({ page }) => {
  const messages = [AI_CHAT[0]!, { messageId: "M2", from: "support", auto: "emergency", text: "Call 112 now\nIf someone is hurt or in danger, call emergency services.", at: at("01") }, { ...AI_CHAT[1]!, messageId: "M3", at: at("02") }];
  const { row, open } = await openTicket(page, { messages, aiState: "offered", category: "safety" });
  await expect(row.getByTestId("ticket-who")).toHaveText("Movera AI assistant is on it · Nora is on it");
  await expect(row.locator(".sp-words")).toContainText("Movera AI assistant: The address was changed");
  const chat = await open();
  await expect(chat.locator("li.joined")).toHaveText(/^Call 112 now\s+If someone is hurt or in danger, call emergency services\.$/);
  await expect(chat.getByTestId("chat-ai-now")).toHaveText("Movera AI assistant is on it");
  await expect(chat.getByTestId("chat-ai-handed")).toHaveCount(0);
});

test("chat: the AI did not work: no line for the person, the staff still see why", async ({ page }) => {
  const { open } = await openTicket(page, { messages: [AI_CHAT[0]!], aiState: "handed", handedAt: at("01"), handedReason: "slow" });
  const chat = await open();
  await expect(chat.locator("li.joined")).toHaveCount(0);
  await expect(chat.getByTestId("chat-ai-handed")).toContainText("Answer late");
});

test("chat: without the AI's fields, or with values this page does not know, everything is as before", async ({ page }) => {
  const { row, open } = await openTicket(page, { aiState: "something_new", messages: [AI_CHAT[0]!, { messageId: "M2", from: "support", auto: "something_new", text: "Hello", at: at("01") }] });
  await expect(row.getByTestId("ticket-who")).toHaveText("Nora is on it");
  const chat = await open();
  await expect(chat.locator("li.us small")).toContainText("Automatic message · ");
  await expect(chat.locator("[data-testid^=chat-ai]")).toHaveCount(0);
  await expect(chat).not.toContainText("something_new");
});

/** What the panel sent about the conversation, without the reads. */
const sent = (state: { calls: { method: string; path: string }[] }) => state.calls.filter((call) => call.method === "POST" && call.path.includes("/tickets/")).map((call) => call.path.split("/tickets/")[1]);

for (const aiState of ["thinking", "talking", "asked", "offered"]) {
  test(`opening a chat the AI has (${aiState}) only reads it: nothing is sent, and it is still the AI's`, async ({ page }) => {
    const { state, open } = await openTicket(page, { messages: AI_CHAT, aiState, assignedTo: undefined });
    const chat = await open();
    await expect(chat.locator("li.us")).toHaveCount(1);
    await expect(chat.getByTestId("chat-ai-now")).toHaveText("Movera AI assistant is on it");
    expect(sent(state)).toEqual([]);
  });
}

test("a chat the AI has: Claim under the three dots takes it", async ({ page }) => {
  const { state, open } = await openTicket(page, { messages: AI_CHAT, aiState: "talking", assignedTo: undefined });
  const chat = await open();
  await chat.getByRole("button", { name: "More" }).click();
  expect(sent(state)).toEqual([]);
  await chat.getByTestId("menu-claim").click();
  await expect.poll(() => sent(state)).toEqual(["TK1/claim"]);
});

test("a chat the AI has: an answer takes it, without a claim of its own", async ({ page }) => {
  const { state, open } = await openTicket(page, { messages: AI_CHAT, aiState: "asked", assignedTo: undefined });
  const chat = await open();
  await chat.getByLabel("Write an answer").fill("Hello, Nora here");
  await chat.getByRole("button", { name: /send$/i }).click();
  await expect.poll(() => sent(state)).toEqual(["TK1/reply"]);
});

test("every other free chat is still taken when it is opened, also one the AI handed over", async ({ page }) => {
  const { state, open } = await openTicket(page, { messages: HANDED, aiState: "handed", handedAt: at("03"), handedReason: "asked_person", assignedTo: undefined });
  await open();
  await expect.poll(() => sent(state)).toEqual(["TK1/claim"]);
});
