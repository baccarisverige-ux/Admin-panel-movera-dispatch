import { expect, test, type Page } from "@playwright/test";
import { ADMIN, API, TICKETS, fakeTripServer, signIn } from "./live-fake";

/**
 * Support, one keeper per conversation (owner 2026-12-25): opening a free one takes it; a colleague's opens only for a
 * Super admin, who reads it; an ended one takes nothing. The server decides, the page shows its answer.
 */
const PERMISSIONS = [...ADMIN.permissions, "support.reply"];
const ME = { adminId: ADMIN.adminId, name: ADMIN.name };
const ERIK = { adminId: "A2", name: "Erik" };
const words = (text: string) => [{ messageId: "m1", from: "rider", text, at: "2026-10-26T09:00:00Z" }];
const ticket = (id: string, name: string, extra: Record<string, unknown> = {}) => ({ ...TICKETS[0], ticketId: id, tripId: undefined, feedback: undefined, person: { firstName: name }, status: "open", subject: `${name}'s subject`, messages: words(`Hello from ${name}`), lastMessage: words(`Hello from ${name}`)[0], ...extra });
const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "content-type": "application/json" };

async function start(page: Page, tickets: Record<string, unknown>[], role = "support") {
  const state = await fakeTripServer(page, { admin: { role, permissions: PERMISSIONS }, tickets: tickets.map((t) => ({ ...t })) } as never);
  const queue: string[] = [];
  let sequence = 100;
  await page.route(`${API}/api/v1/admin/events**`, async (route) => {
    const events = queue.splice(0).map((entityId) => ({ sequence: ++sequence, type: "ticket.changed", entityId, zoneId: "Z001", occurredAt: "2026-10-27T10:00:00Z", serverTime: "2026-10-27T10:00:00Z" }));
    await route.fulfill({ status: 200, headers: { ...cors, "content-type": "text/event-stream" }, body: `: open\n\n${events.map((e) => `id: ${e.sequence}\ndata: ${JSON.stringify(e)}\n\n`).join("")}` });
  });
  await signIn(page);
  await page.goto("/support");
  await expect(list(page)).toBeVisible();
  return { state, changed: (id: string) => queue.push(id), posts: () => state.calls.filter((c) => c.method !== "GET" && c.path.includes("/tickets/")).map((c) => c.path.split("/tickets/")[1]), reads: (id: string) => state.calls.filter((c) => c.path.endsWith(`/tickets/${id}`)).length };
}
const list = (page: Page) => page.getByTestId("live-ticket-list");
const row = (page: Page, name: string) => list(page).locator("li").filter({ hasText: name });
const touch = (page: Page, name: string) => row(page, name).getByRole("button").click();
const pop = (page: Page) => page.getByTestId("chat-pop");
/** A link inside the panel, here the one on the person's own page: the router moves, the page does not load again. */
const inApp = async (page: Page, from: string, id: string) => { await page.goto(from); await page.locator(`a[href$="/tickets/${id}"]`).first().click(); };
const line = (page: Page) => page.getByTestId("chat-held");

test("opening a free conversation takes it: one claim call, and it goes down as my tab", async ({ page }) => {
  const { posts } = await start(page, [ticket("T1", "Anna")]);
  await touch(page, "Anna");
  await expect(pop(page)).toContainText("Hello from Anna");
  await expect(page.getByTestId("chat-tab-T1")).toHaveCount(1);
  await expect(pop(page).getByRole("button", { name: "Send", exact: true })).toHaveCount(1);
  await pop(page).getByRole("button", { name: "Put the chat down" }).click();
  await expect(page.getByTestId("chat-tab-T1")).toBeVisible();
  await touch(page, "Anna");
  await expect(pop(page)).toBeVisible();
  await page.waitForTimeout(500);
  expect(posts()).toEqual(["T1/claim"]);
});

test("a link to a free conversation takes it too", async ({ page }) => {
  const { posts } = await start(page, [ticket("T1", "Anna")]);
  await inApp(page, "/riders/R501?tab=support", "T1");
  await expect(page.getByTestId("chat-tab-T1")).toHaveCount(1);
  expect(posts()).toEqual(["T1/claim"]);
});

