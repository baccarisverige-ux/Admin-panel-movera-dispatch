import { expect, test, type Route } from "@playwright/test";
import { API, fakeTripServer } from "./live-fake";

/**
 * Contract v0.18.319 (contract.json#adminApproval.moneyDirection): the Approvals page in French. The + or −
 * before the sum says whether a waiting request adds or takes money (owner 25 Dec: on every kind); a row without the field (an older server) has no sign.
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
  await page.goto("/approvals");
  const rows = page.getByTestId("approvals-waiting").getByRole("listitem");
  await expect(rows).toHaveCount(5);
  await expect(rows.nth(0)).toContainText(/Ajustement de paiement\+2.500,00.kr.*D1/);
  await expect(rows.nth(1)).toContainText(/Ajustement de paiement−2.500,00.kr.*D2/);
  await expect(rows.nth(2)).toContainText(/Ajustement de paiement2.500,00.kr.*D3/);
  await expect(rows.nth(3)).toContainText(/−2.500,00.kr.*Course T1/);
  await expect(rows.nth(4)).toContainText(/\+2.500,00.kr.*Course T2/);
  // The words of the add / take form stand in the window of an adjustment.
  for (const [at, words] of [[0, "Ajouter de l'argent (+)"], [1, "Retirer de l'argent (−)"]] as const) {
    await rows.nth(at).getByTestId("approval-open").click();
    await expect(page.getByRole("dialog")).toContainText(words);
    await page.keyboard.press("Escape");
  }
});
