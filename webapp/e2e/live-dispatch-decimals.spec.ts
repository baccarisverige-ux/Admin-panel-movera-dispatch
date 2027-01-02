import { expect, test, type Page } from "@playwright/test";
import { ADMIN, fakeSettings, fakeTripServer, signIn } from "./live-fake";

/**
 * The money boxes of Dispatch take at most the decimals of their currency, as on Pricing: "1,500" in a kronor box is
 * refused with the existing text and Publish sends nothing while it stands there.
 */
const WRONG = "Enter a number like 12.5, without spaces or thousands separators.";

async function open(page: Page, tab: string) {
  await page.setViewportSize({ width: 1440, height: 900 });
  await fakeTripServer(page, { admin: { language: "en", permissions: [...ADMIN.permissions, "settings.read", "settings.edit", "settings.publish", "dispatch.edit"] } });
  const server = await fakeSettings(page);
  await signIn(page, "Dashboard");
  await page.goto(`/dispatch?zone=Z002&tab=${tab}`);
  return () => server.sent.filter((call) => call.method !== "GET").map((call) => `${call.method} ${call.path} ${JSON.stringify(call.body)}`);
}

/** Publish now, and its question, when the page lets him. */
async function publish(page: Page, sent: () => string[]) {
  await page.evaluate(() => window.scrollTo(0, 0));
  const pressed = await page.getByRole("region", { name: "Publish" }).getByRole("button", { name: "Publish now" }).click({ timeout: 3_000 }).then(() => true, () => false);
  if (!pressed) return;
  const modal = page.locator(".modal.open").last();
  await expect(modal.getByRole("button", { name: /^Confirm$/ })).toBeVisible();
  const places = modal.getByTestId("where-pick").getByRole("checkbox");
  if (await places.count()) await places.first().check();
  const sure = modal.getByLabel("Yes, I'm sure");
  if (await sure.count()) await sure.check();
  const reason = modal.getByLabel(/^Reason$/);
  if ((await reason.count()) && (await reason.inputValue()) === "") await reason.selectOption({ index: 1 });
  await modal.getByRole("button", { name: /^Confirm$/ }).click();
  // A confirmed publish always sends something: wait for it, so that the check below reads what went out.
  await expect.poll(() => sent().length).toBeGreaterThan(0);
}
const type = async (page: Page, label: string, text: string) => {
  const box = page.getByLabel(label, { exact: true });
  await box.fill("");
  await box.pressSequentially(text);
  return box;
};
const card = (page: Page) => page.getByRole("region", { name: "Rider cancel fees" });

test("a fixed cancel fee typed as \"1,500\" is refused and never sent as 1.5", async ({ page }) => {
  const sent = await open(page, "rides");
  // Another, good change waits too: also that one is not published while the box is red.
  await type(page, "Live trips Comfort fee", "46");
  const box = await type(page, "Live trips Movera fee", "1,500");
  await publish(page, sent);
  expect(sent()).toEqual([]);
  await expect(box).toHaveValue("1,500");
  await expect(card(page).locator("small.num-field-error")).toHaveText(WRONG);
  await expect(page.getByRole("region", { name: "Publish" }).getByRole("alert")).toContainText(WRONG);
  await expect(page.getByRole("region", { name: "Publish" }).getByRole("button", { name: "Publish now" })).toBeDisabled();
  if (process.env.SHOTS) {
    await box.evaluate((node) => node.scrollIntoView({ block: "center" }));
    await page.screenshot({ path: `${process.env.SHOTS}/dispatch-fee-after.png` });
  }
});

for (const [label, text] of [["Live trips Movera lowest fee", "1,500"], ["Live trips Movera highest fee", "1.500"]] as const) {
  test(`${label} typed as "${text}" is refused and never sent as 1.5`, async ({ page }) => {
    const sent = await open(page, "rides");
    await card(page).getByRole("radiogroup", { name: "Live trips Movera fee type" }).getByRole("radio", { name: "% of price" }).click();
    await page.getByLabel("Live trips Movera lowest fee", { exact: true }).fill("");
    await type(page, label, text);
    await publish(page, sent);
    expect(sent()).toEqual([]);
    await expect(page.getByRole("region", { name: "Publish" }).getByRole("alert")).toContainText(WRONG);
  });
}

