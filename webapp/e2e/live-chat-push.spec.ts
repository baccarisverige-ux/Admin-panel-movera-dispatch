import { expect, test, type Page } from "@playwright/test";
import { ADMIN, API, fakeSettings, fakeTripServer, signIn } from "./live-fake";

// L-CHAT-PUSH (contract v0.18.246 CountryRules.chat.awayPush): Pricing › Tips & limits › Chat, two switches per country.
// CHAT_PUSH_SHOTS=1 writes the pictures.
const DRIVER = "Notify the driver of a new chat message when the app is closed";

async function open(page: Page, contract: string, language?: { button: RegExp; code: string }) {
  await page.setViewportSize({ width: 1280, height: 900 });
  await fakeTripServer(page, { admin: { language: "en", permissions: [...ADMIN.permissions, "settings.read", "settings.edit", "settings.publish", "dispatch.edit"] } });
  const server = await fakeSettings(page);
  await page.route(`${API}/healthz`, (route) => route.fulfill({ status: 200, headers: { "access-control-allow-origin": "*", "content-type": "application/json" }, body: JSON.stringify({ status: "ok", contract }) }));
  await signIn(page, "Dashboard");
  if (language) {
    await page.getByTestId("language-quick-switch").getByRole("button", { name: language.button }).click();
    await expect(page.locator("html")).toHaveAttribute("lang", language.code);
  }
  await page.goto("/pricing?tab=extras&scope=standard-SE&zone=standard-SE");
  const card = page.getByTestId("chat-settings");
  await expect(card).toBeVisible();
  return { server, card };
}

test("a server that knows them: both off; the driver's is switched on, named in the unsaved changes and sent alone", async ({ page }) => {
  const { server, card } = await open(page, "0.18.246");
  await expect(card.getByTestId("chat-away-push-driver")).not.toBeChecked();
  await expect(card.getByTestId("chat-away-push-rider")).not.toBeChecked();
  await expect(card.getByText("Only the first name is shown, never the message.", { exact: true })).toBeVisible();
  await card.getByText(`${DRIVER}: Off`).click();
  await expect(card.getByText(`${DRIVER}: On`)).toBeVisible();
  await expect(page.getByRole("list", { name: "Unsaved changes" })).toHaveText(`${DRIVER}: Off → On`);
  server.sent.length = 0;
  await page.getByTestId("pricing-extras").locator('[data-command="admin.pricing.saveCountry"]').click();
  const modal = page.locator(".modal.open").last();
  const reason = modal.getByLabel(/^Reason$/);
  if ((await reason.count()) && (await reason.inputValue()) === "") await reason.selectOption({ index: 1 });
  await modal.getByRole("button", { name: /^Confirm$/ }).click();
  const puts = () => server.sent.filter((call) => call.method === "PUT" && call.path.includes("country_rules"));
  await expect.poll(() => puts().length).toBe(1);
  expect((puts()[0]!.body!["document"] as { chat: { awayPush: unknown } }).chat.awayPush).toEqual({ driver: true, rider: false });
});

test("an older server: the switches and their help line are not there", async ({ page }) => {
  const { card } = await open(page, "0.18.245");
  await expect(card.getByTestId("chat-sound")).toBeVisible();
  await expect(card.getByTestId("chat-away-push-driver")).toHaveCount(0);
  await expect(card.getByTestId("chat-away-push-rider")).toHaveCount(0);
  await expect(card.getByText("Only the first name is shown, never the message.")).toHaveCount(0);
});

for (const [code, button, label] of [["sv", /Svenska|Swedish|^SV$/i, "Avisera föraren om nytt chattmeddelande när appen är stängd"], ["fr", /Français|French|^FR$/i, "Prévenir le chauffeur d'un nouveau message quand l'application est fermée"], ["en", null, DRIVER]] as const) {
  test(`the words fit in ${code}, on a computer and at phone width`, async ({ page }) => {
    const { card } = await open(page, "0.18.246", button ? { button, code } : undefined);
    await expect(card.getByText(label)).toBeVisible();
    const row = card.getByTestId("chat-away-push-driver");
    await row.scrollIntoViewIfNeeded();
    if (process.env["CHAT_PUSH_SHOTS"] === "1") await page.screenshot({ path: `e2e/chat-push/screenshots/chat-${code}.png` });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(600); // the side menu slides away at phone width
    await row.scrollIntoViewIfNeeded();
    expect(await card.evaluate((node) => node.scrollWidth <= node.clientWidth + 1)).toBe(true);
    if (process.env["CHAT_PUSH_SHOTS"] === "1") await page.screenshot({ path: `e2e/chat-push/screenshots/chat-${code}-phone.png` });
  });
}
