import { expect, test, type Locator, type Page } from "@playwright/test";
import { ADMIN, OFFERS, COMPLETED_TRIP, TICKETS, fakeTripServer, signIn } from "./live-fake";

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
const side = (page: Page, name: "Riders" | "Drivers") => page.getByRole("group", { name: "Who wrote it" }).getByRole("button", { name }).click();
const openChat = async (page: Page, name = "Anna") => { await row(page, name).getByRole("button").click(); await expect(talk(page)).toBeVisible(); };
const send = (page: Page) => talk(page).getByRole("button", { name: /send$/i });
const posts = (state: { calls: { method: string; path: string; body?: unknown }[] }) => state.calls.filter((c) => c.method === "POST" && c.path.includes("/tickets/")).map((c) => `${c.path.split("/tickets/")[1]} ${JSON.stringify(c.body)}`);
const PHONE = { width: 390, height: 844 };

test("list: a message sent with a ride shows the rider's words, not the ride's lines; only the lines show as they are", async ({ page }) => {
  const lines = "Resetyp: Movera\nDatum och tid: I dag, 25 okt. · 09:00\nFrån: Sveavägen 1\nTill: Arlanda\nPris: 259,00 kr\nBetalning: Betala i bilen";
  const said = (text: string) => ({ messageId: "M9", from: "rider", text, at: "2026-10-26T09:00:00Z" });
  await open(page, { tickets: [
    { ...ROWS[0]!, lastMessage: said(`${lines}\n\nJag glömde min väska i bilen.`) },
    { ...ROWS[0]!, ticketId: "TB", person: { firstName: "Berit" }, lastMessage: said(lines) },
  ] });
  await expect(row(page, "Anna").locator(".sp-words")).toHaveText("Jag glömde min väska i bilen.");
  await expect(row(page, "Anna").getByTestId("ticket-ride-chip")).toBeVisible();
  await expect(row(page, "Berit").locator(".sp-words")).toContainText("Resetyp: Movera");
});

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

test("the three dots: a short list of lines, each its own small step; no second way to end", async ({ page }) => {
  await open(page, { supportSettings: { country: "SE", replies: [{ id: "r1", lang: "sv", title: "Hej", text: "Hej!" }], topics: [], agents: [{ adminId: "A2", name: "Erik" }] } });
  await openChat(page);
  // Under the messages stand only the field and the send button.
  await expect(talk(page).locator("footer").locator("button, select, input, textarea")).toHaveCount(2);
  await talk(page).getByRole("button", { name: "More" }).click();
  const menu = talk(page).getByTestId("chat-menu");
  await expect(menu.locator(".rr b")).toHaveText(["Ready answers", "Leave ticket", "Hand over", "Topic", "Waiting for them", "Open a safety case"]);
  await expect(menu.locator("input, select")).toHaveCount(0);
  const inside: [string, string[]][] = [["topic", ["Ticket topic"]], ["assign", ["Hand to", "Reason"]], ["case", ["Reason"]]];
  for (const [id, labels] of inside) {
    await menu.getByTestId(`menu-${id}`).click();
    for (const label of labels) await expect(menu.getByLabel(label, { exact: true })).toBeVisible();
    await menu.getByRole("button", { name: "Back" }).click();
  }
  await menu.getByTestId("menu-ready").click();
  await expect(menu.getByRole("group", { name: "Ready answers" }).getByRole("button", { name: /Hej/ })).toBeVisible();
});

