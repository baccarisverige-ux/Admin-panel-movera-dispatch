import { expect, test, type Page } from "@playwright/test";
import { ADMIN, fakeTripServer, signIn } from "./live-fake";

/**
 * Guard: the amount of a bonus campaign is money to drivers. Typed as "1,500" in a kronor zone it is refused with the
 * page's own text and nothing is sent; typed with two decimals it is sent as typed.
 */
const ring = (lng: number, lat: number, step: number) => [[lng, lat], [lng + step, lat], [lng + step, lat + step], [lng, lat + step], [lng, lat]];

async function fill(page: Page, amount: string) {
  // The page clock stands still, so the dates below stay allowed on every day this runs.
  await page.clock.setFixedTime(new Date("2027-01-04T09:00:00Z"));
  await fakeTripServer(page, { admin: { language: "en", permissions: [...ADMIN.permissions, "drivers.bonuses", "settings.read"] } });
  const sent: { amount?: unknown }[] = [];
  await page.route((url) => url.pathname === "/api/v1/admin/bonuses", (route) => {
    if (route.request().method() !== "POST") return route.fallback();
    sent.push(route.request().postDataJSON() as { amount?: unknown });
    return route.fulfill({ status: 503, contentType: "application/json", body: JSON.stringify({ error: { code: "unavailable", message: "x" } }) });
  });
  await signIn(page, "Dashboard");
  await page.goto("/drivers?view=bonuses");
  await page.getByRole("button", { name: /^New campaign/ }).click();
  const form = page.getByTestId("campaign-create");
  for (const label of ["Name in Swedish", "Name in French", "Name in English"]) await form.getByLabel(label, { exact: true }).fill("Morning rush");
  await form.getByLabel("Target (trips)", { exact: true }).fill("10");
  await form.getByLabel("Start date", { exact: true }).fill("2027-01-05");
  await form.getByLabel("End date", { exact: true }).fill("2027-01-06");
  await form.getByRole("button", { name: /file/i }).first().click();
  await form.getByLabel("Bonus area file").setInputFiles({ name: "area.geojson", mimeType: "application/geo+json", buffer: Buffer.from(JSON.stringify({ type: "Polygon", coordinates: [ring(18.07, 59.33, 0.005)] })) });
  await expect(form.getByText(/^Area: \d+ points$/)).toBeVisible();
  const box = form.getByLabel("Amount", { exact: true });
  await box.pressSequentially(amount);
  await form.getByRole("button", { name: "Start campaign" }).click();
  return { form, box, sent };
}

for (const typed of ["1,500", "1.500"]) {
  test(`a campaign amount typed as "${typed}" is refused and nothing is sent`, async ({ page }) => {
    const { form, box, sent } = await fill(page, typed);
    await expect(form.getByRole("alert")).toHaveText("Type an amount above 0 in the zone's currency, with at most its decimals.");
    await expect(box).toHaveValue(typed);
    expect(sent).toEqual([]);
  });
}

test("the same amount with two decimals is sent as typed", async ({ page }) => {
  const { sent } = await fill(page, "37,50");
  await expect.poll(() => sent.length).toBe(1);
  expect(sent[0].amount).toEqual({ amountMinor: 3750, currency: "SEK" });
});
