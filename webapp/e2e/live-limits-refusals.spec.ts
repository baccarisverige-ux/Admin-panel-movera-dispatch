import { expect, test } from "@playwright/test";
import { ADMIN, API, fakeSettings, fakeTripServer, signIn } from "./live-fake";

// L-ADMIN-LIMIT-FIELDS: the four limits of contract.json#countryLimits without a field. L-ADMIN-ENGLISH-REFUSAL: a
// refusal in the panel's language. LIMITS_SHOTS=1 writes the pictures.
const HOME = { en: "Dashboard", sv: "Kontrollpanel", fr: "Tableau de bord" } as const;
const CODES = { en: "Wrong sign-in codes per phone number per day", sv: "Fel inloggningskoder per telefonnummer per dygn", fr: "Codes de connexion erronés par numéro de téléphone et par jour" } as const;
const SAVE = { en: "Save request limits", sv: "Spara begäransgränser", fr: "Enregistrer les limites de requêtes" } as const;

for (const [language, width] of [["en", 1280], ["sv", 390], ["fr", 1280]] as const) {
  test(`Settings: a changed sign-in limit is saved alone, and a refusal is not in the server's English (${language})`, async ({ page }) => {
    await page.setViewportSize({ width, height: 1000 });
    await fakeTripServer(page, { admin: { language, permissions: [...ADMIN.permissions, "settings.read", "settings.edit", "settings.publish"] } });
    const server = await fakeSettings(page);
    await signIn(page, HOME[language]);
    await page.goto("/settings");
    const panel = page.getByTestId("request-limits");
    const field = panel.getByLabel(CODES[language], { exact: true });
    await expect(field).toHaveValue("15");
    await expect(panel.locator("input[type=number], input[inputmode]")).toHaveCount(6);
    await expect(panel.getByText(CODES[language], { exact: true }), "the name of a field can be seen, not only read aloud").toBeVisible();
    const save = panel.getByRole("button", { name: SAVE[language] });
    await field.fill("2");
    await expect(field).toHaveAttribute("aria-invalid", "true");
    await expect(save).toBeDisabled();
    await field.fill("20");
    server.sent.length = 0;
    await save.click();
    await expect.poll(() => server.sent.filter((item) => item.method === "PUT").map((item) => (item.body?.["document"] as { limits?: unknown }).limits)).toEqual([{ wrongCodesPerDay: 20 }]);
    await expect(panel.locator("p[role=status]")).toBeVisible();
    await expect(field).toHaveValue("20");
    if (process.env["LIMITS_SHOTS"] === "1") { await panel.scrollIntoViewIfNeeded(); await panel.screenshot({ path: `e2e/limits-refusals/screenshots/limits-${language}.png` }); }

    let refuse = 400;
    await page.route(`${API}/api/v1/admin/config/country_rules**`, (route) => route.request().method() === "PUT"
      ? route.fulfill({ status: refuse, headers: { "access-control-allow-origin": "*", "access-control-expose-headers": "*" }, contentType: "application/json", body: JSON.stringify({ code: refuse === 409 ? "version_mismatch" : "invalid_request", message: "Some new English sentence.", requestId: "req_42", retryable: false, reason: "brand_new_reason" }) })
      : route.fallback());
    await field.fill("30");
    await save.click();
    const status = panel.locator("p[role=status]");
    await expect(status).toContainText({ en: "Some new English sentence.", sv: "Servern godtog inte ett värde. Kontrollera det du skrev och försök igen. \"Some new English sentence.\" (begäran req_42)", fr: "Le serveur a refusé une valeur. Vérifiez votre saisie et réessayez. \"Some new English sentence.\" (requête req_42)" }[language]);
    if (process.env["LIMITS_SHOTS"] === "1") await panel.screenshot({ path: `e2e/limits-refusals/screenshots/refusal-${language}.png` });
    // Someone else saved in between: the panel's own sentence, also translated.
    refuse = 409;
    await save.click();
    await expect(status).toContainText({ en: "The settings changed since you opened them.", sv: "Inställningarna", fr: "Les réglages" }[language]);
  });
}
