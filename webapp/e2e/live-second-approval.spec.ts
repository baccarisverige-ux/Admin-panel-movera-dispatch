import { expect, test, type Route } from "@playwright/test";
import { API, fakeTripServer } from "./live-fake";

/**
 * v0.18.226 (contract.json#adminApproval; fix plan 13b, owner Q5 + P1 4a): Payments › Rules in Swedish — the second
 * approver setting (super admin: on / off, maximum per currency, reason + own code) and the approvals queue (approve /
 * reject; the requester's rejected request with the reason). Screenshots in docs/gates/second-approval/.
 */
test.use({ locale: "sv-SE" });
const SHOTS = "docs/gates/second-approval";
const CORS = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "GET,POST,PUT,PATCH,DELETE,OPTIONS" };
const json = (route: Route, status: number, body: unknown) => route.fulfill({ status, headers: { ...CORS, "content-type": "application/json" }, body: JSON.stringify(body) });

test("Q5 sv: the setting card (super admin) and the queue; a save sends minor units, reason and code; approve sends the note", async ({ page }) => {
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
      const status = url.searchParams.get("status");
      const items = status === "pending_approval"
        ? [{ approvalId: "apr_1", action: "trip.refund", targetType: "refund", targetId: "T2001", status: "pending_approval", requestedBy: "A2", requestedAt: "2026-12-17T09:00:00Z", amount: { amountMinor: 250000, currency: "SEK" } }]
        : status === "rejected"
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
  await expect(page.getByTestId("approvals-queue")).toBeVisible();
  await expect(page.getByTestId("approval-mine-closed")).toContainText("inte överenskommet med kunden");
  await page.getByTestId("approvals-queue").screenshot({ path: `${SHOTS}/sv-2-queue.png` });
  await page.getByTestId("approval-row").getByLabel("Anteckning").fill("ok enligt policy");
  await page.getByTestId("approval-row").getByRole("button", { name: "Godkänn" }).click();
  await expect.poll(() => decided.length).toBe(1);
  expect(JSON.parse(decided[0]!)).toEqual({ note: "ok enligt policy" });
});
