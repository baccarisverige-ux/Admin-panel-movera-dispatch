import { expect, test, type Page } from "@playwright/test";
import { ADMIN, fakeSettings, fakeTripServer, signIn } from "./live-fake";

/**
 * Contract v0.8.0 settings flow in the live panel (owner 2026-10-27): each country's Standard edited like a zone,
 * "Uses standard" on zones without settings of their own, "Go back to Standard" with a confirm step, publishing at
 * once (no second admin), the driver's share of the cancel fee in Dispatch, and "Not connected yet" on Settings
 * controls with no server field. Screenshots (sv) go to SHOTS when it is set.
 */

const SHOTS = process.env.SHOTS;
const SV_ADMIN = { language: "sv", permissions: [...ADMIN.permissions, "settings.read", "settings.edit", "settings.publish", "dispatch.edit"] };
const shot = async (page: Page, name: string) => {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: false });
};

const confirm = async (page: Page) => {
  const modal = page.locator(".modal.open").last();
  const reason = modal.getByLabel(/^(Reason|Skäl)$/);
  if ((await reason.count()) && (await reason.inputValue()) === "") await reason.selectOption({ index: 1 });
  await modal.getByRole("button", { name: /^(Confirm|Bekräfta)$/ }).click();
};


/** Owner 2026-11-16 (decisions/session-2026-11-06.md:1434): every settings confirm asks to tick the zones again (live/WhereItLands.tsx). */
const tickWhere = async (page: Page) => {
  const pick = page.locator(".modal.open").last().getByTestId("where-pick");
  await expect(pick).toBeVisible();
  const all = pick.locator('[data-command="admin.confirm.tickAll"]');
  if (await all.count()) await all.click();
  else await pick.getByRole("checkbox").check();
  return pick;
};

test("Pricing: the Standard for Sweden, 'Uses standard' on a zone, and Go back to Standard for a zone with its own", async ({ page }) => {
  await fakeTripServer(page, { admin: SV_ADMIN });
  const server = await fakeSettings(page);
  await signIn(page, "Kontrollpanel");
  await page.goto("/pricing?scope=all,standard-SE&zone=standard-SE");
  await expect(page.getByTestId("standard-bar")).toContainText("Standard för Sverige");

  await expect(page.getByTestId("uses-standard-Z001")).toHaveText("Använder standard");
  await expect(page.getByTestId("uses-standard-Z002")).toHaveCount(0);
  await shot(page, "admin-pricing-standard-sv");

  await page.goto("/pricing?scope=all,standard-SE&zone=Z001");
  await expect(page.getByTestId("standard-bar")).toContainText("använder standarden för Sverige");
  await shot(page, "admin-pricing-uses-standard-sv");

  await page.goto("/pricing?scope=all,standard-SE&zone=Z002");
  const bar = page.getByTestId("standard-bar");
  await expect(bar).toContainText("har egna inställningar");
  await shot(page, "admin-pricing-own-settings-sv");
  await bar.getByRole("button", { name: "Gå tillbaka till standard" }).click();
  await expect(page.locator(".modal.open")).toContainText("Historik");
  await shot(page, "admin-pricing-go-back-confirm-sv");
  await confirm(page);
  await expect.poll(() => server.sent.filter((s) => s.path.endsWith("/use-standard")).map((s) => s.body)).toEqual([{ zoneId: "Z002", expectedVersion: 3 }]);
  await expect(page.getByTestId("uses-standard-Z002")).toHaveText("Använder standard");
});

