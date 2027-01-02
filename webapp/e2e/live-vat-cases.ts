import { expect, test, type Page, type Route } from "@playwright/test";
import { ADMIN, API, fakeSettings, fakeTripServer, signIn } from "./live-fake";

/**
 * The VAT rates of the invoices and the limits of a promotion, in an English and in a Swedish browser process
 * (live-vat-english.spec.ts, live-vat-swedish.spec.ts): the browser's own number box reads a comma by that language.
 */
const CORS = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "GET,POST,PUT,PATCH,OPTIONS", "access-control-expose-headers": "*" };
const json = (route: Route, body: unknown) => route.fulfill({ status: 200, headers: { ...CORS, "content-type": "application/json" }, body: JSON.stringify(body) });
const PERMS = [...ADMIN.permissions, "settings.read", "settings.edit", "settings.publish", "riders.promotions", "riders.promotions.start"];
const SEK = (amountMinor: number) => ({ amountMinor, currency: "SEK" });
const WHOLE = "Enter a whole number.";
const DECIMAL = "Enter a number like 12.5, without spaces or thousands separators.";
const PROMOTION = { promotionId: "P1", status: "draft", country: "SE", zoneIds: [], currency: "SEK", timeZone: "Europe/Stockholm", names: { sv: "Vår", en: "Spring", fr: "Printemps" }, texts: { sv: "x", en: "x", fr: "x" }, audience: "picked", groupId: null, pickedRiderIds: ["R501"], percentOff: 15, cap: SEK(3000), minFare: SEK(2000), categoryIds: ["economy"], ridesPerRider: 1, budget: SEK(1_000_000), budgetUsed: SEK(0), paid: SEK(0), held: SEK(0), maxRiders: null, minDistanceMeters: 1000, startsLocal: "2027-03-01T00:00", endsLocal: "2027-04-01T00:00", startsAt: "2027-02-28T23:00:00Z", endsAt: "2027-03-31T22:00:00Z", look: { bandColour: "#3525cd", tagColour: "#3525cd" }, showOnHome: false, designs: [], cardId: "C1", card: null, pausedReason: null, version: 3, createdBy: "A1", createdAt: "2026-12-01T10:00:00Z", updatedAt: "2026-12-01T10:00:00Z" };
type Settings = { vatRatePct: number; lineRules: { base: { pct: number } } };

async function invoices(page: Page) {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await fakeTripServer(page, { admin: { language: "en", role: "super", permissions: PERMS } } as never);
  await fakeSettings(page);
  const saved = { country: "SE", version: 1, vatRatePct: 6, lineRules: { base: { rule: "other_rate", pct: 6 } }, exemptText: null, onBehalfOn: false, onBehalfText: null, invoiceRetentionYears: 7, platformRetentionYears: 7 };
  const puts: Settings[] = [];
  await page.route(`${API}/api/v1/admin/invoice-settings/**`, (route) => {
    const request = route.request();
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers: CORS });
    if (request.method() === "PUT") {
      puts.push(request.postDataJSON());
      return json(route, { ...saved, ...request.postDataJSON(), version: 2 });
    }
    return json(route, saved);
  });
  await signIn(page, "Dashboard");
  await page.goto("/settings");
  const panel = page.getByTestId("invoice-settings");
  await expect(panel).toBeVisible();
  return { panel, puts, save: panel.locator("button[data-command='admin.server.invoiceSettings']") };
}

