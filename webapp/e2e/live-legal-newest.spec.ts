import { expect, test, type Page } from "@playwright/test";
import { fakeTripServer, signIn } from "./live-fake";

/**
 * Content › Legal: a publish is made from the newest version only. When somebody else published while the editor was
 * open, nothing is sent, the admin is told with the existing text and the page shows the newest version.
 */
const CORS = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "GET,POST,PUT,DELETE,OPTIONS", "access-control-expose-headers": "*" };
const CHANGED = "Someone changed this since you opened it. The page shows the newest version; make your change again.";
const DOC = (title: string, text: string) => ({ title: { sv: `${title} sv`, fr: `${title} fr`, en: title }, text: { sv: `${text} (sv) {waitingRules}`, fr: `${text} (fr) {waitingRules}`, en: `${text} {waitingRules}` } });
type Version = { country: string; version: number; source: string; publishedAt: string; publishedBy: string; reaccept: boolean; terms: ReturnType<typeof DOC>; privacy: ReturnType<typeof DOC>; company: Record<string, string> };
const V4 = (country: string): Version => ({ country, version: 4, source: "admin", publishedAt: "2026-10-30T10:00:00Z", publishedBy: "A1", reaccept: false, terms: DOC("Terms of use", "Terms four"), privacy: DOC("Privacy policy", "Privacy four"), company: { companyName: "Movera AB" } });

/** The real server stores titles and texts without the spaces and empty lines around them. */
const stored = (doc: ReturnType<typeof DOC>) => JSON.parse(JSON.stringify(doc), (_, value: unknown) => (typeof value === "string" ? value.trim() : value)) as ReturnType<typeof DOC>;

/**
 * One server for every page of the test: versions per country, as the real one numbers them. `lose` loses one answer;
 * `between` runs once when a publish arrives, after the page read the newest version. An expectedVersion that is not
 * the newest is refused, as contract.json#legal.publishExpected says; without it nothing is refused.
 */
function legalServer() {
  const store: Record<string, Version[]> = { SE: [V4("SE")], FR: [V4("FR")] };
  const sent: { country: string; body: Partial<Version> & { expectedVersion?: number } }[] = [];
  const state = { lose: false, readFails: false, between: null as (() => void) | null };
  const publish = (country: string, body: Partial<Version>, by: string) => {
    const last = store[country]![0]!;
    const next = { ...last, ...body, version: last.version + 1, publishedBy: by, publishedAt: "2026-10-31T09:00:00Z" } as Version;
    store[country]!.unshift(next);
    return next;
  };
  const attach = async (page: Page) => {
    await fakeTripServer(page, { admin: { language: "en", permissions: ["overview.read", "settings.read", "settings.edit", "settings.publish", "zones.read"] } });
    await page.route(/\/api\/v1\/admin\/legal\/(SE|FR)(\/publish)?$/, async (route) => {
      const request = route.request();
      if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers: CORS });
      const country = new URL(request.url()).pathname.split("/")[5]!;
      const reply = (status: number, body: unknown) => route.fulfill({ status, headers: { ...CORS, "content-type": "application/json" }, body: JSON.stringify(body) });
      if (request.method() === "GET") return state.readFails ? reply(503, { code: "unavailable", message: "Down.", requestId: "r", retryable: false }) : reply(200, { live: store[country]![0], history: store[country] });
      const body = request.postDataJSON() as Partial<Version> & { expectedVersion?: number };
      sent.push({ country, body });
      state.between?.();
      state.between = null;
      const newest = store[country]![0]!;
      const { expectedVersion, ...texts } = body;
      if (expectedVersion !== undefined && expectedVersion !== newest.version) return reply(409, { code: "version_mismatch", message: "These texts changed since you last saw them.", requestId: "r", retryable: false, projection: newest });
      const saved = publish(country, { ...texts, terms: stored(texts.terms!), privacy: stored(texts.privacy!) }, "A1");
      if (state.lose) {
        state.lose = false;
        return route.abort("connectionreset");
      }
      return reply(200, saved);
    });
    await signIn(page, "Dashboard");
  };
  return { store, sent, state, publish, attach };
}