test("the no-show fee of a far pickup typed as \"1,500\" is refused and never sent as 1.5", async ({ page }) => {
  const sent = await open(page, "rides");
  await type(page, "Far pickup free wait", "2");
  await type(page, "Far pickup no-show fee", "1,500");
  await publish(page, sent);
  expect(sent()).toEqual([]);
  await expect(page.getByRole("region", { name: "Publish" }).getByRole("alert")).toContainText(WRONG);
});

test("a refused fee leaves nothing behind: with its box out of sight, Publish sends the fee from before the typing", async ({ page }) => {
  const sent = await open(page, "rides");
  await card(page).getByRole("radiogroup", { name: "Live trips Movera fee type" }).getByRole("radio", { name: "% of price" }).click();
  const box = page.getByLabel("Live trips Comfort fee", { exact: true });
  await expect(box).toHaveValue("45");
  await type(page, "Live trips Comfort fee", "1,500");
  await expect(box).toHaveValue("1,500");
  await type(page, "Live trips Movera highest fee", "60");
  await card(page).getByRole("tab", { name: "Reservations" }).click();
  await publish(page, sent);
  expect(sent().join("\n")).toContain('"amountMinor":6000,');
  expect(sent().join("\n")).not.toContain('"type":"fixed","value":150,');
  expect(sent().join("\n")).toContain('"type":"fixed","value":4500,');
});

test("a refused highest fee leaves nothing behind, and the box takes the next amount typed", async ({ page }) => {
  await open(page, "rides");
  await card(page).getByRole("radiogroup", { name: "Live trips Movera fee type" }).getByRole("radio", { name: "% of price" }).click();
  const label = "Live trips Movera highest fee";
  const box = page.getByLabel(label, { exact: true });
  const before = await box.inputValue();
  await type(page, label, "1,500");
  await card(page).getByRole("tab", { name: "Reservations" }).click();
  await card(page).getByRole("tab", { name: "Live trips" }).click();
  await expect(box).toHaveValue(before);
  await type(page, label, "1,500");
  await type(page, label, "61,5");
  await box.blur();
  await card(page).getByRole("tab", { name: "Reservations" }).click();
  await card(page).getByRole("tab", { name: "Live trips" }).click();
  await expect(box).toHaveValue("61.5");
});

test("a refused fee never stands in another zone's box", async ({ page }) => {
  const sent = await open(page, "rides");
  const box = page.getByLabel("Live trips Movera fee", { exact: true });
  await type(page, "Live trips Movera fee", "1,500");
  await page.getByRole("navigation", { name: "Zones" }).getByRole("button", { name: /Östermalm/ }).click();
  await expect(page.getByText("1,500")).toHaveCount(0);
  await expect(box).not.toHaveValue("1,500");
  await expect(card(page).locator("small.num-field-error")).toHaveCount(0);
  expect(sent()).toEqual([]);
});

test("a cancel fee with two decimals, and an empty lowest fee, are published as typed", async ({ page }) => {
  const sent = await open(page, "rides");
  await card(page).getByRole("radiogroup", { name: "Live trips Movera fee type" }).getByRole("radio", { name: "% of price" }).click();
  await type(page, "Live trips Movera highest fee", "37,50");
  await page.getByLabel("Live trips Movera lowest fee", { exact: true }).fill("");
  await publish(page, sent);
  await expect.poll(() => sent().filter((call) => call.startsWith("PUT")).length).toBeGreaterThan(0);
  expect(sent().join("\n")).toMatch(/3750|37\.5/);
});

/** Types at the end of what stands in the box, as somebody who comes back to it. */
async function addLater(page: Page, label: string, text: string) {
  const box = page.getByLabel(label, { exact: true });
  await box.click();
  await box.press("End");
  await box.pressSequentially(text);
  return box;
}
const feeTab = (page: Page, name: string) => card(page).getByRole("tab", { name }).click();

