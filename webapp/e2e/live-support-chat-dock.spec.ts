import { expect, test, type Locator, type Page } from "@playwright/test";
import { ADMIN, API, SOS_INCIDENT, TICKETS, fakeSettings, fakeTripServer, signIn, type Incident } from "./live-fake";

/** Job 19 (owner 2026-12-22): my support chats as tabs at the bottom of every page, with a small window to answer in. */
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

test("tabs: only my chats, with the number of new messages, on every page", async ({ page }) => {
  await start(page);
  await expect(page.getByTestId("chat-dock").getByRole("listitem")).toHaveText(["Rider · Charged twice", "Driver · Lost phone2"]);
  await menu(page, "Riders");
  await expect(page.getByRole("heading", { level: 1, name: "Riders" })).toBeVisible();
  await expect(tab(page, "TKB")).toBeVisible();
});

test("an answer in the window goes to that chat only; the number goes away when I have seen the messages", async ({ page }) => {
  const { state, posts, changed } = await start(page);
  await openTab(page, "TKB");
  await expect(pop(page)).toContainText("Hello?");
  await box(page).fill("Thank you, I tell the rider.");
  await pop(page).getByRole("button", { name: "Send", exact: true }).click();
  await expect(box(page)).toHaveValue("");
  expect(posts()).toEqual(['TKB/reply {"text":"Thank you, I tell the rider.","status":"pending"}']);
  await pop(page).getByRole("button", { name: "Put the chat down" }).click();
  await expect(tab(page, "TKB").locator(".chat-unread")).toHaveCount(0);
  // The person writes again while the chat is down: the number is back.
  const row = state.tickets.find((t) => t["ticketId"] === "TKB")!;
  (row["messages"] as unknown[]).push(says("b9", "driver", "Good."));
  Object.assign(row, { status: "open", unreadForAdmin: true });
  changed("TKB");
  await expect(tab(page, "TKB").locator(".chat-unread")).toHaveText("1", { timeout: 15_000 });
});

test("put down: still mine, nothing sent, the half-typed text stays with its own chat, also in the full conversation", async ({ page }) => {
  const { posts } = await start(page);
  await openTab(page, "TKA");
  await box(page).fill("Half a sen");
  await openTab(page, "TKB");
  await expect(box(page)).toHaveValue("");
  await pop(page).getByRole("button", { name: "Put the chat down" }).click();
  await expect(pop(page)).toHaveCount(0);
  await menu(page, "Riders");
  await openTab(page, "TKA");
  await expect(box(page)).toHaveValue("Half a sen");
  // The window is the full conversation: no link to a second one. The Support page opens the same window, same words.
  await expect(pop(page).getByRole("link", { name: "Open the full conversation" })).toHaveCount(0);
  await pop(page).getByRole("button", { name: "Put the chat down" }).click();
  await menu(page, "Support");
  await expect(pop(page)).toHaveCount(0);
  // FREE is first in the list: the row must open Anna's ticket, not the first one.
  await page.getByTestId("live-ticket-list").getByRole("button", { name: /Charged twice/ }).click();
  await expect(pop(page).getByTestId("chat-subject")).toHaveText("Charged twice");
  await expect(box(page)).toHaveValue("Half a sen");
  expect(posts()).toEqual([]);
});

test("X leaves the chat: from the tab and from the window", async ({ page }) => {
  const { posts } = await start(page);
  await tab(page, "TKB").getByRole("button", { name: "Leave chat: Lost phone" }).click();
  await expect(tab(page, "TKB")).toHaveCount(0);
  await openTab(page, "TKA");
  await pop(page).getByRole("button", { name: "Tools" }).click();
  await pop(page).getByRole("button", { name: "Leave ticket" }).click();
  await expect(page.getByTestId("chat-dock")).toHaveCount(0);
  expect(posts()).toEqual(["TKB/leave {}", "TKA/leave {}"]);
});

test("the name opens the person's page and the window stays open", async ({ page }) => {
  await start(page);
  await openTab(page, "TKA");
  await pop(page).getByRole("link", { name: "Rider R501" }).click();
  await expect(page).toHaveURL(/\/riders\/R501/);
  await expect(pop(page)).toContainText("I paid twice.");
});

test("a Super admin takes the chat over while I write: the window closes and says who has it, nothing is sent", async ({ page }) => {
  const { state, posts, changed } = await start(page, undefined, { admin: { role: "support", permissions: [...ADMIN.permissions, "support.reply"] } } as never);
  await openTab(page, "TKA");
  await box(page).fill("My half answer");
  state.tickets.find((t) => t["ticketId"] === "TKA")!["assignedTo"] = { adminId: "A2", name: "Erik" };
  changed("TKA");
  await expect(page.getByTestId("chat-held")).toHaveText("Erik is on it", { timeout: 15_000 });
  await expect(pop(page)).toHaveCount(0);
  expect(posts()).toEqual([]);
});