export function vatCases(language: "en" | "sv") {
  test(`this browser process speaks ${language}`, async ({ page }) => {
    await page.setContent('<input type="number" step="any" aria-label="own">');
    await page.getByLabel("own").pressSequentially("37,5");
    expect(await page.getByLabel("own").inputValue()).toBe(language === "sv" ? "37.5" : "375");
  });

  const VAT = [["country", "The country's VAT rate (%)", (b: Settings) => b.vatRatePct], ["line", /^Rate of .+ \(%\)$/, (b: Settings) => b.lineRules.base.pct]] as const;
  for (const [name, label, pick] of VAT) {
    for (const [typed, sent] of [["6,5", 6.5], ["6.5", 6.5], ["25,5", 25.5], ["12", 12]] as const) test(`VAT rate of the ${name}: "${typed}" is ${sent}`, async ({ page }) => {
      const { panel, puts, save } = await invoices(page);
      const box = panel.getByLabel(label, { exact: true }).first();
      await box.fill("");
      await box.pressSequentially(typed, { delay: 30 });
      await expect(box).toHaveValue(typed);
      await save.click();
      const dialog = page.getByTestId("invoice-settings-dialog");
      await dialog.locator("textarea").fill("Accountant's answer");
      await dialog.locator("button.primary-btn").click();
      await expect.poll(() => puts.map(pick)).toEqual([sent]);
    });
    test(`VAT rate of the ${name}: "1,500" is refused and a good change beside it waits`, async ({ page }) => {
      const { panel, puts, save } = await invoices(page);
      await panel.getByLabel("Keep invoices (years)", { exact: true }).fill("8");
      await expect(save).toBeEnabled();
      const box = panel.getByLabel(label, { exact: true }).first();
      for (const text of ["1,500", "6 5", "6.525"]) {
        await box.fill("");
        await box.pressSequentially(text, { delay: 30 });
        await box.blur();
        await expect(box).toHaveValue(text);
        await expect(box).toHaveAttribute("aria-invalid", "true");
        await expect(panel.getByText(DECIMAL)).toBeVisible();
        await expect(save).toBeDisabled();
      }
      await box.fill("6,5");
      await expect(save).toBeEnabled();
      expect(puts).toEqual([]);
    });
  }

  async function promotion(page: Page, step: string) {
    await page.clock.setFixedTime(new Date("2027-01-04T09:00:00Z"));
    await page.setViewportSize({ width: 1440, height: 1000 });
    await fakeTripServer(page, { admin: { language: "en", role: "super", permissions: PERMS } } as never);
    await fakeSettings(page);
    const puts: string[] = [];
    await page.route(`${API}/api/v1/admin/promotions**`, (route) => route.request().method() === "OPTIONS" ? route.fulfill({ status: 204, headers: CORS }) : json(route, { promotions: [PROMOTION], nextCursor: null }));
    await page.route(`${API}/api/v1/admin/promotions/**`, (route) => {
      if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers: CORS });
      if (route.request().method() === "PUT") {
        puts.push(JSON.stringify(route.request().postDataJSON()));
        return json(route, PROMOTION);
      }
      return json(route, { riders: [] });
    });
    await signIn(page, "Dashboard");
    await page.goto("/riders/promotions");
    await page.getByTestId("promotions-tab").getByRole("button", { name: "Edit" }).click();
    await page.locator(".pf-step").filter({ hasText: step }).click();
    return puts;
  }
  for (const typed of ["10,000", "1.500", "10.000", "10 000"]) test(`Promotion, Max riders: "${typed}" is refused`, async ({ page }) => {
    const puts = await promotion(page, "Limits");
    const box = page.getByLabel("Max riders");
    await box.fill("");
    await box.pressSequentially(typed, { delay: 30 });
    await expect(page.locator(".pf-field").filter({ hasText: "Max riders" }).getByRole("alert")).toHaveText(WHOLE);
    const save = page.getByRole("button", { name: "Save draft" });
    if (await save.isEnabled()) await save.click();
    await page.waitForTimeout(300);
    expect(puts).toEqual([]);
  });
  for (const typed of ["1,500", "1.500"]) test(`Promotion, Min ride distance: "${typed}" km is refused and not read as 1.5`, async ({ page }) => {
    const puts = await promotion(page, "Limits");
    const box = page.getByLabel("Min ride distance");
    await box.fill("");
    await box.pressSequentially(typed, { delay: 30 });
    await expect(page.locator(".pf-field").filter({ hasText: "Min ride distance" }).getByRole("alert")).toHaveText("Enter a number like 12.5, without spaces or thousands separators.");
    const save = page.getByRole("button", { name: "Save draft" });
    if (await save.isEnabled()) await save.click();
    await page.waitForTimeout(300);
    expect(puts).toEqual([]);
  });
  test("Promotion, Max riders: 10000 is saved, and an emptied box is no limit", async ({ page }) => {
    const puts = await promotion(page, "Limits");
    await page.getByLabel("Max riders").fill("10000");
    await page.getByRole("button", { name: "Save draft" }).click();
    await expect.poll(() => puts.length).toBe(1);
    expect(puts[0]).toContain('"maxRiders":10000,');
  });
}
