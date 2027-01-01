import { expect, test, type Page } from "@playwright/test";
import { ADMIN, fakeContent, fakeTripServer, signIn, type ContentFakeItem } from "./live-fake";

/**
 * Content, live: a publish to several zones writes in each zone only what this admin changed. A text or an app version
 * he did not touch stays what it is in that zone. What counts is what is live in each zone after the publish.
 */
const VERSIONS = (rider: string, driver: string) => ({ rider: { min: rider, recommended: rider }, driver: { min: driver, recommended: driver } });
const item = (slot: string, zoneId: string, version: number, more: Partial<ContentFakeItem> & { expiresAt?: string; image?: string } = {}): ContentFakeItem => ({
  slot, zoneId, version, publishedAt: "2026-12-28T08:00:00.000Z", publishedBy: "Mia Admin", title: `Title ${zoneId}`, text: { sv: `sv ${zoneId}`, fr: `fr ${zoneId}`, en: `en ${zoneId}` }, ...more,
});

async function open(page: Page, query: string, slot: string, items: ContentFakeItem[]) {
  await page.clock.setFixedTime(new Date("2027-01-04T09:00:00Z"));
  await page.setViewportSize({ width: 1440, height: 1000 });
  await fakeTripServer(page, { admin: { language: "en", permissions: [...ADMIN.permissions, "settings.read", "settings.edit", "settings.publish"] } } as never);
  const server = await fakeContent(page);
  server.items.length = 0;
  server.items.push(...items);
  await signIn(page, "Dashboard");
  await page.goto(`/content?${query}`);
  await page.getByLabel("Content slot").selectOption(slot);
  // The boxes are filled once the server has answered.
  await expect(page.getByLabel("English content")).toHaveValue("en Z001");
  const live = (zoneId: string) => server.items.filter((row) => row.slot === slot && row.zoneId === zoneId).sort((a, b) => b.version - a.version)[0]!;
  return { ...server, live, publishes: () => server.sent.filter((call) => call.path.endsWith("/publish")) };
}
async function publish(page: Page) {
  await page.getByRole("button", { name: "Publish", exact: true }).click();
  const modal = page.locator(".modal.open").last();
  const reason = modal.getByLabel("Reason", { exact: true });
  if ((await reason.count()) && (await reason.inputValue()) === "") await reason.selectOption({ index: 1 });
  await modal.getByRole("button", { name: "Confirm" }).click();
  return modal;
}
const TWO = "scope=Z001,Z002";

test("two zones: one changed text, each zone keeps its other texts and its own minimum app versions", async ({ page }) => {
  const { live } = await open(page, TWO, "app-versions", [item("app-versions", "Z001", 1, { versions: VERSIONS("1.0.0", "1.1.0") }), item("app-versions", "Z002", 7, { versions: VERSIONS("2.0.0", "2.1.0") })]);
  await expect(page.getByLabel("Rider app minimum version")).toHaveValue("1.0.0");
  await page.getByLabel("Swedish content").fill("ny text");
  await publish(page);
  await expect.poll(() => [live("Z001").version, live("Z002").version]).toEqual([2, 8]);
  expect(live("Z001")).toMatchObject({ title: "Title Z001", text: { sv: "ny text", fr: "fr Z001", en: "en Z001" }, versions: VERSIONS("1.0.0", "1.1.0") });
  expect(live("Z002")).toMatchObject({ title: "Title Z002", text: { sv: "ny text", fr: "fr Z002", en: "en Z002" }, versions: VERSIONS("2.0.0", "2.1.0") });
});

test("two zones: one changed version goes to both, every other version and text stays the zone's own", async ({ page }) => {
  const { live } = await open(page, TWO, "app-versions", [item("app-versions", "Z001", 1, { versions: VERSIONS("1.0.0", "1.1.0") }), item("app-versions", "Z002", 7, { versions: VERSIONS("2.0.0", "2.1.0") })]);
  await page.getByLabel("Rider app recommended version").fill("3.0.0");
  await publish(page);
  await expect.poll(() => live("Z002").version).toBe(8);
  expect(live("Z001")).toMatchObject({ text: { sv: "sv Z001" }, versions: { rider: { min: "1.0.0", recommended: "3.0.0" }, driver: { min: "1.1.0", recommended: "1.1.0" } } });
  expect(live("Z002")).toMatchObject({ text: { sv: "sv Z002" }, versions: { rider: { min: "2.0.0", recommended: "3.0.0" }, driver: { min: "2.1.0", recommended: "2.1.0" } } });
});

test("two zones: a picture and an end date that only one of them has stay there, to the second", async ({ page }) => {
  const { live } = await open(page, TWO, "driver-home", [item("driver-home", "Z001", 1), item("driver-home", "Z002", 3, { image: "https://example.com/two.png", expiresAt: "2027-02-01T10:00:30.000Z" })]);
  await page.getByLabel("English content").fill("new words");
  await publish(page);
  await expect.poll(() => live("Z002").version).toBe(4);
  expect(live("Z001")).not.toHaveProperty("image");
  expect(live("Z001")).not.toHaveProperty("expiresAt");
  expect(live("Z002")).toMatchObject({ text: { sv: "sv Z002", fr: "fr Z002", en: "new words" }, image: "https://example.com/two.png", expiresAt: "2027-02-01T10:00:30.000Z" });
});

