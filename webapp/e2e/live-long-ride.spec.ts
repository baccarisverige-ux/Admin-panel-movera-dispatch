import { expect, test, type Page } from "@playwright/test";
import { ADMIN, API, fakeSettings, fakeTripServer, signIn } from "./live-fake";

/**
 * Job 21, the long ride settings on live (contract v0.18.236), against a faked server: what a Super admin saves is
 * there after a reload, another role can only read, and an older server is sent nothing.
 */
const RIGHTS = { permissions: [...ADMIN.permissions, "settings.read", "settings.edit", "settings.publish", "dispatch.edit"] };

const CORS = { "access-control-allow-origin": "*", "content-type": "application/json" };
const ROWS = [
  { tripId: "01KCZ7P4V8W3N6R5T2Y9XQ7K2M", zoneId: "Z002", mode: "measure", dueAt: "2026-12-21T17:42:00Z", reasons: ["minutes"], extraMinutes: 41, extraKm: 2.1, driverLeftRoute: false, agreedPrice: { amountMinor: 30000, currency: "SEK" }, maxPrice: { amountMinor: 45000, currency: "SEK" } },
  { tripId: "01KCW3H1B5D8F2G7J4M6SZ4TDA", zoneId: "Z002", mode: "measure", dueAt: "2026-12-20T07:17:00Z", reasons: ["percent", "km"], extraMinutes: 52, driverLeftRoute: true, agreedPrice: { amountMinor: 59500, currency: "SEK" }, maxPrice: { amountMinor: 89200, currency: "SEK" } },
];
const ASKED = { ...ROWS[0]!, tripId: "01KCV9A2C4E6H8K1N3Q5RW1HVE", mode: "on", dueAt: "2026-12-19T16:31:00Z", state: "accepted", answeredAt: "2026-12-19T16:33:00Z", finalPrice: { amountMinor: 38000, currency: "SEK" } };

async function open(page: Page, contract: string, role: "super" | "ops" = "super", { delayRule = false, list = true, zone = "Z002", language = null as RegExp | null } = {}) {
  await page.setViewportSize({ width: 1440, height: 1100 });
  await fakeTripServer(page, { admin: { ...RIGHTS, role } });
  const settings = await fakeSettings(page);
  await page.route(`${API}/healthz`, (route) => route.fulfill({ status: 200, headers: { "access-control-allow-origin": "*", "content-type": "application/json" }, body: JSON.stringify({ status: "ok", contract }) }));
  await page.route(`${API}/api/v1/admin/invoice-settings/*`, (route) => route.request().method() === "OPTIONS" ? route.fallback() : route.fulfill({ status: 200, headers: CORS, body: JSON.stringify({ country: "SE", version: 1, vatRatePct: null, lineRules: delayRule ? { delay: { rule: "no_vat" } } : {}, exemptText: null, onBehalfOn: false, onBehalfText: null, invoiceRetentionYears: null, platformRetentionYears: null }) }));
  const asked: URL[] = [];
  await page.route(`${API}/api/v1/admin/long-rides?**`, (route) => {
    if (route.request().method() === "OPTIONS") return route.fallback();
    if (!list) return route.fulfill({ status: 404, headers: CORS, body: JSON.stringify({ code: "not_found", message: "Not found" }) });
    const url = new URL(route.request().url());
    asked.push(url);
    const second = url.searchParams.get("cursor") === "c2";
    return route.fulfill({ status: 200, headers: CORS, body: JSON.stringify({ items: second ? [ASKED] : ROWS, nextCursor: second ? null : "c2", total: 3 }) });
  });
  await signIn(page, "Dashboard");
  if (language) {
    await page.getByTestId("language-quick-switch").getByRole("button", { name: language }).click();
    // The choice is stored once its dictionary is loaded: leaving the page before that keeps English.
    await expect(page.locator("html")).not.toHaveAttribute("lang", "en");
  }
  await page.goto(`/dispatch?${zone.startsWith("standard-") ? `scope=all,${zone}&` : ""}zone=${zone}&tab=rides`);
  return { settings, asked, card: page.getByRole("region", { name: "Long ride", exact: true }), stored: () => settings.docs.get("driver_app_config:Z002")!.document["longRide"] };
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
  // B10b (row L-LONG-RIDE-CARD-REFUSED): the card says it first, and Measure only and On cannot be picked; Off stays.
  await expect(card.getByTestId("long-ride-server")).toHaveText("Measure only and On are locked: this server does not keep long rides yet.");
  await expect(card.getByRole("radio", { name: "Measure only" })).toBeDisabled();
  await expect(card.getByRole("radio", { name: "On", exact: true })).toBeDisabled();
  await expect(card.getByRole("radio", { name: "Off" })).toBeEnabled();
  await expect(card.getByRole("radio", { name: "Off" })).toBeChecked();
  // A change that still reaches the publish (another number of the card) is stopped there as before.
  await card.getByLabel("Minutes longer", { exact: true }).fill("45");
  await publish(page);
  await expect(page.getByText("Long ride: the server must be updated", { exact: false }).first()).toBeVisible();
  expect(settings.sent.filter((call) => call.method !== "GET")).toEqual([]);
});

