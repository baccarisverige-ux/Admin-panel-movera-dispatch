import { expect, test, type Page } from "@playwright/test";
import { ADMIN, ACTIVE_TRIP, COMPLETED_TRIP, TICKETS, fakeTripServer, signIn } from "./live-fake";

/**
 * Admin › Support (Fable 2, 2026-12-25). Point 4: a closed ticket takes no answer until it is opened again. Point 5: a
 * ticket about a ride shows its own topic, an unknown topic a neutral word. Point 1: the conversation shows the ride it is
 * about (GET /admin/trips/{tripId}): when, from, to, price, status, the other person's first name, a link to the trip page.
 */
const READS = ADMIN.permissions.filter((p) => p !== "trips.read");
const SUPPORT = { admin: { role: "support", permissions: [...READS, "trips.read", "support.reply"] } };
const ticket = (extra: Record<string, unknown> = {}) => ({ ...TICKETS[0], feedback: undefined, ...extra });
const open = async (page: Page, tickets: Record<string, unknown>[], init: Parameters<typeof fakeTripServer>[1] = {}) => {
  const state = await fakeTripServer(page, { ...SUPPORT, tickets: tickets.map((t) => ({ ...t })), ...init });
  await signIn(page);
  await page.goto("/support");
  if (tickets[0]!["openedBy"] === "driver") await page.getByRole("group", { name: "Who wrote" }).getByRole("button", { name: "Drivers" }).click();
  await page.getByTestId("live-ticket-list").getByRole("button").first().click();
  await expect(shown(page)).toBeVisible();
  return state;
};
const shown = (page: Page) => page.getByTestId("chat-pop");
const tools = (page: Page) => shown(page).getByRole("button", { name: "Tools" }).click();
const answer = (page: Page) => shown(page).getByLabel("Write an answer");
const ride = (page: Page) => shown(page).getByTestId("ticket-ride");

test("point 4: after Close there is no answer box until Reopen", async ({ page }) => {
  await open(page, [ticket()]);
  await answer(page).fill("We have looked at it.");
  await shown(page).getByTestId("ticket-close").click();
  await expect(shown(page)).toHaveCount(0);
  await page.getByTestId("live-ticket-list").getByRole("button").first().click();
  await expect(shown(page).getByTestId("chat-ended")).toContainText("This conversation is closed.");
  await expect(answer(page)).toHaveCount(0);
  await expect(shown(page).getByRole("button", { name: /send$/i })).toHaveCount(0);
  await expect(shown(page).getByTestId("ticket-close")).toHaveCount(0);
  await tools(page);
  await shown(page).getByTestId("menu-reopen").click();
  await shown(page).getByLabel("Reason").fill("They called again");
  await shown(page).getByRole("button", { name: "Reopen" }).click();
  await expect(answer(page)).toBeVisible();
  await expect(shown(page).getByRole("button", { name: /send$/i })).toBeVisible();
});

test("point 4: a ticket a colleague has closed meanwhile: the refused answer takes the box away", async ({ page }) => {
  const state = await open(page, [ticket()]);
  await answer(page).fill("One more thing");
  state.tickets[0]!["status"] = "closed";
  await shown(page).getByRole("button", { name: /send$/i }).click();
  await expect(shown(page)).toContainText("This ticket is closed.");
  await expect(answer(page)).toHaveCount(0);
  await tools(page);
  await expect(shown(page).getByRole("button", { name: "Reopen" })).toBeVisible();
});

for (const [code, label] of [["lost_item", "Lost item"], ["payment", "Payment"], ["safety", "Safety"], ["ride_dispute", "Ride dispute"]] as const) {
  test(`point 5: a ${code} ticket about a ride shows "${label}"`, async ({ page }) => {
    await open(page, [ticket({ category: code })]);
    await expect(page.getByTestId("live-ticket-list")).toContainText(label);
    await expect(shown(page)).toContainText(label);
    await tools(page);
    await shown(page).getByTestId("menu-topic").click();
    await expect(shown(page).getByLabel("Ticket topic")).toHaveValue(code);
  });
}

test("point 5: an unknown topic shows a neutral word, never its code or another topic", async ({ page }) => {
  await open(page, [ticket({ category: "brand_new_topic" })]);
  await expect(page.getByTestId("live-ticket-list")).toContainText("Unknown topic");
  await expect(shown(page)).toContainText("Unknown topic");
  await tools(page);
  await shown(page).getByTestId("menu-topic").click();
  await expect(shown(page).getByLabel("Ticket topic").locator("option:checked")).toHaveText("Unknown topic");
  await expect(page.getByTestId("live-support")).not.toContainText("brand_new_topic");
});

const TRIP = { ...COMPLETED_TRIP, rider: { firstName: "Ida" }, driver: { ...COMPLETED_TRIP.driver, lastName: "Berg", phone: "+46701740605" } };

test("point 1: a rider's ticket shows the ride: when, from, to, price and state; no last name and no phone", async ({ page }) => {
  await open(page, [ticket()], { trips: [TRIP] });
  await expect(ride(page)).toContainText("Sun 25 Oct · 09:00");
  await expect(ride(page)).toContainText("Sergels torg 1, Stockholm");
  await expect(ride(page)).toContainText("Arlanda Terminal 5");
  await expect(ride(page)).toContainText("520,00 kr");
  await expect(ride(page)).toContainText("Completed");
  await expect(ride(page)).not.toContainText("Berg");
  await expect(ride(page)).not.toContainText("+46");
  await expect(ride(page).getByRole("button", { name: "View ride" })).toBeVisible();
});

test("point 1: a driver's ticket: a booked ride shows its own time", async ({ page }) => {
  await open(page, [ticket({ openedBy: "driver", riderId: undefined, driverId: "D1001" })], { trips: [{ ...TRIP, kind: "scheduled", scheduledAt: "2026-10-28T16:30:00Z" }] });
  await expect(ride(page)).toContainText("Wed 28 Oct · 17:30");
});

test("point 1: a ride nobody took shows its state; a ticket without a ride has no ride box", async ({ page }) => {
  await open(page, [ticket({ tripId: "T2009" }), ticket({ ticketId: "TK2", tripId: undefined, subject: "My account" })], { trips: [{ ...ACTIVE_TRIP, tripId: "T2009", status: "searching", driverId: undefined, driver: undefined }] });
  await expect(ride(page)).toContainText("Searching");
  await page.getByTestId("live-ticket-list").getByRole("button", { name: /My account/ }).click();
  await expect(shown(page)).toContainText("My account");
  await expect(ride(page)).toHaveCount(0);
});

test("point 1: a ride the server does not give shows the server's words, and the ticket still works", async ({ page }) => {
  await open(page, [ticket({ tripId: "T9999" })]);
  await expect(ride(page).getByRole("button", { name: "Try again" })).toBeVisible();
  await expect(answer(page)).toBeVisible();
});

test("point 1: an admin without the right to read trips gets no ride box and asks for none", async ({ page }) => {
  const state = await open(page, [ticket()], { admin: { role: "support", permissions: [...READS, "support.reply"] } } as never);
  await expect(answer(page)).toBeVisible();
  await expect(ride(page)).toHaveCount(0);
  expect(state.calls.filter((call) => call.path.startsWith("/api/v1/admin/trips/T2001"))).toEqual([]);
});
