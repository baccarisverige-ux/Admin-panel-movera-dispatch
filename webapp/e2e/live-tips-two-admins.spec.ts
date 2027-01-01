import { expect, test, type Page } from "@playwright/test";
import { ADMIN, fakeSettings, fakeSurge, fakeTripServer, signIn } from "./live-fake";

/** DEEP-ADMIN-TIPS-LIMITS-OVERWRITE on the real Tips & limits tab: a colleague's newer value is never put back. */
const sek = (kr: number) => ({ amountMinor: kr * 100, currency: "SEK" });
const KEY = "country_rules:standard-SE";
type Settings = Awaited<ReturnType<typeof fakeSettings>>;
if (process.env.PW_SHOTS) test.use({ deviceScaleFactor: 2 });
const shot = async (page: Page, name: string) => { if (process.env.PW_SHOTS) await page.screenshot({ path: `${process.env.PW_SHOTS}/${name}.png` }); };
const panel = (page: Page) => page.getByTestId("pricing-extras");

async function open(page: Page): Promise<Settings> {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await fakeTripServer(page, { admin: { language: "en", permissions: [...ADMIN.permissions, "settings.read", "settings.edit", "settings.publish", "dispatch.edit"] } });
  const s = await fakeSettings(page);
  await fakeSurge(page);
  const row = s.docs.get(KEY)!;
  const document = { ...row.document, maxRiderDebt: sek(300), walletCreditMax: sek(5000) };
  s.docs.set(KEY, { ...row, document, live: document });
  await signIn(page, "Dashboard");
  await page.goto("/pricing?tab=extras&scope=standard-SE&zone=standard-SE");
  await expect(panel(page).getByLabel("Tip 1", { exact: true })).toHaveValue("10");
  return s;
}
/** A colleague's save, as the server keeps it; what this page read is older than its 10 s read window by then. */
async function colleague(page: Page, s: Settings, change: Record<string, unknown>) {
  const now = s.docs.get(KEY)!;
  const document = { ...now.document, ...change };
  s.docs.set(KEY, { ...now, version: now.version + 2, liveVersion: now.liveVersion + 1, document, live: document });
  await page.waitForTimeout(11_000);
}
async function saveTip(page: Page, value: string) {
  await panel(page).getByLabel("Tip 1", { exact: true }).fill(value);
  await panel(page).locator('[data-command="admin.pricing.saveCountry"]').click();
  const modal = page.locator(".modal.open").last();
  // The list of places is its own file: it is there a moment after the dialog.
  await expect(modal.getByTestId("where-pick")).toBeVisible();
  const all = modal.locator('[data-command="admin.confirm.tickAll"]');
  if (await all.count()) await all.click();
  const reason = modal.getByLabel(/^Reason$/);
  if ((await reason.count()) && (await reason.inputValue()) === "") await reason.selectOption({ index: 1 });
  await modal.getByRole("button", { name: /^Confirm$/ }).click();
}
const firstTip = (s: Settings) => (s.docs.get(KEY)!.live!["tips"] as Array<{ amount: unknown }>)[0]!.amount;

test("one tip is changed on a page opened before a colleague's save: both changes are live", async ({ page }) => {
  const s = await open(page);
  await colleague(page, s, { maxRiderDebt: sek(50), walletCreditMax: sek(100) });
  await saveTip(page, "12");
  await expect.poll(() => firstTip(s)).toEqual(sek(12));
  expect(s.docs.get(KEY)!.live!["maxRiderDebt"]).toEqual(sek(50));
  expect(s.docs.get(KEY)!.live!["walletCreditMax"]).toEqual(sek(100));
  await page.reload();
  await expect(panel(page).getByLabel(/^Max rider debt/).first()).toHaveValue("50");
  await panel(page).getByLabel(/^Max rider debt/).first().scrollIntoViewIfNeeded();
  await shot(page, "order2b-after-save");
});

test("both changed the same tip: refused with the existing text, and the colleague's stays live", async ({ page }) => {
  const s = await open(page);
  await colleague(page, s, { tips: [{ amount: sek(25), enabled: true }] });
  const sent = s.sent.length;
  await saveTip(page, "12");
  await expect(page.getByText("The settings changed since you opened them. Reload the page and make your change again.").first()).toBeVisible();
  await shot(page, "order2b-same-value");
  expect(firstTip(s)).toEqual(sek(25));
  expect(s.sent.slice(sent).filter((call) => call.method !== "GET" && call.path.includes("country_rules"))).toEqual([]);
});

test("two zones chosen: the other one gets what is live in the shown zone, not the older copy on the page", async ({ page }) => {
  const s = await open(page);
  const standard = s.docs.get(KEY)!;
  const key = (id: string) => `country_rules:${id}`;
  const limit = (kr: number) => ({ driverBonus: { defaultLimit: sek(kr), hardMax: sek(1000) } });
  for (const id of ["Z002", "Z003"]) {
    const document: Record<string, unknown> = { ...standard.document, ...limit(200), zoneId: id };
    for (const name of ["walletCreditMax", "maxRiderDebt", "driverOwesLimit", "emergencyNumbers", "sosContactsSms"]) delete document[name];
    s.docs.set(key(id), { ...standard, document, live: document });
  }
  await page.goto("/pricing?tab=extras&scope=Z003,Z002&zone=Z002");
  await expect(panel(page).getByLabel("Tip 1", { exact: true })).toHaveValue("10");
  const now = s.docs.get(key("Z002"))!;
  const document = { ...now.document, ...limit(50) };
  s.docs.set(key("Z002"), { ...now, version: now.version + 2, liveVersion: now.liveVersion + 1, document, live: document });
  await page.waitForTimeout(11_000);
  await saveTip(page, "12");
  for (const id of ["Z002", "Z003"]) {
    await expect.poll(() => (s.docs.get(key(id))!.live!["tips"] as Array<{ amount: unknown }>)[0]!.amount, id).toEqual(sek(12));
    expect((s.docs.get(key(id))!.live!["driverBonus"] as Record<string, unknown>)["defaultLimit"], id).toEqual(sek(50));
  }
});
