import { expect, test, type Route } from "@playwright/test";
import { API, fakeTripServer } from "./live-fake";

/**
 * Contract v0.18.319 (contract.json#adminApproval.moneyDirection): Payments › Rules in French. The queue says whether a
 * waiting payout adjustment adds or takes money; a row without the field (an older server) and the driver pay rows read as before.
 */
test.use({ locale: "fr-FR" });
const CORS = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "GET,POST,PUT,OPTIONS" };
const json = (route: Route, body: unknown) => route.fulfill({ status: 200, headers: { ...CORS, "content-type": "application/json" }, body: JSON.stringify(body) });

test("the queue shows add or take money", async ({ page }) => {
  await fakeTripServer(page, { admin: { language: "fr", role: "super", permissions: ["overview.read", "finance.read", "finance.edit", "approval.decide"] } });
  const row = (approvalId: string, action: string, extra: Record<string, unknown>) => ({ approvalId, action, targetType: "driver", targetId: approvalId, status: "pending_approval", requestedBy: "A2", requestedAt: "2026-12-25T09:00:00Z", amount: { amountMinor: 250000, currency: "SEK" }, ...extra });
  await page.route(`${API}/api/v1/admin/**`, async (route) => {
    if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers: CORS });
    const url = new URL(route.request().url());
    if (url.pathname === "/api/v1/admin/payments/second-approval") return json(route, { on: true, maxMinor: { SEK: 200000 }, defaults: { on: true, maxMinor: { SEK: 200000 } } });
    if (url.pathname === "/api/v1/admin/approvals") return json(route, { items: url.searchParams.get("status") === "pending_approval" ? [
      row("D1", "money.payout_adjustment", { moneyDirection: "added" }), row("D2", "money.payout_adjustment", { moneyDirection: "taken" }), row("D3", "money.payout_adjustment", {}),
      row("T1", "money.driver_pay", { targetType: "trip", moneyDirection: "taken" }), row("T2", "trip.adjust", { targetType: "trip", moneyDirection: "added" }),
    ] : [] });
    return route.fallback();
  });
  await page.goto("/");
  await page.locator('input[type="email"]').fill("owner@movera.se");
  await page.locator('input[type="password"]').fill("correct-horse");
  await page.locator('button[type="submit"]').click();
  await expect(page.locator('input[type="password"]')).toHaveCount(0);
  await page.goto("/payments?tab=rules");
  const rows = page.getByTestId("approval-row");
  await expect(rows).toHaveCount(5);
  await expect(rows.nth(0)).toContainText(/2.500,00.kr · Ajouter de l'argent \(\+\) · D1/);
  await expect(rows.nth(1)).toContainText(/2.500,00.kr · Retirer de l'argent \(−\) · D2/);
  await expect(rows.nth(2)).toContainText(/Ajustement de paiement · 2.500,00.kr · D3/);
  await expect(rows.nth(3)).toContainText(/2.500,00.kr · T1/);
  await expect(rows.nth(4)).toContainText(/2.500,00.kr · T2/);
  await expect(page.getByTestId("approval-direction")).toHaveCount(2);
});
