import { expect, test, type Page } from "@playwright/test";
import { COMPLETED_TRIP, TICKETS, fakeTripServer, signIn } from "./live-fake";

/**
 * Admin › Support as a chat (the owner's approved picture, 2026-12-25): the list with chips and last words, the
 * conversation with its ride card, "View ride" with every detail. The server decides what the role may read: a refused
 * part says so, a part that could not be read says so, and neither ever shows 0 or "none".
 */
const PERMISSIONS = ["overview.read", "trips.read", "trips.annotate", "riders.read", "riders.viewSensitive", "support.reply"];
const base = { ...TICKETS[0], feedback: undefined };
const at = (iso: string) => ({ createdAt: iso, updatedAt: iso, lastMessageAt: iso });
const ROWS = [
  { ...base, ticketId: "TA", subject: "Priset stämmer inte", category: "payment", status: "open", person: { firstName: "Anna" }, unreadForAdmin: true, unreadCount: 1, trip: { tripId: "T2001", startsAt: "2026-10-25T08:00:00Z", zoneId: "Z001" }, lastMessage: { messageId: "M9", from: "rider", text: "The price is not right", at: "2026-10-26T09:00:00Z" }, ...at("2026-10-26T09:00:00Z") },
  { ...base, ticketId: "TK", tripId: undefined, subject: "Phone", category: "lost_item", status: "pending", openedBy: "driver", riderId: undefined, driverId: "D1001", person: { firstName: "Karim" }, late: { reply: true }, lastMessage: { messageId: "M8", from: "support", text: "We will call you", at: "2026-10-26T08:00:00Z" }, ...at("2026-10-26T08:00:00Z") },
  { ...base, ticketId: "TS", tripId: undefined, subject: "Account", category: "account", status: "resolved", person: { firstName: "Sofia" }, lastMessage: { messageId: "M7", from: "support", adminName: "Erik", text: "Done", at: "2026-10-25T08:00:00Z" }, ...at("2026-10-25T08:00:00Z") },
  { ...base, ticketId: "TL", tripId: undefined, subject: "Speed", category: "safety", status: "closed", person: { firstName: "Lina" }, ...at("2026-10-24T08:00:00Z") },
];
const open = async (page: Page, init: Record<string, unknown> = {}, size = { width: 1280, height: 900 }) => {
  await page.setViewportSize(size);
  const state = await fakeTripServer(page, { admin: { role: "support", permissions: PERMISSIONS }, tickets: ROWS.map((t) => ({ ...t })), trips: [{ ...COMPLETED_TRIP, rider: { firstName: "Anna" }, driver: { ...COMPLETED_TRIP.driver, firstName: "Karim" } }], ...init } as never);
  await signIn(page);
  await page.goto("/support");
  await expect(page.getByTestId("live-ticket-list")).toBeVisible();
  return state;
};
const list = (page: Page) => page.getByTestId("live-ticket-list");
const row = (page: Page, name: string) => list(page).locator("li").filter({ hasText: name });
const talk = (page: Page) => page.getByTestId("live-ticket");
const PHONE = { width: 390, height: 844 };

test("list: five chips; each asks the server for its state, in the server's order", async ({ page }) => {
  const state = await open(page);
  const chips = page.getByRole("group", { name: "Status" });
  await expect(chips.getByRole("button")).toHaveText(["All", "New", "Ongoing", "Solved", "Closed"]);
  await expect(chips.getByRole("button", { name: "All" })).toHaveAttribute("aria-pressed", "true");
  await expect(list(page).locator("li b.sp-name")).toHaveText(["Anna", "Karim", "Sofia", "Lina"]);
  for (const [name, code] of [["New", "open"], ["Ongoing", "pending"], ["Solved", "resolved"], ["Closed", "closed"]] as const) {
    await chips.getByRole("button", { name }).click();
    await expect.poll(() => state.calls.some((call) => call.path.includes("/admin/tickets?") && call.path.includes(`status=${code}`))).toBe(true);
  }
});

