import { expect, test } from "@playwright/test";
import { ADMIN, fakeTripServer, signIn } from "./live-fake";

/**
 * Build-all A1 (contract v0.18.15 §37, owner 2026-11-02 decisions/other-support-promos.md QO-5 claim / assign now;
 * rule 16 settings with defaults): the live Support desk buttons call the server. Fails before: no Claim, Topic,
 * Waiting, Solve, Reopen, Safety case or Settings on the live page.
 */
const ALL = { admin: { permissions: [...ADMIN.permissions, "support.reply", "settings.read", "settings.edit"] } };

test("support desk: claim, topic, waiting, solve, reopen and safety case go to the server", async ({ page }) => {
  const state = await fakeTripServer(page, ALL);
  await signIn(page);
  await page.goto("/support");
  const ticket = page.getByTestId("live-ticket");
  await expect(ticket).toContainText("Nobody works on it yet.");
  // Owner: the person's optional comment after solving shows on the ticket.
  await expect(ticket.getByTestId("live-ticket-feedback")).toContainText("Quick help, thanks!");
  await ticket.getByRole("button", { name: "Claim" }).click();
  await expect.poll(() => state.calls.some((call) => call.method === "POST" && call.path === "/api/v1/admin/tickets/TK1/claim")).toBe(true);
  await expect(ticket).toContainText(`Works on it: ${ADMIN.name}`);
  // Owner "Leave ticket": the claiming admin gives it back to the queue, then claims it again.
  await ticket.getByRole("button", { name: "Leave ticket" }).click();
  await expect.poll(() => state.calls.some((call) => call.method === "POST" && call.path === "/api/v1/admin/tickets/TK1/leave")).toBe(true);
  await expect(ticket).toContainText("Nobody works on it yet.");
  await ticket.getByRole("button", { name: "Claim" }).click();
  await expect(ticket).toContainText(`Works on it: ${ADMIN.name}`);
  await ticket.getByLabel("Ticket topic").selectOption("payment");
  await expect.poll(() => state.calls.find((call) => call.path === "/api/v1/admin/tickets/TK1/topic")?.body).toEqual({ category: "payment" });
  await ticket.getByRole("button", { name: "Waiting for them" }).click();
  await expect.poll(() => state.calls.find((call) => call.path === "/api/v1/admin/tickets/TK1/waiting")?.body).toEqual({ waiting: true });
  await ticket.getByLabel("Private note").fill("Refund given");
  await ticket.getByRole("button", { name: "Solve without a message" }).click();
  await expect.poll(() => state.calls.find((call) => call.path === "/api/v1/admin/tickets/TK1/solve")?.body).toEqual({ note: "Refund given" });
  await expect(ticket.getByRole("button", { name: "Reopen" })).toBeDisabled();
  await ticket.getByLabel("Reason").fill("Rider wrote again");
  await ticket.getByRole("button", { name: "Open a safety case" }).click();
  await expect.poll(() => state.calls.find((call) => call.path === "/api/v1/admin/tickets/TK1/case")?.body).toEqual({ reason: "Rider wrote again" });
  await ticket.getByRole("button", { name: "Reopen" }).click();
  await expect.poll(() => state.calls.find((call) => call.path === "/api/v1/admin/tickets/TK1/reopen")?.body).toEqual({ reason: "Rider wrote again" });
});

test("ready replies (owner \"Yes\"): an agent picks one into the answer", async ({ page }) => {
  const state = await fakeTripServer(page, { ...ALL, supportSettings: { country: "SE", replies: [{ id: "hello-sv", lang: "sv", title: "Första svar", text: "Hej! Vi tittar på det nu." }], topics: [] } });
  await signIn(page);
  await page.goto("/support");
  const ticket = page.getByTestId("live-ticket");
  await ticket.getByLabel("Ready reply").selectOption("hello-sv");
  await expect(ticket.getByLabel("Answer", { exact: true })).toHaveValue("Hej! Vi tittar på det nu.");
  await ticket.getByRole("button", { name: "Send answer" }).click();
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

test("checker MED1: another admin's claimed ticket is read-only here", async ({ page }) => {
  const state = await fakeTripServer(page, ALL);
  state.tickets[0]!["assignedTo"] = { adminId: "A2", name: "Erik Ek" };
  await signIn(page);
  await page.goto("/support");
  const ticket = page.getByTestId("live-ticket");
  await expect(ticket.getByTestId("live-ticket-others")).toContainText("Erik Ek works on this ticket");
  await expect(ticket.getByRole("button", { name: "Solve without a message" })).toBeDisabled();
  await expect(ticket.getByRole("button", { name: "Send answer" })).toBeDisabled();
});

test("owner 2026-11-03: a Super admin can take over another admin's ticket", async ({ page }) => {
  const state = await fakeTripServer(page, { admin: { ...ALL.admin, role: "super" } });
  state.tickets[0]!["assignedTo"] = { adminId: "A2", name: "Erik Ek" };
  await signIn(page);
  await page.goto("/support");
  const ticket = page.getByTestId("live-ticket");
  await ticket.getByRole("button", { name: "Take over" }).click();
  await expect.poll(() => state.calls.some((call) => call.method === "POST" && call.path === "/api/v1/admin/tickets/TK1/claim")).toBe(true);
  await expect(ticket).toContainText(`Works on it: ${ADMIN.name}`);
});

test("a non-super admin sees no Take over", async ({ page }) => {
  const state = await fakeTripServer(page, { admin: { ...ALL.admin, role: "support" } });
  state.tickets[0]!["assignedTo"] = { adminId: "A2", name: "Erik Ek" };
  await signIn(page);
  await page.goto("/support");
  await expect(page.getByTestId("live-ticket-others")).toBeVisible();
  await expect(page.getByTestId("live-ticket").getByRole("button", { name: "Take over" })).toHaveCount(0);
});
