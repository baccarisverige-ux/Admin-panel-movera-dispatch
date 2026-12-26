import { expect, test, type Page } from "@playwright/test";
import { ADMIN, API, fakeSettings, fakeTripServer, signIn } from "./live-fake";

/**
 * The bank payouts switch on Dispatch, Rides & stops (contract v0.18.300, contract.json#bankPayouts), against a faked
 * server that asks the code at the publish as the contract says: the live value is changed once, with reason and code.
 */
const CORS = { "access-control-allow-origin": "*", "content-type": "application/json" };
const RIGHTS = { permissions: [...ADMIN.permissions, "settings.read", "settings.edit", "settings.publish", "dispatch.edit"] };
const KEY = "driver_app_config:Z002";
const GOOD = "123456";
const SHOTS = process.env.PW_SHOTS;
if (SHOTS) test.use({ deviceScaleFactor: 2 });
type Part = { on: boolean } | undefined;

async function open(page: Page, { live, saved, role = "super", contract = "0.18.300", french = false, phone = false }: { live?: Part; saved?: Part; role?: "super" | "ops"; contract?: string; french?: boolean; phone?: boolean } = {}) {
  await page.setViewportSize({ width: 1440, height: 1100 });
  await fakeTripServer(page, { admin: { ...RIGHTS, role } });
  const settings = await fakeSettings(page);
  await page.route(`${API}/healthz`, (route) => route.fulfill({ status: 200, headers: CORS, body: JSON.stringify({ status: "ok", contract }) }));
  const entry = settings.docs.get(KEY)!;
  const withPart = (part: Part) => ({ ...entry.document, ...(part ? { bankPayouts: part } : {}) });
  settings.docs.set(KEY, { ...entry, live: withPart(live), document: withPart(saved ?? live) });
  const tries: Record<string, unknown>[] = [];
  await page.route(`${API}/api/v1/admin/config/driver_app_config/publish`, (route) => {
    if (route.request().method() === "OPTIONS") return route.fallback();
    const body = route.request().postDataJSON() as Record<string, unknown>;
    tries.push(body);
    if (body["totpCode"] === GOOD) return route.fallback();
    return route.fulfill({ status: 403, headers: CORS, body: JSON.stringify({ code: "forbidden", message: "Wrong code.", requestId: "r-403", retryable: false, reason: "invalid_totp_code" }) });
  });
  await signIn(page, "Dashboard");
  if (french) {
    await page.getByTestId("language-quick-switch").getByRole("button", { name: /fr/i }).click();
    await expect(page.locator("html")).toHaveAttribute("lang", /^fr/);
  }
  if (phone) await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/dispatch?zone=Z002&tab=rides");
  const card = page.getByRole("region", { name: french ? "Virements bancaires aux chauffeurs" : "Bank payouts to drivers", exact: true });
  await expect(card).toBeVisible();
  const liveOn = () => (settings.docs.get(KEY)!.live?.["bankPayouts"] as Part)?.on;
  return { card, tries, liveOn, writes: () => settings.sent.filter((call) => call.method !== "GET") };
}

test("a Super admin turns it on with a reason and a code; a wrong code leaves it waiting, not live", async ({ page }) => {
  const { card, tries, liveOn } = await open(page);
  await expect(card.getByTestId("bank-payouts-state")).toHaveText("Off");
  await card.getByRole("button", { name: "Turn on bank payouts" }).click();
  const dialog = page.getByTestId("bank-payouts-dialog");
  await dialog.getByLabel("Reason", { exact: true }).fill("Test reason");
  await dialog.getByLabel("Your 6-digit code or a recovery code").fill("000000");
  await dialog.getByRole("button", { name: "Turn on bank payouts" }).click();
  await expect(page.getByText("That code is not right.", { exact: false }).first()).toBeVisible();
  expect(liveOn()).toBeUndefined();
  await page.reload();
  await expect(card.getByTestId("bank-payouts-state")).toHaveText("Off");
  await card.getByRole("button", { name: "Publish this change" }).click();
  await dialog.getByLabel("Reason", { exact: true }).fill("Test reason");
  await dialog.getByLabel("Your 6-digit code or a recovery code").fill(GOOD);
  await dialog.getByRole("button", { name: "Turn on bank payouts" }).click();
  await expect(card.getByTestId("bank-payouts-state")).toHaveText("On");
  expect(liveOn()).toBe(true);
  expect(tries.map((body) => [body["note"], body["totpCode"]])).toEqual([["Test reason", "000000"], ["Test reason", GOOD]]);
});

