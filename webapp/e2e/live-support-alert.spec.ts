import { expect, test } from "@playwright/test";
import { fakeTripServer, signIn } from "./live-fake";

// L-SUPPORT-ROLE-ALERT: the server refuses "Take it" on a support ticket alert to the support role (it needs
// riders.block or alerts.manage, contract.json#alertDesk.permissions). SUPPORT_ALERT_SHOTS=1 writes the pictures.
const FOUND = [
  { alertId: "ticket_open:TK1.k1", kind: "ticket_open", level: "critical", title: "Support ticket from Sara", titleT: { t: "Support ticket from {0}", a: ["Sara"] }, zoneId: "Z001", country: "SE", since: "2026-10-27T09:44:00Z", state: "open", ref: { ticketId: "TK1" } },
];
const SUPPORT = { name: "Maja Holm", firstName: "Maja", role: "support", permissions: ["overview.read", "trips.read", "trips.annotate", "riders.read", "riders.viewSensitive", "support.reply"] };

// Contract 0.18.246 (alertDesk.permissions.ticketOpen): support.reply may take a ticket_open alert, take only.
test("the support role may take the ticket alert, gets no button the server would refuse, and opens the ticket from it", async ({ page }) => {
  const state = await fakeTripServer(page, { admin: SUPPORT, serverAlerts: FOUND });
  await signIn(page);
  await page.goto("/alerts");
  const row = page.locator(".al-row").filter({ hasText: "Support ticket from Sara" });
  await expect(row).toBeVisible();
  await expect(row.getByRole("button", { name: "Take it" })).toHaveCount(1);
  for (const name of ["Solved", "Snooze", "Pass", "Mute 1 h"]) await expect(row.getByRole("button", { name })).toHaveCount(0);
  if (process.env["SUPPORT_ALERT_SHOTS"] === "1") await page.screenshot({ path: "e2e/support-alert/screenshots/support-role.png" });
  await row.getByRole("button", { name: "Take it" }).click();
  await expect.poll(() => state.calls.some((call) => call.method === "POST" && /\/admin\/alerts\/ticket_open(%3A|:)TK1\.k1\/take$/.test(call.path))).toBe(true);
  await page.goto("/alerts");
  await page.locator(".al-row").filter({ hasText: "Support ticket from Sara" }).getByRole("link", { name: "Open" }).click();
  await expect(page).toHaveURL(/\/tickets\/TK1/);
});

test("a Super admin still takes it", async ({ page }) => {
  const state = await fakeTripServer(page, { serverAlerts: FOUND });
  await signIn(page);
  await page.goto("/alerts");
  await page.locator(".al-row").filter({ hasText: "Support ticket from Sara" }).getByRole("button", { name: "Take it" }).click();
  await expect.poll(() => state.calls.some((call) => call.method === "POST" && /\/admin\/alerts\/ticket_open(%3A|:)TK1\.k1\/take$/.test(call.path))).toBe(true);
});
