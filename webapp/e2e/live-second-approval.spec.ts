import { expect, test, type Route } from "@playwright/test";
import { API, fakeTripServer } from "./live-fake";

/**
 * v0.18.226 (contract.json#adminApproval; fix plan 13b, owner Q5 + P1 4a): Payments › Rules in Swedish — the second
 * approver setting (super admin: on / off, maximum per currency, reason + own code) and the approvals queue (approve /
 * reject; the requester's rejected request with the reason), which is on its own page, Approvals, with a link here. Screenshots in docs/gates/second-approval/.
 */
test.use({ locale: "sv-SE" });
const SHOTS = "docs/gates/second-approval";
const CORS = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "GET,POST,PUT,PATCH,DELETE,OPTIONS" };
const json = (route: Route, status: number, body: unknown) => route.fulfill({ status, headers: { ...CORS, "content-type": "application/json" }, body: JSON.stringify(body) });

test("Q5 sv: the setting card (super admin) and the queue; a save sends minor units, reason and code; approve is one touch", async ({ page }) => {
  await fakeTripServer(page, { admin: { language: "sv", role: "super", permissions: ["overview.read", "finance.read", "finance.edit", "approval.decide", "payments.refund"] } });
  const puts: unknown[] = [];
  const decided: string[] = [];
  let setting = { on: true, maxMinor: { SEK: 200000, EUR: 18000 }, defaults: { on: true, maxMinor: { SEK: 200000, EUR: 18000 } } };
  await page.route(`${API}/api/v1/admin/**`, async (route) => {
    const req = route.request();
    if (req.method() === "OPTIONS") return route.fulfill({ status: 204, headers: CORS });
    const url = new URL(req.url());
    if (url.pathname === "/api/v1/admin/payments/second-approval" && req.method() === "GET") return json(route, 200, setting);
    if (url.pathname === "/api/v1/admin/payments/second-approval" && req.method() === "PUT") {
      puts.push(req.postDataJSON());
      setting = { ...setting, maxMinor: (req.postDataJSON() as { maxMinor: Record<string, number> }).maxMinor as typeof setting.maxMinor };
      return json(route, 200, setting);
    }
    if (url.pathname === "/api/v1/admin/approvals") {
      const statuses = url.searchParams.getAll("status");
      const items = statuses.includes("pending_approval")
        ? [{ approvalId: "apr_1", action: "trip.refund", targetType: "refund", targetId: "T2001", status: "pending_approval", requestedBy: "A2", requestedAt: "2026-12-17T09:00:00Z", amount: { amountMinor: 250000, currency: "SEK" } }]
        : statuses.includes("rejected")
          ? [{ approvalId: "apr_0", action: "refund.paid", targetType: "refund", targetId: "R10", status: "rejected", requestedBy: "A1", requestedAt: "2026-12-16T09:00:00Z", decidedBy: "A2", decisionNote: "inte överenskommet med kunden", amount: { amountMinor: 300000, currency: "SEK" } }]
          : [];
      return json(route, 200, { items });
    }
    if (/^\/api\/v1\/admin\/approvals\/apr_1\/approve$/.test(url.pathname)) {
      decided.push(JSON.stringify(req.postDataJSON()));
      return json(route, 200, { approvalId: "apr_1", status: "approved" });
    }
    return route.fallback();
  });
  await page.goto("/");
  await page.locator('input[type="email"]').fill("owner@movera.se");
  await page.locator('input[type="password"]').fill("correct-horse");
  await page.locator('button[type="submit"]').click();
  await expect(page.locator('input[type="password"]')).toHaveCount(0);
  await page.goto("/payments?tab=rules");
  await expect(page.getByTestId("second-approval-setting")).toBeVisible();
  await expect(page.getByTestId("second-approval-state")).toContainText("PÅ");
  await page.getByTestId("second-approval-setting").screenshot({ path: `${SHOTS}/sv-1-setting.png` });
  await page.getByLabel("Maxbelopp i TND").fill("600");
  await page.getByLabel("Skäl").first().fill("TND-gräns från ägaren");
  await page.getByTestId("second-approval-setting").getByLabel("Din 6-siffriga kod").fill("123456");
  await page.getByTestId("second-approval-setting").getByRole("button", { name: "Spara" }).click();
  await expect.poll(() => puts.length).toBe(1);
  expect(puts[0]).toEqual({ on: true, maxMinor: { SEK: 200000, EUR: 18000, TND: 600000 }, reason: "TND-gräns från ägaren", totpCode: "123456" });
  // The queue moved to its own page (owner 25 Dec): here only a link is left.
  await expect(page.getByRole("button", { name: "Godkänn" })).toHaveCount(0);
  await page.getByTestId("approvals-link").click();
  await expect(page).toHaveURL(/\/approvals/);
  await expect(page.getByTestId("approvals-history")).toContainText("inte överenskommet med kunden");
  await page.getByTestId("approvals-waiting").screenshot({ path: `${SHOTS}/sv-2-queue.png` });
  await page.getByTestId("approvals-waiting").getByRole("button", { name: "Godkänn" }).click();
  await expect.poll(() => decided.length).toBe(1);
  expect(JSON.parse(decided[0]!)).toEqual({});
});