test("a waiting change is undone without a code and the live value stays", async ({ page }) => {
  const { card, tries, liveOn } = await open(page, { live: { on: true }, saved: { on: false } });
  await expect(card.getByTestId("bank-payouts-note")).toBeVisible();
  await card.getByRole("button", { name: "Undo this change" }).click();
  await expect(card.getByRole("button", { name: "Turn off bank payouts" })).toBeVisible();
  expect(liveOn()).toBe(true);
  expect(tries).toEqual([]);
});

test("Operations sees the value and the waiting change, with no button", async ({ page }) => {
  const { card, writes } = await open(page, { live: { on: true }, saved: { on: false }, role: "ops" });
  await expect(card.getByTestId("bank-payouts-state")).toHaveText("On");
  await expect(card).toContainText("Only a Super admin can change this.");
  await expect(card.locator('[data-command^="admin.server.bankPayouts"]')).toHaveCount(0);
  expect(writes()).toEqual([]);
});

test("switched off, its buttons and its warning are not greyed out: they can be used", async ({ page }) => {
  const { card } = await open(page, { saved: { on: true } });
  await expect(card.getByRole("button", { name: "Publish this change" })).toBeEnabled();
  await expect(card.locator(".dx-card-body")).toHaveCSS("opacity", "1");
});

test("a server without the switch: the card says so and has no button", async ({ page }) => {
  const { card } = await open(page, { contract: "0.18.270" });
  await expect(card).toContainText("This server does not have the bank payouts switch yet.");
  await expect(card.locator('[data-command^="admin.server.bankPayouts"]')).toHaveCount(0);
});

for (const phone of [false, true]) {
  test(`French, ${phone ? "phone" : "wide"}: card, question and waiting change fit the page`, async ({ page }) => {
    const name = phone ? "phone" : "wide";
    const shot = async (what: string) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}-${what}.png` }); };
    const fits = () => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
    const { card } = await open(page, { french: true, phone });
    await card.evaluate((node) => node.scrollIntoView({ block: "center" }));
    await shot("card");
    expect(await fits()).toBe(true);
    await card.getByRole("button", { name: "Activer les virements bancaires" }).click();
    const dialog = page.getByTestId("bank-payouts-dialog");
    await expect(dialog).toBeVisible();
    // The dialog fades in: a picture shows it when it has.
    await page.evaluate(() => Promise.all(document.getAnimations().filter((one) => one.effect?.getTiming().iterations !== Infinity).map((one) => one.finished.catch(() => null))));
    await shot("question");
    const inputs = dialog.locator("input");
    await inputs.nth(0).fill("Motif de test");
    await inputs.nth(1).fill("000000");
    const send = dialog.getByRole("button", { name: "Activer les virements bancaires" });
    await send.scrollIntoViewIfNeeded();
    await shot("question-end");
    await send.click();
    await expect(page.locator(".live-error").first()).toBeVisible();
    await page.reload();
    await expect(card.getByRole("button", { name: "Publier cette modification" })).toBeVisible();
    await card.evaluate((node) => node.scrollIntoView({ block: "center" }));
    await shot("waiting");
    expect(await fits()).toBe(true);
  });
}

for (const [language, title, sentence] of [
  ["en", "Bank payouts to drivers", "Bank payouts to drivers are switched on or off in each zone, not here. Open the zone."],
  ["fr", "Virements bancaires aux chauffeurs", "Les virements bancaires aux chauffeurs s’activent ou se désactivent dans chaque zone, pas ici. Ouvrez la zone."],
] as const) {
  test(`a country's Standard says it is done per zone and has no switch (${language})`, async ({ page }) => {
    const { writes } = await open(page, { french: language === "fr", phone: language === "fr" });
    await page.goto("/dispatch?scope=all,standard-SE&zone=standard-SE&tab=rides");
    const card = page.getByRole("region", { name: title, exact: true });
    await expect(card.getByTestId("bank-payouts-note")).toHaveText(sentence);
    await expect(card.locator('[data-command^="admin.server.bankPayouts"]')).toHaveCount(0);
    expect(writes()).toEqual([]);
    await card.evaluate((node) => node.scrollIntoView({ block: "center" }));
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/${language}-country.png` });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  });
}
