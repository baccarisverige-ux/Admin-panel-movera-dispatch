import { expect, test, type Page } from "@playwright/test";
import { ACTIVE_TRIP, ADMIN, COMPLETED_TRIP, fakeSettings, fakeTripServer, signIn } from "./live-fake";

/**
 * v0.18.226 P1c admin part (owner 2026-12-17, option A; TripProjection.moveraCommission, admin view, paid ends only):
 * the live trip page's Money card and "Who gets what" show Movera's REAL fee as its own row ("Moveras avgift − 20,00 kr",
 * the server's moveraCommission) beside the net row, which keeps the server's moveraKeepsNow under the label "Movera
 * behåller nu". The bonus keeps its own row. Without moveraCommission (older server, cancel / no-show fee end, trip under
 * way) the rows are today's ("Moveras provision" = moveraKeepsNow). The promotion row is the server's moveraCredit.
 * Screenshots (scale 2) go to SHOTS.
 */
const SHOTS = process.env.SHOTS;
const SEK = (amountMinor: number) => ({ amountMinor, currency: "SEK" });
test.use({ deviceScaleFactor: 2 });
test.setTimeout(120_000);

// The owner's bonus example: fare 100 kr, the driver's trip earnings 80 kr, Movera adds 40 kr.
const BONUS = {
  ...COMPLETED_TRIP, tripId: "T2501", paymentMethod: "cash", fare: SEK(10000), fareLines: [{ code: "base", amount: SEK(10000) }],
  driverEarnings: SEK(8000), commission: SEK(-2000), driverBonus: SEK(4000),
  driverTotal: SEK(12000), earningsBreakdown: [{ code: "trip", amount: SEK(8000) }, { code: "bonus", amount: SEK(4000) }],
  moneySplit: { riderPaid: SEK(10000), driverTotal: SEK(12000), movera: SEK(-2000), debtCollected: SEK(0), refunded: SEK(0) },
  moveraKeepsNow: SEK(-2000), moveraCommission: SEK(2000),
};
// Movera's promotion on a pay-in-car ride: fare 100 kr, the rider pays 70 kr in the car, Movera pays 30 kr.
const PROMOTION = {
  ...COMPLETED_TRIP, tripId: "T2502", paymentMethod: "cash", fare: SEK(10000), fareLines: [{ code: "base", amount: SEK(10000) }],
  driverEarnings: SEK(8000), commission: SEK(2000), moveraCredit: SEK(3000),
  driverTotal: SEK(8000), earningsBreakdown: [{ code: "trip", amount: SEK(8000) }],
  moneySplit: { riderPaid: SEK(7000), driverTotal: SEK(8000), movera: SEK(-1000), debtCollected: SEK(0), refunded: SEK(0) },
  moveraKeepsNow: SEK(-1000), moveraCommission: SEK(2000),
};
// The same bonus trip from an older server: no moveraCommission.
const OLDER = { ...BONUS, tripId: "T2503", moveraCommission: undefined };
// A rider's cancel with a 50 kr fee, the driver's share 30 kr: no paid end, so no moveraCommission.
const CANCEL_FEE = {
  ...COMPLETED_TRIP, tripId: "T2504", status: "cancelled_by_rider", paymentStatus: "authorized", fare: SEK(5000), fareLines: [],
  commission: SEK(2000), driverEarnings: SEK(3000), moveraKeepsNow: SEK(2000), moneySplit: undefined, moveraCommission: undefined,
  cancellation: { actor: "rider", reasonCode: "changed_mind", at: "2026-10-25T08:20:00Z", fee: SEK(5000), driverShare: SEK(3000) },
};
// Under way: the server's estimate only.
const UNDER_WAY = { ...ACTIVE_TRIP, tripId: "T2505", commission: SEK(2000), moveraKeepsNow: SEK(2000), moveraCommission: undefined };

const PERMS = [...ADMIN.permissions, "finance.edit", "settings.read"];
type Lang = "en" | "sv" | "fr";
const WORDS: Record<Lang, { landing: string; fee: string; keepsNow: string; commission: string; bonus: string; promo: string }> = {
  sv: { landing: "Kontrollpanel", fee: "Moveras avgift", keepsNow: "Movera behåller nu", commission: "Moveras provision", bonus: "Pengar tillagda till föraren (betalt av Movera)", promo: "Kampanj (betald av Movera)" },
  en: { landing: "Dashboard", fee: "Movera's fee", keepsNow: "Movera keeps now", commission: "Movera commission", bonus: "Money added for the driver (paid by Movera)", promo: "Promotion (paid by Movera)" },
  fr: { landing: "Tableau de bord", fee: "Frais Movera", keepsNow: "Movera garde maintenant", commission: "Commission Movera", bonus: "Argent ajouté pour le chauffeur (payé par Movera)", promo: "Promotion (payée par Movera)" },
};
// liveMoney prints non-breaking spaces: match any space.
const amount = (text: string) => new RegExp(text.replace(/ /g, "\\s"));

