import { expect, test, type Page } from "@playwright/test";
import { ADMIN, fakeSettings, fakeTripServer, signIn } from "./live-fake";

/**
 * A money box of Pricing takes at most the decimals of its currency: "1,500" in a kronor box is refused with the
 * existing text and nothing can be published, as the refund and claim boxes already do. The body sent to the server is
 * what counts here.
 */
const WRONG = "Enter a number like 12.5, without spaces or thousands separators.";
const SEK = (amountMinor: number) => ({ amountMinor, currency: "SEK" });

async function open(page: Page, tab: string, scope = "Z002", zone = "Z002") {
  await page.setViewportSize({ width: 1440, height: 900 });
  await fakeTripServer(page, { admin: { language: "en", permissions: [...ADMIN.permissions, "settings.read", "settings.edit", "settings.publish", "dispatch.edit"] } });
  const server = await fakeSettings(page);
  await signIn(page, "Dashboard");
  await page.goto(`/pricing?scope=${scope}&zone=${zone}&tab=${tab}`);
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

/** Key by key, as a person types: on the way to "1,500" the box holds "1", "1," and "1,50". */
async function typed(page: Page, label: string, text: string) {
  const box = page.getByLabel(label, { exact: true });
  await expect(box).toBeVisible();
  const before = await box.inputValue();
  await box.click();
  await box.fill("");
  await box.pressSequentially(text);
  return { box, before };
}
const FEE = "Södermalm Movera Extra stop fee";
const OTHER = "Södermalm Comfort Extra stop fee";

test("a refused price leaves nothing behind when its tab is left: only the other change is sent", async ({ page }) => {
  const sent = await open(page, "prices");
  const { box, before } = await typed(page, FEE, "1,500");
  await typed(page, OTHER, "37,5");
  await expect(box).toHaveValue("1,500");
  await expect(page.locator('[data-command="admin.pricing.publish"]')).toBeDisabled();
  await page.getByRole("tab", { name: "Fees" }).click();
  await expect(box).toHaveCount(0);
  await press(page, "admin.pricing.publish");
  await expect.poll(() => sent("pricing").length).toBe(1);
  expect(sent("pricing")[0]).toContain(JSON.stringify(SEK(3750)));
  expect(sent("pricing")[0]).not.toContain(JSON.stringify(SEK(150)));
  await page.getByRole("tab", { name: "Prices" }).click();
  await expect(box).toHaveValue(before);
});

test("a refused price alone is no change: with its box out of sight there is nothing to publish", async ({ page }) => {
  const sent = await open(page, "prices");
  await typed(page, FEE, "1,500");
  await page.getByRole("tab", { name: "Fees" }).click();
  await press(page, "admin.pricing.publish");
  expect(sent("pricing")).toEqual([]);
});

test("a refused price leaves nothing behind when another zone, the Standard or another country is opened", async ({ page }) => {
  const sent = await open(page, "prices", "all,standard-SE");
  const zone = (name: RegExp) => page.locator('[data-command="admin.pricing.zone"]').filter({ hasText: name });
  for (const away of [/Östermalm/, /Standard/]) {
    const { box, before } = await typed(page, FEE, "1,500");
    await zone(away).first().click();
    await expect(box).toHaveCount(0);
    await press(page, "admin.pricing.publish");
    expect(sent("pricing")).toEqual([]);
    await zone(/Södermalm/).first().click();
    await expect(box).toHaveValue(before);
  }
  await typed(page, FEE, "1,500");
  await page.getByRole("radiogroup", { name: "Country" }).getByText("France").click();
  await expect(page.getByLabel(FEE, { exact: true })).toHaveCount(0);
  await press(page, "admin.pricing.publish");
  expect(sent("pricing")).toEqual([]);
});

test("a refused price corrected in the same box is published as corrected, and \"12,\" still counts as 12", async ({ page }) => {
  const sent = await open(page, "prices");
  const highest = "Södermalm Comfort Maximum fare";
  const { box, before } = await typed(page, highest, "1,500");
  expect(before).not.toBe("1500");
  await typed(page, highest, "1500");
  await expect(box).toHaveValue("1500");
  await typed(page, OTHER, "12,");
  await press(page, "admin.pricing.publish");
  await expect.poll(() => sent("pricing").length).toBe(1);
  expect(sent("pricing")[0]).toContain(JSON.stringify(SEK(150000)));
  expect(sent("pricing")[0]).toContain(JSON.stringify(SEK(1200)));
});

test("Tips & limits: a refused limit leaves nothing behind when the tab is left", async ({ page }) => {
  const sent = await open(page, "extras");
  const { box, before } = await typed(page, "Driver bonus limit", "1,500");
  await page.getByRole("tab", { name: "Prices" }).click();
  await expect(box).toHaveCount(0);
  await page.getByRole("tab", { name: "Tips & limits" }).click();
  await expect(box).toHaveValue(before);
  await press(page, "admin.pricing.saveCountry");
  expect(sent("country_rules")).toEqual([]);
});