const editorOf = (page: Page) => page.getByTestId("legal-editor");
async function open(page: Page) {
  await page.goto("/content?view=legal");
  await expect(editorOf(page).getByTestId("legal-live-version")).toContainText("version 4");
  await editorOf(page).getByTestId("legal-language").getByRole("button", { name: "English" }).click();
}
const termsText = (page: Page) => editorOf(page).getByLabel("Terms of use text (English)");
const privacyText = (page: Page) => editorOf(page).getByLabel("Privacy policy text (English)");
const dialog = (page: Page) => page.locator(".modal.open").last();
async function press(page: Page, country = "Sweden") {
  await editorOf(page).getByRole("button", { name: `Publish for ${country}` }).click();
  await dialog(page).getByRole("button", { name: "Publish", exact: true }).click();
}

test("a colleague published while the editor was open: nothing is sent, the page says it and shows the newest version", async ({ page }) => {
  const server = legalServer();
  await server.attach(page);
  await open(page);
  await termsText(page).fill("My new terms {waitingRules}");
  server.publish("SE", { privacy: DOC("Privacy policy", "Privacy five"), company: { companyName: "Movera Sverige AB" } }, "A2");
  await press(page);
  await expect(editorOf(page).getByTestId("legal-live-version")).toContainText("version 5");
  expect(server.sent).toEqual([]);
  await expect(page.getByText(CHANGED)).toBeVisible();
  await expect(page.locator(".modal.open")).toHaveCount(0);
  await expect(privacyText(page)).toHaveValue("Privacy five {waitingRules}");
  await expect(termsText(page)).toHaveValue("Terms four {waitingRules}");
  await expect(editorOf(page).locator('[data-company="companyName"]')).toHaveValue("Movera Sverige AB");
  if (process.env.SHOTS) {
    await page.getByText(CHANGED).scrollIntoViewIfNeeded();
    await page.screenshot({ path: `${process.env.SHOTS}/legal-changed.png` });
  }

  // He makes the change again: version 6 holds his terms and the colleague's privacy text and company name.
  await termsText(page).fill("My new terms {waitingRules}");
  await expect(page.getByText(CHANGED)).toHaveCount(0);
  await press(page);
  await expect.poll(() => server.sent.length).toBe(1);
  expect(server.store["SE"]![0]).toMatchObject({ version: 6, privacy: { text: { en: "Privacy five {waitingRules}" } }, company: { companyName: "Movera Sverige AB" }, terms: { text: { en: "My new terms {waitingRules}" } } });
});

test("only the company details changed: a colleague's new terms are not put back", async ({ page }) => {
  const server = legalServer();
  await server.attach(page);
  await open(page);
  await editorOf(page).locator('[data-company="orgNumber"]').fill("559000-0000");
  server.publish("SE", { terms: DOC("Terms of use", "Terms five") }, "A2");
  await press(page);
  await expect(termsText(page)).toHaveValue("Terms five {waitingRules}");
  expect(server.sent).toEqual([]);
});

test("the question names the real next number", async ({ page }) => {
  const server = legalServer();
  await server.attach(page);
  await open(page);
  await termsText(page).fill("My new terms {waitingRules}");
  server.publish("SE", { privacy: DOC("Privacy policy", "Privacy five") }, "A2");
  await editorOf(page).getByRole("button", { name: "Publish for Sweden" }).click();
  await expect(dialog(page)).toContainText("Version 6 for Sweden goes live");
});

test("each country has its own versions: a publish for France does not stop one for Sweden", async ({ page }) => {
  const server = legalServer();
  await server.attach(page);
  await open(page);
  await termsText(page).fill("My new terms {waitingRules}");
  server.publish("FR", { privacy: DOC("Privacy policy", "Confidentialité cinq") }, "A2");
  await press(page);
  await expect.poll(() => server.sent.map((call) => call.country)).toEqual(["SE"]);
  await expect(editorOf(page).getByTestId("legal-live-version")).toContainText("version 5");
  await expect(page.getByText(CHANGED)).toHaveCount(0);
});

