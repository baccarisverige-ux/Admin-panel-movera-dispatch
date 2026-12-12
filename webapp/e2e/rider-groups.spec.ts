import { expect, test, type Page } from "@playwright/test";

/**
 * v0.18.210 (contract.json#riderGroups): Riders › Promotions › Groups in the demo build (riderGroupsDemo: the contract's
 * 3 built-ins + 1 custom group). The tab order, the list, the form with rules (full and waiting), the live matches, the
 * + Add rule menu, the archive confirm and the nightly switch OFF, in English and Swedish.
 * GROUPS_SHOTS=<dir> also saves the screenshots (docs/screenshots/groups/).
 */
test.use({ deviceScaleFactor: 2 });

async function signIn(page: Page) {
  await page.goto("/");
  await page.getByLabel("Email").fill("nora@movera.se");
  await page.getByLabel("Password").fill("movera");
  await page.getByLabel("6-digit code").fill("123456");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByTestId("profile-button")).toBeVisible();
}

async function pickLanguage(page: Page, code: "en" | "sv") {
  await page.getByTestId("profile-button").click();
  const menu = page.locator("#profile-menu");
  await expect(menu).toBeVisible();
  await menu.locator("select").selectOption(code);
  await menu.getByRole("button", { name: /Save language|Spara språk/ }).click();
  await expect(menu).toBeHidden();
}

async function shot(page: Page, name: string, selector: string) {
  const dir = process.env.GROUPS_SHOTS;
  if (!dir) return;
  await page.locator(selector).first().screenshot({ path: `${dir}/${name}.png` });
}

for (const lang of ["en", "sv"] as const) {
  test(`rider groups demo (${lang}): list, form, live matches, add rule, archive confirm, nightly OFF`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 1100 });
    await signIn(page);
    if (lang === "sv") await pickLanguage(page, "sv");
    await page.goto("/riders/promotions?tab=groups");

    const tabs = page.getByRole("tablist").getByRole("tab");
    // The owner's tab order: Promotions, Cards, Groups, Badges & look.
    await expect(tabs).toHaveText(lang === "sv" ? ["Kampanjer", "Kort", "Grupper", /Märken/] : ["Promotions", "Cards", "Groups", "Badges & look"]);
    await expect(page.getByTestId("groups-table")).toBeVisible();
    const rows = page.getByTestId("groups-table").locator("tbody tr");
    await expect(rows).toHaveCount(5);
    await expect(rows.locator("[data-testid=built-in]")).toHaveCount(3);
    await shot(page, `${lang}-01-list`, ".dx-page");

    // The nightly switch ships OFF.
    const nightly = page.locator('section[aria-labelledby="rider-groups-recount"]');
    await expect(nightly).toContainText(lang === "sv" ? /Av/ : /Off/);
    await shot(page, `${lang}-06-nightly-off`, 'section[aria-labelledby="rider-groups-recount"]');

    // Archive: a warning and a confirm first.
    await page.locator('tr[data-group="rgp_demo_gold"] [data-command="admin.server.riderGroupArchive"]').click();
    await expect(page.getByRole("alertdialog")).toBeVisible();
    await shot(page, `${lang}-05-archive-confirm`, '[role="alertdialog"]');
    await page.getByRole("alertdialog").locator('[data-command="admin.server.dialogCancel"]').click();
    await expect(rows).toHaveCount(5);

    // v0.18.213: a group a promotion uses shows who another promotion holds (the same words as Promotions).
    await page.locator('tr[data-group="rgp_demo_night"] [data-command="admin.server.riderGroupEdit"]').click();
    await expect(page.getByTestId("held-by-promotions")).toBeVisible();
    await expect(page.getByTestId("preview-matches")).toBeVisible({ timeout: 5000 });
    if (lang === "en") await expect(page.getByTestId("held-by-promotions")).toHaveText(/12 riders are already in promotion Winter 20%\. They'll join this one when Winter 20% ends/);
    await shot(page, `${lang}-07-held-by-promotions`, '[data-testid="group-form"]');
    await page.getByTestId("group-form").locator('[data-command="admin.server.dialogCancel"]').last().click();
    await expect(rows).toHaveCount(5);

    // Edit the custom group: its rules, max 500, the live preview (more match than fit: full, the rest wait).
    await page.locator('tr[data-group="rgp_demo_gold"] [data-command="admin.server.riderGroupEdit"]').click();
    await expect(page.getByTestId("group-form")).toBeVisible();
    await expect(page.getByTestId("preview-matches")).toBeVisible({ timeout: 5000 });
    await expect(page.getByTestId("preview-matches")).toContainText(/\d/);
    if (lang === "en") await expect(page.getByTestId("preview-matches")).toContainText("would wait");
    await shot(page, `${lang}-02-form-full-waiting`, '[data-testid="group-form"]');
    await shot(page, `${lang}-03-live-matches`, '[data-testid="live-preview"]');

    await page.getByTestId("add-rule").click();
    await expect(page.getByTestId("add-rule-menu")).toBeVisible();
    await expect(page.getByTestId("add-rule-menu").locator("[data-filter]")).toHaveCount(26);
    await shot(page, `${lang}-04-add-rule-menu`, '[data-testid="group-form"]');
  });
}