test("Dispatch: the driver's share of the cancel fee; publishing goes live at once (no second admin) to the server", async ({ page }) => {
  await fakeTripServer(page, { admin: SV_ADMIN });
  const server = await fakeSettings(page);
  await signIn(page, "Kontrollpanel");
  await page.goto("/dispatch?zone=Z002&tab=rides");
  const share = page.getByLabel("Förarens andel av avbokningsavgiften");
  await expect(share).toHaveValue("100");
  await share.fill("80");
  await shot(page, "admin-dispatch-cancel-share-sv");
  const publish = page.getByRole("region", { name: "Publicera" });
  await publish.getByRole("button", { name: "Publicera nu" }).click();
  const pick = await tickWhere(page);
  await expect(pick.locator("label.check-row")).toHaveText(["Södermalm"]);
  await expect(pick.getByTestId("where-lands")).toHaveText("De här zonerna har egna inställningar: det sparas direkt i var och en: Södermalm. Ingen annan zon ändras.");
  await shot(page, "admin-dispatch-publish-confirm-zones-sv");
  await confirm(page);
  // The driver document (its cancel share) goes live at once; the dispatch rules did not change, so they are not sent.
  await expect.poll(() => server.sent.filter((s) => s.method === "POST").map((s) => s.path)).toContain("/api/v1/admin/config/driver_app_config/publish");
  expect(server.sent.some((s) => s.path.includes("/admin/config/dispatch/publish"))).toBe(false);
  const driver = server.sent.find((s) => s.method === "PUT" && s.path.endsWith("/driver_app_config"))!;
  expect(((driver.body!["document"] as Record<string, Record<string, unknown>>)["cancelFees"])!["driverSharePct"]).toBe(80);
  await expect(page.getByText(/Väntar på en andra admin/)).toHaveCount(0);
  await shot(page, "admin-dispatch-published-sv");
});

