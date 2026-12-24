import { expect, test, type Page } from "@playwright/test";
import { API, fakeTripServer, signIn } from "./live-fake";

/**
 * Page job (owner 2026-12-23 19:28), after #522: the waiting list and Crashes & errors said "only the first are shown";
 * now "Load more" reads the next page (cursor), and on the last page the button and the note go away.
 */
async function twoPages(page: Page, path: string, first: unknown[], second: unknown[]) {
  await page.route(new RegExp(`${API}/api/v1${path}`), (route) => {
    if (route.request().method() !== "GET") return route.fallback();
    const cursor = new URL(route.request().url()).searchParams.get("cursor");
    const body = cursor === "c2" ? { items: second, nextCursor: null } : { items: first, nextCursor: "c2" };
    return route.fulfill({ status: 200, contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: JSON.stringify(body) });
  });
}

test("Waiting list: Load more reads the next page; then no button and no note", async ({ page }) => {
  const at = "2026-10-29T10:00:00Z";
  await fakeTripServer(page);
  await twoPages(page, "/admin/waitlist", [{ phone: "+46701740634", app: "driver", locale: "sv", firstAt: at, lastAt: at, count: 2 }], [{ phone: "+33612345678", app: "rider", locale: "fr", firstAt: at, lastAt: at, count: 1 }]);
  await signIn(page);
  await page.goto("/waitlist");
  await expect(page.getByTestId("list-more-note")).toBeVisible();
  await expect(page.getByText("+33 6 12 34 56 78")).toHaveCount(0);
  await page.getByRole("button", { name: "Load more" }).click();
  await expect(page.getByText("+33 6 12 34 56 78")).toBeVisible();
  await expect(page.getByText("+46 70 174 06 34")).toBeVisible();
  await expect(page.getByRole("button", { name: "Load more" })).toHaveCount(0);
  await expect(page.getByTestId("list-more-note")).toHaveCount(0);
});

test("Crashes & errors: Load more reads the next page; then no button and no note", async ({ page }) => {
  const group = (id: string, message: string) => ({ id, app: "rider", platform: "ios", appVersions: ["2.1.0"], message, kind: "error", count: 1, devices: 1, firstSeen: "2026-10-20T10:00:00Z", lastSeen: "2026-10-27T10:00:00Z", status: "open" });
  await fakeTripServer(page, { admin: { role: "viewer", permissions: ["overview.read"] } });
  await twoPages(page, "/admin/errors\\?", [group("E1", "First page error")], [group("E2", "Second page error")]);
  await signIn(page);
  await page.getByRole("link", { name: "Crashes & errors", exact: true }).click();
  await expect(page.getByText("First page error")).toBeVisible();
  await expect(page.getByText("Second page error")).toHaveCount(0);
  await page.getByRole("button", { name: "Load more" }).click();
  await expect(page.getByText("Second page error")).toBeVisible();
  await expect(page.getByRole("button", { name: "Load more" })).toHaveCount(0);
  await expect(page.getByTestId("list-more-note")).toHaveCount(0);
});