test("list: name, side, topic, last words and who wrote them, unread count, late, ride and state", async ({ page }) => {
  await open(page);
  await expect(row(page, "Anna")).toContainText("Rider · Payment");
  await expect(row(page, "Anna")).toContainText("The price is not right");
  await expect(row(page, "Anna").getByTestId("ticket-unread")).toHaveText("1");
  await expect(row(page, "Anna").getByTestId("ticket-ride-chip")).toHaveText("Ride · Sun 25 Oct · 09:00");
  await expect(row(page, "Anna").getByTestId("ticket-state")).toHaveText("New");
  await expect(row(page, "Karim")).toContainText("Driver · Lost item");
  await expect(row(page, "Karim")).toContainText("Support: We will call you");
  await expect(row(page, "Karim")).toContainText("Late");
  await expect(row(page, "Karim").getByTestId("ticket-state")).toHaveText("Ongoing");
  await expect(row(page, "Karim").getByTestId("ticket-ride-chip")).toHaveCount(0);
  await expect(row(page, "Sofia")).toContainText("Erik: Done");
  await expect(row(page, "Sofia").getByTestId("ticket-unread")).toHaveCount(0);
  // The server sent no last words: the subject, and nothing made up.
  await expect(row(page, "Lina")).toContainText("Speed");
  await expect(row(page, "Lina").getByTestId("ticket-state")).toHaveText("Closed");
});

test("list: a ride without its time in the row, and unread without a count, say only what is known", async ({ page }) => {
  await open(page, { tickets: [{ ...ROWS[0], trip: undefined, unreadCount: undefined }] });
  await expect(row(page, "Anna").getByTestId("ticket-ride-chip")).toHaveText("Ride");
  await expect(row(page, "Anna").getByTestId("ticket-unread")).toHaveText("");
});

test("list: the other filters are behind Filters, none is lost", async ({ page }) => {
  const state = await open(page);
  await expect(page.getByLabel("Ticket origin")).toHaveCount(0);
  await page.getByRole("button", { name: "Filters", exact: true }).click();
  await page.getByLabel("Ticket origin").selectOption("movera");
  await expect.poll(() => state.calls.some((call) => call.path.includes("origin=movera"))).toBe(true);
  await page.getByLabel("Who works on it").selectOption("me");
  await expect.poll(() => state.calls.some((call) => call.path.includes("assignedTo=me"))).toBe(true);
  // A filter still on is said while the box is shut.
  await page.getByRole("button", { name: /^Filters/ }).click();
  await expect(page.getByRole("button", { name: "Filters · 2" })).toBeVisible();
});

