import { expect, test, type Page } from "@playwright/test";
import { ADMIN, fakeSettings, fakeTripServer, signIn } from "./live-fake";

/**
 * A money box of Pricing takes at most the decimals of its currency: "1,500" in a kronor box is refused with the
 * existing text and nothing can be published, as the refund and claim boxes already do. The body sent to the server is
 * what counts here.
 */
const WRONG = "Enter a number like 12.5, without spaces or thousands separators.";
const SEK = (amountMinor: number) => ({ amountMinor, currency: "SEK" });

async function open(page: Page, tab: string) {
  await page.setViewportSize({ width: 1440, height: 900 });
  await fakeTripServer(page, { admin: { language: "en", permissions: [...ADMIN.permissions, "settings.read", "settings.edit", "settings.publish", "dispatch.edit"] } });
  const server = await fakeSettings(page);
  await signIn(page, "Dashboard");
  await page.goto(`/pricing?scope=Z002&zone=Z002&tab=${tab}`);
  const sent = (doc: string) => server.sent.filter((call) => call.method === "PUT" && call.path.includes(doc)).map((call) => JSON.stringify(call.body));
  return sent;
}

/** Presses the button and answers its question, when the page lets him. */
async function press(page: Page, command: string) {
  const pressed = await page.locator(`[data-command="${command}"]`).click({ timeout: 3_000 }).then(() => true, () => false);
  if (!pressed) return;
  const modal = page.locator(".modal.open").last();
  await expect(modal.getByRole("button", { name: /^Confirm$/ })).toBeVisible();
  const all = modal.locator('[data-command="admin.confirm.tickAll"]');
  if (await all.count()) await all.click();
  else if (await modal.getByRole("checkbox").count()) await modal.getByRole("checkbox").first().check();
  const sure = modal.getByLabel("Yes, I'm sure");
  if (await sure.count()) await sure.check();
  const reason = modal.getByLabel(/^(Reason|Skäl)$/);
  if ((await reason.count()) && (await reason.inputValue()) === "") await reason.selectOption({ index: 1 });
  await modal.getByRole("button", { name: /^Confirm$/ }).click();
  await expect(modal).toHaveCount(0);
}

for (const typed of ["1,500", "1.500"]) {
  test(`a price typed as "${typed}" is refused and never sent as 1.50`, async ({ page }) => {
    const sent = await open(page, "prices");
    const box = page.getByLabel("Södermalm Movera Extra stop fee", { exact: true });
    // Another, good change waits too: also that one is not published while the box is red.
    await page.getByLabel("Södermalm Comfort Extra stop fee", { exact: true }).fill("37,5");
    await box.fill("");
    await box.pressSequentially(typed);
    await press(page, "admin.pricing.publish");
    expect(sent("pricing").filter((body) => body.includes(JSON.stringify(SEK(150))))).toEqual([]);
    expect(sent("pricing")).toEqual([]);
    await expect(box).toHaveValue(typed);
    await expect(page.locator("small.num-field-error")).toHaveText(WRONG);
    await expect(page.locator('[data-command="admin.pricing.publish"]')).toBeDisabled();
    if (process.env.SHOTS && typed === "1,500") {
      await box.evaluate((node) => node.scrollIntoView({ block: "center" }));
      await page.screenshot({ path: `${process.env.SHOTS}/price-after.png` });
    }
  });
}

test("the same price written without a separator goes to the server as typed", async ({ page }) => {
  const sent = await open(page, "prices");
  await page.getByLabel("Södermalm Movera Extra stop fee", { exact: true }).fill("37,5");
  await press(page, "admin.pricing.publish");
  await expect.poll(() => sent("pricing").length).toBe(1);
  expect(sent("pricing")[0]).toContain(JSON.stringify(SEK(3750)));
});

test("a refused price leaves nothing behind: with its box out of sight, Publish sends only the other change", async ({ page }) => {
  const sent = await open(page, "prices");
  const box = page.getByLabel("Södermalm Movera Extra stop fee", { exact: true });
  const before = await box.inputValue();
  await box.fill("");
  await box.pressSequentially("1,500");
  await page.getByLabel("Södermalm Comfort Extra stop fee", { exact: true }).fill("37,5");
  await expect(box).toHaveValue("1,500");
  await page.getByRole("tab", { name: "Fees" }).click();
  await expect(box).toHaveCount(0);
  await press(page, "admin.pricing.publish");
  await expect.poll(() => sent("pricing").length).toBe(1);
  expect(sent("pricing")[0]).toContain(JSON.stringify(SEK(3750)));
  expect(sent("pricing")[0]).not.toContain(JSON.stringify(SEK(150)));
  await page.getByRole("tab", { name: "Prices" }).click();
  await expect(box).toHaveValue(before);
});

test("Tips & limits: a limit typed as \"1,500\" is refused and never sent as 1.50", async ({ page }) => {
  const sent = await open(page, "extras");
  const box = page.getByLabel("Driver bonus limit", { exact: true });
  await expect(box).toBeVisible();
  await box.fill("");
  await box.pressSequentially("1,500");
  await press(page, "admin.pricing.saveCountry");
  expect(sent("country_rules")).toEqual([]);
  await expect(page.locator("small.num-field-error")).toHaveText(WRONG);
  await expect(page.locator('[data-command="admin.pricing.saveCountry"]')).toBeDisabled();
});
