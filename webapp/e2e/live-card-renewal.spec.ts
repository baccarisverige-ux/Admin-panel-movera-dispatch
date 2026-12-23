import { expect, test } from "@playwright/test";
import { ACTIVE_TRIP, ADMIN, API, fakeTripServer, signIn } from "./live-fake";

// Owner decision 122 (row L-REHOLD-SILENT; contract 0.18.252 TripProjection.cardRenewal; words: leading 03:23): a booked
// card ride whose new hold the bank refused. The trip page says it under the money facts, the booked rides list marks it.
const SHOTS = process.env.CARD_RENEWAL_SHOTS;
const BOOKED = { ...ACTIVE_TRIP, tripId: "T3001", kind: "scheduled", status: "accepted", version: 5, scheduledAt: "2099-01-01T10:00:00Z" };
const WORDS = {
  en: { landing: "Dashboard", confirm: "The bank wants the rider to confirm the card by", refused: "Card refused, the rider can choose another until", car: "Now pay in the car" },
  sv: { landing: "Kontrollpanel", confirm: "Banken vill att resenären bekräftar kortet före", refused: "Kortet nekades, resenären kan välja ett annat till", car: "Betalas nu i bilen" },
  fr: { landing: "Tableau de bord", confirm: "La banque demande au passager de confirmer la carte avant", refused: "Carte refusée, le passager peut en choisir une autre jusqu’à", car: "Désormais payé à bord" },
} as const;

for (const language of ["en", "sv", "fr"] as const) {
  for (const state of ["refused", "confirm_needed", "moved_to_pay_in_car"] as const) {
    test(`decision 122, ${language}, ${state}: the trip page and the booked rides list say it`, async ({ page }) => {
      await page.setViewportSize({ width: 1440, height: 900 });
      const trip = { ...BOOKED, cardRenewal: { state, payInCarAt: "2099-01-01T08:00:00Z" } };
      await fakeTripServer(page, { admin: { ...ADMIN, language }, trips: [trip] as never });
      await signIn(page, WORDS[language].landing);
      const words = state === "refused" ? WORDS[language].refused : state === "confirm_needed" ? WORDS[language].confirm : WORDS[language].car;
      await page.goto("/reservations");
      const mark = page.getByTestId("resv-T3001").getByTestId("resv-card-renewal");
      await expect(mark).toContainText(words);
      if (state !== "moved_to_pay_in_car") await expect(mark).toContainText("09:00"); // pickup less 2 h, Stockholm time
      await page.goto("/trips/T3001");
      const line = page.getByTestId("trip-card-renewal");
      await expect(line).toContainText(words);
      await expect(line).not.toContainText("_"); // no raw state code
      if (SHOTS) await line.screenshot({ path: `${SHOTS}/${language}-card-renewal-${state}.png` });
    });
  }
}

test("decision 122: a booked ride without cardRenewal shows no line and no mark", async ({ page }) => {
  await fakeTripServer(page, { trips: [{ ...BOOKED }] as never });
  await signIn(page);
  await page.goto("/reservations");
  await expect(page.getByTestId("resv-T3001")).toBeVisible();
  await expect(page.getByTestId("resv-card-renewal")).toHaveCount(0);
  await page.goto("/trips/T3001");
  await expect(page.getByTestId("live-trip-money")).toBeVisible();
  await expect(page.getByTestId("trip-card-renewal")).toHaveCount(0);
});

// Decision 122 repair (leading 06:27): the booked rides list is answered as the server answers GET /admin/trips?kind=scheduled
// (src/admin/lists.ts listTrips: { items: [trip projection, …], nextCursor }), not by the fake's trip objects. Today's
// server (#484 7b310faa) has no cardRenewal on a list row: no mark and no error. With F's list repair the row carries it.
for (const [name, renewal] of [["today's server: no cardRenewal on the row", undefined], ["F's list repair: cardRenewal on the row", { state: "refused", payInCarAt: "2099-01-01T08:00:00Z" }]] as const) {
  test(`decision 122, the server's real list answer, ${name}`, async ({ page }) => {
    await fakeTripServer(page, { trips: [{ ...BOOKED }] as never });
    await page.route(`${API}/api/v1/admin/trips?**`, async (route) => {
      const url = new URL(route.request().url());
      if (url.searchParams.get("kind") !== "scheduled") return route.fallback();
      const row = { ...BOOKED, ...(renewal ? { cardRenewal: renewal } : {}) };
      await route.fulfill({ status: 200, headers: { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-expose-headers": "*" }, contentType: "application/json", body: JSON.stringify({ items: [row], nextCursor: null }) });
    });
    await signIn(page);
    await page.goto("/reservations");
    await expect(page.getByTestId("resv-T3001")).toBeVisible();
    if (renewal) await expect(page.getByTestId("resv-T3001").getByTestId("resv-card-renewal")).toContainText("Card refused, the rider can choose another until");
    else await expect(page.getByTestId("resv-card-renewal")).toHaveCount(0);
    await expect(page.getByText("Not connected yet")).toHaveCount(0);
  });
}
