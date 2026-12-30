import { expect, test, type Page } from "@playwright/test";
import { ADMIN, fakeTripServer, signIn } from "./live-fake";

/**
 * Build-all A1 (contract v0.18.15 §37, owner 2026-11-02 decisions/other-support-promos.md QO-5 claim / assign now;
 * rule 16 settings with defaults): the live Support desk buttons call the server. Fails before: no Claim, Topic,
 * Waiting, Solve, Reopen, Safety case or Settings on the live page.
 */
const ALL = { admin: { permissions: [...ADMIN.permissions, "support.reply", "settings.read", "settings.edit"] } };

/** The first row of the list opens the chat window; the functions are under its three dots. */
async function openTicket(page: Page, menu = true) {
  await page.getByTestId("live-ticket-list").getByRole("button").first().click();
  const ticket = page.getByTestId("chat-pop");
  if (menu) await ticket.getByRole("button", { name: "More" }).click();
  return ticket;
}

test("support desk: claim, topic, waiting, close, reopen and safety case go to the server", async ({ page }) => {
  const state = await fakeTripServer(page, ALL);
  await signIn(page);
  await page.goto("/support");
  const ticket = await openTicket(page);
  // Owner 2026-12-25: opening a free one takes it.
  await expect.poll(() => state.calls.some((call) => call.method === "POST" && call.path === "/api/v1/admin/tickets/TK1/claim")).toBe(true);
  // Owner: the person's optional comment after solving shows on the ticket.
  await expect(ticket.getByTestId("live-ticket-feedback")).toContainText("Quick help, thanks!");
  await expect(ticket).toContainText(`Works on it: ${ADMIN.name}`);
  // Owner "Leave ticket": the claiming admin gives it back to the queue, then opens it again, which takes it.
  await ticket.getByRole("button", { name: "Leave ticket" }).click();
  await expect.poll(() => state.calls.some((call) => call.method === "POST" && call.path === "/api/v1/admin/tickets/TK1/leave")).toBe(true);
  // Leaving closes the window; the ticket waits in the list again.
  await expect(ticket).toHaveCount(0);
  await expect(page.getByTestId("live-ticket-unfinished")).toHaveText("Not finished · before: Nora");
  await openTicket(page);
  await expect(ticket).toContainText(`Works on it: ${ADMIN.name}`);
  await ticket.getByTestId("menu-topic").click();
  await ticket.getByLabel("Ticket topic").selectOption("payment");
  await expect.poll(() => state.calls.find((call) => call.path === "/api/v1/admin/tickets/TK1/topic")?.body).toEqual({ category: "payment" });
  await ticket.getByRole("button", { name: "Waiting for them", exact: true }).click();
  await expect.poll(() => state.calls.find((call) => call.path === "/api/v1/admin/tickets/TK1/waiting")?.body).toEqual({ waiting: true });
  // Owner 2026-12-25: Close is the one way to end; it is the server's finish. The window goes; the row opens it again to read.
  await ticket.getByTestId("ticket-close").click();
  await expect.poll(() => state.calls.find((call) => call.path === "/api/v1/admin/tickets/TK1/finish")?.body).toEqual({});
  await expect(ticket).toHaveCount(0);
  await openTicket(page);
  await ticket.getByTestId("menu-reopen").click();
  await expect(ticket.getByRole("button", { name: "Reopen" })).toBeDisabled();
  await ticket.getByTestId("chat-menu").getByRole("button", { name: "Back" }).click();
  await ticket.getByTestId("menu-case").click();
  await ticket.getByLabel("Reason").fill("Rider wrote again");
  await ticket.getByRole("button", { name: "Open a safety case" }).click();
  await expect.poll(() => state.calls.find((call) => call.path === "/api/v1/admin/tickets/TK1/case")?.body).toEqual({ reason: "Rider wrote again" });
  await ticket.getByTestId("menu-reopen").click();
  await ticket.getByRole("button", { name: "Reopen" }).click();
  await expect.poll(() => state.calls.find((call) => call.path === "/api/v1/admin/tickets/TK1/reopen")?.body).toEqual({ reason: "Rider wrote again" });
});

test("ready replies (owner \"Yes\"): an agent picks one into the answer", async ({ page }) => {
  const state = await fakeTripServer(page, { ...ALL, supportSettings: { country: "SE", replies: [{ id: "hello-sv", lang: "sv", title: "Första svar", text: "Hej! Vi tittar på det nu." }], topics: [] } });
  await signIn(page);
  await page.goto("/support");
  const ticket = await openTicket(page);
  await ticket.getByTestId("menu-ready").click();
  await ticket.getByRole("group", { name: "Ready answers" }).getByRole("button", { name: /Första svar/ }).click();
  await expect(ticket.getByLabel("Write an answer")).toHaveValue("Hej! Vi tittar på det nu.");
  await ticket.getByRole("button", { name: /send$/i }).click();
  await expect.poll(() => state.calls.find((call) => call.path === "/api/v1/admin/tickets/TK1/reply")?.body).toMatchObject({ text: "Hej! Vi tittar på det nu." });
});

