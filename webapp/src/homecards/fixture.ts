import type { HomeCardsView } from "./model.ts";

/**
 * Fixture in the shape of movera-server draft PR #378 (contract 0.18.211, GET /admin/home-cards?country=SE ->
 * adminView). `banners` is the K-A group "Banners (from Content)" (section K, read from the existing banner records);
 * the server adds it in K-S. Used until the server PR merges.
 */
export const HOME_CARDS_FIXTURE: HomeCardsView = {
  country: "SE",
  serve: false,
  storySeconds: 4,
  switchMs: 900,
  cards: [
    { id: "hc_planaheadse", country: "SE", kind: "plan_ahead", on: true, order: 0, action: "open_schedule", colour: "#30506E", ink: "#FFFFFF", imageVersion: 0, updatedAt: "2026-12-09T08:00:00.000Z" },
    {
      id: "hc_safety01", country: "SE", kind: "default", on: true, order: 1,
      title: { sv: "Res tryggt", en: "Ride safely", fr: "Roulez serein" },
      body: { sv: "Dela din resa med en vän.", en: "Share your trip with a friend.", fr: "Partagez votre trajet avec un proche." },
      button: { sv: "Läs mer", en: "Read more", fr: "En savoir plus" },
      action: "open_safety", colour: "#1A7F37", ink: "#FFFFFF", imageVersion: 0, updatedAt: "2026-12-09T08:00:00.000Z",
    },
  ],
  banners: [
    { id: "rider-banner-1", title: "Winter offer -15%", on: true, order: 2 }, // i18n-ignore: fixture data (a Content banner title)
    { id: "rider-banner-2", title: "Airport rides", on: false, order: 3 }, // i18n-ignore: fixture data (a Content banner title)
  ],
};
