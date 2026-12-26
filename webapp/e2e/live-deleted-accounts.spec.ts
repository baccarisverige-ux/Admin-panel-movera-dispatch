import { expect, test } from "@playwright/test";
import { ADMIN, API, TICKETS, fakeTripServer, signIn } from "./live-fake";

/**
 * v0.18.188 (contract.json#deletionFollowUp; owner 2026-11-29 "safe way" + "add a section in admin for drivers' and
 * riders' deleted account history"): Support marks the server's account_deletion follow-up ticket with its open-since
 * age, and People › Deleted accounts lists drivers and riders (status, kept counts, ticket link, no name after the
 * erase). Fails before: no mark, no /deleted-accounts page. SHOT_DIR=<dir> saves the screenshots.
 */
const ALL = { admin: { permissions: [...ADMIN.permissions, "support.reply", "riders.read", "drivers.read", "drivers.viewSensitive", "riders.viewSensitive"] } };
const opened = new Date(Date.now() - 3 * 86_400_000 - 3_600_000).toISOString();
const DELETION_TICKET = { ...TICKETS[0], ticketId: "TKDEL", tripId: undefined, openedBy: "driver", riderId: undefined, driverId: "D2847", category: "account_deletion", subject: "Radera mitt konto", status: "open", feedback: undefined, createdAt: opened, updatedAt: opened, lastMessageAt: opened, followUpDueAt: new Date(Date.parse(opened) + 2 * 86_400_000).toISOString(), late: { reply: false, solve: false, followUp: true } };
const DRIVERS = [
  { accountKind: "driver", accountId: "D2847", requestedAt: opened, startedBy: "person", status: "closed", eraseDueAt: new Date(Date.parse(opened) + 30 * 86_400_000).toISOString(), daysLeft: 27, firstName: "Ali", country: "SE", ticketId: "TKDEL", kept: { trips: 412, earningsEntries: 398, walletEntries: 0, debts: 1 } },
  { accountKind: "driver", accountId: "D3011", requestedAt: "2026-11-10T08:00:00Z", startedBy: "person", status: "reactivated", eraseDueAt: "2026-12-10T08:00:00Z", reactivatedAt: "2026-11-18T07:30:00Z", firstName: "Bo", country: "SE", ticketId: "TKREACT", kept: { trips: 120, earningsEntries: 118, walletEntries: 0, debts: 0 } },
  { accountKind: "driver", accountId: "drv_01M5ERASED", requestedAt: "2026-10-01T08:00:00Z", startedBy: "person", status: "erased", eraseDueAt: "2026-10-31T08:00:00Z", erasedAt: "2026-10-31T09:00:00Z", country: "SE", ticketId: "TKOLD", kept: { trips: 57, earningsEntries: 55, walletEntries: 0, debts: 0 } },
];
const RIDERS = [{ accountKind: "rider", accountId: "R501", requestedAt: "2026-11-20T10:00:00Z", startedBy: "person", status: "closed", eraseDueAt: "2026-12-20T10:00:00Z", daysLeft: 21, firstName: "Sara", country: "SE", kept: { trips: 9, earningsEntries: 0, walletEntries: 2, debts: 1 } }];

test.setTimeout(180_000);

test("support marks the deletion ticket with its age; the deleted accounts page lists drivers and riders", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const state = await fakeTripServer(page, { ...ALL, tickets: [{ ...DELETION_TICKET }, ...TICKETS.map((t) => ({ ...t }))] });
  await page.route(`${API}/api/v1/admin/deleted-accounts**`, async (route) => {
    const url = new URL(route.request().url());
    state.calls.push({ method: "GET", path: url.pathname + url.search, headers: {}, body: null });
    const items = url.searchParams.get("kind") === "rider" ? RIDERS : DRIVERS;
    await route.fulfill({ status: 200, headers: { "access-control-allow-origin": "*", "content-type": "application/json" }, body: JSON.stringify({ items }) });
  });
  await page.goto("/");
  await page.getByLabel("Email").waitFor({ timeout: 90_000 });
  await signIn(page);
  await page.goto("/support");
  await page.getByRole("group", { name: "Who wrote it" }).getByRole("button", { name: "Drivers" }).click();
  const mark = page.getByTestId("live-ticket-list").getByTestId("ticket-deletion-mark");
  await expect(mark).toHaveText("Account deleted · Open 3 days");
  await page.getByTestId("live-ticket-list").getByRole("button").first().click();
  const ticket = page.getByTestId("chat-pop");
  await ticket.getByRole("button", { name: "More" }).click();
  await expect(ticket.getByTestId("ticket-deletion-mark")).toBeVisible();
  await expect(ticket).toContainText("Follow-up only: the deletion cannot be blocked or undone from here.");
  // Owner "Yes, 30 days alert": past the Support setting the ticket says it is overdue (here a 2-day setting).
  await expect(ticket.getByTestId("ticket-follow-up")).toContainText("Overdue: follow up was due");
  if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/03-admin-support-deletion-ticket-en.png` });

  await page.goto("/deleted-accounts");
  await expect(page.getByRole("heading", { level: 2, name: "Deleted accounts" })).toBeVisible();
  const list = page.getByTestId("live-deleted-list");
  await expect(list.locator("[data-deleted='D2847']")).toContainText("Ali · D2847");
  await expect(list.locator("[data-deleted='D2847']")).toContainText("Closed, pending erase (27 days left)");
  await expect(list.locator("[data-deleted='D2847']")).toContainText("Trips: 412 · Earnings: 398 · Debts: 1");
  await expect(list.locator("[data-deleted='D2847'] a[href='/tickets/TKDEL']")).toBeVisible();
  await expect(list.locator("[data-deleted='D3011']")).toContainText("Reactivated on");
  const erased = list.locator("[data-deleted='drv_01M5ERASED']");
  await expect(erased).toContainText("Personal data erased on");
  await expect(erased).not.toContainText("·  drv");
  if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/04-admin-deleted-accounts-drivers-en.png`, fullPage: true });
  await page.getByRole("tab", { name: "Riders" }).click();
  await expect(list.locator("[data-deleted='R501']")).toContainText("Trips: 9 · Wallet: 2 · Debts: 1");
  await expect.poll(() => state.calls.some((c) => c.path.startsWith("/api/v1/admin/deleted-accounts?kind=rider"))).toBe(true);
  if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/05-admin-deleted-accounts-riders-en.png`, fullPage: true });
});
