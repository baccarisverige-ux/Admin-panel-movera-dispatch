import { expect, test, type Page } from "@playwright/test";
import { ADMIN, API, TICKETS, fakeTripServer, signIn } from "./live-fake";

/** Job 19, contract v0.18.231 (contract.json#supportDesk.finish, .adminState, .feedback): Finish, "Not finished", ready answers, first names, stars. */
const ALL = { admin: { permissions: [...ADMIN.permissions, "support.reply", "incidents.read", "safety.edit"] } };
const ME = { adminId: ADMIN.adminId, name: ADMIN.name };
const says = (id: string, from: string, text: string) => ({ messageId: id, from, text, at: "2026-10-27T09:00:00Z", ...(from === "support" ? { adminName: "Nora" } : {}) });
const ANNA = () => ({ ...TICKETS[0], ticketId: "TKA", feedback: undefined, subject: "Charged twice", assignedTo: ME, unreadForAdmin: false, status: "pending", messages: [says("a1", "rider", "I paid twice."), says("a2", "support", "I am checking it.")] });
const BERTIL = () => ({ ...TICKETS[0], ticketId: "TKB", feedback: undefined, tripId: undefined, subject: "Lost phone", openedBy: "driver", riderId: undefined, driverId: "D1001", createdAt: "2026-10-26T10:00:00Z", assignedTo: ME, unreadForAdmin: true, messages: [says("b1", "driver", "A phone is in my car."), says("b2", "driver", "Hello?")] });
const FREE = () => ({ ...TICKETS[0], ticketId: "TKF", feedback: undefined, subject: "Nobody has me", messages: [says("f1", "rider", "Hi")] });

