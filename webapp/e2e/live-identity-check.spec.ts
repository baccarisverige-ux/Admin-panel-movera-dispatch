import { expect, test, type Page, type Route } from "@playwright/test";
import { ADMIN, API, DRIVER, fakeSettings, fakeTripServer, signIn } from "./live-fake";

/**
 * Job 33 "Verify your identity", the admin part: Settings › "Virtual session (identity check)" of the country at the top,
 * and the page "Identity checks to look at". The stand-in answers as the server note docs/contract-notes/identity-check.md
 * says (registered after the shared fake, so it wins). The shared fake alone answers 404: that is an older server.
 * IDENTITY_SHOTS=<dir> saves the two pictures (made-up data).
 */
const SHOTS = process.env.IDENTITY_SHOTS;
/** A picture for a person: twice the pixels. */
if (SHOTS) test.use({ deviceScaleFactor: 2 });
const PERMS = [...ADMIN.permissions, "settings.read", "settings.edit", "settings.publish", "documents.approve", "drivers.activate"];
const CORS = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "GET,POST,PUT,PATCH,OPTIONS", "access-control-expose-headers": "*" };
const json = (route: Route, status: number, body: unknown) => route.fulfill({ status, headers: { ...CORS, "content-type": "application/json" }, body: JSON.stringify(body) });
const refusal = (route: Route, status: number, code: string, reason: string) => json(route, status, { code, reason, message: reason, requestId: "r-1", retryable: false });

type Review = { sessionId: string; driverId: string; country: string; reason: string; at: string };
const CARLA = { ...DRIVER, driverId: "D1002", firstName: "Carla", lastName: "Test", email: "carla@example.se" };
const DAN = { ...DRIVER, driverId: "D1003", firstName: "Dan", lastName: "Prov", email: "dan@example.se" };
const withSession = <T extends typeof DRIVER>(driver: T) => ({ ...driver, requiredDocuments: ["terms", "info_session", "driving_license"] });
const REVIEWS: Review[] = [
  { sessionId: "idv_1", driverId: "D1001", country: "SE", reason: "scan_ready", at: "2026-12-20T08:10:00Z" },
  { sessionId: "idv_2", driverId: "D1002", country: "SE", reason: "three_failures", at: "2026-12-21T09:30:00Z" },
  { sessionId: "idv_3", driverId: "D1003", country: "SE", reason: "no_attestation", at: "2026-12-22T07:05:00Z" },
];

/** The new calls, as the note says them. */
async function identityServer(page: Page, init: { provider?: boolean; enabled?: boolean; reviews?: Review[]; pageSize?: number; reviewsFail?: number } = {}) {
  const state = { provider: init.provider ?? true, enabled: init.enabled ?? false, reviews: [...(init.reviews ?? REVIEWS)], puts: [] as unknown[], checks: [] as { driverId: string; body: Record<string, unknown> }[], keys: [] as (string | undefined)[] };
  const row = (country: string) => ({ country, enabled: country === "SE" && state.enabled, providerConnected: state.provider, updatedAt: null, updatedBy: null });
  await page.route(/\/api\/v1\/admin\/identity\//, async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers: CORS });
    if (url.pathname.endsWith("/identity/settings")) return json(route, 200, { items: [row("SE"), row("FR")] });
    if (request.method() === "PUT") {
      const body = request.postDataJSON() as { enabled: boolean };
      state.puts.push({ country: url.pathname.split("/").pop(), body });
      state.keys.push(request.headers()["idempotency-key"]);
      if (body.enabled && !state.provider) return refusal(route, 409, "conflict", "identity_provider_missing");
      state.enabled = body.enabled;
      return json(route, 200, row("SE"));
    }
    if (init.reviewsFail) return refusal(route, init.reviewsFail, "unavailable", "x");
    if (!state.enabled || !state.provider) return refusal(route, 403, "forbidden", "identity_check_off");
    const size = init.pageSize ?? 50;
    const start = Number(url.searchParams.get("cursor") ?? 0);
    return json(route, 200, { items: state.reviews.slice(start, start + size), nextCursor: start + size < state.reviews.length ? String(start + size) : null });
  });
  await page.route(/\/api\/v1\/admin\/drivers\/[^/]+\/documents\/info_session\/check$/, async (route) => {
    const request = route.request();
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers: CORS });
    const driverId = new URL(request.url()).pathname.split("/")[5]!;
    const body = request.postDataJSON() as Record<string, unknown>;
    state.checks.push({ driverId, body });
    state.reviews = state.reviews.filter((item) => item.driverId !== driverId);
    return json(route, 200, { documentId: "DOC9", type: "info_session", status: body["decision"] });
  });
  return state;
}
const people = (page: Page, permissions = PERMS, role = ADMIN.role) => fakeTripServer(page, { admin: { permissions, role }, drivers: [withSession(DRIVER), withSession(CARLA), withSession(DAN)] } as never);