test("a saved link or a reload opens nothing and takes nothing", async ({ page }) => {
  const { posts } = await start(page, [ticket("T1", "Anna")]);
  await page.goto("/tickets/T1");
  await expect(list(page)).toBeVisible();
  await page.waitForTimeout(500);
  await expect(pop(page)).toHaveCount(0);
  await page.reload();
  await expect(list(page)).toBeVisible();
  await page.waitForTimeout(500);
  expect(posts()).toEqual([]);
});

test("a link to a driver's conversation shows the drivers' side", async ({ page }) => {
  await start(page, [ticket("T1", "Anna"), ticket("T2", "Karim", { openedBy: "driver", riderId: undefined, driverId: "D1001" })]);
  await inApp(page, "/drivers/D1001?tab=activity", "T2");
  await expect(row(page, "Karim")).toBeVisible();
  await expect(row(page, "Anna")).toHaveCount(0);
});

for (const [what, extra] of [["my own", { assignedTo: ME, status: "pending" }], ["a solved", { status: "resolved" }], ["a closed", { status: "closed" }]] as const) {
  test(`opening ${what} one changes nothing`, async ({ page }) => {
    const { posts } = await start(page, [ticket("T1", "Anna", extra)]);
    await touch(page, "Anna");
    await expect(pop(page)).toContainText("Hello from Anna");
    await page.waitForTimeout(500);
    expect(posts()).toEqual([]);
  });
}

test("one that became free by itself while its window is open is not taken again by the page", async ({ page }) => {
  const { state, posts, changed } = await start(page, [ticket("T1", "Anna", { assignedTo: ME })]);
  await touch(page, "Anna");
  await expect(pop(page)).toContainText("Hello from Anna");
  Object.assign(state.tickets[0]!, { assignedTo: undefined, notFinished: true, leftReason: "auto", leftAt: "2026-10-27T09:32:00Z", leftBy: ME });
  changed("T1");
  await expect(pop(page).getByTestId("live-ticket-not-finished")).toBeVisible({ timeout: 15_000 });
  await page.waitForTimeout(500);
  expect(posts()).toEqual([]);
});

test("a colleague's conversation does not open for a normal admin: one short line, nothing read, no last words", async ({ page }) => {
  const { posts, reads } = await start(page, [ticket("T1", "Anna", { assignedTo: ERIK })]);
  await expect(row(page, "Anna").getByTestId("ticket-who")).toHaveText("Erik is on it");
  await expect(row(page, "Anna")).not.toContainText("Hello from Anna");
  await touch(page, "Anna");
  await expect(line(page)).toHaveText("Erik is on it");
  await expect(pop(page)).toHaveCount(0);
  expect(posts()).toEqual([]);
  expect(reads("T1")).toBe(0);
});

test("two at the same second: the second sees who has it, not an error", async ({ page }) => {
  const { state } = await start(page, [ticket("T1", "Anna")]);
  await page.route(`${API}/api/v1/admin/tickets/T1/claim`, async (route) => {
    if (route.request().method() !== "POST") return route.fallback();
    state.tickets[0]!["assignedTo"] = ERIK;
    return route.fulfill({ status: 409, headers: cors, body: JSON.stringify({ code: "conflict", reason: "ticket_claimed", message: "Another admin works on this ticket.", requestId: "r1", retryable: false }) });
  });
  await touch(page, "Anna");
  await expect(line(page)).toHaveText("Erik is on it");
  await expect(pop(page)).toHaveCount(0);
  await expect(page.getByRole("alert")).toHaveCount(0);
});

test("the server refuses to open one (403): its line, no window, also from a link", async ({ page }) => {
  await start(page, [ticket("T1", "Anna", { status: "closed", workedBefore: ["Erik"] })]);
  await page.route(`${API}/api/v1/admin/tickets/T1`, (route) => (route.request().method() === "GET" ? route.fulfill({ status: 403, headers: cors, body: JSON.stringify({ code: "forbidden", message: "No.", requestId: "r1", retryable: false }) }) : route.fallback()));
  await touch(page, "Anna");
  await expect(line(page)).toHaveText("You cannot open this conversation.");
  await expect(pop(page)).toHaveCount(0);
  await inApp(page, "/riders/R501?tab=support", "T1");
  await expect(line(page)).toHaveText("You cannot open this conversation.");
});