async function start(page: Page, tickets: Record<string, unknown>[] = [FREE(), ANNA(), BERTIL()], extra: Record<string, unknown> = {}) {
  const state = await fakeTripServer(page, { ...ALL, tickets, ...extra });
  const queue: string[] = [];
  let sequence = 100;
  await page.route(`${API}/api/v1/admin/events**`, async (route) => {
    const events = queue.splice(0).map((entityId) => ({ sequence: ++sequence, type: "ticket.changed", entityId, zoneId: "Z001", occurredAt: "2026-10-27T10:00:00Z", serverTime: "2026-10-27T10:00:00Z" }));
    await route.fulfill({ status: 200, headers: { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-expose-headers": "*", "content-type": "text/event-stream" }, body: `: open\n\n${events.map((e) => `id: ${e.sequence}\ndata: ${JSON.stringify(e)}\n\n`).join("")}` });
  });
  await signIn(page);
  const posts = () => state.calls.filter((c) => c.method === "POST" && c.path.includes("/tickets/")).map((c) => `${c.path.split("/tickets/")[1]} ${JSON.stringify(c.body)}`);
  return { state, posts, changed: (id: string) => queue.push(id) };
}
const tab = (page: Page, id: string) => page.getByTestId(`chat-tab-${id}`);
const openTab = (page: Page, id: string) => tab(page, id).locator(".chat-tab-name").click();
const pop = (page: Page) => page.getByTestId("chat-pop");
const box = (page: Page) => pop(page).getByLabel("Write an answer");
const menu = (page: Page, name: string) => page.getByRole("navigation", { name: "Main" }).getByRole("link", { name, exact: true }).click();

const chat = (page: Page) => page.getByTestId("live-ticket");
const REPLIES = [{ id: "r1", lang: "sv", title: "Hittad", text: "Vi har hittat din telefon." }];
const SETTINGS = { supportSettings: { country: "SE", rev: 1, agents: [], topics: [], replies: REPLIES } };

test("window: Finish sends the written answer with it in ONE call, for this chat only, and the tab goes away", async ({ page }) => {
  const { posts } = await start(page);
  await openTab(page, "TKA");
  await expect(pop(page).getByRole("button", { name: "Finish", exact: true })).toBeEnabled();
  await box(page).fill("You get it back today.");
  await pop(page).getByRole("button", { name: "Send and finish" }).click();
  await expect(tab(page, "TKA")).toHaveCount(0);
  await expect(pop(page)).toHaveCount(0);
  await expect(tab(page, "TKB")).toBeVisible();
  expect(posts()).toEqual(['TKA/finish {"text":"You get it back today."}']);
});

test("window: Finish without words sends no text; when the server refuses, the chat and the words stay", async ({ page }) => {
  const { posts } = await start(page);
  await openTab(page, "TKB");
  await pop(page).getByRole("button", { name: "Finish", exact: true }).click();
  await expect(tab(page, "TKB")).toHaveCount(0);
  expect(posts()).toEqual(["TKB/finish {}"]);
  await page.route(`${API}/api/v1/admin/tickets/TKA/finish`, (route) => route.fulfill({ status: 409, headers: { "access-control-allow-origin": "*", "content-type": "application/json" }, body: JSON.stringify({ code: "conflict", reason: "ticket_not_yours", message: "Another admin works on it.", requestId: "r1", retryable: false }) }));
  await openTab(page, "TKA");
  await box(page).fill("Keep me");
  await pop(page).getByRole("button", { name: "Send and finish" }).click();
  await expect(pop(page)).toContainText("Another admin works on this ticket."); // question 45: the panel's words, not the server's English
  await expect(box(page)).toHaveValue("Keep me");
  await expect(tab(page, "TKA")).toBeVisible();
});

test("window: a ready answer goes into the box after my own words, nothing is sent", async ({ page }) => {
  const { posts } = await start(page, undefined, SETTINGS);
  await openTab(page, "TKA");
  await pop(page).getByRole("button", { name: /Hittad/ }).click();
  await expect(box(page)).toHaveValue("Vi har hittat din telefon.");
  await box(page).fill("Hej!");
  await pop(page).getByRole("button", { name: /Hittad/ }).click();
  await expect(box(page)).toHaveValue("Hej!\nVi har hittat din telefon.");
  expect(posts()).toEqual([]);
});

test("left chat: the list says it needs someone, the chat says who left and when; Claim takes the mark away", async ({ page }) => {
  const { posts } = await start(page, [{ ...FREE(), notFinished: true, leftAt: "2026-10-27T09:32:00Z", leftReason: "auto", leftBy: { adminId: "A2", name: "Erik" }, workedBefore: ["Erik", "Sara"] }]);
  await menu(page, "Support");
  await expect(page.getByTestId("live-ticket-unfinished")).toHaveText("Not finished · needs someone");
  await expect(page.getByTestId("live-ticket-not-finished")).toContainText("Not finished. Erik did not answer in time, so this chat became free at");
  await expect(chat(page)).toContainText("Before: Erik, Sara");
  if (process.env["SHOTS"]) await page.screenshot({ path: `${process.env["SHOTS"]}/left.png` });
  await chat(page).getByRole("button", { name: "Claim", exact: true }).click();
  await expect(page.getByTestId("live-ticket-unfinished")).toHaveCount(0);
  await expect(page.getByTestId("live-ticket-not-finished")).toHaveCount(0);
  expect(posts()).toEqual(["TKF/claim {}"]);
});

test("Support page: Finish ends the chat with the written answer", async ({ page }) => {
  const { posts } = await start(page, [ANNA()]);
  await menu(page, "Support");
  await chat(page).getByLabel("Answer", { exact: true }).fill("All done.");
  await chat(page).getByRole("button", { name: "Send and finish" }).click();
  await expect(page.getByText("The chat is finished.")).toBeVisible();
  expect(posts()).toEqual(['TKA/finish {"text":"All done."}']);
});

test("first name as the link, stars, comment and a paused rider; never a last name, number or address", async ({ page }) => {
  // The server never sends the last three; if one ever slipped through, the page must not show it.
  const person = { firstName: "Anna", blocked: true, lastName: "Hemlig", phone: "+46700000000", email: "anna.hemlig@example.com" };
  await start(page, [{ ...ANNA(), person, feedback: { stars: 4, text: "Quick help", at: "2026-10-27T09:40:00Z" } }], SETTINGS);
  await menu(page, "Support");
  await expect(chat(page).getByRole("link", { name: "Anna (rider)" })).toHaveAttribute("href", /\/riders\/R501$/);
  await expect(page.getByTestId("live-ticket-feedback").getByRole("img", { name: "4 of 5 stars" })).toHaveText("★★★★☆");
  await expect(page.getByTestId("live-ticket-feedback")).toContainText("Quick help");
  await expect(page.getByTestId("live-ticket-blocked")).toContainText("This rider is paused or banned.");
  await openTab(page, "TKA");
  await expect(tab(page, "TKA")).toContainText("Anna · Charged twice");
  await expect(pop(page).getByRole("link", { name: "Anna", exact: true })).toHaveAttribute("href", /\/riders\/R501$/);
  await expect(page.getByTestId("chat-blocked")).toContainText("This rider is paused or banned.");
  const shown = await page.locator("body").innerHTML();
  for (const secret of ["Hemlig", "46700000000", "anna.hemlig"]) expect(shown).not.toContain(secret);
  if (process.env["SHOTS"]) await page.screenshot({ path: `${process.env["SHOTS"]}/person.png` });
});

test("an automatic message is marked and does not take the number away", async ({ page }) => {
  await start(page, [{ ...BERTIL(), messages: [says("b1", "driver", "I found a phone."), says("b2", "driver", "Hello?"), { messageId: "b3", from: "support", auto: "person_wrote", text: "Everybody is busy.", at: "2026-10-27T09:05:00Z" }] }]);
  await expect(tab(page, "TKB").locator(".chat-unread")).toHaveText("2");
  await openTab(page, "TKB");
  await expect(pop(page).locator("li.us small")).toHaveText("Automatic message");
});

test("390 px: the window with ready answers, Finish and the paused line stays usable", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 700 });
  await start(page, [{ ...ANNA(), person: { firstName: "Anna", blocked: true } }], SETTINGS);
  await openTab(page, "TKA");
  await box(page).fill("Done");
  const size = (await pop(page).boundingBox())!;
  expect(size.x).toBeGreaterThanOrEqual(0);
  expect(size.x + size.width).toBeLessThanOrEqual(390);
  expect((await pop(page).locator(".chat-thread").boundingBox())!.height).toBeGreaterThan(60);
  if (process.env["SHOTS"]) await page.screenshot({ path: `${process.env["SHOTS"]}/person-390.png` });
  await pop(page).getByRole("button", { name: "Send", exact: true }).click({ trial: true });
  await pop(page).getByRole("button", { name: "Send and finish" }).click({ trial: true });
});