test("the server refuses an answer: the words stay and the reason shows", async ({ page }) => {
  await start(page);
  await page.route(`${API}/api/v1/admin/tickets/TKA/reply`, (route) => route.fulfill({ status: 409, headers: { "access-control-allow-origin": "*", "content-type": "application/json" }, body: JSON.stringify({ code: "conflict", reason: "ticket_claimed", message: "Another admin works on it.", requestId: "r1", retryable: false }) }));
  await openTab(page, "TKA");
  await box(page).fill("Keep me");
  await pop(page).getByRole("button", { name: "Send", exact: true }).click();
  await expect(pop(page)).toContainText("Another admin works on this ticket."); // question 45: the panel's words
  await expect(box(page)).toHaveValue("Keep me");
});

test("no tabs without the right to answer", async ({ page }) => {
  const { state } = await start(page, undefined, { admin: { permissions: ADMIN.permissions } });
  await page.waitForTimeout(500);
  await expect(page.getByTestId("chat-dock")).toHaveCount(0);
  expect(state.calls.filter((c) => c.path === "/api/v1/admin/tickets").length).toBe(0);
});

test("leaving fails: the reason shows inside the open window, above the answer box, and the chat stays mine", async ({ page }) => {
  await start(page);
  for (const id of ["TKA", "TKB"]) await page.route(`${API}/api/v1/admin/tickets/${id}/leave`, (route) => route.fulfill({ status: 409, headers: { "access-control-allow-origin": "*", "content-type": "application/json" }, body: JSON.stringify({ code: "conflict", reason: "ticket_not_yours", message: "This chat cannot be left now.", requestId: "r1", retryable: false }) }));
  await openTab(page, "TKA");
  await box(page).fill("Keep me");
  await pop(page).getByRole("button", { name: "Tools" }).click();
  await pop(page).getByRole("button", { name: "Leave ticket" }).click();
  const failed = pop(page).getByTestId("chat-leave-error");
  await expect(failed).toContainText("Only the admin who works on this ticket can leave it."); // question 45: the panel's words
  const [reason, field] = [(await failed.boundingBox())!, (await box(page).boundingBox())!];
  expect(reason.y + reason.height).toBeLessThanOrEqual(field.y);
  await expect(box(page)).toHaveValue("Keep me");
  // Another chat's tab while this window is open: the same place, with that chat's name.
  await tab(page, "TKB").getByRole("button", { name: "Leave chat: Lost phone" }).click();
  await expect(failed).toContainText("Lost phone: Only the admin who works on this ticket can leave it.");
  await expect(page.getByTestId("chat-dock-error")).toHaveCount(0);
  // With no window open it shows above the tabs.
  await pop(page).getByRole("button", { name: "Put the chat down" }).click();
  await tab(page, "TKB").getByRole("button", { name: "Leave chat: Lost phone" }).click();
  await expect(page.getByTestId("chat-dock-error")).toContainText("Lost phone: Only the admin who works on this ticket can leave it.");
});

// The bars that ask to publish: Pricing's at the bottom, Dispatch's sticky one at the top (its right end holds the button).
for (const place of [{ name: "Pricing", path: "/pricing?scope=all,standard-SE&zone=standard-SE&tab=fees", bar: ".draft-bar" }, { name: "Dispatch", path: "/dispatch?zone=Z002", bar: ".dx-publish.has-changes" }]) {
  test(`${place.name} with an unpublished change, 1280 x 600, chat window open: Publish can be clicked`, async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 600 });
    await start(page, undefined, { admin: { permissions: [...ALL.admin.permissions, "settings.read", "settings.edit", "settings.publish"] } });
    await fakeSettings(page);
    await page.goto(place.path);
    const field = place.name === "Dispatch" ? page.getByRole("region", { name: "Rider raise limit" }).getByLabel("Rider raise limit") : page.locator(".page input[type=number]:enabled, .page input[inputmode=decimal]:enabled, .page input[inputmode=numeric]:enabled").first();
    await field.fill("2.5");
    await field.press("Tab");
    await expect(page.locator(place.bar)).toBeVisible();
    await openTab(page, "TKA");
    await expect(pop(page)).toContainText("I am checking it.");
    if (process.env["SHOTS"]) await page.screenshot({ path: `${process.env["SHOTS"]}/publish-${place.name}.png` });
    if (place.name === "Dispatch") {
      // As a person does: scroll until the bar stands under the page's top bar (64 px). It must fit above the window.
      await page.locator(place.bar).evaluate((el) => { window.scrollTo(0, 0); window.scrollTo(0, Math.max(0, el.getBoundingClientRect().top - 76)); });
      const [bar, win] = [(await page.locator(place.bar).boundingBox())!, (await pop(page).boundingBox())!];
      expect(bar.y).toBeGreaterThanOrEqual(64);
      expect(bar.y + bar.height).toBeLessThanOrEqual(win.y);
    }
    if (place.name === "Pricing") {
      // The bar lies at the bottom: the tabs stand above it, on a computer and on a phone.
      for (const size of [{ width: 1280, height: 600 }, { width: 390, height: 844 }]) {
        await page.setViewportSize(size);
        const [low, tabs, win] = [(await page.locator(place.bar).boundingBox())!, (await page.locator(".chat-tabs").boundingBox())!, (await pop(page).boundingBox())!];
        expect(tabs.y + tabs.height).toBeLessThanOrEqual(low.y);
        expect(win.y).toBeGreaterThanOrEqual(64);
      }
      await page.setViewportSize({ width: 1280, height: 600 });
    }
    await page.locator(place.bar).getByRole("button", { name: /^Publish/ }).last().click({ timeout: 5000 });
    await expect(page.locator(".modal.open")).toBeVisible();
  });
}