test("a Super admin reads a colleague's: no field, no send, no Close; nothing is taken; it goes down as a tab here", async ({ page }) => {
  const { posts } = await start(page, [ticket("T1", "Anna", { assignedTo: ERIK })], "super");
  await expect(row(page, "Anna")).toContainText("Hello from Anna");
  await touch(page, "Anna");
  await expect(pop(page)).toContainText("Hello from Anna");
  await expect(pop(page).getByTestId("chat-read-only")).toHaveText("Erik is on itRead only");
  await expect(pop(page).locator("textarea")).toHaveCount(0);
  await expect(pop(page).getByRole("button", { name: /send/i })).toHaveCount(0);
  await expect(pop(page).getByTestId("ticket-close")).toHaveCount(0);
  await pop(page).getByRole("button", { name: "Put the chat down" }).click();
  await page.getByTestId("chat-tab-T1").locator(".chat-tab-name").click();
  await expect(pop(page).getByTestId("chat-read-only")).toBeVisible();
  expect(posts()).toEqual([]);
  // The × of a tab that is only read puts it away; it leaves nothing.
  await page.getByTestId("chat-tab-T1").locator(".chat-x").click();
  await expect(page.getByTestId("chat-dock")).toHaveCount(0);
  expect(posts()).toEqual([]);
});

test("a Super admin takes a free one by opening it, and takes over from the menu", async ({ page }) => {
  const { posts } = await start(page, [ticket("T1", "Anna"), ticket("T2", "Ida", { assignedTo: ERIK })], "super");
  await touch(page, "Anna");
  await expect(page.getByTestId("chat-tab-T1")).toHaveCount(1);
  await pop(page).getByRole("button", { name: "Put the chat down" }).click();
  await touch(page, "Ida");
  await pop(page).getByRole("button", { name: "Tools" }).click();
  await pop(page).getByRole("button", { name: "Take over" }).click();
  await expect(pop(page).getByRole("button", { name: "Leave ticket" })).toBeVisible();
  expect(posts()).toEqual(["T1/claim", "T2/claim"]);
});

test("the marks of a row: who has it, left unfinished, everybody who had it, Safety", async ({ page }) => {
  await start(page, [
    ticket("T1", "Anna", { assignedTo: ERIK }),
    ticket("T2", "Ida", { notFinished: true, leftReason: "left", leftAt: "2026-10-26T09:32:00Z", leftBy: { adminId: "A3", name: "Sara" }, workedBefore: ["Sara"] }),
    ticket("T3", "Sofia", { status: "closed", workedBefore: ["Sara", "Erik", "Nora"] }),
    ticket("T4", "Lina", { category: "safety" }),
  ], "super");
  await expect(row(page, "Anna").getByTestId("ticket-who")).toHaveText("Erik is on it");
  await expect(row(page, "Ida").getByTestId("live-ticket-unfinished")).toHaveText("Not finished · before: Sara");
  await expect(row(page, "Sofia").getByTestId("ticket-who")).toHaveText("Sara, Erik, Nora");
  await expect(row(page, "Lina").locator(".danger-text")).toHaveText("Safety");
});

test("the two lists: the server gives each side, newest first, with its counts", async ({ page }) => {
  const { state } = await start(page, [ticket("T1", "Anna"), ticket("T2", "Karim", { openedBy: "driver", riderId: undefined, driverId: "D1001" })]);
  const sides = page.getByRole("group", { name: "Who wrote" });
  await expect(sides.getByRole("button", { name: /Riders/ })).toHaveAttribute("aria-pressed", "true");
  await expect(row(page, "Karim")).toHaveCount(0);
  await sides.getByRole("button", { name: /Drivers/ }).click();
  await expect(row(page, "Karim")).toHaveCount(1);
  await expect(row(page, "Anna")).toHaveCount(0);
  const asked = state.calls.map((c) => c.path).filter((path) => path.includes("/admin/tickets?") && path.includes("personKind="));
  expect(asked.length).toBeGreaterThan(1);
  for (const path of asked) expect(path).toContain("order=newest");
  expect(asked.at(-1)).toContain("personKind=driver");
});