test("the answer got lost after the server published: the second press says it is published and sends nothing more", async ({ page }) => {
  const server = legalServer();
  await server.attach(page);
  await open(page);
  await termsText(page).fill("My new terms {waitingRules}");
  server.state.lose = true;
  await press(page);
  await expect.poll(() => server.sent.length).toBe(1);
  const again = dialog(page).getByRole("button", { name: "Publish", exact: true });
  await expect(again).toBeEnabled();
  await again.click();
  await expect(page.getByText("Terms and privacy for Sweden: version 5 published.")).toBeVisible();
  expect(server.sent.length).toBe(1);
  expect(server.store["SE"]!.length).toBe(2);
  await expect(termsText(page)).toHaveValue("My new terms {waitingRules}");
  await expect(page.getByText(CHANGED)).toHaveCount(0);
});

test("the newest version cannot be read: nothing is sent and the typed text stays", async ({ page }) => {
  const server = legalServer();
  await server.attach(page);
  await open(page);
  await termsText(page).fill("My new terms {waitingRules}");
  server.state.readFails = true;
  await press(page);
  await expect(dialog(page).getByRole("alert")).toBeVisible({ timeout: 15_000 });
  expect(server.sent).toEqual([]);
  await expect(termsText(page)).toHaveValue("My new terms {waitingRules}");
});

test("a colleague publishes in the same second: the server refuses, the page says it and shows the newest version", async ({ page }) => {
  const server = legalServer();
  await server.attach(page);
  await open(page);
  await termsText(page).fill("My new terms {waitingRules}");
  server.state.between = () => void server.publish("SE", { privacy: DOC("Privacy policy", "Privacy five") }, "A2");
  await press(page);
  await expect(page.getByText(CHANGED)).toBeVisible();
  await expect(page.locator(".modal.open")).toHaveCount(0);
  await expect(editorOf(page).getByTestId("legal-live-version")).toContainText("version 5");
  await expect(privacyText(page)).toHaveValue("Privacy five {waitingRules}");
  await expect(termsText(page)).toHaveValue("Terms four {waitingRules}");
  expect(server.sent.map((call) => call.body.expectedVersion)).toEqual([4]);
  expect(server.store["SE"]!.map((version) => version.version)).toEqual([5, 4]);

  // He makes the change again, from version 5.
  await termsText(page).fill("My new terms {waitingRules}");
  await press(page);
  await expect(page.getByText("Terms and privacy for Sweden: version 6 published.")).toBeVisible();
  expect(server.sent.map((call) => call.body.expectedVersion)).toEqual([4, 5]);
  expect(server.store["SE"]![0]).toMatchObject({ version: 6, privacy: { text: { en: "Privacy five {waitingRules}" } }, terms: { text: { en: "My new terms {waitingRules}" } } });
});

test("two tabs, two countries: neither refuses the other", async ({ page, context }) => {
  const server = legalServer();
  await server.attach(page);
  await open(page);
  const other = await context.newPage();
  await server.attach(other);
  await open(other);
  await editorOf(other).getByTestId("legal-country").getByRole("button", { name: "France" }).click();
  await editorOf(other).getByTestId("legal-language").getByRole("button", { name: "English" }).click();
  await termsText(other).fill("French terms {waitingRules}");
  await termsText(page).fill("Swedish terms {waitingRules}");
  await press(other, "France");
  await expect(other.getByText("Terms and privacy for France: version 5 published.")).toBeVisible();
  await press(page);
  await expect(page.getByText("Terms and privacy for Sweden: version 5 published.")).toBeVisible();
  expect(server.sent.map((call) => [call.country, call.body.expectedVersion])).toEqual([["FR", 4], ["SE", 4]]);
});

test("a lost answer for a text with an empty line at its end: the second press says it is published", async ({ page }) => {
  const server = legalServer();
  await server.attach(page);
  await open(page);
  await termsText(page).fill("  My new terms {waitingRules}\n\n");
  server.state.lose = true;
  await press(page);
  await expect.poll(() => server.sent.length).toBe(1);
  const again = dialog(page).getByRole("button", { name: "Publish", exact: true });
  await expect(again).toBeEnabled();
  await again.click();
  await expect(page.getByText("Terms and privacy for Sweden: version 5 published.")).toBeVisible();
  await expect(page.getByText(CHANGED)).toHaveCount(0);
  expect(server.sent.length).toBe(1);
  await expect(termsText(page)).toHaveValue("My new terms {waitingRules}");
});