for (const size of [{ width: 1280, height: 720 }, { width: 390, height: 844 }]) {
  test(`${size.width} px: tabs and window never cover the SOS alarm or its sound box, and stay on the screen`, async ({ page }) => {
    await page.setViewportSize(size);
    const init = { ...ALL, incidents: [{ ...SOS_INCIDENT }] as Incident[] };
    await start(page, undefined, init);
    // The sound box shows in a tab nobody has clicked in yet: the same session in a new tab (as live-safety.spec.ts).
    const session = await page.evaluate(() => sessionStorage.getItem("movera-admin-live-session"));
    const fresh = await page.context().newPage();
    await fresh.setViewportSize(size);
    await fakeTripServer(fresh, { ...init, tickets: [FREE(), ANNA(), BERTIL()] });
    await fresh.addInitScript((value) => {
      if (value) sessionStorage.setItem("movera-admin-live-session", value);
      Object.defineProperty(navigator, "userActivation", { configurable: true, value: { hasBeenActive: false, isActive: false } });
    }, session);
    await fresh.goto("/");
    const ring = fresh.locator(".incident-ring").first();
    const sound = fresh.locator(".incident-sound");
    const tabs = fresh.locator(".chat-tabs");
    await expect(ring).toBeVisible();
    await expect(sound).toBeVisible();
    await expect(tab(fresh, "TKB").locator(".chat-unread")).toHaveText("2");
    // What a finger or the mouse would hit in the middle of a control must be that control.
    const hit = (selector: string) => fresh.locator(selector).first().evaluate((el) => { const r = el.getBoundingClientRect(); const top = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); return Boolean(top && (el === top || el.contains(top))); });
    const inside = async (locator: Locator) => { const b = (await locator.boundingBox())!; expect(b.x).toBeGreaterThanOrEqual(0); expect(b.y).toBeGreaterThanOrEqual(0); expect(b.x + b.width).toBeLessThanOrEqual(size.width); expect(b.y + b.height).toBeLessThanOrEqual(size.height); return b; };
    const soundBox = await inside(sound);
    const above = await inside(tabs);
    expect(above.y + above.height).toBeLessThanOrEqual(soundBox.y);
    expect(await hit(".incident-sound .dash-btn")).toBe(true);
    // The longest text (French) may take more lines: still free.
    const longest = await sound.evaluate((el) => { const p = el as HTMLElement; const old = p.innerHTML; const b = p.querySelector("button")!; b.previousSibling!.textContent = " Le navigateur ne joue l’alarme SOS qu’après votre accord. "; b.textContent = "Activer le son de l'alarme"; const top = p.getBoundingClientRect().y; p.innerHTML = old; return top; });
    expect(above.y + above.height).toBeLessThanOrEqual(longest);
    if (process.env["SHOTS"]) await fresh.screenshot({ path: `${process.env["SHOTS"]}/sos-${size.width}.png` });
    await sound.getByRole("button").click();
    await expect(sound).toHaveCount(0);
    const low = await inside(tabs);
    expect(Math.round(low.y + low.height)).toBe(size.height);
    await openTab(fresh, "TKA");
    await expect(pop(fresh)).toContainText("I am checking it.");
    const win = await inside(pop(fresh));
    expect(win.y + win.height).toBeLessThanOrEqual(low.y + 1);
    expect(await hit(".incident-ring .dash-btn")).toBe(true);
    expect(await fresh.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    // The worst case: the window is open while the sound box still shows (the test's own click is kept from the page's
    // "somebody clicked" check). Both alarm buttons are really clicked.
    await fresh.goto("/");
    await expect(sound).toBeVisible();
    await fresh.evaluate(() => document.body.addEventListener("click", (event) => { if ((event.target as Element).closest(".chat-dock")) event.stopPropagation(); }));
    await openTab(fresh, "TKA");
    await expect(pop(fresh)).toContainText("I am checking it.");
    await expect(sound).toBeVisible();
    await inside(pop(fresh));
    if (process.env["SHOTS"]) await fresh.screenshot({ path: `${process.env["SHOTS"]}/worst-${size.width}.png` });
    await sound.getByRole("button", { name: "Turn on alarm sound" }).click({ timeout: 5000 });
    await expect(sound).toHaveCount(0);
    await expect(pop(fresh)).toBeVisible();
    await ring.getByRole("link", { name: "Open the case" }).click({ timeout: 5000 });
    await expect(fresh).toHaveURL(/\/incidents\?case=/);
    if (process.env["SHOTS"]) await fresh.screenshot({ path: `${process.env["SHOTS"]}/open-${size.width}.png` });
  });
}