test("the switch is OFF; without a provider it cannot be turned on and says why", async ({ page }) => {
  await people(page);
  await fakeSettings(page);
  const server = await identityServer(page, { provider: false });
  await signIn(page);
  await page.goto("/settings");
  const panel = page.getByTestId("identity-check");
  await expect(panel.getByRole("heading")).toHaveText("Virtual session (identity check) · Sweden");
  const box = panel.getByRole("switch");
  await expect(box).not.toBeChecked();
  await expect(box).toBeDisabled();
  await expect(panel.getByTestId("identity-check-why")).toHaveText("It cannot be turned on yet: no identity provider is connected to the server. Drivers see today's page.");
  expect(server.puts).toEqual([]);
  if (SHOTS) { await panel.scrollIntoViewIfNeeded(); await panel.screenshot({ path: `${SHOTS}/1-setting.png`, style: ".topbar { position: static !important; }" }); }
});

test("with a provider: turning it on asks first, sends only { enabled }, and it can be turned off again", async ({ page }) => {
  await people(page);
  await fakeSettings(page);
  const server = await identityServer(page);
  await signIn(page);
  await page.goto("/settings");
  const panel = page.getByTestId("identity-check");
  const box = panel.getByRole("switch");
  await box.click();
  const dialog = page.getByTestId("identity-check-dialog");
  await expect(dialog).toContainText("only after the driver app that can scan is out");
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(box).not.toBeChecked();
  expect(server.puts).toEqual([]);
  await box.click();
  await dialog.getByRole("button", { name: "Turn on" }).click();
  await expect(box).toBeChecked();
  await expect(panel.getByRole("status")).toHaveText("The identity check is on in Sweden.");
  await box.click();
  await dialog.getByRole("button", { name: "Turn off" }).click();
  await expect(box).not.toBeChecked();
  expect(server.puts).toEqual([{ country: "SE", body: { enabled: true } }, { country: "SE", body: { enabled: false } }]);
  for (const key of server.keys) expect(key?.length).toBeGreaterThanOrEqual(16);
});

test("the provider went away while the page was open: the server's no is said in words and the switch stays OFF", async ({ page }) => {
  await people(page);
  await fakeSettings(page);
  const server = await identityServer(page);
  await signIn(page);
  await page.goto("/settings");
  const panel = page.getByTestId("identity-check");
  await expect(panel.getByRole("switch")).toBeEnabled();
  server.provider = false;
  await panel.getByRole("switch").click();
  await page.getByTestId("identity-check-dialog").getByRole("button", { name: "Turn on" }).click();
  await expect(page.getByTestId("identity-check-dialog").getByRole("alert")).toHaveText("No identity provider is connected to the server, so the identity check cannot be turned on.");
  await expect(panel.getByRole("switch")).not.toBeChecked();
});