test("a zone that cannot be read: nothing is sent for any zone, and the page says so", async ({ page }) => {
  const { publishes } = await open(page, TWO, "driver-home", [item("driver-home", "Z001", 1), item("driver-home", "Z002", 3)]);
  await page.route(/\/api\/v1\/admin\/content(\/[^/?]+\/history)?\?zoneId=Z002/, (route) => route.fulfill({ status: 503, headers: { "access-control-allow-origin": "*", "content-type": "application/json" }, body: JSON.stringify({ code: "unavailable", message: "x", requestId: "r", retryable: false }) }));
  await page.getByLabel("English content").fill("new words");
  await publish(page);
  await expect(page.getByText("Could not be read from the server. Nothing here is sent until it can be read. Reload the page.").first()).toBeVisible();
  expect(publishes()).toEqual([]);
  await expect(page.getByLabel("English content")).toHaveValue("new words");
});

test("a page left open: what a colleague published meanwhile in the other boxes stays", async ({ page }) => {
  const { items, live } = await open(page, "scope=Z001", "driver-home", [item("driver-home", "Z001", 1)]);
  await page.getByLabel("English content").fill("new words");
  items.push(item("driver-home", "Z001", 2, { text: { sv: "a colleague's sv", fr: "fr Z001", en: "en Z001" } }));
  await publish(page);
  await expect.poll(() => live("Z001").version).toBe(3);
  expect(live("Z001").text).toEqual({ sv: "a colleague's sv", fr: "fr Z001", en: "new words" });
});

test("a zone whose own versions do not fit the change: nothing is sent for any zone", async ({ page }) => {
  const { publishes } = await open(page, TWO, "app-versions", [item("app-versions", "Z001", 1, { versions: { rider: { min: "1.0.0", recommended: "5.0.0" }, driver: { min: "1.0.0", recommended: "1.0.0" } } }), item("app-versions", "Z002", 7, { versions: VERSIONS("2.0.0", "2.1.0") })]);
  await page.getByLabel("Rider app minimum version").fill("3.0.0");
  await publish(page);
  await expect(page.getByText(/Recommended version cannot be below minimum\./).last()).toBeVisible();
  expect(publishes()).toEqual([]);
});

test("the second zone refuses after the first went live: the page names it, and a second press writes only that one", async ({ page }) => {
  const { live, publishes } = await open(page, TWO, "driver-home", [item("driver-home", "Z001", 1), item("driver-home", "Z002", 3)]);
  let refuse = true;
  await page.route(/\/admin\/content\/driver-home\/publish$/, (route) => {
    const body = route.request().method() === "POST" ? (route.request().postDataJSON() as { zoneIds: string[] }) : null;
    if (!refuse || !body?.zoneIds.includes("Z002")) return route.fallback();
    return route.fulfill({ status: 403, headers: { "access-control-allow-origin": "*", "content-type": "application/json" }, body: JSON.stringify({ code: "forbidden", message: "x", requestId: "r", retryable: false }) });
  });
  await page.getByLabel("English content").fill("new words");
  const modal = await publish(page);
  await expect(page.getByText(/Not saved: Södermalm\./).first()).toBeVisible();
  expect([live("Z001").version, live("Z002").version]).toEqual([2, 3]);
  refuse = false;
  const cancel = modal.getByRole("button", { name: "Cancel" });
  if (await cancel.isVisible()) await cancel.click();
  await publish(page);
  await expect.poll(() => live("Z002").version).toBe(4);
  expect(live("Z001").version).toBe(2);
  expect(live("Z002").text).toEqual({ sv: "sv Z002", fr: "fr Z002", en: "new words" });
  expect(publishes()).toHaveLength(2);
});

test("guard: a zone with nothing published yet gets the text the page shows", async ({ page }) => {
  const { live, publishes } = await open(page, TWO, "help", [item("help", "Z001", 1)]);
  await page.getByLabel("French content").fill("fr nouveau");
  await publish(page);
  await expect.poll(() => live("Z002")?.version).toBe(1);
  expect(publishes()).toHaveLength(1);
  for (const zone of ["Z001", "Z002"]) expect(live(zone)).toMatchObject({ title: "Title Z001", text: { sv: "sv Z001", fr: "fr nouveau", en: "en Z001" } });
});

test.describe("in Stockholm", () => {
  test.use({ timezoneId: "Europe/Stockholm" });
  test("the end date is shown in the admin's own time, and a zone without a text gets the same moment", async ({ page }) => {
    const { live } = await open(page, TWO, "help", [item("help", "Z001", 1, { expiresAt: "2027-02-01T10:00:00.000Z" })]);
    await expect(page.getByLabel("Content expiry")).toHaveValue("2027-02-01T11:00");
    await page.getByLabel("English content").fill("new words");
    await publish(page);
    await expect.poll(() => live("Z002")?.version).toBe(1);
    for (const zone of ["Z001", "Z002"]) expect(live(zone)).toMatchObject({ text: { en: "new words" }, expiresAt: "2027-02-01T10:00:00.000Z" });
  });
});