test("a fee finished in a second visit of its box and refused goes back to the published fee", async ({ page }) => {
  const sent = await open(page, "rides");
  const label = "Live trips Comfort fee";
  const before = await page.getByLabel(label, { exact: true }).inputValue();
  await type(page, label, "1,50");
  await feeTab(page, "Reservations");
  await feeTab(page, "Live trips");
  await expect(page.getByLabel(label, { exact: true })).toHaveValue("1.5");
  await addLater(page, label, "00");
  await feeTab(page, "Reservations");
  await publish(page, sent);
  expect(sent()).toEqual([]);
  await feeTab(page, "Live trips");
  await expect(page.getByLabel(label, { exact: true })).toHaveValue(before);
});

test("a highest fee finished in a second visit of its box and refused goes back to no limit", async ({ page }) => {
  await open(page, "rides");
  await card(page).getByRole("radiogroup", { name: "Live trips Movera fee type" }).getByRole("radio", { name: "% of price" }).click();
  const label = "Live trips Movera highest fee";
  const box = page.getByLabel(label, { exact: true });
  const before = await box.inputValue();
  await type(page, label, "1,50");
  await feeTab(page, "Reservations");
  await feeTab(page, "Live trips");
  await addLater(page, label, "00");
  await feeTab(page, "Reservations");
  await feeTab(page, "Live trips");
  await expect(box).toHaveValue(before);
});

test("a percent fee over its maximum leaves nothing behind", async ({ page }) => {
  const sent = await open(page, "rides");
  await card(page).getByRole("radiogroup", { name: "Live trips Movera fee type" }).getByRole("radio", { name: "% of price" }).click();
  const label = "Live trips Movera fee";
  const before = await page.getByLabel(label, { exact: true }).inputValue();
  await type(page, label, "250");
  await expect(card(page).locator("small.num-field-error")).toContainText("at most 100");
  await feeTab(page, "Reservations");
  await feeTab(page, "Live trips");
  await expect(page.getByLabel(label, { exact: true })).toHaveValue(before);
  expect(sent()).toEqual([]);
});

test("minutes and hours over their maximum leave nothing behind, also after another page of Dispatch and in another zone", async ({ page }) => {
  const sent = await open(page, "rides");
  const wait = "Live trips Comfort free cancel minutes";
  const before = await page.getByLabel(wait, { exact: true }).inputValue();
  await type(page, wait, "9");
  const tabs = page.getByRole("tablist", { name: /rules|settings/i }).first();
  await tabs.getByRole("tab").filter({ hasText: /Drivers|Rest/ }).first().click();
  const hours = "Work hours before rest";
  const box = page.getByLabel(hours, { exact: true });
  const hoursBefore = await box.inputValue();
  await type(page, hours, "2");
  await page.getByRole("navigation", { name: "Zones" }).getByRole("button", { name: /Östermalm/ }).click();
  await expect(box).toHaveValue("2");
  await addLater(page, hours, "50");
  await expect(page.locator("small.num-field-error")).toContainText("at most 24");
  await page.getByRole("navigation", { name: "Zones" }).getByRole("button", { name: /Södermalm/ }).click();
  await expect(box).toHaveValue(hoursBefore);
  await tabs.getByRole("tab").filter({ hasText: /Rides/ }).first().click();
  await expect(page.getByLabel(wait, { exact: true })).toHaveValue("9");
  await addLater(page, wait, "999");
  await expect(card(page).locator("small.num-field-error")).toContainText("at most ");
  await feeTab(page, "Reservations");
  await feeTab(page, "Live trips");
  await expect(page.getByLabel(wait, { exact: true })).toHaveValue(before);
  expect(sent()).toEqual([]);
});

test("Discard takes a refused text away too", async ({ page }) => {
  await open(page, "rides");
  const label = "Live trips Movera fee";
  const box = page.getByLabel(label, { exact: true });
  const before = await box.inputValue();
  await type(page, "Live trips Comfort fee", "46");
  await type(page, label, "1,500");
  await page.getByRole("button", { name: "Discard" }).click();
  await expect(box).toHaveValue(before);
  await expect(card(page).locator("small.num-field-error")).toHaveCount(0);
});
