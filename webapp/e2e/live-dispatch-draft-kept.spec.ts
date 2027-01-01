import { expect, test, type Page } from "@playwright/test";
import { ADMIN, fakeSettings, fakeTripServer, signIn } from "./live-fake";

/** DEEP-ADMIN-DISPATCH-DRAFT-GOES-LIVE on the real Dispatch page: a colleague's saved draft never goes live unnamed. */
const RIGHTS = { language: "en", permissions: [...ADMIN.permissions, "settings.read", "settings.edit", "settings.publish", "dispatch.edit"] };
type Settings = Awaited<ReturnType<typeof fakeSettings>>;
if (process.env.PW_SHOTS) test.use({ deviceScaleFactor: 2 });
const shot = async (page: Page, name: string) => { if (process.env.PW_SHOTS) await page.screenshot({ path: `${process.env.PW_SHOTS}/${name}.png` }); };
const part = (doc: Record<string, unknown> | undefined, name: string) => (doc?.[name] ?? {}) as Record<string, unknown>;
const publishBar = (page: Page) => page.getByRole("region", { name: "Publish", exact: true });

async function start(page: Page): Promise<Settings> {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await fakeTripServer(page, { admin: RIGHTS as never });
  const settings = await fakeSettings(page);
  await signIn(page, "Dashboard");
  return settings;
}
/** A colleague's "Save draft": the server keeps it beside what is live. */
function colleagueDraft(s: Settings, key: string) {
  const row = s.docs.get(key)!;
  const live = row.live ?? row.document;
  s.docs.set(key, { ...row, version: row.version + 1, live, document: { ...live, favourite: { ...part(live, "favourite"), maxKm: 9 } } });
}
async function changeRaise(page: Page, value: string) {
  const raise = page.getByRole("region", { name: "Rider raise limit" });
  await raise.getByLabel("Rider raise limit").fill(value);
  await raise.getByLabel("Rider raise limit").blur();
}
async function publishNow(page: Page) {
  await publishBar(page).getByRole("button", { name: "Publish now" }).click();
  const modal = page.locator(".modal.open").last();
  // The list of places is its own file: it is there a moment after the dialog.
  await expect(modal.getByTestId("where-pick")).toBeVisible();
  const all = modal.locator('[data-command="admin.confirm.tickAll"]');
  if (await all.count()) await all.click();
  const reason = modal.getByLabel(/^Reason$/);
  if ((await reason.count()) && (await reason.inputValue()) === "") await reason.selectOption({ index: 1 });
  await shot(page, "order2c-confirm");
  await modal.getByRole("button", { name: /^Confirm$/ }).click();
}

test("a colleague saves a draft while the page is open: Publish is refused, nothing is live and the draft stays", async ({ page }) => {
  const s = await start(page);
  await page.goto("/dispatch?zone=Z002");
  await changeRaise(page, "2.5");
  colleagueDraft(s, "dispatch:Z002");
  const [draft, sent] = [s.docs.get("dispatch:Z002")!, s.sent.length];
  await page.waitForTimeout(11_000);
  await publishNow(page);
  await expect(page.getByText("The settings changed since you opened them. Reload the page and make your change again.").first()).toBeVisible();
  await shot(page, "order2c-refused");
  expect(s.sent.slice(sent).filter((call) => call.method !== "GET")).toEqual([]);
  expect(s.docs.get("dispatch:Z002")).toEqual(draft);
});

test("a draft saved before the page was opened, on a country Standard: it is shown as not live, and its value is named before it goes live", async ({ page }) => {
  const s = await start(page);
  const key = "dispatch:standard-SE";
  colleagueDraft(s, key);
  await page.goto("/dispatch?scope=standard-SE&zone=standard-SE");
  await expect(publishBar(page)).toContainText("1 change not live yet");
  await changeRaise(page, "2.5");
  await expect(publishBar(page)).toContainText("2 changes not live yet");
  await publishBar(page).getByRole("button", { name: "See changes" }).click();
  await expect(page.getByLabel("Changes not live yet")).toContainText("Favourite max distance: 4 → 9");
  await shot(page, "order2c-named");
  await publishNow(page);
  await expect.poll(() => part(s.docs.get(key)!.live, "raisePrice")["maxFactor"]).toBe(2.5);
  expect(part(s.docs.get(key)!.live, "favourite")["maxKm"]).toBe(9);
});

const CHANGED = "The settings changed since you opened them. Reload the page and make your change again.";

test("a draft from before the page was opened holds a value this page does not know: Publish is refused and the draft stays", async ({ page }) => {
  const s = await start(page);
  const key = "dispatch:Z002";
  colleagueDraft(s, key);
  s.docs.set(key, { ...s.docs.get(key)!, document: { ...s.docs.get(key)!.document, madeLater: { on: true } } });
  await page.goto("/dispatch?zone=Z002");
  await changeRaise(page, "2.5");
  const [draft, sent] = [s.docs.get(key)!, s.sent.length];
  await publishNow(page);
  await expect(page.getByText(CHANGED).first()).toBeVisible();
  expect(s.sent.slice(sent).filter((call) => call.method !== "GET")).toEqual([]);
  expect(s.docs.get(key)).toEqual(draft);
});

test("Go back to Standard: a colleague saves a draft while the page is open: refused, the zone and the draft stay", async ({ page }) => {
  const s = await start(page);
  const key = "dispatch:Z002";
  await page.goto("/dispatch?zone=Z002");
  await expect(page.getByTestId("standard-bar")).toContainText("settings of its own");
  colleagueDraft(s, key);
  const [draft, sent] = [s.docs.get(key)!, s.sent.length];
  await page.waitForTimeout(11_000);
  await page.locator('button[data-command="admin.config.useStandard"]').click();
  const modal = page.locator(".modal.open").last();
  const reason = modal.getByLabel(/^Reason$/);
  if ((await reason.count()) && (await reason.inputValue()) === "") await reason.selectOption({ index: 1 });
  await modal.getByRole("button", { name: /^Confirm$/ }).click();
  await expect(page.getByText(CHANGED).first()).toBeVisible();
  await shot(page, "order2c-standard-refused");
  expect(s.sent.slice(sent).filter((call) => call.method !== "GET")).toEqual([]);
  expect(s.docs.get(key)).toEqual(draft);
});
