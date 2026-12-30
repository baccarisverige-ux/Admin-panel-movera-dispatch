import { expect, test } from "@playwright/test";
import { API, fakeTripServer, signIn } from "./live-fake";

/**
 * Owner 2026-12-29 ("Only maybe the admin panel." then "Okay, do it."): when the server stops answering, a red banner
 * at the top of every admin page says so; it goes away by itself once the server answers again. Admin only.
 */
const TEXT = "The server is not answering. Changes may not be saved until it answers again.";
const SHOTS = process.env.SERVER_DOWN_SHOTS;

test("the server stops answering: a red banner on the page; it answers again: the banner goes away by itself", async ({ page }) => {
  test.setTimeout(60_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  await fakeTripServer(page);
  await signIn(page);
  const banner = page.getByTestId("server-down-banner");
  await expect(banner).toHaveCount(0);

  // The server goes away: every call to it (the API and /healthz) gets no answer.
  const noAnswer = (route: import("@playwright/test").Route) => route.abort("connectionrefused");
  await page.route(`${API}/**`, noAnswer);
  await page.getByRole("link", { name: "Trips", exact: true }).first().click();
  // Before/after picture (RULE PROOF): the page 12 s after the server went away.
  if (SHOTS) { await page.waitForTimeout(12_000); await page.screenshot({ path: `${SHOTS}/down-12s.png` }); }
  await expect(banner).toBeVisible({ timeout: 20_000 });
  await expect(banner).toHaveText(TEXT);
  await expect(banner).toHaveAttribute("role", "alert");
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/after-down.png` });

  // On another page too.
  await page.getByRole("link", { name: "Drivers", exact: true }).first().click();
  await expect(banner).toBeVisible();

  // The server is back: the banner goes by itself, without a reload.
  await page.unroute(`${API}/**`, noAnswer);
  await expect(banner).toHaveCount(0, { timeout: 20_000 });
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/after-back.png` });
});

test("a server that answers with an error is still answering: no banner", async ({ page }) => {
  await fakeTripServer(page);
  await signIn(page);
  await page.route(`${API}/api/v1/admin/trips**`, (route) => route.fulfill({ status: 500, headers: { "Access-Control-Allow-Origin": "*", "content-type": "application/json" }, body: JSON.stringify({ code: "internal", message: "Boom", requestId: "r-500", retryable: false }) }));
  await page.getByRole("link", { name: "Trips", exact: true }).first().click();
  await page.waitForTimeout(7_000);
  await expect(page.getByTestId("server-down-banner")).toHaveCount(0);
});