/** The server of one call that keeps one answer per Idempotency-Key; its first answers never reach the page. */
async function losesAnswers(page: Page, verb: "reply" | "finish", lost: number) {
  const saved = new Map<string, unknown>();
  let calls = 0;
  await page.route(`${API}/api/v1/admin/tickets/TKA/${verb}`, async (route) => {
    if (route.request().method() !== "POST") return route.fallback();
    saved.set((await route.request().headerValue("idempotency-key"))!, route.request().postDataJSON());
    calls += 1;
    if (calls <= lost) return route.abort();
    return route.fulfill({ status: 200, headers: { "access-control-allow-origin": "*", "content-type": "application/json" }, body: JSON.stringify(ANNA()) });
  });
  return { saved: () => [...saved.values()], calls: () => calls };
}
const sendNow = (page: Page) => pop(page).getByRole("button", { name: "Send", exact: true }).click();

test("send: the same words pressed again after a lost answer are one message, and the page does not say that nothing was saved", async ({ page }) => {
  await start(page);
  const reply = await losesAnswers(page, "reply", 2);
  await openTab(page, "TKA");
  await box(page).fill("You get it back today.");
  await sendNow(page);
  await expect(pop(page).getByRole("alert")).toContainText("The server did not confirm it in time.");
  await expect(box(page)).toHaveValue("You get it back today.");
  await sendNow(page);
  await expect.poll(reply.calls).toBe(2);
  await expect(pop(page).getByRole("alert")).toBeVisible();
  await sendNow(page);
  await expect(box(page)).toHaveValue("");
  expect(reply.saved()).toEqual([{ text: "You get it back today.", status: "pending" }]);
  // Known to have worked: the same words later are a new message; so are other words.
  await box(page).fill("You get it back today.");
  await sendNow(page);
  await expect.poll(() => reply.saved().length).toBe(2);
});

test("send: other words after a lost answer are another message", async ({ page }) => {
  await start(page);
  const reply = await losesAnswers(page, "reply", 1);
  await openTab(page, "TKA");
  await box(page).fill("One");
  await sendNow(page);
  await expect(pop(page).getByRole("alert")).toBeVisible();
  await box(page).fill("Two");
  await sendNow(page);
  await expect(box(page)).toHaveValue("");
  expect(reply.saved()).toEqual([{ text: "One", status: "pending" }, { text: "Two", status: "pending" }]);
});

