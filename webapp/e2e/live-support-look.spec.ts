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
  { ...base, ticketId: "TA", subject: "Priset stämmer inte", category: "payment", status: "open", person: { firstName: "Anna" }, unreadForAdmin: true, unreadCountForAdmin: 1, trip: { tripId: "T2001", startsAt: "2026-10-25T08:00:00Z", zoneId: "Z001" }, lastMessage: { messageId: "M9", from: "rider", text: "The price is not right", at: "2026-10-26T09:00:00Z" }, ...at("2026-10-26T09:00:00Z") },
  { ...base, ticketId: "TK", tripId: undefined, subject: "Phone", category: "lost_item", status: "pending", stage: "ongoing", openedBy: "driver", riderId: undefined, driverId: "D1001", person: { firstName: "Karim" }, late: { reply: true }, lastMessage: { messageId: "M8", from: "support", text: "We will call you", at: "2026-10-26T08:00:00Z" }, ...at("2026-10-26T08:00:00Z") },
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
const talk = (page: Page) => page.getByTestId("chat-pop");
const side = (page: Page, name: "Riders" | "Drivers") => page.getByRole("group", { name: "Who wrote" }).getByRole("button", { name }).click();
const openChat = async (page: Page, name = "Anna") => { await row(page, name).getByRole("button").click(); await expect(talk(page)).toBeVisible(); };
const send = (page: Page) => talk(page).getByRole("button", { name: /send$/i });
const posts = (state: { calls: { method: string; path: string; body?: unknown }[] }) => state.calls.filter((c) => c.method === "POST" && c.path.includes("/tickets/")).map((c) => `${c.path.split("/tickets/")[1]} ${JSON.stringify(c.body)}`);
const PHONE = { width: 390, height: 844 };

test("list: four chips; each asks the server for its stage (solved and closed are one state for the staff), in the server's order", async ({ page }) => {
  const state = await open(page);
  const chips = page.getByRole("group", { name: "Status" });
  await expect(chips.getByRole("button")).toHaveText(["All", "New", "Ongoing", "Closed"]);
  await expect(chips.getByRole("button", { name: "All" })).toHaveAttribute("aria-pressed", "true");
  await expect(list(page).locator("li b.sp-name")).toHaveText(["Anna", "Sofia", "Lina"]);
  await side(page, "Drivers");
  await expect(list(page).locator("li b.sp-name")).toHaveText(["Karim"]);
  for (const [name, code] of [["New", "new"], ["Ongoing", "ongoing"], ["Closed", "closed"]] as const) {
    await chips.getByRole("button", { name }).click();
    await expect.poll(() => state.calls.some((call) => call.path.includes("/admin/tickets?") && call.path.includes(`stage=${code}`))).toBe(true);
  }
});

test("list: name, topic, last words and who wrote them, unread count, late, ride and state", async ({ page }) => {
  await open(page);
  await expect(row(page, "Anna")).toContainText("Payment");
  await expect(row(page, "Anna")).toContainText("The price is not right");
  await expect(row(page, "Anna").getByTestId("ticket-unread")).toHaveText("1");
  await expect(row(page, "Anna").getByTestId("ticket-ride-chip")).toHaveText("Ride · Sun 25 Oct · 09:00");
  await expect(row(page, "Anna").getByTestId("ticket-state")).toHaveText("New");
  await side(page, "Drivers");
  await expect(row(page, "Karim")).toContainText("Lost item");
  await expect(row(page, "Karim")).toContainText("Support: We will call you");
  await expect(row(page, "Karim")).toContainText("Late");
  await expect(row(page, "Karim").getByTestId("ticket-state")).toHaveText("Ongoing");
  await expect(row(page, "Karim").getByTestId("ticket-ride-chip")).toHaveCount(0);
  await side(page, "Riders");
  await expect(row(page, "Sofia")).toContainText("Erik: Done");
  await expect(row(page, "Sofia").getByTestId("ticket-unread")).toHaveCount(0);
  // The server sent no last words: the subject, and nothing made up.
  await expect(row(page, "Lina")).toContainText("Speed");
  await expect(row(page, "Lina").getByTestId("ticket-state")).toHaveText("Closed");
});