// v0.18.226 Part B (contract.json#adminApproval.partB, Fable ruling 7): the queue names the new money actions in Swedish,
// a weekly run shows its count and the total per currency (never added), and the setting says 600 TND.
test("Part B sv: queue rows for a weekly run (count + total per currency), a driver bonus and a wallet credit; the setting text", async ({ page }) => {
  await fakeTripServer(page, { admin: { language: "sv", role: "super", permissions: ["overview.read", "finance.read", "finance.edit", "approval.decide", "payments.refund"] } });
  const setting = { on: true, maxMinor: { SEK: 200000, EUR: 18000, TND: 600000 }, defaults: { on: true, maxMinor: { SEK: 200000, EUR: 18000, TND: 600000 } } };
  const row = (approvalId: string, action: string, extra: Record<string, unknown>) => ({ approvalId, action, targetType: "payout", targetId: "SE:2026-12-14", status: "pending_approval", requestedBy: "A2", requestedAt: "2026-12-17T09:00:00Z", ...extra });
  await page.route(`${API}/api/v1/admin/**`, async (route) => {
    const req = route.request();
    if (req.method() === "OPTIONS") return route.fulfill({ status: 204, headers: CORS });
    const url = new URL(req.url());
    if (url.pathname === "/api/v1/admin/payments/second-approval") return json(route, 200, setting);
    if (url.pathname === "/api/v1/admin/approvals") {
      const items = url.searchParams.get("status") === "pending_approval" ? [
        row("apr_run", "money.payout_run", { amount: { amountMinor: 900000, currency: "TND" }, run: { count: 3, total: [{ amountMinor: 250000, currency: "SEK" }, { amountMinor: 900000, currency: "TND" }] } }),
        row("apr_bonus", "money.driver_bonus", { targetType: "trip", targetId: "T3001", amount: { amountMinor: 300000, currency: "SEK" } }),
        row("apr_wallet", "money.wallet_credit", { targetType: "rider", targetId: "R77", amount: { amountMinor: 20000, currency: "EUR" } }),
      ] : [];
      return json(route, 200, { items });
    }
    return route.fallback();
  });
  await page.goto("/");
  await page.locator('input[type="email"]').fill("owner@movera.se");
  await page.locator('input[type="password"]').fill("correct-horse");
  await page.locator('button[type="submit"]').click();
  await expect(page.locator('input[type="password"]')).toHaveCount(0);
  await page.goto("/payments?tab=rules");
  await expect(page.getByTestId("second-approval-setting")).toContainText("Andra godkännare för pengaåtgärder");
  await expect(page.getByTestId("second-approval-info")).toContainText("600 TND");
  await page.getByTestId("second-approval-setting").screenshot({ path: `${SHOTS}/sv-5-part-b-setting.png` });
  await page.getByTestId("approvals-link").click();
  const rows = page.getByTestId("approvals-waiting").getByRole("listitem");
  await expect(rows).toHaveCount(3);
  await expect(rows.nth(0)).toContainText("Veckans utbetalningskörning");
  await expect(rows.nth(0)).toContainText("3 utbetalningar");
  await expect(rows.nth(0)).toContainText("2 500,00 kr");
  await expect(rows.nth(0)).toContainText("900.000 DT");
  await expect(rows.nth(1)).toContainText("Förarbonus på en resa");
  await expect(rows.nth(2)).toContainText("Kredit till kundens plånbok");
  await page.getByTestId("approvals-waiting").screenshot({ path: `${SHOTS}/sv-6-part-b-queue.png` });
});