test("an admin who may only read settings sees the switch and cannot use it", async ({ page }) => {
  await people(page, ["overview.read", "settings.read", "settings.edit"], "content");
  await fakeSettings(page);
  await identityServer(page);
  await signIn(page);
  await page.goto("/settings");
  await expect(page.getByTestId("identity-check").getByRole("switch")).toBeDisabled();
  await expect(page.getByTestId("identity-check")).toContainText("Only admins who publish settings can change these.");
});

test("an older server: the setting and the list each say one clear line; no switch and no rows", async ({ page }) => {
  await people(page);
  await fakeSettings(page);
  await signIn(page);
  await page.goto("/settings");
  const panel = page.getByTestId("identity-check");
  await expect(panel.getByTestId("identity-check-older")).toHaveText("This server does not have the identity check yet. Nothing is on.");
  await expect(panel.getByRole("switch")).toHaveCount(0);
  await page.goto("/identity-checks");
  await expect(page.getByTestId("identity-reviews-older")).toHaveText("This server does not have the identity check yet. Nothing is on.");
  await expect(page.getByTestId("identity-reviews-table")).toHaveCount(0);
  // The driver's documents stay as today: only "Mark held".
  await page.goto("/drivers/D1001?tab=documents");
  const row = page.getByTestId("live-documents").locator('tr[data-document-type="info_session"]');
  await expect(row.getByRole("button", { name: "Mark held" })).toBeVisible();
  await expect(row.getByRole("button", { name: "Reject" })).toHaveCount(0);
});