test("list and chat: the state is the server's stage: a new message never turns Ongoing back into New; solved is Closed", async ({ page }) => {
  await open(page, { tickets: [{ ...ROWS[0], status: "open", stage: "ongoing" }, ROWS[2]] });
  await expect(row(page, "Anna").getByTestId("ticket-state")).toHaveText("Ongoing");
  await expect(row(page, "Sofia").getByTestId("ticket-state")).toHaveText("Closed");
  await openChat(page, "Sofia");
  await expect(talk(page).getByTestId("chat-state")).toHaveText("Closed");
});

test("an erased account says so in the list and in the chat; no made-up name", async ({ page }) => {
  await open(page, { tickets: [{ ...ROWS[2], person: undefined, personErased: true }] });
  await expect(list(page).locator("b.sp-name")).toHaveText("Account erased");
  await openChat(page, "Account erased");
  await expect(talk(page).locator("h3")).toContainText("Account erased");
  await expect(talk(page).locator("h3").getByRole("link")).toHaveCount(0);
  await expect(talk(page).locator("header")).not.toContainText("R501");
});

test("list: a ride without its time in the row, and unread without a count, say only what is known", async ({ page }) => {
  await open(page, { tickets: [{ ...ROWS[0], trip: undefined, unreadCountForAdmin: undefined }] });
  await expect(row(page, "Anna").getByTestId("ticket-ride-chip")).toHaveText("Movera ride");
  await expect(row(page, "Anna").getByTestId("ticket-unread")).toHaveText("");
});

