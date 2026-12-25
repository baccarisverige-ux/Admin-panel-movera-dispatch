import { expect, test, type Page, type Route } from "@playwright/test";
import { API, fakeTripServer, signIn } from "./live-fake";

/**
 * The page To confirm on live (contract 0.18.226, adminApproval): money above the limit waits for a second admin on the
 * server. The page shows those requests, and says that nothing waits only after a read that found none.
 */
const CORS = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "content-type": "application/json" };
const answer = (route: Route, status: number, body: unknown) => route.fulfill({ status, headers: CORS, body: JSON.stringify(body) });
const request = (id: string) => ({ approvalId: id, action: "trip.refund", targetType: "refund", targetId: "T2001", status: "pending_approval", requestedBy: "A2", requestedAt: "2026-12-17T09:00:00Z", amount: { amountMinor: 250000, currency: "SEK" } });
const RIGHTS = ["overview.read", "settings.read", "finance.read", "approval.decide"];
const CALM = "Nothing is waiting. Good work.";
const inbox = (page: Page) => page.getByRole("region", { name: "Waiting for you" });
const count = (page: Page) => page.locator(".rp-card").filter({ hasText: "Money to approve" }).locator("b");

async function open(page: Page, permissions: string[], approvals: (route: Route, url: URL) => unknown) {
  await fakeTripServer(page, { admin: { role: "ops", permissions } });
  await page.route((url) => url.href.startsWith(`${API}/api/v1/admin/approvals`), (route) => (route.request().method() === "OPTIONS" ? route.fulfill({ status: 204, headers: CORS }) : approvals(route, new URL(route.request().url()))));
  await signIn(page);
  await page.goto("/confirm");
  await expect(page.getByRole("heading", { name: "To confirm" })).toBeVisible();
}

test("To confirm: a request that waits is counted, shown and leads to where it is decided", async ({ page }) => {
  await open(page, RIGHTS, (route) => answer(route, 200, { items: [request("apr_1")], nextCursor: null }));
  await expect(count(page)).toHaveText("1");
  await expect(inbox(page)).toContainText("Trip refund");
  await expect(inbox(page)).not.toContainText(CALM);
  await inbox(page).getByRole("button", { name: "Settings 0", exact: true }).click();
  await expect(inbox(page)).not.toContainText(CALM);
  await inbox(page).getByRole("button", { name: "Money 1", exact: true }).click();
  await inbox(page).getByRole("link", { name: "Open" }).click();
  await expect(page).toHaveURL(/\/payments\?tab=rules/);
  await expect(page.getByTestId("approvals-queue")).toBeVisible();
});

test("To confirm: requests on a second page are counted too", async ({ page }) => {
  await open(page, RIGHTS, (route, url) => answer(route, 200, url.searchParams.get("cursor") ? { items: [request("apr_2")], nextCursor: null } : { items: [request("apr_1")], nextCursor: "c2" }));
  await expect(count(page)).toHaveText("2");
});

test("To confirm: an admin who may not decide reads that he cannot see the requests", async ({ page }) => {
  await open(page, ["overview.read", "settings.read"], (route) => answer(route, 403, { code: "forbidden", reason: "missing_permission", message: "No", requestId: "r", retryable: false }));
  await expect(inbox(page)).toContainText("You cannot see money requests.");
  await expect(count(page)).toHaveText("—");
  await expect(inbox(page).getByRole("button", { name: "Money —", exact: true })).toBeVisible();
  await expect(inbox(page)).not.toContainText(CALM);
});

test("To confirm: while the read runs or when it fails, the page does not say that nothing waits", async ({ page }) => {
  let release = () => {};
  const held = new Promise<void>((resolve) => { release = resolve; });
  await open(page, RIGHTS, async (route) => { await held; return answer(route, 500, { code: "internal", message: "No", requestId: "r", retryable: false }); });
  await expect(inbox(page)).toContainText("Loading.");
  await expect(inbox(page)).not.toContainText(CALM);
  release();
  await expect(inbox(page).getByRole("alert")).toBeVisible({ timeout: 20_000 });
  await expect(count(page)).toHaveText("—");
  await expect(inbox(page)).not.toContainText(CALM);
});

test("To confirm: nothing waits is said after a read that found none", async ({ page }) => {
  await open(page, RIGHTS, (route) => answer(route, 200, { items: [], nextCursor: null }));
  await expect(count(page)).toHaveText("0");
  await expect(inbox(page)).toContainText(CALM);
});