test("the list: driver, country, reason and time; a click opens the driver's documents; it says there is no picture", async ({ page }) => {
  await people(page);
  await identityServer(page, { enabled: true });
  await signIn(page);
  await page.goto("/identity-checks");
  await expect(page.getByRole("heading", { level: 2, name: "Identity checks to look at" })).toBeVisible();
  await expect(page.getByTestId("identity-reviews-no-picture")).toHaveText("No picture of the scan is kept or shown here. Compare the driver's papers and profile photo, then decide.");
  const rows = page.getByTestId("identity-reviews-table").locator("tbody tr");
  await expect(rows).toHaveCount(3);
  await expect(rows.nth(0)).toContainText("Anna Berg");
  await expect(rows.nth(0)).toContainText("Sweden");
  await expect(rows.nth(0)).toContainText("Scan ready");
  await expect(rows.nth(0).locator("time")).toHaveText(/20 Dec 2026.*\d{2}:\d{2}/);
  await expect(rows.nth(1)).toContainText("Three failed tries");
  await expect(rows.nth(2)).toContainText("The phone could not prove the app is real");
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/2-list.png` });
  await rows.nth(1).getByRole("link").click();
  await expect(page).toHaveURL(/\/drivers\/D1002\?tab=documents/);
  await expect(page.getByTestId("live-documents").locator('tr[data-document-type="info_session"]')).toContainText("Three failed tries");
});

test("staff approve or reject on the driver's documents; a rejection needs a note; the driver leaves the list", async ({ page }) => {
  await people(page);
  const server = await identityServer(page, { enabled: true });
  await signIn(page);
  await page.goto("/identity-checks");
  await page.getByTestId("identity-reviews-table").getByRole("link", { name: /Anna Berg/ }).click();
  const row = page.getByTestId("live-documents").locator('tr[data-document-type="info_session"]');
  await expect(row.getByTestId("identity-review-line")).toContainText("Scan ready");
  await expect(row.getByTestId("identity-review-line")).toContainText("No picture of the scan is kept");
  await expect(row.getByRole("button", { name: "Mark held" })).toHaveCount(0);
  await row.getByRole("button", { name: "Reject" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("three new tries");
  await expect(dialog.getByRole("button", { name: "Reject" })).toBeDisabled();
  await dialog.locator("textarea").fill("The profile photo shows someone else");
  await dialog.getByRole("button", { name: "Reject" }).click();
  await expect(dialog).toHaveCount(0);
  await page.goto("/identity-checks");
  await expect(page.getByTestId("identity-reviews-table").locator("tbody tr")).toHaveCount(2);
  await page.getByTestId("identity-reviews-table").getByRole("link", { name: /Dan Prov/ }).click();
  await row.getByRole("button", { name: "Approve" }).click();
  await dialog.getByRole("button", { name: "Approve" }).click();
  await expect(dialog).toHaveCount(0);
  expect(server.checks).toEqual([
    { driverId: "D1001", body: { decision: "rejected", note: "The profile photo shows someone else" } },
    { driverId: "D1003", body: { decision: "approved" } },
  ]);
});

test("a check that did not pass: Approve warns above the button; a ready scan has no warning; Reject has none", async ({ page }) => {
  await people(page);
  await identityServer(page, { enabled: true });
  await signIn(page);
  const row = page.getByTestId("live-documents").locator('tr[data-document-type="info_session"]');
  const dialog = page.getByRole("dialog");
  const warning = dialog.getByTestId("identity-not-passed");
  for (const [driver, reason] of [["D1002", "Three failed tries"], ["D1003", "The phone could not prove the app is real"]] as const) {
    await page.goto(`/drivers/${driver}?tab=documents`);
    await row.getByRole("button", { name: "Approve" }).click();
    await expect(warning).toHaveText(`This check did not pass: ${reason}. Approve only if you have checked the person another way.`);
    const button = await dialog.getByRole("button", { name: "Approve" }).boundingBox();
    const line = await warning.boundingBox();
    expect(line!.y + line!.height).toBeLessThanOrEqual(button!.y);
    if (SHOTS && driver === "D1002") await dialog.screenshot({ path: `${SHOTS}/4-approve-warning.png` });
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await row.getByRole("button", { name: "Reject" }).click();
    await expect(dialog).toContainText("three new tries");
    await expect(warning).toHaveCount(0);
  }
  await page.goto("/drivers/D1001?tab=documents");
  await row.getByRole("button", { name: "Approve" }).click();
  await expect(dialog).toContainText("counts as approved for activation");
  await expect(warning).toHaveCount(0);
});

test("Mark held shows only when the read of the waiting check succeeded: not while it runs, not after an error; off or an older server shows it", async ({ page }) => {
  await people(page);
  await signIn(page);
  const row = page.getByTestId("live-documents").locator('tr[data-document-type="info_session"]');
  const held = row.getByRole("button", { name: "Mark held" });
  const redLine = row.getByRole("alert");
  // An older server (404): as today.
  await page.goto("/drivers/D1002?tab=documents");
  await expect(held).toBeVisible();
  // The check is off (403 identity_check_off): as today.
  const server = await identityServer(page);
  await page.goto("/drivers/D1002?tab=documents");
  await expect(held).toBeVisible();
  await expect(redLine).toHaveCount(0);
  // On, nothing waiting for this driver: as today.
  server.enabled = true;
  server.reviews = [];
  await page.goto("/drivers/D1002?tab=documents");
  await expect(held).toBeVisible();
  // Still reading, then a read error: the red line and no "Mark held".
  let answer = () => {};
  const wait = new Promise<void>((resolve) => { answer = resolve; });
  await page.route(/\/api\/v1\/admin\/identity\/reviews/, async (route) => {
    if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers: CORS });
    await wait;
    return refusal(route, 500, "internal", "x");
  });
  await page.goto("/drivers/D1002?tab=documents");
  await expect(row).toContainText("Waiting for Movera");
  await expect(held).toHaveCount(0);
  await expect(redLine).toHaveCount(0);
  answer();
  await expect(redLine).toContainText("Could not read whether an identity check is waiting. Reload the page.");
  await expect(held).toHaveCount(0);
});

test("the menu item: hidden while the check is off, there once it is turned on, gone when off again; the page stays", async ({ page }) => {
  await people(page);
  await fakeSettings(page);
  await identityServer(page);
  await signIn(page);
  await page.goto("/settings");
  const item = page.getByRole("navigation").getByRole("link", { name: "Identity checks" });
  const box = page.getByTestId("identity-check").getByRole("switch");
  const dialog = page.getByTestId("identity-check-dialog");
  await expect(box).toBeEnabled();
  await expect(item).toHaveCount(0);
  await box.click();
  await dialog.getByRole("button", { name: "Turn on" }).click();
  await expect(item).toBeVisible();
  await box.click();
  await dialog.getByRole("button", { name: "Turn off" }).click();
  await expect(item).toHaveCount(0);
  await page.goto("/identity-checks");
  await expect(page.getByTestId("identity-reviews-off")).toBeVisible();
  await expect(item).toHaveCount(0);
});

test("the menu item is hidden on an older server; the page and its address stay", async ({ page }) => {
  await people(page);
  await signIn(page);
  await page.goto("/identity-checks");
  await expect(page.getByTestId("identity-reviews-older")).toBeVisible();
  await expect(page.getByRole("navigation").getByRole("link", { name: "Onboarding" })).toBeVisible();
  await expect(page.getByRole("navigation").getByRole("link", { name: "Identity checks" })).toHaveCount(0);
});

test("the list: Load more, nothing waiting, off in every country, and a failed read are four different things", async ({ page }) => {
  await people(page);
  const server = await identityServer(page, { enabled: true, pageSize: 2 });
  await signIn(page);
  await page.goto("/identity-checks");
  const rows = page.getByTestId("identity-reviews-table").locator("tbody tr");
  await expect(rows).toHaveCount(2);
  await page.getByRole("button", { name: "Load more" }).click();
  await expect(rows).toHaveCount(3);
  server.reviews = [];
  await page.reload();
  await expect(page.getByTestId("identity-reviews-empty")).toHaveText("No identity check is waiting.");
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/3-list-empty.png` });
  server.enabled = false;
  await page.reload();
  await expect(page.getByTestId("identity-reviews-off")).toHaveText("The identity check is off in every country you cover. Turn it on in Settings, per country.");
  await expect(page.getByTestId("identity-reviews-empty")).toHaveCount(0);
});

