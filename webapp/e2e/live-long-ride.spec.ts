import { expect, test, type Page } from "@playwright/test";
import { ADMIN, API, fakeSettings, fakeTripServer, signIn } from "./live-fake";

/**
 * Job 21, the long ride settings on live (contract v0.18.236), against a faked server: what a Super admin saves is
 * there after a reload, another role can only read, and an older server is sent nothing.
 */
const RIGHTS = { permissions: [...ADMIN.permissions, "settings.read", "settings.edit", "settings.publish", "dispatch.edit"] };

const CORS = { "access-control-allow-origin": "*", "content-type": "application/json" };
const ROWS = [
  { tripId: "T2001", zoneId: "Z002", mode: "measure", dueAt: "2026-12-21T17:42:00Z", reasons: ["minutes"], extraMinutes: 41, extraKm: 2.1, driverLeftRoute: false, agreedPrice: { amountMinor: 30000, currency: "SEK" }, maxPrice: { amountMinor: 45000, currency: "SEK" } },
  { tripId: "T2002", zoneId: "Z002", mode: "measure", dueAt: "2026-12-20T07:17:00Z", reasons: ["percent", "km"], extraMinutes: 52, driverLeftRoute: true, agreedPrice: { amountMinor: 59500, currency: "SEK" }, maxPrice: { amountMinor: 89200, currency: "SEK" } },
];

async function open(page: Page, contract: string, role: "super" | "ops" = "super", { delayRule = false, list = true, zone = "Z002" } = {}) {
  await page.setViewportSize({ width: 1440, height: 1100 });
  await fakeTripServer(page, { admin: { ...RIGHTS, role } });
  const settings = await fakeSettings(page);
  await page.route(`${API}/healthz`, (route) => route.fulfill({ status: 200, headers: { "access-control-allow-origin": "*", "content-type": "application/json" }, body: JSON.stringify({ status: "ok", contract }) }));
  await page.route(`${API}/api/v1/admin/invoice-settings/SE`, (route) => route.request().method() === "OPTIONS" ? route.fallback() : route.fulfill({ status: 200, headers: CORS, body: JSON.stringify({ country: "SE", version: 1, vatRatePct: null, lineRules: delayRule ? { delay: { rule: "no_vat" } } : {}, exemptText: null, onBehalfOn: false, onBehalfText: null, invoiceRetentionYears: null, platformRetentionYears: null }) }));
  await page.route(`${API}/api/v1/admin/long-rides?**`, (route) => route.request().method() === "OPTIONS" ? route.fallback() : list ? route.fulfill({ status: 200, headers: CORS, body: JSON.stringify({ items: ROWS, nextCursor: null, total: 14 }) }) : route.fulfill({ status: 404, headers: CORS, body: JSON.stringify({ code: "not_found", message: "Not found" }) }));
  await signIn(page, "Dashboard");
  await page.goto(`/dispatch?${zone.startsWith("standard-") ? `scope=all,${zone}&` : ""}zone=${zone}&tab=rides`);
  return { settings, card: page.getByRole("region", { name: "Long ride", exact: true }), stored: () => settings.docs.get("driver_app_config:Z002")!.document["longRide"] };
}

async function publish(page: Page) {
  const bar = page.getByRole("region", { name: "Publish" });
  await bar.getByRole("button", { name: "See changes" }).click();
  await bar.getByRole("button", { name: "Publish now" }).click();
  const modal = page.locator(".modal.open").last();
  const reason = modal.getByLabel(/^Reason$/);
  if ((await reason.count()) && (await reason.evaluate((node) => node.tagName)) === "SELECT" && (await reason.inputValue()) === "") await reason.selectOption({ index: 1 });
  await modal.getByRole("button", { name: "Confirm" }).click();
}

test("off by default; measure only with other numbers is there after a reload", async ({ page }) => {
  const { card, stored } = await open(page, "0.18.243");
  await expect(card.getByRole("radio", { name: "Off" })).toBeChecked();
  await expect(card.getByLabel("Minutes longer", { exact: true })).toHaveValue("35");
  await expect(card.getByLabel("Kilometres longer", { exact: true })).toHaveValue("10");
  await card.getByRole("radio", { name: "Measure only" }).check();
  await card.getByLabel("Minutes longer", { exact: true }).fill("45");
  await card.getByLabel("Kilometres longer on").uncheck();
  await publish(page);
  await expect.poll(stored).toMatchObject({ mode: "measure", extraMinutes: 45, extraKm: null });
  await page.reload();
  await expect(card.getByRole("radio", { name: "Measure only" })).toBeChecked();
  await expect(card.getByLabel("Minutes longer", { exact: true })).toHaveValue("45");
  await expect(card.getByLabel("Kilometres longer on")).not.toBeChecked();
});

