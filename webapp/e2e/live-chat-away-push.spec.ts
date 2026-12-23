import { expect, test } from "@playwright/test";
import { ADMIN, fakeSettings, fakeTripServer, signIn } from "./live-fake";

// Q41 (leading 05:02; contract 0.18.246 CountryRules.chat.awayPush): two switches in Tips & limits > Chat, both off by
// default as the contract says, in the admin's language. AWAY_PUSH_SHOTS=<dir> writes the pictures.
const SHOTS = process.env.AWAY_PUSH_SHOTS;
const WORDS = {
  en: { landing: "Dashboard", soon: "Coming soon", driver: "Push for a new message when the app is closed: drivers", rider: "Push for a new message when the app is closed: riders" },
  sv: { landing: "Kontrollpanel", soon: "Kommer snart", driver: "Push för nytt meddelande när appen är stängd: förare", rider: "Push för nytt meddelande när appen är stängd: resenärer" },
  fr: { landing: "Tableau de bord", soon: "Bientôt disponible", driver: "Notification d’un nouveau message quand l’app est fermée : chauffeurs", rider: "Notification d’un nouveau message quand l’app est fermée : passagers" },
} as const;

for (const language of ["en", "sv", "fr"] as const) {
  test(`chat.awayPush, ${language}: two switches, both off and locked (coming soon), each with its i`, async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await fakeTripServer(page, { admin: { language, permissions: [...ADMIN.permissions, "settings.read", "settings.edit", "settings.publish"] } });
    await fakeSettings(page);
    await signIn(page, WORDS[language].landing);
    await page.goto("/pricing?tab=extras&scope=standard-SE&zone=standard-SE");
    const card = page.getByTestId("chat-settings");
    for (const side of ["driver", "rider"] as const) {
      const box = card.getByTestId(`chat-away-push-${side}`);
      await expect(box).not.toBeChecked();
      await expect(box.locator("xpath=ancestor::label[1]")).toContainText(WORDS[language][side]);
      await expect(box.locator("xpath=ancestor::span[contains(@class,'setting-info-line')][1]").locator(".setting-info")).toHaveCount(1);
    }
    // Decision 122 repair: the server has no push yet (it refuses On), so both are locked and say so.
    for (const side of ["driver", "rider"] as const) await expect(card.getByTestId(`chat-away-push-${side}`)).toBeDisabled();
    await expect(card.getByTestId("chat-away-push-soon")).toHaveText(WORDS[language].soon);
    if (SHOTS) await card.screenshot({ path: `${SHOTS}/${language}-chat-away-push.png` });
  });
}
