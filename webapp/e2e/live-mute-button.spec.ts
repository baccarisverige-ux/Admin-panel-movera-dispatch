import { expect, test } from "@playwright/test";
import { fakeTripServer, signIn } from "./live-fake";

/**
 * Row L-MUTE-BUTTON-REFUSED (supervisor 2026-12-23): the server lets only alerts.manage mute or unmute a kind of alert
 * (contract.json#alertDesk.commands.mute). A role that may act on alerts but not manage them (finance) gets neither button;
 * a Super admin keeps both. MUTE_SHOTS=1 writes the picture.
 */
const FOUND = [
  { alertId: "payment_failed:T2002.k1", kind: "payment_failed", level: "important", title: "A ride payment failed", zoneId: "Z001", country: "SE", since: "2026-10-27T09:44:00Z", state: "open", ref: { tripId: "T2002" } },
];
const book = () => ({ rev: 1, settings: { extras: { snooze: true, pass: false, mute: true, fixLink: true } }, rules: [], records: [], mutes: { booked_at_risk: { until: "2099-01-01T00:00:00Z", by: "A1" } }, quiet: { on: false, from: "22:00", to: "07:00" }, people: [{ adminId: "A1", name: "Nora Lind" }] });
const FINANCE = { name: "Astrid Ek", firstName: "Astrid", role: "finance", permissions: ["overview.read", "riders.read", "finance.read", "finance.edit", "payments.refund", "audit.read", "approval.decide"] };

async function confirm(page: import("@playwright/test").Page) {
  const modal = page.locator(".modal.open").last();
  await expect(modal).toBeVisible();
  const reason = modal.getByLabel(/^Reason$/);
  if ((await reason.count()) && (await reason.evaluate((node) => node.tagName)) === "SELECT" && (await reason.inputValue()) === "") await reason.selectOption({ index: 1 });
  await modal.getByRole("button", { name: "Confirm" }).click();
}

test("finance sees the alert and the muted line, but no Mute 1 h and no Unmute", async ({ page }) => {
  const state = await fakeTripServer(page, { admin: FINANCE, serverAlerts: FOUND, alertBook: book() });
  await signIn(page);
  await page.goto("/alerts");
  const row = page.locator(".al-row").filter({ hasText: "A ride payment failed" });
  await expect(row).toBeVisible();
  await row.click();
  await expect(page.locator(".al-muted-line")).toBeVisible();
  await expect(page.getByRole("button", { name: "Snooze" }).first()).toBeVisible();
  await expect(page.getByRole("button", { name: "Mute 1 h" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Unmute" })).toHaveCount(0);
  if (process.env["MUTE_SHOTS"] === "1") await page.screenshot({ path: "e2e/mute-button/screenshots/finance.png" });
  expect(state.calls.some((call) => call.path.startsWith("/api/v1/admin/alerts/mutes/"))).toBe(false);
});

test("a Super admin still mutes and unmutes", async ({ page }) => {
  const state = await fakeTripServer(page, { serverAlerts: FOUND, alertBook: book() });
  await signIn(page);
  await page.goto("/alerts");
  await page.locator(".al-row").filter({ hasText: "A ride payment failed" }).click();
  await page.getByRole("button", { name: "Mute 1 h" }).first().click();
  await confirm(page);
  await expect.poll(() => state.calls.some((call) => call.method === "PUT" && call.path.startsWith("/api/v1/admin/alerts/mutes/payment_failed"))).toBe(true);
  await page.getByRole("button", { name: "Unmute" }).first().click();
  await confirm(page);
  await expect.poll(() => state.calls.some((call) => call.method === "DELETE" && call.path.startsWith("/api/v1/admin/alerts/mutes/"))).toBe(true);
});