test("phone: the list first, the conversation as a full page, back to the list", async ({ page }) => {
  await open(page, {}, PHONE);
  await expect(talk(page)).toBeHidden();
  await row(page, "Anna").getByRole("button").click();
  await expect(talk(page)).toBeVisible();
  await expect(list(page)).toBeHidden();
  await talk(page).getByRole("button", { name: "Back" }).click();
  await expect(list(page)).toBeVisible();
  await expect(talk(page)).toBeHidden();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test("conversation: name, state, topic, ride card, day lines, name and time under each bubble", async ({ page }) => {
  await open(page, { ticketMessages: [{ messageId: "M1", from: "rider", text: "The price is not right", at: "2026-10-25T09:00:00Z" }, { messageId: "M2", from: "support", text: "I look at it", at: "2026-10-26T09:05:00Z", adminName: "Nora" }] });
  await expect(talk(page).locator("header")).toContainText("Anna");
  await expect(talk(page).locator("header")).toContainText("New");
  await expect(talk(page).locator("header")).toContainText("Rider · Payment");
  const card = talk(page).getByTestId("ticket-ride");
  await expect(card).toContainText("Movera ride");
  await expect(card).toContainText("Completed");
  await expect(card).toContainText("Sun 25 Oct · 09:00");
  await expect(card).toContainText("Sergels torg 1, Stockholm");
  await expect(card).toContainText("520,00 kr · Card");
  await expect(talk(page).getByTestId("talk-day")).toHaveText(["Sunday 25 October", "Monday 26 October"]);
  await expect(talk(page).getByRole("list", { name: "Messages" })).toContainText("Anna · 10:00");
  await expect(talk(page).getByRole("list", { name: "Messages" })).toContainText("Nora · 10:05");
});

test("every function of the ticket page is still there, under Tools", async ({ page }) => {
  await open(page, { supportSettings: { country: "SE", replies: [{ id: "r1", lang: "sv", title: "Hej", text: "Hej!" }], topics: [], agents: [{ adminId: "A2", name: "Erik" }] } });
  await talk(page).getByRole("button", { name: "Tools" }).click();
  for (const name of ["Claim", "Assign", "Waiting for them", "Solve without a message", "Finish", "Open a safety case"]) await expect(talk(page).getByRole("button", { name, exact: true })).toBeVisible();
  for (const label of ["Hand to", "Ticket topic", "Reason", "Private note", "Ready reply", "Ticket status after the answer"]) await expect(talk(page).getByLabel(label, { exact: true })).toBeVisible();
  await expect(talk(page).getByTestId("ticket-close")).toBeVisible();
  await expect(talk(page).getByTestId("live-ticket-desk")).toBeVisible();
});

test("an answer that also closes or solves the ticket says so beside the send button", async ({ page }) => {
  await open(page);
  await talk(page).getByRole("button", { name: "Tools" }).click();
  await talk(page).getByLabel("Ticket status after the answer").selectOption("closed");
  await talk(page).getByRole("button", { name: "Tools" }).click();
  await expect(talk(page).getByTestId("after-answer")).toHaveText("After the answer: Closed");
});

const details = async (page: Page) => {
  await talk(page).getByTestId("ticket-ride").getByRole("button", { name: "View ride" }).click();
  await expect(page.getByTestId("ride-details")).toBeVisible();
  return page.getByTestId("ride-details");
};

test("view ride: places, people, prices and times, and the way to the trip page; no button that changes anything", async ({ page }) => {
  await open(page);
  const ride = await details(page);
  for (const text of ["T2001", "Completed", "Sergels torg 1, Stockholm", "Arlanda Terminal 5", "Anna", "Karim", "Volvo V90 · ABC 123", "520,00 kr", "416,00 kr", "Card", "09:00", "09:01"]) await expect(ride).toContainText(text);
  await expect(ride.getByRole("link", { name: "Open the trip page" })).toHaveAttribute("href", /\/trips\/T2001$/);
  await expect(ride.getByRole("button", { name: /refund|pay|cancel|resend|waive|unlock|flag|give/i })).toHaveCount(0);
  await ride.getByRole("button", { name: "Back" }).click();
  await expect(page.getByTestId("ride-details")).toHaveCount(0);
  await expect(talk(page).getByLabel("Answer", { exact: true })).toBeVisible();
});

test("view ride: what the role may not read says so, and is not asked for", async ({ page }) => {
  const state = await open(page);
  const ride = await details(page);
  for (const part of ["ride-incidents", "ride-cleaning", "ride-reviews", "ride-history"]) await expect(ride.getByTestId(part)).toContainText("You cannot see this");
  expect(state.calls.filter((call) => /admin\/(incidents\?|cleaning-claims|ratings|audit)/.test(call.path) && call.path.includes("T2001"))).toEqual([]);
  await expect(ride.getByTestId("ride-earlier-drivers")).toContainText("Not available yet");
});

test("view ride: a part the server refuses, and a part that could not be read, say so and never 0", async ({ page }) => {
  await openRefusing(page);
  const ride = await details(page);
  await expect(ride.getByTestId("ride-calls")).toContainText("You cannot see this");
  await expect(ride.getByTestId("ride-notes")).toContainText("Could not be read");
  await expect(ride.getByTestId("ride-notes")).not.toContainText("0");
});

/** The page, with a server that refuses the calls (403) and fails on the notes (500) of the ride. */
async function openRefusing(page: Page): Promise<void> {
  await open(page);
  for (const [part, status] of [["calls", 403], ["notes", 500]] as const) {
    await page.route(`**/api/v1/admin/trips/T2001/${part}`, (route) => (route.request().method() === "OPTIONS" ? route.fallback() : route.fulfill({ status, headers: { "access-control-allow-origin": "*", "content-type": "application/json" }, body: JSON.stringify({ code: status === 403 ? "forbidden" : "internal", message: "No.", requestId: "r1", retryable: false }) })));
  }
}