test("Operations sees the settings but cannot change them", async ({ page }) => {
  const { card } = await open(page, "0.18.243", "ops");
  await expect(card).toContainText("Only a Super admin can change this");
  await expect(card.getByRole("radio", { name: "Measure only" })).toBeDisabled();
  await expect(card.getByLabel("Minutes longer", { exact: true })).toBeDisabled();
});

test("an older server is sent nothing and the page says so", async ({ page }) => {
  const { settings, card } = await open(page, "0.18.233");
  await card.getByRole("radio", { name: "Measure only" }).check();
  await publish(page);
  await expect(page.getByText("Long ride: the server must be updated", { exact: false }).first()).toBeVisible();
  expect(settings.sent.filter((call) => call.method !== "GET")).toEqual([]);
});

test("On is locked while the VAT rule is missing, and asks a question when it is there", async ({ page }) => {
  const { card } = await open(page, "0.18.243");
  await expect(card).toContainText("On is locked");
  await expect(card.getByRole("radio", { name: "On", exact: true })).toBeDisabled();
  await expect(card.getByRole("radio", { name: "Measure only" })).toBeEnabled();
});

test("with the VAT rule, On asks first: No keeps it as it was, Yes changes it", async ({ page }) => {
  const { card } = await open(page, "0.18.243", "super", { delayRule: true });
  const on = card.getByRole("radio", { name: "On", exact: true });
  await expect(on).toBeEnabled();
  const asked: string[] = [];
  let yes = false;
  page.on("dialog", (dialog) => { asked.push(dialog.message()); void (yes ? dialog.accept() : dialog.dismiss()); });
  await on.click();
  await expect(card.getByRole("radio", { name: "Off" })).toBeChecked();
  yes = true;
  await on.click();
  await expect(on).toBeChecked();
  expect(asked).toHaveLength(2);
  expect(asked[0]).toContain("lawyer");
});

test("a country's Standard has no On", async ({ page }) => {
  const { card } = await open(page, "0.18.243", "super", { delayRule: true, zone: "standard-SE" });
  await expect(card.getByRole("radio", { name: "Measure only" })).toBeVisible();
  await expect(card.getByRole("radio", { name: "On", exact: true })).toHaveCount(0);
});

test("the money lines are marked, and the measured rides are listed; words stay whole on a phone", async ({ page }) => {
  const { card } = await open(page, "0.18.243");
  await expect(card.getByText("To be confirmed", { exact: false })).toHaveCount(3);
  await expect(card).toContainText("Measured rides, last 7 days: 14");
  const table = card.getByRole("table", { name: "Measured rides" });
  await expect(table.getByRole("row")).toHaveCount(3);
  await expect(table).toContainText("Not known");
  await expect(table, "the zone's own clock (Stockholm), not the computer's").toContainText("18:42");
  await expect(table.getByRole("link").first()).toHaveAttribute("href", /\/trips\/T2001/);
  for (const width of [360, 390, 768, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), `side scroll at ${width}`).toBeLessThanOrEqual(0);
    // A word cut in the middle is one word on two lines.
    const cut = await table.evaluate((root) => {
      const out: string[] = [];
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node; node = walker.nextNode()) for (const word of (node.textContent ?? "").matchAll(/\S+/g)) {
        const range = document.createRange();
        range.setStart(node, word.index);
        range.setEnd(node, word.index + word[0].length);
        if (new Set([...range.getClientRects()].map((rect) => Math.round(rect.top))).size > 1) out.push(word[0]);
      }
      return out;
    });
    expect(cut, `words cut at ${width}`).toEqual([]);
  }
});

test("a server without the list says so and the rest of the card works", async ({ page }) => {
  const { card, stored } = await open(page, "0.18.243", "super", { list: false });
  await expect(card).toContainText("The list of measured rides needs a newer server");
  await card.getByRole("radio", { name: "Measure only" }).check();
  await publish(page);
  await expect.poll(stored).toMatchObject({ mode: "measure" });
});