test("a chat I hold is taken over by another Super admin while my window is open: I read on, as a tab", async ({ page }) => {
  const { state, changed } = await start(page, [ticket("T1", "Anna", { assignedTo: ME })], "super");
  await touch(page, "Anna");
  await expect(pop(page).locator("textarea")).toBeVisible();
  state.tickets[0]!["assignedTo"] = ERIK;
  changed("T1");
  await expect(pop(page).getByTestId("chat-read-only")).toBeVisible({ timeout: 15_000 });
  await expect(page.getByTestId("chat-tab-T1")).toHaveCount(1);
});

test("New message goes to a rider too: text only, by the server's rider call", async ({ page }) => {
  const { state } = await start(page, [ticket("T1", "Anna")]);
  await page.route(`${API}/api/v1/admin/riders/R501/message`, (route) => (route.request().method() === "POST" ? (state.calls.push({ method: "POST", path: "rider-message", headers: {}, body: route.request().postDataJSON() }), route.fulfill({ status: 201, headers: cors, body: JSON.stringify(ticket("T9", "Anna")) })) : route.fallback()));
  await page.getByTestId("movera-new").click();
  const box = page.getByTestId("movera-composer");
  await box.getByLabel("Send to").selectOption("rider");
  await expect(box.getByLabel("Title")).toHaveCount(0);
  await box.getByLabel("Rider id").fill("R501");
  await box.getByLabel("Message", { exact: true }).fill("Hello");
  await box.getByRole("button", { name: "Next" }).click();
  await expect(box).toContainText("One rider gets this message.");
  await box.getByRole("button", { name: "Send" }).click();
  await expect(page.getByText("Sent. The rider gets it in the app.")).toBeVisible();
  expect(state.calls.find((c) => c.path === "rider-message")?.body).toEqual({ text: "Hello" });
});

test("the row says itself if it opens (canOpen): an ended one without me stays shut, says who ended it, and is not read", async ({ page }) => {
  const { state } = await start(page, [ticket("T1", "Anna", { status: "resolved", stage: "closed", canOpen: false, workedBefore: ["Erik"], endedBy: { adminFirstName: "Erik", at: "2026-10-26T09:20:00Z" } })]);
  await touch(page, "Anna");
  await expect(line(page)).toHaveText("Ended by Erik");
  await expect(pop(page)).toHaveCount(0);
  expect(state.calls.some((call) => call.path.endsWith("/tickets/T1"))).toBe(false);
});

test("the server's refusal names who has it: that name shows", async ({ page }) => {
  await start(page, [ticket("T1", "Anna")]);
  await page.route(`${API}/api/v1/admin/tickets/T1`, (route) => route.fulfill({ status: 403, headers: cors, body: JSON.stringify({ code: "forbidden", reason: "ticket_held_by_other", details: ["holder:Hussam"], message: "Another admin works on this ticket.", requestId: "r-1", retryable: false }) }));
  await touch(page, "Anna");
  await expect(line(page)).toHaveText("Hussam is on it");
});

const said = (messageId: string, from: string, text: string, at: string, extra = {}) => ({ messageId, from, text, at, ...extra });
const THREE = [
  { adminFirstName: "Anna", from: "2026-10-26T09:00:00Z", until: "2026-10-26T09:10:00Z", ended: "left" },
  { adminFirstName: "Hussam", from: "2026-10-26T09:12:00Z", until: "2026-10-26T09:20:00Z", ended: "handed_over" },
  { adminFirstName: "Anna", from: "2026-10-26T09:20:00Z", until: "2026-10-26T09:30:00Z", ended: "ended" },
];
const TALK = [
  said("1", "rider", "first words", "2026-10-26T08:55:00Z"), said("2", "support", "Anna one", "2026-10-26T09:01:00Z", { adminName: "Anna" }),
  said("3", "support", "Hussam has joined the conversation", "2026-10-26T09:12:00Z", { auto: "support_joined", adminName: "Hussam" }), said("4", "support", "Hussam one", "2026-10-26T09:13:00Z", { adminName: "Hussam" }),
  said("5", "rider", "again", "2026-10-26T09:25:00Z"),
];