test("support settings: topics and time limits per country are saved on the server", async ({ page }) => {
  const state = await fakeTripServer(page, ALL);
  await signIn(page);
  await page.goto("/support");
  await page.getByRole("button", { name: "Settings" }).first().click();
  const box = page.getByTestId("live-support-settings");
  await expect(box).toContainText("Lost item");
  await box.getByLabel("Lost item on").uncheck();
  // Owner "Yes, by topic": lost items go to one admin.
  await box.getByLabel("Lost item goes to").selectOption("A2");
  await box.getByRole("button", { name: "Add a reply" }).click();
  await box.getByLabel("Reply 1 title").fill("Första svar");
  await box.getByLabel("Reply 1 text").fill("Hej! Vi tittar på det nu.");
  await box.getByRole("button", { name: "Save settings" }).click();
  await expect.poll(() => state.calls.find((call) => call.method === "PUT" && call.path === "/api/v1/admin/support/settings")?.body).toMatchObject({ country: "SE", expectedRev: 1, replies: [expect.objectContaining({ lang: "sv", title: "Första svar", text: "Hej! Vi tittar på det nu." })], topics: expect.arrayContaining([expect.objectContaining({ code: "lost_item", on: false, assignTo: "A2" })]) });
  await expect(box).toContainText("Support settings saved.");
});

test("checker MED1: another admin's claimed ticket is read-only for a Super admin (nobody else opens it)", async ({ page }) => {
  const state = await fakeTripServer(page, { admin: { ...ALL.admin, role: "super" } });
  state.tickets[0]!["assignedTo"] = { adminId: "A2", name: "Erik Ek" };
  await signIn(page);
  await page.goto("/support");
  const ticket = await openTicket(page);
  await expect(ticket.getByTestId("chat-read-only")).toContainText("Erik Ek is on it");
  await expect(ticket.getByTestId("ticket-close")).toHaveCount(0);
  await expect(ticket.getByRole("button", { name: /send$/i })).toHaveCount(0);
  await expect(ticket.locator("textarea")).toHaveCount(0);
});

test("owner 2026-11-03: a Super admin can take over another admin's ticket", async ({ page }) => {
  const state = await fakeTripServer(page, { admin: { ...ALL.admin, role: "super" } });
  state.tickets[0]!["assignedTo"] = { adminId: "A2", name: "Erik Ek" };
  await signIn(page);
  await page.goto("/support");
  const ticket = await openTicket(page);
  await ticket.getByRole("button", { name: "Take over" }).click();
  await expect.poll(() => state.calls.some((call) => call.method === "POST" && call.path === "/api/v1/admin/tickets/TK1/claim")).toBe(true);
  await expect(ticket).toContainText(`Works on it: ${ADMIN.name}`);
});

test("a non-super admin sees no Take over", async ({ page }) => {
  const state = await fakeTripServer(page, { admin: { ...ALL.admin, role: "support" } });
  state.tickets[0]!["assignedTo"] = { adminId: "A2", name: "Erik Ek" };
  await signIn(page);
  await page.goto("/support");
  await openTicket(page, false);
  await expect(page.getByTestId("chat-held")).toHaveText("Erik Ek is on it");
  await expect(page.getByTestId("chat-pop")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Take over" })).toHaveCount(0);
});

// Owner 2026-12-27 ~19:57 local, question 31 a (Rules plan/PRIORITY.md A3-3): a chat one took and left unfinished goes back
// to the list, free for another; also after a page reload. The second staff member taking it is proven on the server
// (movera-server test/support/support_leave_free_again.test.ts); here: the page shows it free again after a reload, and
// opening it from the list takes it again with the same claim call another staff member's page sends.
test("question 31 a: a left chat stays in the list, free, after a page reload, and can be taken again", async ({ page }) => {
  const state = await fakeTripServer(page, ALL);
  await signIn(page);
  await page.goto("/support");
  const ticket = await openTicket(page);
  await expect(ticket).toContainText(`Works on it: ${ADMIN.name}`);
  await ticket.getByRole("button", { name: "Leave ticket" }).click();
  await expect.poll(() => state.calls.some((call) => call.method === "POST" && call.path === "/api/v1/admin/tickets/TK1/leave")).toBe(true);
  await expect(ticket).toHaveCount(0);
  await page.reload();
  await expect(page.getByTestId("live-ticket-unfinished")).toHaveText("Not finished · before: Nora");
  await expect(page.getByTestId("live-ticket-list")).not.toContainText(`Works on it: ${ADMIN.name}`);
  const claims = () => state.calls.filter((call) => call.method === "POST" && call.path === "/api/v1/admin/tickets/TK1/claim").length;
  const before = claims();
  await openTicket(page);
  await expect.poll(claims).toBe(before + 1);
  await expect(ticket).toContainText(`Works on it: ${ADMIN.name}`);
});
