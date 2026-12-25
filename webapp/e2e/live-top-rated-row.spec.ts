import { expect, test, type Page } from "@playwright/test";
import { ADMIN, fakeSettings, fakeTripServer, signIn } from "./live-fake";

/** Contract v0.18.257 topRatedRow { on }: Dispatch › Safety of a zone, read from and published into the rider document. */
const PERMS = { permissions: [...ADMIN.permissions, "settings.read", "settings.edit", "settings.publish", "dispatch.edit"] };
const LABEL = "Show the top-rated drivers row on";

async function open(page: Page, rider: Record<string, unknown>) {
  await page.setViewportSize({ width: 1440, height: 900 });
  await fakeTripServer(page, { admin: PERMS });
  const settings = await fakeSettings(page);
  const doc = settings.docs.get("rider_app_config:Z002")!;
  const riderDoc = { ...doc.document, ...rider };
  settings.docs.set("rider_app_config:Z002", { ...doc, document: riderDoc, live: riderDoc });
  await signIn(page, "Dashboard");
  await page.goto("/dispatch?zone=Z002&tab=safety");
  return { settings, card: page.getByRole("region", { name: "Top-rated drivers row" }) };
}

test("an older server (no field): on", async ({ page }) => {
  const { card } = await open(page, {});
  await expect(card.getByLabel(LABEL)).toBeChecked();
  await expect(card).toContainText("Off: riders see neither the row nor its page.");
});

test("a saved off is shown as off", async ({ page }) => {
  const { card } = await open(page, { topRatedRow: { on: false } });
  await expect(card.getByLabel(LABEL)).not.toBeChecked();
});

test("switched off and published: only the rider document of this zone gets it", async ({ page }) => {
  const { settings, card } = await open(page, { topRatedRow: { on: true } });
  await card.getByLabel(LABEL).locator("xpath=ancestor::label[1]").click();
  await page.getByRole("region", { name: "Publish" }).getByRole("button", { name: "Publish now" }).click();
  const modal = page.locator(".modal.open").last();
  const reason = modal.getByLabel(/^Reason$/);
  if ((await reason.count()) && (await reason.evaluate((node) => node.tagName)) === "SELECT" && (await reason.inputValue()) === "") await reason.selectOption({ index: 1 });
  await modal.getByRole("button", { name: "Confirm" }).click();
  const puts = () => settings.sent.filter((s) => s.method === "PUT" && JSON.stringify(s.body ?? {}).includes('"topRatedRow":{"on":false}'));
  await expect.poll(() => puts().length).toBeGreaterThan(0);
  for (const put of puts()) {
    expect(put.path).toMatch(/\/admin\/config\/rider_app_config$/);
    expect(put.body!["zoneId"]).toBe("Z002");
  }
});
