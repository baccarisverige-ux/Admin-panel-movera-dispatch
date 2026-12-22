import { expect, test, type Page } from "@playwright/test";
import { ADMIN, API, TICKETS, fakeTripServer, signIn, type TripState } from "./live-fake";

/**
 * Job 19 F1 (Admin › Support): an answer written for one person must never go to another person's ticket. The open
 * ticket stays open and what is typed belongs to its own ticket. The list refreshes the way it does live: the
 * server's ticket.changed event on GET /admin/events. Tests 1 to 6 and 8 to 11 were red before the fix, the controls green.
 */
const ALL = { admin: { permissions: [...ADMIN.permissions, "support.reply"] } };
const ticket = (id: string, subject: string, extra: Record<string, unknown> = {}) => ({ ...TICKETS[0], ticketId: id, tripId: undefined, subject, feedback: undefined, ...extra });
const A = ticket("TKA", "Anna: charged twice");
const B = ticket("TKB", "Bertil: lost my bag", { openedBy: "driver", riderId: undefined, driverId: "D1001" });
const SECRET = "Hello Anna, your refund of 200 kr is on its way.";

async function open(page: Page, tickets: Record<string, unknown>[]) {
  // Own copies: a test changes its tickets, and the next test in this worker must start clean.
  const state = await fakeTripServer(page, { ...ALL, tickets: tickets.map((t) => ({ ...t })) });
  const queue: { sequence: number; type: string; entityId: string }[] = [];
  let sequence = 100;
  await page.route(`${API}/api/v1/admin/events**`, async (route) => {
    const items = queue.splice(0).map((e) => ({ ...e, zoneId: "Z001", occurredAt: "2026-10-27T10:00:00Z", serverTime: "2026-10-27T10:00:00Z" }));
    await route.fulfill({ status: 200, headers: { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-expose-headers": "*", "content-type": "text/event-stream" }, body: `: open\n\n${items.map((e) => `id: ${e.sequence}\ndata: ${JSON.stringify(e)}\n\n`).join("")}` });
  });
  await signIn(page);
  await page.goto("/support");
  await expect(page.getByTestId("live-ticket")).toBeVisible();
  const changed = (id: string) => queue.push({ sequence: ++sequence, type: "ticket.changed", entityId: id });
  return { state, changed };
}
const sentTo = (state: TripState) => state.calls.filter((c) => c.method === "POST" && c.path.endsWith("/reply")).map((c) => `${c.path.split("/").at(-2)}: ${String((c.body as { text: string }).text)}`);
const list = (page: Page) => page.getByTestId("live-ticket-list");
const answer = (page: Page) => page.getByTestId("live-ticket").getByLabel("Answer", { exact: true });
const country = (page: Page, name: string) => page.locator(".country-switch:visible").getByRole("radio", { name }).click();
const send = async (page: Page) => {
  const button = page.getByTestId("live-ticket").getByRole("button", { name: "Send answer" });
  await button.click();
  await page.waitForTimeout(500);
};

test("1. nothing clicked, first ticket open: a new ticket comes in first while I write", async ({ page }) => {
  const { state, changed } = await open(page, [A]);
  await answer(page).fill(SECRET);
  state.tickets.unshift({ ...B });
  changed("TKB");
  await expect(list(page)).toContainText("Bertil", { timeout: 15_000 });
  await page.waitForTimeout(300);
  await send(page);
  expect(sentTo(state)).toEqual([`TKA: ${SECRET}`]);
});

test("2. I clicked Anna's ticket; a colleague takes it and it leaves my filtered list while I write", async ({ page }) => {
  const { state, changed } = await open(page, [B, A]);
  // The fake answers every filter alike; "Nobody yet" must leave out what somebody holds, as the server does.
  await page.route(`${API}/api/v1/admin/tickets?**`, async (route) => {
    const none = new URL(route.request().url()).searchParams.get("assignedTo") === "none";
    await route.fulfill({ status: 200, headers: { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "content-type": "application/json" }, body: JSON.stringify({ items: state.tickets.filter((t) => !none || !t["assignedTo"]), nextCursor: null }) });
  });
  await page.getByLabel("Who works on it").selectOption("none");
  await list(page).getByRole("button", { name: /Anna/ }).click();
  await expect(page.getByTestId("live-ticket").getByRole("heading", { level: 3 })).toContainText("Anna");
  await answer(page).fill(SECRET);
  state.tickets.find((t) => t["ticketId"] === "TKA")!["assignedTo"] = { adminId: "A2", name: "Erik" };
  changed("TKA");
  await expect(list(page)).not.toContainText("Anna", { timeout: 15_000 });
  await page.waitForTimeout(300);
  await expect(page.getByTestId("live-ticket-gone")).toHaveText("This ticket is no longer in this list.");
  await expect(page.getByTestId("live-ticket").getByRole("heading", { level: 3 })).toContainText("Anna");
  // The colleague holds it now: my answer is stopped, my words stay, and Bertil gets nothing.
  await expect(page.getByTestId("live-ticket-others")).toContainText("Erik");
  await expect(page.getByTestId("live-ticket").getByRole("button", { name: "Send answer" })).toBeDisabled();
  await expect(answer(page)).toHaveValue(SECRET);
  expect(sentTo(state)).toEqual([]);
});

test("3. I write to Anna, then click Bertil's ticket: Anna's text must not stand in his box", async ({ page }) => {
  await open(page, [A, B]);
  await list(page).getByRole("button", { name: /Anna/ }).click();
  await answer(page).fill(SECRET);
  await list(page).getByRole("button", { name: /Bertil/ }).click();
  await expect(page.getByTestId("live-ticket").getByRole("heading", { level: 3 })).toContainText("Bertil");
  await expect(answer(page)).toHaveValue("");
  // Back on Anna's ticket the words are still there.
  await list(page).getByRole("button", { name: /Anna/ }).click();
  await expect(answer(page)).toHaveValue(SECRET);
});

test("4. the private note and the reason also stay when I click another ticket", async ({ page }) => {
  await open(page, [A, B]);
  await list(page).getByRole("button", { name: /Anna/ }).click();
  await page.getByLabel("Private note").fill("Note about Anna");
  await page.getByLabel("Reason", { exact: true }).fill("Reason about Anna");
  await list(page).getByRole("button", { name: /Bertil/ }).click();
  await expect(page.getByTestId("live-ticket").getByRole("heading", { level: 3 })).toContainText("Bertil");
  await expect.soft(page.getByLabel("Private note")).toHaveValue("");
  await expect.soft(page.getByLabel("Reason", { exact: true })).toHaveValue("");
});

test("5. a rider's ticket opened by staff is not called Driver", async ({ page }) => {
  await open(page, [ticket("TKC", "Message from Movera Support", { openedBy: "admin" })]);
  await expect(list(page).getByRole("button", { name: /Message from Movera Support/ })).not.toContainText("Driver");
});

test("6. Hand to offers a colleague who has no ticket yet", async ({ page }) => {
  await open(page, [A]);
  // The server's own list of who may get tickets in the country: GET /admin/support/settings agents (here Erik Ek).
  await expect(page.getByLabel("Hand to")).toContainText("Erik", { timeout: 3000 });
});

for (const refused of [false, true]) {
  test(`8. a slow answer to Anna that ends (${refused ? "refused" : "sent"}) after I opened Bertil says so on Anna's ticket only`, async ({ page }) => {
    const { state } = await open(page, [A, B]);
    let release = () => {};
    const held = new Promise<void>((done) => { release = done; });
    await page.route(`${API}/api/v1/admin/tickets/TKA/reply`, async (route) => {
      if (route.request().method() !== "POST") return route.fallback();
      await held;
      return refused ? route.fulfill({ status: 409, headers: { "access-control-allow-origin": "*", "content-type": "application/json" }, body: JSON.stringify({ code: "conflict", message: "Another admin works on it.", requestId: "r-1", retryable: false }) }) : route.fallback();
    });
    await list(page).getByRole("button", { name: /Anna/ }).click();
    await answer(page).fill(SECRET);
    await page.getByTestId("live-ticket").getByRole("button", { name: "Send answer" }).click();
    await list(page).getByRole("button", { name: /Bertil/ }).click();
    const done = page.waitForResponse((r) => r.url().endsWith("/tickets/TKA/reply") && r.request().method() === "POST");
    release();
    await done;
    await page.waitForTimeout(500);
    const said = refused ? "Another admin works on it." : "Answer sent.";
    await expect(page.getByTestId("live-ticket").getByRole("heading", { level: 3 })).toContainText("Bertil");
    await expect(page.getByTestId("live-ticket")).not.toContainText(said);
    await list(page).getByRole("button", { name: /Anna/ }).click();
    await expect(page.getByTestId("live-ticket")).toContainText(said);
    await expect(answer(page)).toHaveValue(refused ? SECRET : "");
    expect(sentTo(state)).toEqual(refused ? [] : [`TKA: ${SECRET}`]);
  });
}

test("9. another country closes the ticket; the half-written text stays with it", async ({ page }) => {
  // Below 1280 px the country switch is in the "⋯" menu.
  await page.setViewportSize({ width: 1680, height: 900 });
  await open(page, [A]);
  await answer(page).fill(SECRET);
  await country(page, "France");
  // Anna's ticket is Swedish: it still exists, but the French list is empty.
  await expect(page.getByText("No tickets.")).toBeVisible();
  await page.waitForTimeout(500);
  await expect(page.getByTestId("live-ticket")).toHaveCount(0);
  await country(page, "Sweden");
  await expect(answer(page)).toHaveValue(SECRET);
});

test("10. a ticket that is not in the list and cannot be read shows the error, not an empty panel", async ({ page }) => {
  await open(page, [B]);
  await page.goto("/tickets/TKX");
  await expect(page.getByTestId("live-support")).toContainText("No such ticket.");
  await expect(page.getByTestId("live-ticket")).toHaveCount(0);
});

test("11. a link to one ticket (an alert, a person's page) opens that ticket, not the first of the list", async ({ page }) => {
  const { state } = await open(page, [B, A]);
  await page.goto("/tickets/TKA");
  await expect(page.getByTestId("live-ticket").getByRole("heading", { level: 3 })).toContainText("Anna");
  await answer(page).fill(SECRET);
  await send(page);
  expect(sentTo(state)).toEqual([`TKA: ${SECRET}`]);
});

test("control a: nothing changes: the answer goes to Anna", async ({ page }) => {
  const { state } = await open(page, [A, B]);
  await answer(page).fill(SECRET);
  await send(page);
  expect(sentTo(state)).toEqual([`TKA: ${SECRET}`]);
});

test("control b: Anna's ticket clicked, a new ticket comes in first: the answer still goes to Anna", async ({ page }) => {
  const { state, changed } = await open(page, [A]);
  await list(page).getByRole("button", { name: /Anna/ }).click();
  await answer(page).fill(SECRET);
  state.tickets.unshift({ ...B });
  changed("TKB");
  await expect(list(page)).toContainText("Bertil", { timeout: 15_000 });
  await send(page);
  expect(sentTo(state)).toEqual([`TKA: ${SECRET}`]);
});

test("7. a filter opens its own first ticket while I have chosen nothing", async ({ page }) => {
  const { state } = await open(page, [A]);
  state.tickets.splice(0, 1, { ...B });
  await page.getByLabel("Status").first().selectOption("open");
  await expect(page.getByTestId("live-ticket").getByRole("heading", { level: 3 })).toContainText("Bertil");
  await expect(page.getByTestId("live-ticket-gone")).toHaveCount(0);
});