test("phone: a long last line is cut; the time and the unread number stay on the screen", async ({ page }) => {
  await open(page, { tickets: [{ ...ROWS[0], lastMessage: { messageId: "M9", from: "rider", text: "The price is not right and I have written this many times before today", at: "2026-10-26T09:00:00Z" } }] }, PHONE);
  const edge = (await list(page).boundingBox())!;
  for (const part of [row(page, "Anna").locator("time"), row(page, "Anna").getByTestId("ticket-unread")]) {
    const box = (await part.boundingBox())!;
    expect(box.x + box.width).toBeLessThanOrEqual(edge.x + edge.width);
  }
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
  await openChat(page);
  expect(await talk(page).boundingBox()).toEqual({ x: 0, y: 0, ...PHONE });
  await talk(page).getByRole("button", { name: "Put the chat down" }).click();
  await expect(list(page)).toBeVisible();
  await expect(talk(page)).toBeHidden();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test("conversation: name, state, topic, ride card, day lines, name and time under each bubble", async ({ page }) => {
  await open(page, { tickets: [{ ...ROWS[0], messages: [{ messageId: "M1", from: "rider", text: "The price is not right", at: "2026-10-25T09:00:00Z" }, { messageId: "M2", from: "support", text: "I look at it", at: "2026-10-26T09:05:00Z", adminName: "Nora" }] }] });
  await openChat(page);
  await expect(talk(page).locator("header")).toContainText("Anna");
  await expect(talk(page).locator("header")).toContainText("Ongoing");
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
  await openChat(page);
  // Under the messages stand only the field and the send button.
  await expect(talk(page).locator("footer").locator("button, select, input, textarea")).toHaveCount(2);
  await talk(page).getByRole("button", { name: "Tools" }).click();
  for (const name of ["Leave ticket", "Assign", "Waiting for them", "Solve without a message", "Finish", "Open a safety case"]) await expect(talk(page).getByRole("button", { name, exact: true })).toBeVisible();
  for (const label of ["Hand to", "Ticket topic", "Reason", "Private note", "Ticket status after the answer"]) await expect(talk(page).getByLabel(label, { exact: true })).toBeVisible();
  await expect(talk(page).getByRole("group", { name: "Ready answers" }).getByRole("button", { name: /Hej/ })).toBeVisible();
  await expect(talk(page).getByTestId("ticket-close")).toBeVisible();
  await expect(talk(page).getByTestId("live-ticket-desk")).toBeVisible();
});

test("an answer that also closes or solves the ticket says so beside the send button", async ({ page }) => {
  await open(page);
  await openChat(page);
  await talk(page).getByRole("button", { name: "Tools" }).click();
  await talk(page).getByLabel("Ticket status after the answer").selectOption("closed");
  await talk(page).getByRole("button", { name: "Tools" }).click();
  await expect(talk(page).getByTestId("after-answer")).toHaveText("After the answer: Closed");
});

const refuse = (page: Page, path: string, status: number, body: Record<string, unknown>) => page.route(`**/api/v1/admin/${path}`, (route) => (route.request().method() === "OPTIONS" ? route.fallback() : route.fulfill({ status, headers: { "access-control-allow-origin": "*", "content-type": "application/json" }, body: JSON.stringify({ message: "No.", requestId: "r1", retryable: false, ...body }) })));

test("two quick touches send one answer", async ({ page }) => {
  const state = await open(page);
  await openChat(page);
  await talk(page).getByLabel("Write an answer").fill("I look at it");
  await send(page).evaluate((button: HTMLElement) => { button.click(); button.click(); });
  await expect(talk(page).getByLabel("Write an answer")).toHaveValue("");
  await page.waitForTimeout(400);
  expect(posts(state)).toEqual(["TA/claim {}", 'TA/reply {"text":"I look at it","status":"pending"}']);
});

test("an answer that did not go out keeps the words", async ({ page }) => {
  await open(page);
  await openChat(page);
  await refuse(page, "tickets/TA/reply", 500, { code: "internal" });
  await talk(page).getByLabel("Write an answer").fill("I look at it");
  await send(page).click();
  await expect(talk(page).getByRole("alert")).toBeVisible();
  await expect(talk(page).getByLabel("Write an answer")).toHaveValue("I look at it");
});

test("Close without words says what is missing and sends nothing", async ({ page }) => {
  const state = await open(page);
  await openChat(page);
  await talk(page).getByTestId("ticket-close").click();
  await expect(talk(page)).toContainText("Write a last answer first.");
  expect(posts(state)).toEqual(["TA/claim {}"]);
});

const details = async (page: Page) => {
  await openChat(page);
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
  await expect(talk(page).getByLabel("Write an answer")).toBeVisible();
});

test("view ride: a part this role cannot be given yet says Not available yet, is not asked for, and never reads as none", async ({ page }) => {
  const state = await open(page);
  const ride = await details(page);
  for (const part of ["ride-incidents", "ride-cleaning", "ride-reviews", "ride-history"]) {
    await expect(ride.getByTestId(part)).toContainText("Not available yet");
    await expect(ride.getByTestId(part)).not.toContainText(/none|\b0\b/i);
  }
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
  await refuse(page, "trips/T2001/calls", 403, { code: "forbidden" });
  await refuse(page, "trips/T2001/notes", 500, { code: "internal" });
}

/** GET /admin/tickets/{ticketId}/context (contract v0.18.306), as the server sends it. */
const NONE = { state: "none" };
const CONTEXT_RIDE = {
  state: "present", tripId: "T2001", status: "completed",
  safetyCases: { state: "present", items: [{ incidentId: "inc_7", kind: "sos", status: "open", at: "2026-10-25T08:10:00Z", raisedBy: "rider" }] },
  rideChecks: { state: "present", items: [{ checkId: "rc1", trigger: "long_stop", at: "2026-10-25T08:12:00Z", answer: "need_help", side: "rider" }] },
  refunds: { state: "not_readable", why: "no_right" }, cleaningClaim: { state: "not_readable", why: "failed" },
  reviews: { state: "present", items: [{ from: "rider", stars: 2, comment: "Too fast", hidden: false, at: "2026-10-25T08:40:00Z" }] },
  flag: NONE, notes: NONE,
  earlierDrivers: { state: "present", items: [{ driverId: "D9", firstName: "Omar", tookAt: "2026-10-25T08:00:10Z", leftAt: "2026-10-25T08:01:00Z" }, { driverId: "D8", erased: true }] },
  routeChanges: { state: "present", items: [{ changeId: "ch1", status: "accepted", askedAt: "2026-10-25T08:15:00Z", dropoff: { address: "Arlanda Terminal 5" }, stops: [], difference: { amountMinor: 4000, currency: "SEK" } }] },
  driven: { state: "not_readable", why: "not_kept", minutes: 31 },
};
const giveContext = (page: Page, status: number, ride: unknown) => page.route("**/api/v1/admin/tickets/*/context", (route) => route.fulfill({ status, headers: { "access-control-allow-origin": "*", "content-type": "application/json" }, body: JSON.stringify(status === 200 ? { ticketId: "TK1", at: "2026-10-26T10:00:00Z", ride, rider: NONE, driver: NONE } : { code: "forbidden", message: "No", requestId: "r-1", retryable: false }) }));

test("view ride: the server's read beside the ticket fills the parts, for a normal admin too; each part says its own state", async ({ page }) => {
  await open(page, { admin: { role: "support", permissions: PERMISSIONS } });
  await giveContext(page, 200, CONTEXT_RIDE);
  const ride = await details(page);
  await expect(ride.locator("section").first().getByRole("heading")).toHaveText("Safety");
  await expect(ride.getByTestId("ride-incidents")).toContainText("Open");
  await expect(ride.getByTestId("ride-checks")).toContainText("Needs help");
  await expect(ride.getByTestId("ride-cleaning")).toContainText("Could not be read");
  await expect(ride.getByTestId("ride-refunds")).toContainText("You cannot see this");
  await expect(ride.getByTestId("ride-reviews")).toContainText("Too fast");
  await expect(ride.getByTestId("ride-earlier-drivers")).toContainText("Omar");
  await expect(ride.getByTestId("ride-earlier-drivers")).toContainText("Account erased");
  await expect(ride.getByTestId("ride-route-changes")).toContainText("40,00 kr");
  await expect(ride.getByTestId("ride-driven")).toContainText("No longer kept");
  await expect(ride.getByTestId("ride-driven")).toContainText("31 min");
});

test("view ride: a refused read says so in every part, never none", async ({ page }) => {
  await open(page, { admin: { role: "support", permissions: PERMISSIONS } });
  await giveContext(page, 403, null);
  const ride = await details(page);
  for (const part of ["ride-incidents", "ride-cleaning", "ride-reviews", "ride-driven"]) await expect(ride.getByTestId(part)).toContainText("You cannot see this");
});

test("view ride: messages only after Show messages; the rider's PIN and phone numbers never show", async ({ page }) => {
  const state = await open(page, { trips: [{ ...COMPLETED_TRIP, rider: { firstName: "Anna", phone: "+46702220002" }, pinRequired: true, pickupPin: "4821", pinVerified: true }] });
  await page.route("**/api/v1/trips/T2001/messages**", (route) => (route.request().method() === "GET" ? (state.calls.push({ method: "GET", path: "trip-messages", headers: {}, body: null }), route.fulfill({ status: 200, headers: { "access-control-allow-origin": "*", "content-type": "application/json" }, body: JSON.stringify({ items: [{ messageId: "1", from: "rider", text: "I stand by the door", at: "2026-10-25T08:05:00Z" }], nextCursor: null }) })) : route.fallback()));
  const ride = await details(page);
  await page.waitForTimeout(400);
  expect(state.calls.some((call) => call.path === "trip-messages")).toBe(false);
  await ride.getByRole("button", { name: "Show messages" }).click();
  await expect(ride.getByTestId("ride-messages")).toContainText("I stand by the door");
  await expect(ride).not.toContainText("4821");
  await expect(ride).not.toContainText("+46");
});

test("view ride on a phone: a full page, nothing wider than the screen", async ({ page }) => {
  await open(page, {}, PHONE);
  const ride = await details(page);
  await expect(ride).toContainText("T2001");
  expect(await ride.evaluate((node) => [...node.querySelectorAll("*")].filter((one) => one.getBoundingClientRect().right > innerWidth + 1 && !one.closest(".op-map")).length)).toBe(0);
});
