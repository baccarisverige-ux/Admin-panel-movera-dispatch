import { expect, test, type Page, type Route } from "@playwright/test";
import { ADMIN, API, fakeSettings, fakeTripServer, signIn } from "./live-fake";

/**
 * v0.18.226 P1 step 8 (a) (contract.json#cardPayments.cardNeedsTwoFactor): Dispatch › Rides & stops › Card & Apple Pay
 * shows a note (Swedish here) while "Require two-step sign-in for every admin" is OFF, read from GET
 * /admin/security/two-factor; none while it is ON. Screenshot docs/gates/card-two-factor/sv-1-note.png.
 */
const PERMS = { permissions: [...ADMIN.permissions, "settings.read", "settings.edit", "settings.publish", "dispatch.edit"] };
const CORS = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "GET,POST,PUT,PATCH,DELETE,OPTIONS" };
async function twoFactor(page: Page, required: boolean) {
  await page.route(`${API}/api/v1/admin/security/two-factor`, (route: Route) =>
    route.request().method() === "OPTIONS" ? route.fulfill({ status: 204, headers: CORS }) : route.fulfill({ status: 200, headers: { ...CORS, "content-type": "application/json" }, body: JSON.stringify({ required }) }));
}

for (const required of [false, true]) {
  test(`card switch note while 2FA required is ${required ? "ON (none)" : "OFF (shown, sv)"}`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await fakeTripServer(page, { admin: { ...PERMS, language: "sv" } });
    await fakeSettings(page);
    await twoFactor(page, required);
    await signIn(page, "Kontrollpanel");
    await page.goto("/dispatch?zone=Z002&tab=rides");
    const card = page.getByRole("region", { name: "Kort och Apple Pay" });
    await expect(card).toBeVisible();
    if (required) {
      await expect(card.getByTestId("card-two-factor-note")).toHaveCount(0);
    } else {
      const note = card.getByTestId("card-two-factor-note");
      await expect(note).toContainText("Kräv tvåstegsinloggning för alla administratörer");
      await expect(note.getByRole("link", { name: "Öppna Team › Tvåstegsinloggning" })).toHaveAttribute("href", "/team");
      await card.screenshot({ path: "docs/gates/card-two-factor/sv-1-note.png" });
    }
  });
}