test("an ended conversation is cut in parts, one per time somebody had it, and says who ended it in place of the field", async ({ page }) => {
  await start(page, [ticket("T1", "Lina", { status: "resolved", stage: "closed", canOpen: true, history: THREE, endedBy: { adminFirstName: "Anna", at: "2026-10-26T09:30:00Z" }, messages: TALK })]);
  await touch(page, "Lina");
  const bars = pop(page).getByTestId("chat-part");
  await expect(bars).toHaveCount(3);
  expect(await bars.locator("b").allTextContents()).toEqual(["Anna", "Hussam", "Anna"]);
  await expect(bars.nth(0)).toContainText("26 Oct · 10:00 – 10:10");
  const order = await pop(page).locator(".chat-lines > li").allTextContents();
  const at = (words: string) => order.findIndex((text) => text.includes(words));
  expect(at("first words")).toBeLessThan(at("10:00 – 10:10"));
  expect(at("Anna one")).toBeLessThan(at("10:12 – 10:20"));
  expect(at("10:12 – 10:20")).toBeLessThan(at("Hussam one"));
  expect(at("10:20 – 10:30")).toBeLessThan(at("again"));
  await expect(pop(page).getByTestId("chat-ended")).toHaveText("This conversation is closed.Ended by Anna · 26 Oct · 10:30");
  await expect(pop(page).locator("footer textarea")).toHaveCount(0);
  await expect(pop(page).locator("li.joined")).toHaveText("Hussam has joined the conversation");
});

test("an old conversation: the name without a time that nobody wrote down, and an end nobody noted", async ({ page }) => {
  await start(page, [ticket("T1", "Lina", { status: "closed", stage: "closed", canOpen: true, history: [{ adminFirstName: "Anna", ended: "unknown" }], endedBy: {}, messages: TALK.slice(0, 2) })]);
  await touch(page, "Lina");
  await expect(pop(page).getByTestId("chat-part")).toHaveText("Anna");
  await expect(pop(page).getByTestId("chat-ended")).toHaveText("This conversation is closed.");
});

test("an open one: parts when several people had it, none when only I have", async ({ page }) => {
  await start(page, [
    ticket("T1", "Lina", { assignedTo: ME, stage: "ongoing", canOpen: true, history: [THREE[0], { adminFirstName: "Nora", from: "2026-10-26T09:12:00Z" }], messages: TALK }),
    ticket("T2", "Sofia", { assignedTo: ME, stage: "ongoing", canOpen: true, history: [{ adminFirstName: "Nora", from: "2026-10-26T09:12:00Z" }], messages: TALK }),
  ]);
  await touch(page, "Lina");
  await expect(pop(page).getByTestId("chat-part")).toHaveCount(2);
  await expect(pop(page).getByTestId("chat-part").nth(1)).toContainText("since 26 Oct · 10:12");
  await expect(pop(page).locator("footer textarea")).toBeVisible();
  await page.getByTestId("chat-tab-T2").getByRole("button").first().click();
  await expect(pop(page)).toContainText("Hussam one");
  await expect(pop(page).getByTestId("chat-part")).toHaveCount(0);
});

for (const [details, says] of [[["holder"], "A colleague is on it"], [["ended"], "Closed by a colleague"]] as const) {
  test(`the server's refusal without a name (${details[0]}) has its own words`, async ({ page }) => {
    await start(page, [ticket("T1", "Anna", { canOpen: true })]);
    await page.route(`${API}/api/v1/admin/tickets/T1`, (route) => (route.request().method() === "GET" ? route.fulfill({ status: 403, headers: cors, body: JSON.stringify({ code: "forbidden", reason: "ticket_held_by_other", details, message: "No.", requestId: "r1", retryable: false }) }) : route.fallback()));
    await touch(page, "Anna");
    await expect(line(page)).toHaveText(says);
    await expect(pop(page)).toHaveCount(0);
  });
}