async function open(page: Page, language: Lang, path: string) {
  await page.setViewportSize({ width: 1440, height: 900 });
  await fakeTripServer(page, { admin: { language, permissions: PERMS }, trips: [BONUS, PROMOTION, OLDER, CANCEL_FEE, UNDER_WAY] as never });
  await fakeSettings(page);
  await signIn(page, WORDS[language].landing);
  await page.goto(path);
}
const shot = async (page: Page, name: string, testId: string) => {
  if (!SHOTS) return;
  await page.evaluate(() => window.scrollTo(0, 0));
  const box = await page.getByTestId(testId).first().boundingBox();
  if (box) await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true, clip: box });
};

for (const language of ["sv", "en", "fr"] as const) {
  const t = WORDS[language];
  test(`${language}: bonus example — "${t.fee}" − 20,00 kr (moveraCommission), "${t.keepsNow}" −20,00 kr (moveraKeepsNow), bonus 40,00 kr`, async ({ page }) => {
    await open(page, language, "/trips/T2501");
    const who = page.getByTestId("trip-who-gets-what");
    await expect(who.getByTestId("trip-movera-fee")).toContainText(t.fee);
    await expect(who.getByTestId("trip-movera-fee")).toContainText(amount("− 20,00 kr"));
    await expect(who.getByTestId("trip-movera-commission")).toContainText(t.keepsNow);
    await expect(who.getByTestId("trip-movera-commission")).toContainText(amount("20,00 kr"));
    await expect(who.getByTestId("trip-movera-commission")).not.toContainText(t.commission);
    const card = page.getByTestId("trip-split-live");
    await expect(card.getByTestId("split-movera-fee")).toContainText(t.fee);
    await expect(card.getByTestId("split-movera-fee")).toContainText(amount("− 20,00 kr"));
    await expect(card.getByTestId("split-commission")).toContainText(t.keepsNow);
    await expect(card.getByTestId("split-commission")).toContainText(amount("20,00 kr"));
    await expect(card.getByTestId("split-driver-bonus")).toContainText(t.bonus);
    await expect(card.getByTestId("split-driver-bonus")).toContainText(amount("40,00 kr"));
    await shot(page, `p1c-admin-who-gets-what-bonus-${language}`, "trip-who-gets-what");
    await shot(page, `p1c-admin-money-card-bonus-${language}`, "trip-split-live");
  });
}

for (const language of ["sv", "en"] as const) {
  const t = WORDS[language];
  test(`${language}: promotion example — "${t.promo}" 30,00 kr (moveraCredit), fee row 20,00 kr`, async ({ page }) => {
    await open(page, language, "/trips/T2502");
    const card = page.getByTestId("trip-split-live");
    await expect(card.getByTestId("split-promo")).toContainText(t.promo);
    await expect(card.getByTestId("split-promo")).toContainText(amount("30,00 kr"));
    await expect(card.getByTestId("split-movera-fee")).toContainText(amount("− 20,00 kr"));
    await expect(card.getByTestId("split-commission")).toContainText(t.keepsNow);
    await expect(card.getByTestId("split-commission")).toContainText(amount("10,00 kr"));
    await shot(page, `p1c-admin-who-gets-what-promotion-${language}`, "trip-who-gets-what");
    await shot(page, `p1c-admin-money-card-promotion-${language}`, "trip-split-live");
  });

  test(`${language}: older server (no moveraCommission) — today's rows: "${t.commission}" = moveraKeepsNow, no fee row`, async ({ page }) => {
    await open(page, language, "/trips/T2503");
    const who = page.getByTestId("trip-who-gets-what");
    await expect(who.getByTestId("trip-movera-fee")).toHaveCount(0);
    await expect(who.getByTestId("trip-movera-commission")).toContainText(t.commission);
    await expect(who.getByTestId("trip-movera-commission")).toContainText(amount("20,00 kr"));
    const card = page.getByTestId("trip-split-live");
    await expect(card.getByTestId("split-movera-fee")).toHaveCount(0);
    await expect(card.getByTestId("split-commission")).toContainText(t.commission);
    await expect(card.getByTestId("split-promo")).toHaveCount(0);
    await shot(page, `p1c-admin-who-gets-what-older-server-${language}`, "trip-who-gets-what");
    await shot(page, `p1c-admin-money-card-older-server-${language}`, "trip-split-live");
  });

  test(`${language}: cancel fee end and trip under way — no fee row, "${t.commission}" as today`, async ({ page }) => {
    await open(page, language, "/trips/T2504");
    await expect(page.getByTestId("trip-who-gets-what").getByTestId("trip-movera-commission")).toContainText(t.commission);
    await expect(page.getByTestId("trip-who-gets-what").getByTestId("trip-movera-commission")).toContainText(amount("20,00 kr"));
    await expect(page.getByTestId("trip-movera-fee")).toHaveCount(0);
    await expect(page.getByTestId("split-movera-fee")).toHaveCount(0);
    await page.goto("/trips/T2505");
    await expect(page.getByTestId("trip-split-live").getByTestId("split-commission")).toContainText(t.commission);
    await expect(page.getByTestId("split-movera-fee")).toHaveCount(0);
    await expect(page.getByTestId("trip-movera-fee")).toHaveCount(0);
  });
}