test("a failed read of the list says so and offers Try again, never an empty list", async ({ page }) => {
  await people(page);
  await identityServer(page, { enabled: true, reviewsFail: 500 });
  await signIn(page);
  await page.goto("/identity-checks");
  await expect(page.getByTestId("live-identity-reviews").getByRole("alert")).toBeVisible({ timeout: 15_000 });
  await expect(page.getByTestId("live-identity-reviews").getByRole("button", { name: "Try again" })).toBeVisible();
  await expect(page.getByTestId("identity-reviews-empty")).toHaveCount(0);
});

test("Swedish and French: the setting and the list have their own words", async ({ page }) => {
  await people(page);
  await fakeSettings(page);
  await identityServer(page, { enabled: true });
  await signIn(page);
  for (const [button, setting, list, reason] of [
    [/Svenska/, "Virtuellt möte (identitetskontroll) · Sverige", "Identitetskontroller att titta på", "Skanningen är klar"],
    [/Français/, "Session virtuelle (contrôle d’identité) · Suède", "Contrôles d’identité à examiner", "Scan prêt"],
  ] as const) {
    await page.goto("/settings");
    await page.getByTestId("language-quick-switch").getByRole("button", { name: button }).click();
    await expect(page.getByTestId("identity-check").getByRole("heading")).toHaveText(setting);
    await page.goto("/identity-checks");
    await expect(page.getByRole("heading", { level: 2, name: list })).toBeVisible();
    await expect(page.getByTestId("identity-reviews-table").locator("tbody tr").first()).toContainText(reason);
  }
});