test("an ended conversation is not handed to a colleague: the line is not in its menu", async ({ page }) => {
  await start(page, [
    ticket("T1", "Lina", { status: "resolved", stage: "closed", canOpen: true, endedBy: { adminFirstName: "Nora" } }),
    ticket("T2", "Karin", { status: "closed", stage: "closed", canOpen: true, endedBy: { adminFirstName: "Nora" } }),
    ticket("T3", "Sofia", { assignedTo: ME, stage: "ongoing", canOpen: true }),
  ]);
  for (const [name, lines] of [["Lina", 0], ["Karin", 0], ["Sofia", 1]] as const) {
    await touch(page, name);
    await expect(pop(page)).toContainText(`Hello from ${name}`);
    await pop(page).getByRole("button", { name: "Tools" }).click();
    await expect(pop(page).getByTestId("menu-topic")).toBeVisible();
    await expect(pop(page).getByTestId("menu-assign")).toHaveCount(lines);
    await pop(page).getByRole("button", { name: "Tools" }).click();
  }
});

for (const [details, says] of [[["holder:Hussam"], "Hussam is on it"], [["holder"], "A colleague is on it"]] as const) {
  test(`New message to somebody a colleague already helps (${details[0]}) says who has it, not that the role cannot`, async ({ page }) => {
    await start(page, [ticket("T1", "Anna")]);
    await page.route(`${API}/api/v1/admin/riders/R501/message`, (route) => (route.request().method() === "POST" ? route.fulfill({ status: 403, headers: cors, body: JSON.stringify({ code: "forbidden", reason: "ticket_held_by_other", details, message: "Another admin works on this ticket.", requestId: "r1", retryable: false }) }) : route.fallback()));
    await page.getByTestId("movera-new").click();
    const box = page.getByTestId("movera-composer");
    await box.getByLabel("Send to").selectOption("rider");
    await box.getByLabel("Rider id").fill("R501");
    await box.getByLabel("Message", { exact: true }).fill("Hello");
    await box.getByRole("button", { name: "Next" }).click();
    await box.getByRole("button", { name: "Send" }).click();
    await expect(box).toContainText(says);
    await expect(box).not.toContainText("Your role cannot do that.");
    await expect(box.getByLabel("Message", { exact: true })).toHaveValue("Hello");
  });
}

test("an ended conversation takes no private note", async ({ page }) => {
  await start(page, [
    ticket("T1", "Lina", { status: "resolved", stage: "closed", canOpen: true, notes: [], endedBy: { adminFirstName: "Nora" } }),
    ticket("T2", "Sofia", { assignedTo: ME, stage: "ongoing", canOpen: true, notes: [] }),
  ]);
  for (const [name, lines] of [["Lina", 0], ["Sofia", 1]] as const) {
    await touch(page, name);
    await expect(pop(page)).toContainText(`Hello from ${name}`);
    await pop(page).getByRole("button", { name: "Tools" }).click();
    await expect(pop(page).getByTestId("menu-topic")).toBeVisible();
    await expect(pop(page).getByTestId("menu-note")).toHaveCount(lines);
    await pop(page).getByRole("button", { name: "Tools" }).click();
  }
});

test("an ended conversation a colleague still has: reopen, topic and safety case are not mine to do", async ({ page }) => {
  await start(page, [ticket("T1", "Lina", { status: "resolved", stage: "closed", canOpen: true, tripId: "T2001", assignedTo: ERIK, endedBy: { adminFirstName: "Nora" } })], "super");
  await touch(page, "Lina");
  await expect(pop(page).getByTestId("chat-ended")).toBeVisible();
  await pop(page).getByRole("button", { name: "Tools" }).click();
  await expect(pop(page).getByTestId("live-ticket-desk")).toContainText("Works on it: Erik");
  for (const id of ["reopen", "topic", "case"]) await expect(pop(page).getByTestId(`menu-${id}`)).toBeDisabled();
  await expect(pop(page).getByTestId("menu-over")).toHaveCount(0);
});
