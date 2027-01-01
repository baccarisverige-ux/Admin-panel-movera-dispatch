import { expect, test, type Page } from "@playwright/test";
import { fakeTripServer, signIn } from "./live-fake";

/** Alerts › Settings, "Unusually large driver payout": the limits are amounts of money, with the rule of every other money box. */
const WRONG = "Enter a number like 12.5, without spaces or thousands separators.";
type Settings = { kinds: Record<string, { limits: { important: number | null; critical: number | null } }>; extras: { snooze: boolean } };

async function open(page: Page) {
  const state = await fakeTripServer(page);
  await signIn(page, "Dashboard");
  await page.goto("/alerts");
  await page.getByRole("tab", { name: "Settings" }).click();
  const group = page.getByRole("group", { name: "Unusually large driver payout limits" });
  await expect(group).toBeVisible();
  const sent = () => state.calls.filter((call) => call.method === "PUT" && call.path === "/api/v1/admin/alerts/settings").map((call) => (call.body as { settings: Settings }).settings);
  return { box: group.getByLabel("Important limit", { exact: true }), group, sent };
}
/** Saves, and answers the question, when the page lets him. */
async function save(page: Page) {
  const pressed = await page.getByRole("button", { name: "Save settings" }).click({ timeout: 2_000 }).then(() => true, () => false);
  if (!pressed) return;
  const modal = page.locator(".modal.open");
  const sure = modal.getByLabel(/^Yes, I/);
  if (await sure.count()) await sure.check();
  await modal.getByRole("button", { name: "Confirm" }).click();
  await expect(modal).toHaveCount(0);
}
/** Another change, so that there is something to save. */
const other = (page: Page) => page.getByRole("switch", { name: "Snooze on" }).evaluate((node: HTMLInputElement) => node.click());

for (const text of ["1,500", "1.500"]) {
  test(`the payout limit typed as "${text}" is refused and never saved as 1.5`, async ({ page }) => {
    const { box, group, sent } = await open(page);
    await expect(box).toHaveValue("8000");
    await box.fill("");
    await box.pressSequentially(text);
    await expect(group.locator("small.num-field-error")).toHaveText(WRONG);
    await other(page);
    await save(page);
    expect(sent()).toEqual([]);
    await expect(page.getByRole("button", { name: "Save settings" })).toBeDisabled();
  });
}

test("a refused payout limit leaves nothing behind when its alert is switched off and another change is saved", async ({ page }) => {
  const { box, group, sent } = await open(page);
  await box.fill("");
  await box.pressSequentially("1,50");
  await box.blur();
  await box.click();
  await box.press("End");
  await box.pressSequentially("0");
  await page.getByRole("switch", { name: "Unusually large driver payout on", exact: true }).evaluate((node: HTMLInputElement) => node.click());
  await expect(group).toHaveCount(0);
  await save(page);
  await expect.poll(() => sent().length).toBe(1);
  expect(sent()[0].kinds.payout_big.limits.important).toBe(8000);
});

test("guard: 8500,50 is saved as typed", async ({ page }) => {
  const { box, sent } = await open(page);
  await box.fill("");
  await box.pressSequentially("8500,50");
  await save(page);
  await expect.poll(() => sent().length).toBe(1);
  expect(sent()[0].kinds.payout_big.limits.important).toBe(8500.5);
});

test("Discard takes the refused text away too", async ({ page }) => {
  const { box, group } = await open(page);
  await box.fill("");
  await box.pressSequentially("1,500");
  await page.getByRole("button", { name: "Discard" }).click();
  await expect(box).toHaveValue("8000");
  await expect(group.locator("small.num-field-error")).toHaveCount(0);
});