test("an answer always leaves the chat waiting for the person", async ({ page }) => {
  const state = await open(page);
  await openChat(page);
  await talk(page).getByLabel("Write an answer").fill("I look at it");
  await send(page).click();
  await expect.poll(() => posts(state)).toEqual(["TA/claim {}", 'TA/reply {"text":"I look at it","status":"pending"}']);
  await expect(talk(page).getByTestId("after-answer")).toHaveCount(0);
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

test("Close without words ends the chat and sends no text", async ({ page }) => {
  const state = await open(page);
  await openChat(page);
  await talk(page).getByTestId("ticket-close").click();
  await expect(talk(page)).toHaveCount(0);
  expect(posts(state)).toEqual(["TA/claim {}", "TA/finish {}"]);
});

const details = async (page: Page) => {
  await openChat(page);
  await talk(page).getByTestId("ticket-ride").getByRole("button", { name: "View ride" }).click();
  await expect(page.getByTestId("ride-details")).toBeVisible();
  return page.getByTestId("ride-details");
};

/** Touches one line of "View ride"; its part opens. */
const part = async (ride: Locator, id: string) => { await ride.getByTestId(`ride-line-${id}`).click(); await expect(ride.getByTestId("ride-part")).toBeVisible(); };
const LINES = ["Safety", "Route and map", "Rider and driver conversation", "Times", "Rider", "Driver and car", "Price", "Payment and refunds", "Calls", "Other tickets", "Reviews and notes", "History"];

test("view ride: first only twelve lines, Safety on top, each with one short fact; no map, no table", async ({ page }) => {
  await open(page);
  const ride = await details(page);
  await expect(ride.locator(".rr b")).toHaveText(LINES);
  await expect(ride.locator(".rr small")).toHaveCount(12);
  await expect(ride.getByTestId("ride-line-times")).toContainText("09:00 – 09:31");
  await expect(ride.getByTestId("ride-line-price")).toContainText("520,00 kr · Card");
  await expect(ride.getByTestId("ride-line-driver")).toContainText("Karim · Volvo V90 · ABC 123");
  await expect(ride.locator(".op-map, dl, table")).toHaveCount(0);
  await expect(ride.getByRole("link", { name: "Open the trip page" })).toHaveAttribute("href", /\/trips\/T2001$/);
});

test("view ride: a touch opens one part; Back goes to the lines, then to the conversation; nothing changes money", async ({ page }) => {
  await open(page, {}, PHONE);
  const ride = await details(page);
  for (const [id, texts] of [["route", ["T2001", "Completed", "Sergels torg 1, Stockholm", "Arlanda Terminal 5"]], ["price", ["520,00 kr", "416,00 kr"]], ["times", ["09:00", "09:01"]]] as const) {
    await part(ride, id);
    for (const text of texts) await expect(ride.getByTestId("ride-part")).toContainText(text);
    await expect(ride.getByTestId("ride-line-safety")).toBeHidden();
    await expect(ride.getByRole("button", { name: /refund|pay|cancel|resend|waive|unlock|flag|give/i })).toHaveCount(0);
    await ride.getByRole("button", { name: "Back" }).click();
    await expect(ride.getByTestId("ride-part")).toHaveCount(0);
  }
  await ride.getByRole("button", { name: "Back" }).click();
  await expect(page.getByTestId("ride-details")).toHaveCount(0);
  await expect(talk(page).getByLabel("Write an answer")).toBeVisible();
});

test("view ride on a computer: the lines stay on the left, the part stands on the right", async ({ page }) => {
  await open(page, {}, { width: 1440, height: 900 });
  const ride = await details(page);
  await part(ride, "price");
  const left = (await ride.getByTestId("ride-line-price").boundingBox())!;
  const right = (await ride.getByTestId("ride-part").boundingBox())!;
  expect(right.x).toBeGreaterThanOrEqual(left.x + left.width);
});

test("view ride: what the server does not give yet says Not available yet on its line, is not asked for, never none", async ({ page }) => {
  const state = await open(page);
  const ride = await details(page);
  for (const id of ["safety", "route"]) {
    await expect(ride.getByTestId(`ride-line-${id}`)).toContainText("Not available yet");
    await expect(ride.getByTestId(`ride-line-${id}`)).not.toContainText(/none|\b0\b/i);
  }
  expect(state.calls.filter((call) => /admin\/(incidents\?|cleaning-claims|ratings|audit)/.test(call.path) && call.path.includes("T2001"))).toEqual([]);
});

test("view ride: a part the server refuses, and one that could not be read, say so on the line and inside, never 0", async ({ page }) => {
  await openRefusing(page);
  const ride = await details(page);
  await expect(ride.getByTestId("ride-line-calls")).toContainText("You cannot see this");
  await expect(ride.getByTestId("ride-line-reviews")).toContainText("Could not be read");
  await part(ride, "reviews");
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
const giveContext = (page: Page, status: number, ride: unknown, rider: unknown = NONE, driver: unknown = NONE) => page.route("**/api/v1/admin/tickets/*/context", (route) => route.fulfill({ status, headers: { "access-control-allow-origin": "*", "content-type": "application/json" }, body: JSON.stringify(status === 200 ? { ticketId: "TK1", at: "2026-10-26T10:00:00Z", ride, rider, driver } : { code: "forbidden", message: "No", requestId: "r-1", retryable: false }) }));

const RIDER = {
  state: "present", riderId: "R501", firstName: "Anna", account: { state: "present", level: "warning", reason: "Late three times" },
  rating: { state: "present", average: 4.6, count: 12 }, rides: 31, memberSince: "2025-03-02T08:00:00Z",
  cancellations: { state: "present", cancelled: 3, noShows: 1, cancelPct: 9 }, earlierTickets: { state: "present", count: 2, lastAt: "2026-09-02T08:00:00Z" },
  payment: { state: "present", savedCard: true, lastUsed: "card" }, credit: NONE, unpaid: { state: "present", amounts: [{ amountMinor: 5000, currency: "SEK" }] },
};
const DRIVER = {
  state: "present", driverId: "D1001", firstName: "Karim", account: { state: "present", status: "active" }, rating: { state: "not_readable", why: "failed" }, rides: 840, memberSince: "2024-01-05T08:00:00Z",
  cancellations: { state: "present", cancelled: 4, noShows: 2 }, acceptancePct: 91, earlierTickets: NONE,
  car: { state: "present", make: "Volvo", model: "V90", plate: "ABC 123", color: "Black", year: 2022 },
  papers: { state: "present", summary: "ends_soon", endsOn: "2027-01-10", items: [{ type: "driving_licence", status: "approved", expiresOn: "2027-01-10" }] },
};
const REPORTS = {
  state: "present",
  reports: { state: "present", count: 2, outsideZones: true, items: [
    { kind: "low_rating", at: "2026-10-20T08:00:00Z", from: "driver", fromFirstName: "Omar", tripId: "T1900", stars: 2, words: "Shouted", outcome: "ended", hidden: true, ref: { type: "trip", id: "T1900" } },
    { kind: "safety_ticket", at: "2026-10-19T08:00:00Z", from: "driver", fromErased: true, tripId: "T1800", words: "I was afraid", outcome: "open", ref: { type: "ticket", id: "TX" } }] },
  warnings: { state: "present", count: 1, items: [{ kind: "warning", at: "2026-10-21T08:00:00Z", reason: "Late three times" }] },
  rating: { state: "present", average: 4.6, count: 12, spread: { "5": 9, "4": 1, "3": 1, "2": 1, "1": 0 }, reviews: [{ stars: 5, words: "Kind", at: "2026-10-18T08:00:00Z", tripId: "T1700", firstName: "Omar" }] },
};
const giveReports = async (page: Page) => {
  const asked: string[] = [];
  await page.route("**/api/v1/admin/tickets/*/context/reports", (route) => { asked.push(route.request().url()); return route.fulfill({ status: 200, headers: { "access-control-allow-origin": "*", "content-type": "application/json" }, body: JSON.stringify({ ticketId: "TA", at: "2026-10-26T10:00:00Z", rider: REPORTS, driver: { state: "not_readable", why: "failed" } }) }); });
  return asked;
};

test("view ride: the server's read beside the ticket fills the parts, for a normal admin too; each part says its own state", async ({ page }) => {
  await open(page);
  await giveContext(page, 200, CONTEXT_RIDE, RIDER, DRIVER);
  const ride = await details(page);
  await expect(ride.getByTestId("ride-line-route")).toContainText("No longer available · 31 min");
  const into = async (id: string) => { await part(ride, id); return ride.getByTestId("ride-part"); };
  const safety = await into("safety");
  await expect(safety.getByTestId("ride-incidents")).toContainText("Open");
  await expect(safety.getByTestId("ride-checks")).toContainText("Asked for help");
  await expect(safety.getByTestId("ride-cleaning")).toContainText("Could not be read");
  const route = await into("route");
  await expect(route.getByTestId("ride-route-changes")).toContainText("40,00 kr");
  await expect(route.getByTestId("ride-driven")).toContainText("No longer available");
  await expect((await into("payment")).getByTestId("ride-refunds")).toContainText("You cannot see this");
  await expect((await into("reviews")).getByTestId("ride-reviews")).toContainText("Too fast");
  await expect((await into("driver")).getByTestId("ride-earlier-drivers")).toContainText("Omar");
  await expect(ride.getByTestId("ride-earlier-drivers")).toContainText("Account erased");
});

test("view ride: a refused read says so, never none", async ({ page }) => {
  await open(page);
  await giveContext(page, 403, null);
  const ride = await details(page);
  for (const id of ["safety", "route"]) await expect(ride.getByTestId(`ride-line-${id}`)).toContainText("You cannot see this");
  await part(ride, "safety");
  for (const id of ["ride-incidents", "ride-checks", "ride-cleaning"]) await expect(ride.getByTestId(id)).toContainText("You cannot see this");
});

test("the rider's page: its lines; Reports and Rating open their own pages and only then ask the server", async ({ page }) => {
  await open(page, {}, PHONE);
  await giveContext(page, 200, CONTEXT_RIDE, RIDER, DRIVER);
  const asked = await giveReports(page);
  const ride = await details(page);
  await part(ride, "rider");
  const person = ride.getByTestId("ride-part");
  await expect(person.locator(".rr b")).toHaveText(["Rating", "Reports", "Warnings", "Rides", "Cancellations", "Payment method", "Movera credit", "Unpaid balance", "Other tickets", "Joined"]);
  for (const [id, text] of [["rating", "4.6 · 12"], ["warnings", "Late three times"], ["rides", "31"], ["cancellations", "9%"], ["unpaid", "50,00 kr"], ["credit", "None"], ["paying", "Card"]]) await expect(person.getByTestId(`person-line-${id}`)).toContainText(text!);
  expect(asked).toEqual([]);
  await person.getByTestId("person-line-reports").click();
  const reports = ride.getByTestId("person-reports");
  for (const text of ["Low rating", "Shouted", "Omar", "Hidden", "Safety", "I was afraid", "Account erased", "Some reports are outside your zones."]) await expect(reports).toContainText(text);
  expect(asked).toHaveLength(1);
  await ride.getByRole("button", { name: "Back" }).click();
  await expect(person.getByTestId("person-line-reports")).toContainText("2");
  await person.getByTestId("person-line-rating").click();
  await expect(ride.getByTestId("person-rating")).toContainText("Kind");
  expect(asked).toHaveLength(1);
  await expect(ride).not.toContainText("+46");
});

test("the driver's page: car and papers in words; a part that failed says so, also in the second read", async ({ page }) => {
  await open(page, {}, PHONE);
  await giveContext(page, 200, CONTEXT_RIDE, RIDER, DRIVER);
  await giveReports(page);
  const ride = await details(page);
  await part(ride, "driver");
  const person = ride.getByTestId("ride-part");
  await expect(person.locator(".rr b")).toHaveText(["Rating", "Reports", "Warnings", "Rides", "Cancellations", "Car", "Documents", "Other tickets", "Joined"]);
  await expect(person.getByTestId("person-line-rating")).toContainText("Could not be read");
  await expect(person.getByTestId("person-line-car")).toContainText("Volvo V90 · ABC 123");
  await expect(person.getByTestId("person-line-papers")).toContainText("Ends soon");
  await person.getByTestId("person-line-reports").click();
  await expect(ride.getByTestId("person-reports")).toContainText("Could not be read");
  await expect(ride.getByTestId("person-reports")).not.toContainText(/none|\b0\b/i);
});

test("view ride: messages only after Show messages; the rider's PIN and phone numbers never show", async ({ page }) => {
  const state = await open(page, { trips: [{ ...COMPLETED_TRIP, rider: { firstName: "Anna", phone: "+46702220002" }, pinRequired: true, pickupPin: "4821", pinVerified: true }] });
  await page.route("**/api/v1/trips/T2001/messages**", (route) => (route.request().method() === "GET" ? (state.calls.push({ method: "GET", path: "trip-messages", headers: {}, body: null }), route.fulfill({ status: 200, headers: { "access-control-allow-origin": "*", "content-type": "application/json" }, body: JSON.stringify({ items: [{ messageId: "1", from: "rider", text: "I stand by the door", at: "2026-10-25T08:05:00Z" }], nextCursor: null }) })) : route.fallback()));
  const ride = await details(page);
  await part(ride, "chat");
  await page.waitForTimeout(400);
  expect(state.calls.some((call) => call.path === "trip-messages")).toBe(false);
  await ride.getByRole("button", { name: "Show messages" }).click();
  await expect(ride.getByTestId("ride-messages")).toContainText("I stand by the door");
  for (const id of ["route", "rider"]) { await ride.getByRole("button", { name: "Back" }).click(); await part(ride, id); }
  await expect(ride).not.toContainText("4821");
  await expect(ride).not.toContainText("+46");
});

test("view ride on a phone: nothing wider than the screen, on the lines and in every part", async ({ page }) => {
  await open(page, {}, PHONE);
  await giveContext(page, 200, CONTEXT_RIDE, RIDER, DRIVER);
  const ride = await details(page);
  const wide = () => ride.evaluate((node) => [...node.querySelectorAll("*")].filter((one) => one.getBoundingClientRect().right > innerWidth + 1 && !one.closest(".op-map")).length);
  expect(await wide()).toBe(0);
  for (const id of ["safety", "route", "chat", "times", "rider", "driver", "price", "payment", "calls", "tickets", "reviews", "history"]) {
    await part(ride, id);
    expect(await wide(), id).toBe(0);
    await ride.getByRole("button", { name: "Back" }).click();
  }
});

test("list: every row says its date and time, also today", async ({ page }) => {
  // The rows are from 26 Oct 2026; from 2027 a row from last year rightly shows its year. Freeze the page clock on that
  // day (so "also today" is really today) rather than loosen the pattern.
  await page.clock.setFixedTime(new Date("2026-10-26T12:00:00Z"));
  await open(page);
  await expect(list(page).locator("li time").first()).toBeVisible();
  for (const text of await list(page).locator("li time").allTextContents()) expect(text).toMatch(/^\d+ [A-Z][a-z]{2} · \d\d:\d\d$/);
});

test("list: the same rows say their year once that year is over", async ({ page }) => {
  await page.clock.setFixedTime(new Date("2027-01-02T12:00:00Z"));
  await open(page);
  await expect(list(page).locator("li time").first()).toBeVisible();
  for (const text of await list(page).locator("li time").allTextContents()) expect(text).toMatch(/^\d+ [A-Z][a-z]{2} 2026 · \d\d:\d\d$/);
});

test("list: the switch says how many unread each side has", async ({ page }) => {
  await open(page, { tickets: ROWS.map((t) => (t.ticketId === "TK" ? { ...t, unreadForAdmin: true, unreadCountForAdmin: 2 } : { ...t })) });
  const sides = page.getByRole("group", { name: "Who wrote it" });
  await expect(sides.getByRole("button", { name: "Riders" }).locator(".chat-unread")).toHaveText("1");
  await expect(sides.getByRole("button", { name: "Drivers" }).locator(".chat-unread")).toHaveText("1");
});

test("the subject under the ride card goes when it only repeats the topic", async ({ page }) => {
  await open(page, { tickets: [{ ...ROWS[0], subject: "Payment" }] });
  await openChat(page);
  await expect(talk(page).getByRole("list", { name: "Messages" }).locator("li").first()).toBeVisible();
  await expect(talk(page).getByTestId("chat-subject")).toHaveCount(0);
});

test("list: a row of another year says its year", async ({ page }) => {
  await open(page, { tickets: [{ ...ROWS[0], lastMessage: undefined, lastMessageAt: "2024-12-21T20:52:00Z", updatedAt: "2024-12-21T20:52:00Z" }] });
  await expect(page.getByTestId("live-ticket-list").locator("time")).toHaveText("21 Dec 2024 · 21:52");
});

test("list: the side I looked at last is there again after a reload, for me only", async ({ page }) => {
  await open(page);
  await side(page, "Drivers");
  await page.reload();
  await expect(page.locator(".sp-sides button").nth(1)).toHaveAttribute("aria-pressed", "true");
});

test("list: safety stands first, as the server sorts it", async ({ page }) => {
  await open(page, { tickets: [ROWS[0]!, { ...ROWS[0], ticketId: "TZ", category: "safety", status: "open", person: { firstName: "Lina" } }] });
  await expect(page.getByTestId("live-ticket-list").getByRole("listitem").first()).toContainText("Lina");
});

test("a server from before the two lists: the page works in the old order and says so", async ({ page }) => {
  await open(page);
  await page.route("**/api/v1/admin/tickets?**", (route) => (/personKind|stage|counts|order/.test(route.request().url()) ? route.fulfill({ status: 400, headers: { "access-control-allow-origin": "*", "content-type": "application/json" }, body: JSON.stringify({ code: "invalid_request", reason: "unknown_filter", message: "No", requestId: "r-1", retryable: false }) }) : route.fallback()));
  await page.reload();
  await expect(page.getByTestId("live-ticket-list").getByRole("listitem")).toHaveCount(4);
  await expect(page.getByTestId("support-one-list")).toHaveText("Riders · Drivers: Not available yet");
  await expect(page.locator(".sp-sides")).toHaveCount(0);
});

test("safety: the one who has the chat sees the cases and the Ride Check; where the server says no right the line says so", async ({ page }) => {
  await open(page);
  await giveContext(page, 200, CONTEXT_RIDE);
  const ride = await details(page);
  await expect(ride.getByTestId("ride-line-safety")).toContainText("Safety cases: 1");
  await expect(ride.getByTestId("ride-line-safety")).not.toContainText("You cannot see this");
  const shut = { state: "not_readable", why: "no_right" };
  await giveContext(page, 200, { ...CONTEXT_RIDE, safetyCases: shut, rideChecks: shut, cleaningClaim: NONE });
  await page.reload();
  await openChat(page);
  const again = await details(page);
  await expect(again.getByTestId("ride-line-safety")).toHaveText(/You cannot see this\.$/);
  await expect(again.getByTestId("ride-line-safety")).not.toContainText(/None|\d/);
});

test("reports: when the server keeps the safety kinds back, the line and the page say so, never none", async ({ page }) => {
  await open(page, {}, PHONE);
  await giveContext(page, 200, CONTEXT_RIDE, RIDER, DRIVER);
  await page.route("**/api/v1/admin/tickets/*/context/reports", (route) => route.fulfill({ status: 200, headers: { "access-control-allow-origin": "*", "content-type": "application/json" }, body: JSON.stringify({ ticketId: "TA", at: "2026-10-26T10:00:00Z", rider: { ...REPORTS, reports: { state: "none", safetyHidden: true } }, driver: { ...REPORTS, reports: { ...REPORTS.reports, count: 2, safetyHidden: true } } }) }));
  const ride = await details(page);
  await part(ride, "rider");
  await ride.getByTestId("person-line-reports").click();
  await expect(ride.getByTestId("person-reports-safety")).toHaveText("Safety: You cannot see this.");
  await ride.getByRole("button", { name: "Back" }).click();
  await expect(ride.getByTestId("person-line-reports")).toContainText("None · Safety: You cannot see this.");
  await ride.getByRole("button", { name: "Back" }).click();
  await part(ride, "driver");
  await expect(ride.getByTestId("person-line-reports")).toContainText("2 · Safety: You cannot see this.");
});

test("the trip page names the driver and the car of the ride itself when this role cannot read the drivers", async ({ page }) => {
  await open(page);
  for (const path of ["drivers", "vehicles"]) await page.route(`**/api/v1/admin/${path}?**`, (route) => route.fulfill({ status: 403, headers: { "access-control-allow-origin": "*", "content-type": "application/json" }, body: JSON.stringify({ code: "forbidden", message: "No", requestId: "r-1", retryable: false }) }));
  await page.goto("/trips/T2001");
  await expect(page.locator(".op-person.driver")).toContainText("Karim");
  await expect(page.locator(".op-facts-list").first()).not.toContainText("None assigned");
});

test("the trip page: the waybill, the timeline and the chat name the driver of the ride itself when this role cannot read the drivers", async ({ page }) => {
  await open(page);
  const cors = { "access-control-allow-origin": "*", "content-type": "application/json" };
  for (const path of ["drivers", "vehicles"]) await page.route(`**/api/v1/admin/${path}?**`, (route) => route.fulfill({ status: 403, headers: cors, body: JSON.stringify({ code: "forbidden", message: "No", requestId: "r-1", retryable: false }) }));
  await page.route("**/api/v1/admin/trips/T2001/offers**", (route) => route.fulfill({ status: 200, headers: cors, body: JSON.stringify({ items: [{ ...OFFERS[1], offerId: "o1", driverId: "D1001", kind: "exclusive", status: "claimed", expiresAt: "2026-10-25T08:01:30Z" }], nextCursor: null }) }));
  await page.goto("/trips/T2001");
  const waybill = page.locator("dl.op-waybill");
  await expect(waybill.locator("div").filter({ hasText: "Driver" }).locator("dd")).toHaveText("Karim");
  await expect(waybill.locator("div").filter({ hasText: "Vehicle" }).locator("dd")).toHaveText("Volvo V90");
  await expect(waybill.locator("div").filter({ hasText: "Licence plate" }).locator("dd")).toHaveText("ABC 123");
  await expect(waybill).not.toContainText("None assigned");
  await expect(page.locator("main")).toContainText("Karim said yes");
  await expect(page.locator("main")).not.toContainText("A driver said yes");
  await page.route("**/api/v1/trips/T2001/messages**", (route) => route.fulfill({ status: 200, headers: cors, body: JSON.stringify({ items: [{ messageId: "m1", from: "driver", text: "I am outside", at: "2026-10-25T08:05:00Z" }], nextCursor: null }) }));
  const chat = page.getByTestId("trip-chat");
  await chat.getByRole("button", { name: "Show messages" }).click();
  await expect(chat.getByTestId("trip-chat-messages")).toContainText("Karim");
});

test("list: a role that may not read the zones still gets the conversations of its own zones", async ({ page }) => {
  await open(page);
  await page.route("**/api/v1/admin/zones", (route) => route.fulfill({ status: 403, headers: { "access-control-allow-origin": "*", "content-type": "application/json" }, body: JSON.stringify({ code: "forbidden", reason: "missing_permission", message: "No", requestId: "r-1", retryable: false }) }));
  await page.reload();
  await expect(list(page).getByRole("listitem").first()).toBeVisible();
  await expect(page.getByText("No tickets.")).toHaveCount(0);
});

test("view ride: the kind of a case and the state of a refund stand in words", async ({ page }) => {
  await open(page);
  await giveContext(page, 200, { ...CONTEXT_RIDE, refunds: { state: "present", items: [{ refundId: "ref1", amount: { amountMinor: 1500, currency: "SEK" }, status: "done", at: "2026-10-25T09:00:00Z" }] } });
  const ride = await details(page);
  await part(ride, "safety");
  await expect(ride.getByTestId("ride-incidents")).toContainText("SOS button");
  await part(ride, "payment");
  await expect(ride.getByTestId("ride-refunds")).toContainText("Done");
});

test("reports: a rating says that it is a review, a request for help on Ride Check has no state", async ({ page }) => {
  await open(page);
  const from = { from: "rider", fromFirstName: "Anna", outcome: "not_kept", ref: { type: "trip", id: "T2001" }, tripId: "T2001" };
  const reports = { state: "present", count: 2, items: [
    { kind: "low_rating", at: "2026-10-20T08:00:00Z", stars: 2, words: "Too fast", ...from }, { kind: "need_help", at: "2026-10-19T08:00:00Z", ...from }] };
  await giveContext(page, 200, CONTEXT_RIDE);
  await page.route("**/admin/tickets/*/context/reports**", (route) => route.fulfill({ status: 200, headers: { "access-control-allow-origin": "*", "content-type": "application/json" }, body: JSON.stringify({ driver: { state: "present", reports, warnings: { state: "none" }, rating: { state: "none" } } }) }));
  const ride = await details(page);
  await part(ride, "driver");
  await ride.getByTestId("person-line-reports").click();
  const rows = ride.getByTestId("person-reports").getByRole("listitem");
  await expect(rows.nth(0)).toContainText("Reviews");
  await expect(rows.nth(1)).toContainText("Ride Check: Asked for help");
  await expect(ride.getByTestId("person-reports")).not.toContainText("No longer available");
});

const NOTED = (status = "open") => ({ tickets: ROWS.map((t) => ({ ...t, notes: [], ...(t.ticketId === "TA" ? { status, assignedTo: { adminId: "A1", name: "Nora" } } : {}) })) });
const noteLine = (page: Page) => talk(page).getByTestId("menu-note");
const tools = (page: Page) => talk(page).getByRole("button", { name: "More" }).click();

test("private note: saved on its own, the conversation stays open, and staff read it in the conversation", async ({ page }) => {
  const state = await open(page, NOTED());
  await openChat(page);
  await tools(page);
  await noteLine(page).click();
  const save = talk(page).getByRole("button", { name: "Save" });
  await expect(save).toBeDisabled();
  await talk(page).getByRole("textbox", { name: "Private note" }).fill("  Rider called us.  ");
  await save.click();
  await expect(talk(page)).toContainText("Private note saved. It is not sent to the app.");
  expect(posts(state).filter((line) => !line.startsWith("TA/claim"))).toEqual(['TA/note {"note":"Rider called us."}']);
  await tools(page);
  await expect(talk(page).getByTestId("chat-staff-note")).toContainText("Rider called us.");
  await expect(talk(page).getByTestId("chat-staff-note")).toContainText("Nora");
  await expect(talk(page).getByTestId("ticket-close")).toBeVisible();
  await tools(page);
  await noteLine(page).click();
  await expect(talk(page).getByRole("textbox", { name: "Private note" })).toHaveValue("");
});

test("private note: an older server sends no notes, so the line is not there", async ({ page }) => {
  await open(page);
  await openChat(page);
  await tools(page);
  await expect(talk(page).getByTestId("menu-topic")).toBeVisible();
  await expect(noteLine(page)).toHaveCount(0);
});

test("private note: when the server refuses it, the words stay in the field", async ({ page }) => {
  await open(page, NOTED());
  await page.route("**/admin/tickets/TA/note", (route) => route.request().method() === "OPTIONS" ? route.fallback() : route.fulfill({ status: 409, headers: { "access-control-allow-origin": "*", "content-type": "application/json" }, body: JSON.stringify({ code: "invalid_transition", reason: "ticket_closed", message: "Closed", requestId: "r", retryable: false }) }));
  await openChat(page);
  await tools(page);
  await noteLine(page).click();
  await talk(page).getByRole("textbox", { name: "Private note" }).fill("Rider called us.");
  await talk(page).getByRole("button", { name: "Save" }).click();
  await expect(talk(page).getByRole("alert")).toBeVisible();
  await noteLine(page).click();
  await expect(talk(page).getByRole("textbox", { name: "Private note" })).toHaveValue("Rider called us.");
});

test("view ride: a change of another conversation does not read the ride's details again; a change of this one does", async ({ page }) => {
  const queue: string[] = [];
  let sequence = 100;
  await open(page);
  const reads = { context: 0, reports: 0 };
  page.on("request", (request) => {
    const path = new URL(request.url()).pathname;
    if (request.method() !== "GET") return;
    if (path.endsWith("/admin/tickets/TA/context")) reads.context += 1;
    if (path.endsWith("/admin/tickets/TA/context/reports")) reads.reports += 1;
  });
  await page.route("**/api/v1/admin/events**", (route) => {
    const events = queue.splice(0).map((entityId) => ({ sequence: ++sequence, type: "ticket.changed", entityId, zoneId: "Z001", occurredAt: "2026-10-27T10:00:00Z", serverTime: "2026-10-27T10:00:00Z" }));
    return route.fulfill({ status: 200, headers: { "access-control-allow-origin": "*", "content-type": "text/event-stream" }, body: `: open\n\n${events.map((e) => `id: ${e.sequence}\ndata: ${JSON.stringify(e)}\n\n`).join("")}` });
  });
  await giveContext(page, 200, CONTEXT_RIDE, RIDER, DRIVER);
  await giveReports(page);
  const ride = await details(page);
  await part(ride, "rider");
  await ride.getByTestId("person-line-reports").click();
  await expect.poll(() => reads).toEqual({ context: 1, reports: 1 });
  const listRead = () => page.waitForRequest((request) => request.method() === "GET" && /\/admin\/tickets\?/.test(request.url()), { timeout: 60_000 });
  let again = listRead();
  queue.push("TK");
  await again;
  await page.waitForTimeout(1500);
  expect(reads).toEqual({ context: 1, reports: 1 });
  again = listRead();
  queue.push("TA");
  await again;
  await expect.poll(() => reads).toEqual({ context: 2, reports: 2 });
});

test("view ride: all other tickets of the ride are counted, and a history that is cut says so", async ({ page }) => {
  await open(page, { admin: { role: "support", permissions: [...PERMISSIONS, "audit.read"] } });
  const headers = { "access-control-allow-origin": "*", "content-type": "application/json" };
  const other = (ticketId: string) => ({ ...base, ticketId, tripId: "T2001", status: "closed", stage: "closed", createdAt: "2026-10-25T09:00:00Z" });
  await page.route(/\/admin\/tickets\?.*tripId=T2001/, (route) => {
    const next = new URL(route.request().url()).searchParams.get("cursor");
    return route.fulfill({ status: 200, headers, body: JSON.stringify(next ? { items: [other("TY")], nextCursor: null } : { items: [ROWS[0], other("TX")], nextCursor: "c2" }) });
  });
  await page.route(/\/admin\/audit\?.*targetId=T2001/, (route) => route.fulfill({ status: 200, headers, body: JSON.stringify({ items: [1, 2].map((n) => ({ auditId: `a${n}`, action: "trip.flag", targetId: "T2001", targetType: "trip", adminId: "A1", at: "2026-10-25T09:00:00Z" })), nextCursor: "c2" }) }));
  const ride = await details(page);
  await expect(ride.getByTestId("ride-line-tickets").locator("small")).toHaveText("2");
  await part(ride, "tickets");
  await expect(ride.getByTestId("ride-tickets").getByRole("listitem")).toHaveCount(2);
  await expect(ride.getByTestId("list-more-note")).toHaveCount(0);
  await ride.getByRole("button", { name: "Back" }).click();
  await part(ride, "history");
  await expect(ride.getByTestId("ride-history").getByRole("listitem")).toHaveCount(2);
  await expect(ride.getByTestId("list-more-note")).toHaveText("Only the first 2 are shown. There are more on the server.");
});

test("view ride: a role that may not read the history is told so, on the line and inside, and nothing is asked", async ({ page }) => {
  const role = "Your role cannot see this.";
  const state = await open(page);
  const ride = await details(page);
  await expect(ride.getByTestId("ride-line-history").locator("small")).toHaveText(role);
  await part(ride, "history");
  await expect(ride.getByTestId("ride-history")).toHaveText(role);
  expect(state.calls.filter((call) => /admin\/audit/.test(call.path) && call.path.includes("T2001"))).toEqual([]);
});

test("view ride: a history the server refuses says that the role cannot see it", async ({ page }) => {
  await open(page, { admin: { role: "support", permissions: [...PERMISSIONS, "audit.read"] } });
  await page.route(/\/admin\/audit\?.*targetId=T2001/, (route) => route.fulfill({ status: 403, headers: { "access-control-allow-origin": "*", "content-type": "application/json" }, body: JSON.stringify({ code: "forbidden", message: "No", requestId: "r-1", retryable: false }) }));
  const ride = await details(page);
  await expect(ride.getByTestId("ride-line-history").locator("small")).toHaveText("Your role cannot see this.");
  await part(ride, "history");
  await expect(ride.getByTestId("ride-history")).toHaveText("Your role cannot see this.");
});

test.describe("the ride's lines in the rider's first message", () => {
  const LINES = ["Ride type: Movera", "Date and time: 25 Oct · 09:00", "From: 1 High Street", "To: Airport", "Price: €12.50", "Payment: Pay in car"].join("\n");
  const says = (messageId: string, text: string) => ({ messageId, from: "rider", text, at: "2026-10-26T09:00:00Z" });
  const chat = (...texts: string[]) => ({ tickets: [{ ...ROWS[0]!, messages: texts.map((text, n) => says(`M${n}`, text)) }] });
  const said = (page: Page) => talk(page).locator(".chat-lines li.them > span");

  test("the ride card is shown: only the rider's own words; the same lines in a later message stay", async ({ page }) => {
    await open(page, chat(`${LINES}\n\nI left my bag in the car.`, `${LINES}\n\nAgain.`));
    await openChat(page);
    await expect(talk(page).getByTestId("ticket-ride").getByRole("button", { name: "View ride" })).toBeVisible();
    await expect(said(page).first()).toHaveText("I left my bag in the car.");
    await expect(said(page).nth(1)).toContainText("Ride type: Movera");
  });

  test("the ride could not be read, or this role may not read rides: the whole message", async ({ page }) => {
    await open(page, chat(`${LINES}\n\nI left my bag in the car.`));
    await page.route("**/api/v1/admin/trips/T2001", (route) => route.fulfill({ status: 500, headers: { "access-control-allow-origin": "*", "content-type": "application/json" }, body: JSON.stringify({ code: "internal", message: "No", requestId: "r-1", retryable: true }) }));
    await openChat(page);
    await expect(talk(page).getByTestId("ticket-ride").getByRole("alert")).toBeVisible({ timeout: 20_000 });
    await expect(said(page)).toContainText("Ride type: Movera");
  });

  test("this role may not read rides, so there is no card: the whole message", async ({ page }) => {
    await open(page, { ...chat(`${LINES}\n\nI left my bag in the car.`), admin: { role: "support", permissions: PERMISSIONS.filter((one) => !one.startsWith("trips.")) } });
    await openChat(page);
    await expect(talk(page).getByTestId("ticket-ride")).toHaveCount(0);
    await expect(said(page)).toContainText("Ride type: Movera");
  });

  for (const [what, text] of [["only the lines", LINES], ["lines that are not all there", `${LINES.split("\n").slice(1).join("\n")}\n\nMy bag`], ["words alone, as from the receipt", "The price is wrong."]] as const) {
    test(`the message stays whole: ${what}`, async ({ page }) => {
      await open(page, chat(text));
      await openChat(page);
      await expect(talk(page).getByTestId("ticket-ride").getByRole("button", { name: "View ride" })).toBeVisible();
      expect(await said(page).textContent()).toBe(text);
    });
  }
});

test("the trip page: a driver without a first name is never his number alone in the waybill", async ({ page }) => {
  await open(page, { trips: [{ ...COMPLETED_TRIP, driver: { ...COMPLETED_TRIP.driver, firstName: undefined } }] });
  for (const path of ["drivers", "vehicles"]) await page.route(`**/api/v1/admin/${path}?**`, (route) => route.fulfill({ status: 403, headers: { "access-control-allow-origin": "*", "content-type": "application/json" }, body: JSON.stringify({ code: "forbidden", message: "No", requestId: "r-1", retryable: false }) }));
  await page.goto("/trips/T2001");
  await expect(page.locator("dl.op-waybill > div").filter({ hasText: "Driver" }).locator("dd")).toHaveText("Driver D1001");
});

test.describe("the ride's own clock, on a computer with another clock", () => {
  test.use({ timezoneId: "UTC" });
  const refuseZones = (page: Page) => page.route("**/api/v1/admin/zones", (route) => route.fulfill({ status: 403, headers: { "access-control-allow-origin": "*", "content-type": "application/json" }, body: JSON.stringify({ code: "forbidden", reason: "permission_missing", message: "No", requestId: "r", retryable: false }) }));
  const zone = { timeZone: "Europe/Stockholm" };
  const CLOCKED = [{ ...ROWS[0]!, zoneId: "Z001", ...zone, trip: { tripId: "T2001", startsAt: "2026-10-25T08:00:00Z", zoneId: "Z001", ...zone }, messages: [{ messageId: "M9", from: "rider", text: "The price is not right", at: "2026-10-26T09:00:00Z" }] }];

  test("a role that may not read the zones reads the ride and the messages on the clock the server gives", async ({ page }) => {
    // The ticket is from 26 Oct 2026; from 2027 the row rightly adds the year. Freeze the page clock inside 2026.
    await page.clock.setFixedTime(new Date("2026-10-26T12:00:00Z"));
    await open(page, { tickets: CLOCKED });
    await refuseZones(page);
    await page.reload();
    await expect(row(page, "Anna").locator("time")).toHaveText("26 Oct · 10:00");
    await expect(row(page, "Anna").getByTestId("ticket-ride-chip")).toHaveText("Ride · Sun 25 Oct · 09:00");
    await openChat(page);
    await expect(talk(page).locator(".chat-lines li.them small")).toHaveText("Anna · 10:00");
    const card = talk(page).getByTestId("ticket-ride").locator("small").first();
    const wanted = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Stockholm", hour: "2-digit", minute: "2-digit" }).format(new Date((COMPLETED_TRIP as { scheduledAt?: string }).scheduledAt ?? COMPLETED_TRIP.createdAt));
    await expect(card).toContainText(wanted);
    await talk(page).getByRole("button", { name: "View ride" }).click();
    await expect(page.getByTestId("ride-details").getByRole("heading").first()).toContainText(wanted);
  });

  test("the same role a year later: the row says its year, still on the clock the server gives", async ({ page }) => {
    await page.clock.setFixedTime(new Date("2027-01-02T12:00:00Z"));
    await open(page, { tickets: CLOCKED });
    await refuseZones(page);
    await page.reload();
    await expect(row(page, "Anna").locator("time")).toHaveText("26 Oct 2026 · 10:00");
  });

  const DUE = { firstReplyDueAt: "2026-10-26T09:30:00Z", solveDueAt: "2026-10-26T12:00:00Z", notFinished: true, leftAt: "2026-10-26T09:10:00Z", leftReason: "left", leftBy: { adminId: "A9", name: "Erik" } };
  /** Mine, so that opening it does not take it again and take the line about who left away. */
  const leftChat = async (page: Page, ticket: Record<string, unknown>) => {
    await open(page, { tickets: [{ ...ticket, assignedTo: { adminId: ADMIN.adminId, name: ADMIN.name } }] });
    await openChat(page);
  };

  test("who left it, answer by and solve by are on the clock the server gives", async ({ page }) => {
    await leftChat(page, { ...CLOCKED[0]!, ...DUE });
    await expect(talk(page).getByTestId("live-ticket-not-finished")).toContainText("26 Oct 2026, 10:10");
    await talk(page).getByRole("button", { name: "More" }).click();
    await expect(talk(page).getByTestId("live-ticket-desk")).toContainText("Answer by 26 Oct 2026, 10:30");
    await expect(talk(page).getByTestId("live-ticket-desk")).toContainText("Solve by 26 Oct 2026, 13:00");
  });

  test("an older server gives no clock: who left it, answer by and solve by as before", async ({ page }) => {
    const { timeZone: _clock, ...bare } = CLOCKED[0]!;
    await leftChat(page, { ...bare, ...DUE });
    await expect(talk(page).getByTestId("live-ticket-not-finished")).toContainText("26 Oct 2026, 09:10");
    await talk(page).getByRole("button", { name: "More" }).click();
    await expect(talk(page).getByTestId("live-ticket-desk")).toContainText("Answer by 26 Oct 2026, 09:30");
  });

  test("the list row's own line about who waits is on the clock the server gives; without one as before", async ({ page }) => {
    const { timeZone: _clock, ...bare } = CLOCKED[0]!;
    const waits = { waitingSince: "2026-10-26T09:00:00Z" };
    await open(page, { tickets: [{ ...CLOCKED[0]!, ...waits }, { ...bare, ...waits, ticketId: "TB", person: { firstName: "Berit" } }] });
    await expect(row(page, "Berit").getByRole("button")).toHaveAttribute("title", /Waiting since 26 Oct 2026, 09:00$/);
    await expect(row(page, "Anna").getByRole("button")).toHaveAttribute("title", /Waiting since 26 Oct 2026, 10:00$/);
  });

  test("an older server gives no clock: the zone list's clock as before, else the computer's", async ({ page }) => {
    const bare = CLOCKED.map(({ timeZone: _clock, ...one }) => ({ ...one, trip: { tripId: "T2001", startsAt: "2026-10-25T08:00:00Z", zoneId: "Z001" } }));
    await open(page, { tickets: bare });
    await expect(row(page, "Anna").getByTestId("ticket-ride-chip")).toHaveText("Ride · Sun 25 Oct · 09:00");
    await refuseZones(page);
    await page.reload();
    await expect(row(page, "Anna").getByTestId("ticket-ride-chip")).toHaveText("Ride · Sun 25 Oct · 08:00");
  });
});

// Owner 2026-12-27 ~20:00 local, question 31 b (Rules plan/PRIORITY.md A3-3): "On a phone, should we show the full name
// while staff write?" "Yes." On the phone width only, the small state mark is hidden while words stand in the answer box,
// so the person's name is not cut. No new words. Wide screens keep it. Pictures before and after: test-results/31b-*.png.
test("question 31 b: on a phone the state mark is hidden while words stand in the answer box; on a wide screen it stays", async ({ page }) => {
  await open(page, {}, PHONE);
  await side(page, "Drivers");
  await openChat(page, "Karim");
  const mark = talk(page).getByTestId("chat-state");
  const box = talk(page).getByRole("textbox", { name: "Write an answer" });
  await expect(mark).toBeVisible();
  await page.screenshot({ path: "test-results/31b-phone-empty.png" });
  await box.fill("We found your phone and will call you within the hour");
  await page.screenshot({ path: "test-results/31b-phone-writing.png" });
  await expect(mark).toBeHidden();
  await expect(talk(page).locator(".chat-who h3")).toContainText("Karim");
  await box.fill("");
  await expect(mark).toBeVisible();
  await page.setViewportSize({ width: 1280, height: 900 });
  await box.fill("Wide screen");
  await expect(mark).toBeVisible();
});