test("finish with words: pressed again after a lost answer it is one message", async ({ page }) => {
  await start(page);
  const finish = await losesAnswers(page, "finish", 1);
  await openTab(page, "TKA");
  await box(page).fill("You get it back today.");
  await pop(page).locator(".chat-finish").click();
  await expect(pop(page).getByRole("alert")).toContainText("The server did not confirm it in time.");
  await pop(page).locator(".chat-finish").click();
  await expect(pop(page)).toHaveCount(0);
  expect(finish.calls()).toBe(2);
  expect(finish.saved()).toEqual([{ text: "You get it back today." }]);
});

test("finish after a send whose answer was lost: the words go once, then the chat ends without them", async ({ page }) => {
  await start(page);
  const reply = await losesAnswers(page, "reply", 1);
  const finish = await losesAnswers(page, "finish", 0);
  await openTab(page, "TKA");
  await box(page).fill("You get it back today.");
  await sendNow(page);
  await expect(pop(page).getByRole("alert")).toBeVisible();
  await pop(page).locator(".chat-finish").click();
  await expect(pop(page)).toHaveCount(0);
  expect(reply.saved()).toEqual([{ text: "You get it back today.", status: "pending" }]);
  expect(finish.saved()).toEqual([{}]);
});

test("send after a finish whose answer was lost: words that did arrive are not sent again", async ({ page }) => {
  const { state } = await start(page);
  const reply = await losesAnswers(page, "reply", 0);
  await losesAnswers(page, "finish", 1);
  await openTab(page, "TKA");
  await box(page).fill("You get it back today.");
  await pop(page).locator(".chat-finish").click();
  await expect(pop(page).getByRole("alert")).toBeVisible();
  // The server had ended it with the words, and its own last message after them; this page has not read that yet.
  const anna = state.tickets.find((one) => one["ticketId"] === "TKA")!;
  Object.assign(anna, { status: "resolved", messages: [...(anna["messages"] as unknown[]), says("a3", "support", "You get it back today."), { ...says("a4", "support", "This conversation has ended."), auto: "support_finished" }] });
  await pop(page).getByRole("button", { name: "Send", exact: true }).click();
  await expect.poll(() => state.calls.filter((c) => c.method === "GET" && c.path.startsWith("/api/v1/admin/tickets/TKA")).length).toBeGreaterThan(1);
  await expect(page.getByLabel("Write an answer")).not.toHaveValue("You get it back today.");
  expect(reply.calls()).toBe(0);
});

test("Finish without words, answer lost: the page does not say that nothing was saved", async ({ page }) => {
  await start(page);
  await losesAnswers(page, "finish", 1);
  await openTab(page, "TKA");
  await pop(page).locator(".chat-finish").click();
  await expect(pop(page).getByRole("alert")).toContainText("The server did not confirm it in time.");
});

test("Support page: the same words pressed again after a lost answer are one message, also when the state after it is changed", async ({ page }) => {
  await start(page, [ANNA()]);
  const reply = await losesAnswers(page, "reply", 1);
  await menu(page, "Support");
  await chat(page).getByLabel("Answer", { exact: true }).fill("You get it back today.");
  await chat(page).getByRole("button", { name: "Send answer" }).click();
  await expect(page.getByText("The server did not confirm it in time.")).toBeVisible();
  await chat(page).getByTestId("ticket-close").click();
  await expect(chat(page).getByLabel("Answer", { exact: true })).toHaveValue("");
  expect(reply.calls()).toBe(2);
  expect(reply.saved()).toEqual([{ text: "You get it back today.", status: "pending" }]);
});

test("Support page: finish with words pressed again after a lost answer is one message", async ({ page }) => {
  await start(page, [ANNA()]);
  const finish = await losesAnswers(page, "finish", 1);
  await menu(page, "Support");
  await chat(page).getByLabel("Answer", { exact: true }).fill("You get it back today.");
  await chat(page).locator(".chat-finish").click();
  await expect(page.getByText("The server did not confirm it in time.")).toBeVisible();
  await chat(page).locator(".chat-finish").click();
  await expect(chat(page).getByLabel("Answer", { exact: true })).toHaveValue("");
  expect(finish.saved()).toEqual([{ text: "You get it back today." }]);
});