// Row L-LONG-RIDE-SECOND-LINE: in a French zone the server's sentence comes alone; the line about the never asked
// categories would promise an On that the server cannot keep.
test("France on an older server: only the server's sentence, no line about the categories", async ({ page }) => {
  await open(page, "0.18.233", "super", { zone: "FR-PC", delayRule: true });
  await expect(page.getByTestId("long-ride-server")).toHaveText("Measure only and On are locked: this server does not keep long rides yet.");
  await expect(page.getByTestId("long-ride-categories")).toHaveCount(0);
});

test("a server with the long ride: nothing is locked by it and no sentence", async ({ page }) => {
  const { card } = await open(page, "0.18.236");
  await expect(card.getByRole("radio", { name: "Measure only" })).toBeEnabled();
  await expect(card.getByTestId("long-ride-server")).toHaveCount(0);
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

test("the money lines are marked, and the card opens the list of the zone", async ({ page }) => {
  const { card } = await open(page, "0.18.243");
  await expect(card.getByText("To be confirmed", { exact: false })).toHaveCount(3);
  await card.getByRole("link", { name: "See the long rides" }).click();
  await expect(page.getByRole("tab", { name: "Long rides" })).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("region", { name: "Long rides" }).getByLabel("Zone", { exact: true })).toHaveValue("Z002");
});

test("the list: measured and asked rides, filters, Load more by the cursor, whole words on every width", async ({ page }) => {
  const { asked } = await open(page, "0.18.243");
  await page.goto("/dispatch?zone=Z002&view=longrides");
  const view = page.getByRole("region", { name: "Long rides" });
  await expect(view).toContainText("Rides in this list: 3");
  const table = view.getByRole("table", { name: "Long rides" });
  await expect(table.getByRole("row")).toHaveCount(3);
  const row = (id: string) => table.getByRole("row").filter({ has: page.getByTitle(id) });
  await expect(row(ROWS[0]!.tripId)).toContainText("Only measured");
  await expect(row(ROWS[0]!.tripId), "the zone's own clock (Stockholm), not the computer's").toContainText("18:42");
  await expect(row(ROWS[1]!.tripId)).toContainText("Not known");
  await expect(row(ROWS[1]!.tripId)).toContainText("More time, Longer way");
  await expect(table.getByRole("link").first()).toHaveAttribute("href", `/trips/${ROWS[0]!.tripId}`);
  await view.getByRole("button", { name: "Load more" }).click();
  await expect(table.getByRole("row")).toHaveCount(4);
  await expect(row(ASKED.tripId)).toContainText("Accepted");
  await expect(row(ASKED.tripId)).toContainText(/380/);
  await expect(view).toContainText("Rides in this list: 3");
  await expect(view.getByRole("button", { name: "Load more" })).toHaveCount(0);
  expect(asked.at(-1)!.searchParams.get("cursor")).toBe("c2");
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
  await view.getByLabel("Measured or asked").selectOption("on");
  await view.getByLabel("Zone", { exact: true }).selectOption("");
  await expect.poll(() => { const last = asked.at(-1)!.searchParams; return [last.get("mode"), last.get("zoneId"), last.get("cursor")]; }).toEqual(["on", null, null]);
});

test("a server without the list says so, and the card still saves", async ({ page }) => {
  const { card, stored } = await open(page, "0.18.243", "super", { list: false });
  // B10b (ANSWERS-B 21:05): no list = no long ride on the server, whatever its number: Measure only and On are locked
  // with the same sentence; Off and every other number of the card still save.
  await expect(card.getByTestId("long-ride-server")).toHaveText("Measure only and On are locked: this server does not keep long rides yet.");
  await expect(card.getByRole("radio", { name: "Measure only" })).toBeDisabled();
  await expect(card.getByRole("radio", { name: "On", exact: true })).toBeDisabled();
  await card.getByLabel("Minutes longer", { exact: true }).fill("45");
  await publish(page);
  await expect.poll(stored).toMatchObject({ mode: "off", extraMinutes: 45 });
  await page.goto("/dispatch?zone=Z002&view=longrides");
  await expect(page.getByRole("region", { name: "Long rides" })).toContainText("The server must be updated before this list can be shown.");
});

for (const [lang, button, title, why] of [["sv", /Svenska/, "Lång resa", "Mer tid"], ["fr", /Français/, "Course longue", "Plus de temps"]] as const) {
  test(`${lang} on a phone: the card and the list are in the language and nothing scrolls the page sideways`, async ({ page }) => {
    await open(page, "0.18.243", "super", { language: button });
    await expect(page.locator("html")).toHaveAttribute("lang", lang);
    await page.setViewportSize({ width: 390, height: 844 });
    const card = page.getByRole("region", { name: title, exact: true });
    await expect(card).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
    await card.locator('a[href*="view=longrides"]').click();
    await expect(page.locator("table.rc-table")).toContainText(why);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  });
}

test("never asked for: nothing chosen, then No category, then a category; each is there after a reload", async ({ page }) => {
  const { card, stored } = await open(page, "0.18.245");
  const chips = card.getByRole("group", { name: "Never asked for" });
  await expect(chips.getByRole("checkbox", { checked: true })).toHaveCount(0);
  await chips.getByRole("checkbox", { name: "No category", exact: true }).check();
  await publish(page);
  await expect.poll(() => (stored() as { neverCategories?: string[] } | undefined)?.neverCategories).toEqual([]);
  await page.reload();
  await expect(chips.getByRole("checkbox", { name: "No category", exact: true })).toBeChecked();
  await chips.getByRole("checkbox", { name: "Movera", exact: true }).check();
  await expect(chips.getByRole("checkbox", { name: "No category", exact: true })).not.toBeChecked();
  await publish(page);
  await expect.poll(() => (stored() as { neverCategories?: string[] } | undefined)?.neverCategories).toEqual(["economy"]);
});

test("a server before 0.18.245 is sent no never asked categories, and the page says so", async ({ page }) => {
  const { card, stored } = await open(page, "0.18.244");
  await card.getByRole("group", { name: "Never asked for" }).getByRole("checkbox", { name: "No category", exact: true }).check();
  await publish(page);
  await expect(page.getByText("Long ride: the server must be updated before you can change these settings. Nothing was saved.").first()).toBeVisible();
  expect((stored() as { neverCategories?: string[] } | undefined)?.neverCategories).toBeUndefined();
});

for (const [language, locked, none] of [
  [null, "On is locked: choose the categories that are never asked, or No category.", "No category"],
  [/Svenska/, "På är låst: välj kategorierna som aldrig får frågan, eller Ingen kategori.", "Ingen kategori"],
  [/Français/, "Activé est verrouillé\u00a0: choisissez les catégories jamais interrogées, ou Aucune catégorie.", "Aucune catégorie"],
] as const) {
  test(`France: On is locked until the never asked categories are filled in, none is enough (${language ? language.source : "English"})`, async ({ page }) => {
    await open(page, "0.18.245", "super", { zone: "FR-PC", language, delayRule: true });
    const warning = page.getByTestId("long-ride-categories");
    await expect(warning).toHaveText(locked);
    const card = page.locator(".dx-card", { has: warning });
    const id = await card.first().evaluate((node) => { node.setAttribute("data-long-ride", "1"); return "[data-long-ride]"; });
    const on = page.locator(id).getByRole("radio").nth(2);
    await expect(on).toBeDisabled();
    await page.locator(id).getByRole("checkbox", { name: none, exact: true }).check();
    await expect(warning).toHaveCount(0);
    await expect(on).toBeEnabled();
  });
}
