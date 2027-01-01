import { expect, test, type Page } from "@playwright/test";
import { ADMIN, API, fakeSettings, fakeSurge, fakeTripServer, signIn } from "./live-fake";

/** DEEP-ADMIN-PUBLISHED-NOT-LIVE on the real Pricing page: what it shows and says is what riders pay. */
const PERMS = [...ADMIN.permissions, "settings.read", "settings.edit", "settings.publish", "dispatch.edit"];
const sek = (kr: number) => ({ amountMinor: kr * 100, currency: "SEK" });
type Settings = Awaited<ReturnType<typeof fakeSettings>>;
const PUBLISH = `${API}/api/v1/admin/config/pricing/publish`;
const CHANGED = "The settings changed since you opened them. Reload the page and make your change again.";

if (process.env.PW_SHOTS) test.use({ deviceScaleFactor: 2 });

async function start(page: Page) {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await fakeTripServer(page, { admin: { language: "en", permissions: PERMS } });
  const settings = await fakeSettings(page);
  await fakeSurge(page);
  const z2 = settings.docs.get("pricing:Z002")!;
  settings.docs.set("pricing:Z002", { ...z2, live: z2.document });
  return settings;
}
async function confirm(page: Page) {
  const modal = page.locator(".modal.open").last();
  const all = modal.locator('[data-command="admin.confirm.tickAll"]');
  if (await all.count()) await all.click();
  const reason = modal.getByLabel(/^Reason$/);
  if ((await reason.count()) && (await reason.inputValue()) === "") await reason.selectOption({ index: 1 });
  await modal.getByRole("button", { name: /^Confirm$/ }).click();
}
const live = (s: Settings) => s.docs.get("pricing:Z002")!.live!;
const economy = (doc: Record<string, unknown>) => (doc["categories"] as Record<string, Record<string, unknown>>)["economy"]!;
const liveBase = (s: Settings) => economy(live(s))["base"];
const published = (s: Settings) => s.sent.filter((call) => call.method === "POST" && call.path.endsWith("/pricing/publish")).length;
const box = (page: Page) => page.getByLabel(/base/i).first();
const button = (page: Page) => page.locator('[data-command="admin.pricing.publish"]');
const notice = (page: Page) => page.locator(".pricing-notice");
const shot = async (page: Page, name: string) => { if (process.env.PW_SHOTS) await page.screenshot({ path: `${process.env.PW_SHOTS}/${name}.png` }); };

async function typeAndPublish(page: Page, goto = true) {
  if (goto) await page.goto("/pricing?scope=Z002&zone=Z002&tab=prices");
  await expect(box(page)).toBeVisible();
  const before = await box(page).inputValue();
  const value = String(Number(before) + 5); // under 50 %: no extra "Are you sure?" tick
  await box(page).fill(value);
  await button(page).click();
  await confirm(page);
  return { before, value };
}
/** The publish call is lost once: "before" it reaches the server, or only its "answer". */
async function losePublishOnce(page: Page, when: "before" | "answer") {
  let lost = false;
  await page.route(PUBLISH, async (route) => {
    if (route.request().method() === "OPTIONS" || lost) return route.fallback();
    lost = true;
    if (when === "answer") await page.evaluate(([url, headers, body]) => fetch(url as string, { method: "POST", headers: headers as Record<string, string>, body: body as string }), [PUBLISH, pick(route.request().headers()), route.request().postData()]);
    return route.abort("connectionreset");
  });
}
const pick = (headers: Record<string, string>) => Object.fromEntries(["authorization", "content-type", "idempotency-key", "x-api-version", "x-request-id"].flatMap((name) => (headers[name] ? [[name, headers[name]!]] : [])));

test("a normal publish reaches the live price", async ({ page }) => {
  const s = await start(page);
  await signIn(page, "Dashboard");
  const { value } = await typeAndPublish(page);
  await expect.poll(() => liveBase(s)).toEqual(sek(Number(value)));
  await expect(notice(page)).toContainText("Published as pricing revision");
  await expect(box(page)).toHaveValue(value);
});

test("the publish call is lost: after a reload the page shows what riders pay, not the price that never went live", async ({ page }) => {
  const s = await start(page);
  await losePublishOnce(page, "before");
  await signIn(page, "Dashboard");
  const { before } = await typeAndPublish(page);
  await expect(page.getByText(/The server did not confirm it in time/).first()).toBeVisible({ timeout: 20_000 });
  await page.reload();
  await expect(box(page)).toBeVisible();
  await shot(page, "pricing-after-reload");
  await expect(box(page)).toHaveValue(before);
  expect(liveBase(s)).toEqual(sek(Number(before)));
});

for (const when of ["before", "answer"] as const) {
  test(when === "before" ? "the publish call is lost and Publish is pressed again: the page says Published and it is live, once"
    : "only the publish answer is lost: the price is live once, the page shows it and leaves nothing to publish", async ({ page }) => {
    const s = await start(page);
    const first = s.docs.get("pricing:Z002")!.liveVersion;
    await losePublishOnce(page, when);
    await signIn(page, "Dashboard");
    const { value } = await typeAndPublish(page);
    if (when === "before") {
      await expect(page.getByText(/The server did not confirm it in time/).first()).toBeVisible({ timeout: 20_000 });
      await expect(button(page)).toBeEnabled({ timeout: 20_000 });
      await button(page).click();
      await confirm(page);
      await expect(notice(page)).toContainText("Published as pricing revision");
      await shot(page, "pricing-second-press");
      await expect.poll(() => liveBase(s)).toEqual(sek(Number(value)));
      expect(published(s)).toBe(1);
    } else {
      // Read again after the lost answer: the price is live, so nothing is left to publish.
      await expect.poll(() => liveBase(s)).toEqual(sek(Number(value)));
      await expect(page.getByRole("region", { name: "Unpublished changes" })).toHaveCount(0, { timeout: 20_000 });
      await expect(box(page)).toHaveValue(value);
    }
    expect(s.docs.get("pricing:Z002")!.liveVersion).toBe(first + 1);
  });
}

test("a colleague published while the page was open: refused with the existing text, and the newer price stays live", async ({ page }) => {
  const s = await start(page);
  await signIn(page, "Dashboard");
  await page.goto("/pricing?scope=Z002&zone=Z002&tab=prices");
  await expect(box(page)).toBeVisible();
  const now = s.docs.get("pricing:Z002")!;
  const theirs = structuredClone(now.document);
  // A little more than today: no "Are you sure?" tick for a large change.
  const newer = Number(await box(page).inputValue()) + 8;
  economy(theirs)["base"] = sek(newer);
  s.docs.set("pricing:Z002", { ...now, version: now.version + 2, liveVersion: now.liveVersion + 1, document: theirs, live: theirs });
  await typeAndPublish(page, false);
  await expect(page.getByText(CHANGED).first()).toBeVisible();
  // The page has read the newer price by now; the edit began with the older one and is refused again.
  const again = page.locator(".modal.open").last().getByRole("button", { name: /^(Confirm|Try again)$/ });
  if (await again.count()) await page.keyboard.press("Escape");
  await expect(button(page)).toBeEnabled();
  await button(page).click();
  await confirm(page);
  await expect(page.getByText(CHANGED).first()).toBeVisible();
  expect(liveBase(s)).toEqual(sek(newer));
  expect(published(s)).toBe(0);
  await page.reload();
  await expect(box(page)).toHaveValue(String(newer));
});