test("Settings: publish without Send for approval or Approve; scheduled publish and expiry are not connected yet", async ({ page }) => {
  await fakeTripServer(page, { admin: SV_ADMIN });
  await fakeSettings(page);
  await signIn(page, "Kontrollpanel");
  await page.goto("/settings");
  await expect(page.getByRole("button", { name: "Skicka för godkännande" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Godkänn" })).toHaveCount(0);
  await expect(page.getByTestId("control-not-connected").first()).toHaveText("Inte kopplad än");
  await page.getByRole("heading", { name: /Granska och publicera/ }).scrollIntoViewIfNeeded();
  await shot(page, "admin-settings-publish-sv");
});

test("Scope at the top: the Standard can be chosen beside the zones; Settings publishes only to the chosen zone", async ({ page }) => {
  await fakeTripServer(page, { admin: SV_ADMIN });
  const server = await fakeSettings(page);
  await signIn(page, "Kontrollpanel");
  await page.setViewportSize({ width: 1600, height: 900 });
  await page.goto("/settings?scope=Z002");
  await page.getByRole("button", { name: /^Zoner:/ }).first().click();
  const menu = page.getByRole("group", { name: /Zoner i/ });
  await expect(menu.getByText("Standard för Sverige")).toBeVisible();
  await shot(page, "admin-scope-choice-sv");
  await page.keyboard.press("Escape");
  await page.locator("article.panel", { has: page.getByRole("heading", { name: "Funktioner", exact: true }) }).locator("label.check-row input[type=checkbox]").first().click();
  await page.getByRole("button", { name: "Spara utkast" }).first().click();
  await expect(page.getByText("Utkastet sparat i den här sessionen.", { exact: false })).toBeVisible();
  await page.getByRole("button", { name: "Publicera", exact: true }).click();
  const pick = await tickWhere(page);
  await expect(pick.locator("label.check-row")).toHaveText(["Södermalm"]);
  await expect(pick.getByTestId("where-lands")).toHaveText("De här zonerna har egna inställningar: det sparas direkt i var och en: Södermalm. Ingen annan zon ändras.");
  await shot(page, "admin-settings-publish-confirm-zones-sv");
  await confirm(page);
  await expect.poll(() => server.sent.filter((s) => s.method === "POST").length).toBeGreaterThan(0);
  const written = server.sent.filter((s) => s.method !== "GET").map((s) => s.body?.["zoneId"] ?? s.body?.["country"]);
  expect(new Set(written)).toEqual(new Set(["Z002"]));
});

test("Tips & limits (v0.8.1, owner 2026-10-28): shown for the zone chosen at the top and saved only to the chosen zones", async ({ page }) => {
  await fakeTripServer(page, { admin: SV_ADMIN });
  const server = await fakeSettings(page);
  await signIn(page, "Kontrollpanel");
  await page.goto("/pricing?tab=extras&scope=Z002");
  const panel = page.getByTestId("pricing-extras");
  await expect(panel.getByRole("heading", { name: /Dricks och gränser · Södermalm/ })).toBeVisible();
  await expect(panel).toContainText("Bara för zonerna som är valda högst upp");
  await expect(panel.getByLabel("Dricks 2", { exact: true })).toHaveValue("35");
  await shot(page, "admin-tips-zone-sv");
  await page.goto("/pricing?tab=extras&scope=Z001");
  await expect(page.getByTestId("standard-bar")).toBeVisible();
  await expect(page.getByTestId("pricing-extras").getByLabel("Dricks 1", { exact: true })).toHaveValue("10");
  await page.goto("/pricing?tab=extras&scope=Z001,Z002");
  await expect(page.getByTestId("pricing-extras").getByRole("heading", { name: /Stockholm län, Södermalm/ })).toBeVisible();
  await page.getByTestId("pricing-extras").getByLabel("Dricks 1", { exact: true }).fill("12");
  await shot(page, "admin-tips-two-zones-sv");
  server.sent.length = 0;
  await page.getByTestId("pricing-extras").getByRole("button", { name: /Spara dricks och gränser/ }).click();
  const pick = await tickWhere(page);
  await expect(pick.locator("label.check-row")).toHaveText(["Stockholm län", "Södermalm"]);
  await expect(pick.getByTestId("where-lands")).toContainText("det sparas direkt i var och en: Södermalm.");
  await expect(pick.getByTestId("where-lands")).toContainText("Stockholm län. Ingen annan zon ändras.");
  await shot(page, "admin-tips-confirm-sv");
  await confirm(page);
  await expect.poll(() => server.sent.filter((s) => s.method === "PUT" && s.path.includes("country_rules")).map((s) => s.body?.["zoneId"])).toEqual(["Z001", "Z002"]);
  expect(server.sent.some((s) => s.method !== "GET" && s.body?.["country"] === "SE")).toBe(false);
});

test("Live G8 round 3 item 2: a language-only save writes the languages (never \"saved\" without a write), keeps every zone's payment methods and reads back after a reload", async ({ page }) => {
  await fakeTripServer(page, { admin: SV_ADMIN });
  const { docs, sent } = await fakeSettings(page);
  await signIn(page, "Kontrollpanel");
  await page.goto("/settings#country-apps");
  const panel = page.getByTestId("country-apps");
  await expect(panel.getByLabel("Sverige rider språk")).toBeEnabled();
  const before = sent.length;
  const z002 = JSON.stringify(docs.get("rider_app_config:Z002")!.document["paymentMethods"]);
  await panel.getByLabel("Sverige rider språk").selectOption("fr");
  await panel.getByRole("button", { name: "Spara betalmetoder och språk" }).click();
  const modal = page.locator(".modal.open").last();
  await expect(modal).toBeVisible();
  await expect(modal).not.toContainText("payment methods and languages");
  await confirm(page);
  await expect(panel.getByRole("status")).toBeVisible();
  await expect.poll(() => sent.slice(before).filter((call) => call.method === "PUT").length, "the languages are written").toBeGreaterThan(0);
  expect(JSON.stringify(docs.get("rider_app_config:Z002")!.document["paymentMethods"]), "Z002 keeps its own payment methods").toBe(z002);
  expect((docs.get("rider_app_config:Z002")!.document["languages"] as { default: { rider: string } }).default.rider).toBe("fr");
  expect((docs.get("driver_app_config:Z002")!.document["languages"] as { default: { rider: string } }).default.rider).toBe("fr");
  await page.reload();
  await expect(panel.getByLabel("Sverige rider språk")).toBeEnabled();
  await expect(panel.getByLabel("Sverige rider språk")).toHaveValue("fr");
});

test("Live G8 round 3 item 1: a zone's typed-tip switch reads back from the zone after a reload, mixed when the chosen zones differ, and the change line is Swedish", async ({ page }) => {
  await fakeTripServer(page, { admin: SV_ADMIN });
  const server = await fakeSettings(page);
  await signIn(page, "Kontrollpanel");
  await page.goto("/pricing?tab=extras&scope=Z002");
  const panel = page.getByTestId("pricing-extras");
  const box = panel.getByTestId("tip-customAmount");
  await expect(box).not.toBeChecked();
  await box.check();
  await expect(panel.getByRole("list", { name: "Osparade ändringar" })).toContainText("Regler för dricks: kontant efter resan av, eget belopp på");
  await panel.getByRole("button", { name: /Spara dricks och gränser/ }).click();
  await confirm(page);
  await expect.poll(() => (server.docs.get("rider_app_config:Z002")!.document["tipRules"] as { customAmount?: boolean } | undefined)?.customAmount).toBe(true);
  expect((server.docs.get("rider_app_config:standard-SE")!.document["tipRules"] as { customAmount?: boolean } | undefined)?.customAmount ?? false, "the Standard is not touched").toBe(false);
  await page.reload();
  await expect(panel.getByTestId("tip-customAmount")).toBeChecked();
  // Z001 follows the Standard (off), Z002 has it on: mixed, naming the zone where it is off.
  await page.goto("/pricing?tab=extras&scope=Z001,Z002");
  await expect(panel.getByTestId("tip-customAmount")).toHaveAttribute("aria-checked", "mixed");
  await expect(panel.getByTestId("tip-mixed-customAmount")).toContainText("Av i: Stockholm län");
});

test("Live fix 2026-11-02: Start & order edits stay across Radar · Exclusive → Best driver, one publish covers both, the list is in Swedish", async ({ page }) => {
  await fakeTripServer(page, { admin: SV_ADMIN });
  const server = await fakeSettings(page);
  await signIn(page, "Kontrollpanel");
  await page.goto("/offers?zone=Z002");
  await page.getByRole("radio", { name: "Radar först" }).check();
  const publish = page.getByRole("region", { name: "Publicera" });
  await expect(publish).toContainText("inte live än");
  await page.getByRole("link", { name: "Trafikledning › Bästa förare" }).first().click();
  await expect(page).toHaveURL(/tab=best/);
  // The new sub-page still holds the unpublished edit (it used to say "Allt är live").
  await expect(publish).not.toContainText("Allt är live");
  await expect(publish).toContainText("inte live än");
  await publish.getByRole("button", { name: "Se ändringar" }).click();
  await expect(publish.getByText("Start & ordning: Automatisk → Radar", { exact: true })).toBeVisible();
  await expect(publish).not.toContainText("start.mode");
  await publish.getByRole("button", { name: "Publicera nu" }).click();
  await confirm(page);
  await expect.poll(() => server.sent.filter((s) => s.method === "PUT" && s.path.endsWith("/dispatch")).length).toBe(1);
  const put = server.sent.find((s) => s.method === "PUT" && s.path.endsWith("/dispatch"))!;
  expect((put.body!["document"] as { start?: { mode?: string } }).start?.mode).toBe("radar");
});

test("Live fix 2026-11-02: a link to a zone of another country switches the country, never opens another zone", async ({ page }) => {
  await fakeTripServer(page, { admin: SV_ADMIN });
  await fakeSettings(page);
  await signIn(page, "Kontrollpanel");
  await page.goto("/offers?country=SE&zone=FR-PC");
  await expect(page).toHaveURL(/country=FR/);
  await expect(page).toHaveURL(/zone=FR-PC/);
  await expect(page.getByRole("heading", { name: "Radar · Exklusiv i Frankrike" })).toBeVisible();
  // A zone that does not exist is named, and the page does not fall back to the country's first zone.
  await page.goto("/offers?country=SE&zone=NOPE");
  await expect(page.getByTestId("zone-not-here")).toContainText("NOPE");
  await expect(page).toHaveURL(/zone=NOPE/);
});

test("Live G8 fix 2: Payment methods read what the server serves on open; a method turned off stays unticked after a reload", async ({ page }) => {
  await fakeTripServer(page, { admin: SV_ADMIN });
  const { docs, sent } = await fakeSettings(page);
  for (const id of ["standard-SE", "Z002"]) {
    const entry = docs.get(`rider_app_config:${id}`)!;
    docs.set(`rider_app_config:${id}`, { ...entry, document: { ...entry.document, paymentMethods: ["cash", "card"] } });
  }
  await signIn(page, "Kontrollpanel");
  await page.goto("/settings#country-apps");
  const panel = page.getByTestId("country-apps");
  await expect(panel.getByLabel("Sverige Apple Pay")).toBeEnabled();
  await expect(panel.getByLabel("Sverige Apple Pay")).not.toBeChecked();
  await expect(panel.getByLabel("Sverige Betala i bilen")).toBeChecked();
  expect(sent.some((call) => call.method === "GET" && call.path.includes("/rider_app_config") && call.path.includes("country=SE")), "the Standard's rider document is read").toBe(true);
  expect(sent.some((call) => call.method === "GET" && call.path.includes("/rider_app_config") && call.path.includes("zoneId=Z002")), "a zone's rider document is read").toBe(true);
  await page.reload();
  await expect(panel.getByLabel("Sverige Apple Pay")).toBeEnabled();
  await expect(panel.getByLabel("Sverige Apple Pay")).not.toBeChecked();
  // The method can be turned on again from the page (Save is on after the tick).
  await panel.getByLabel("Sverige Apple Pay").check();
  await expect(panel.getByRole("button", { name: "Spara betalmetoder och språk" })).toBeEnabled();
  // Tunisia (Movera not open, no zones on the server): never "saved" without a write — its boxes cannot be changed, and say why.
  await expect(panel.getByLabel("Tunisien Apple Pay")).toBeDisabled();
  await expect(panel.getByTestId("country-apps-closed-TN")).toContainText("Movera är inte öppet i det här landet än");
});

test("v0.18.16 A2 (owner G12 Q-D): Tips & limits sets the largest Add money to wallet; it is saved in the zone's CountryRules in kr", async ({ page }) => {
  await fakeTripServer(page, { admin: SV_ADMIN });
  const server = await fakeSettings(page);
  await signIn(page, "Kontrollpanel");
  await page.goto("/pricing?tab=extras&scope=standard-SE");
  const panel = page.getByTestId("pricing-extras");
  const field = panel.getByLabel("Största Lägg till pengar i plånboken på en gång", { exact: true });
  await expect(field).toHaveValue("2900");
  await field.fill("1500");
  server.sent.length = 0;
  await panel.getByRole("button", { name: /Spara dricks och gränser/ }).click();
  await confirm(page);
  await expect.poll(() => server.sent.filter((s) => s.method === "PUT" && s.path.includes("country_rules")).map((s) => (s.body?.["document"] as { walletCreditMax?: unknown } | undefined)?.walletCreditMax)).toEqual([{ amountMinor: 150_000, currency: "SEK" }]);
});

test("Settings › Features shows what the server has per zone, sends only the switch that was set, and says when it could not be read", async ({ page }) => {
  await fakeTripServer(page, { admin: { ...SV_ADMIN, language: "en" } });
  const server = await fakeSettings(page);
  const wallet = (key: string, on: unknown) => { const entry = server.docs.get(key)!; server.docs.set(key, { ...entry, document: { ...entry.document, features: { ...(entry.document["features"] as Record<string, unknown>), wallet: on } } }); };
  wallet("rider_app_config:standard-SE", false);
  wallet("rider_app_config:Z001", false);
  await signIn(page, "Dashboard");
  await page.goto("/settings?scope=Z001,Z002");
  const panel = page.locator("article.panel", { has: page.getByRole("heading", { name: "Features", exact: true }) });
  const box = panel.getByRole("checkbox", { name: /^Wallet/ });
  await expect(box).toHaveAttribute("aria-checked", "mixed");
  await expect(page.getByTestId("config-mixed-wallet")).toContainText("Off in: Stockholm County");
  await page.goto("/settings?scope=Z001");
  await expect(box).not.toBeChecked();
  expect(server.sent.filter((s) => s.method !== "GET")).toEqual([]);
  await box.click();
  await expect(box).toBeChecked();
  await page.getByRole("button", { name: "Save draft" }).first().click();
  await expect(page.getByText("Draft saved in this session.", { exact: false })).toBeVisible();
  await page.getByRole("button", { name: "Publish", exact: true }).click();
  await tickWhere(page);
  await confirm(page);
  await expect.poll(() => server.sent.filter((s) => s.method === "POST").map((s) => [s.path, s.body?.["zoneId"]])).toEqual([["/api/v1/admin/config/rider_app_config/publish", "Z001"]]);
  await expect(box).toBeChecked();
  wallet("rider_app_config:Z002", "yes");
  await page.goto("/settings?scope=Z002");
  await expect(page.getByTestId("config-unread-wallet")).toContainText("Could not be read from the server.");
  await expect(box).toHaveCount(0);
});
