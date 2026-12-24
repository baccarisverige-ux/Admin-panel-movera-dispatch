import { expect, test, type Page } from "@playwright/test";
import { API, fakeTripServer, signIn } from "./live-fake";

/**
 * Page job (owner 2026-12-23 19:28, Rules ANSWERS:553): no half table that looks whole. The server answers the first
 * page with a nextCursor: the waiting list and Crashes & errors say that only the first ones are shown.
 */
async function withMore(page: Page, path: RegExp, items: unknown[]) {
  await page.route(path, (route) => route.request().method() === "GET"
    ? route.fulfill({ status: 200, contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: JSON.stringify({ items, nextCursor: "c2" }) })
    : route.fallback());
}

test("Waiting list with more on the server: the note says only the first are shown", async ({ page }) => {
  const at = "2026-10-29T10:00:00Z";
  await fakeTripServer(page);
  await withMore(page, new RegExp(`${API}/api/v1/admin/waitlist`), [{ phone: "+46701740634", app: "driver", locale: "sv", firstAt: at, lastAt: at, count: 2 }]);
  await signIn(page);
  await page.goto("/waitlist");
  await expect(page.getByTestId("list-more-note")).toHaveText("Only the first 1 are shown. There are more on the server.");
});

test("Crashes & errors with more on the server: the note says only the first are shown", async ({ page }) => {
  await fakeTripServer(page, { admin: { role: "viewer", permissions: ["overview.read"] } });
  await withMore(page, new RegExp(`${API}/api/v1/admin/errors\\?`), [
    { id: "E1", app: "rider", platform: "ios", appVersions: ["2.1.0"], message: "Old rider error", kind: "error", count: 2, devices: 2, firstSeen: "2026-10-20T10:00:00Z", lastSeen: "2026-10-27T10:00:00Z", status: "open" },
  ]);
  await signIn(page);
  await page.getByRole("link", { name: "Crashes & errors", exact: true }).click();
  await expect(page.getByTestId("list-more-note")).toHaveText("Only the first 1 are shown. There are more on the server.");
});

test("a last page (no nextCursor) shows no note", async ({ page }) => {
  await fakeTripServer(page, { waitlist: [] });
  await signIn(page);
  await page.goto("/waitlist");
  await expect(page.getByText("Nobody is on the waiting list yet.")).toBeVisible();
  await expect(page.getByTestId("list-more-note")).toHaveCount(0);
});
