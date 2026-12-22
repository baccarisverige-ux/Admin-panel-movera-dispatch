import { expect, test } from "@playwright/test";
import { ADMIN, fakeSettings, fakeTripServer, signIn } from "./live-fake";

// L-PROMO-HEADINGS: the promotions table shared the class pm-list with the payment lists (display: grid), so its
// headings did not stand over their columns. PROMO_HEADINGS_SHOTS=1 writes the picture.
const sek = (amountMinor: number) => ({ amountMinor, currency: "SEK" });
const promotion = (promotionId: string, name: string, status: string, used: number) => ({
  promotionId, country: "SE", zoneIds: [], currency: "SEK", timeZone: "Europe/Stockholm", names: { en: name, sv: name, fr: name }, texts: { en: "x", sv: "x", fr: "x" },
  audience: "picked", groupId: null, pickedRiderIds: ["rid_1"], percentOff: 20, cap: sek(5000), minFare: sek(0), categoryIds: [], ridesPerRider: 2,
  budget: sek(1_000_000), budgetUsed: sek(used), paid: sek(used), held: sek(0), maxRiders: null, minDistanceMeters: 0,
  startsLocal: "2026-12-01T00:00", endsLocal: "2026-12-31T23:59", startsAt: "2026-11-30T23:00:00Z", endsAt: "2026-12-31T22:59:00Z",
  look: { bandColour: "#111111", tagColour: "#111111" }, showOnHome: false, designs: [], cardId: null, card: null, status, pausedReason: status === "paused" ? "admin" : null,
  version: 1, createdBy: "adm_1", createdAt: "2026-11-30T10:00:00Z", updatedAt: "2026-11-30T10:00:00Z",
});

for (const [name, width] of [["computer", 1360], ["phone", 390]] as const) {
  test(`Rider promotions: every heading stands over its own column (${name})`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await fakeTripServer(page, { admin: { language: "en", permissions: [...ADMIN.permissions, "settings.read", "riders.read", "riders.promotions", "riders.promotions.start"] } });
    await fakeSettings(page);
    await page.route(/\/admin\/promotions\?/, (route) => route.fulfill({ json: { promotions: [promotion("prm_1", "Winter rides", "running", 124000), promotion("prm_2", "Airport week", "paused", 40000)], nextCursor: null } }));
    await signIn(page, "Dashboard");
    await page.goto("/riders/promotions?tab=promotions");
    const table = page.getByTestId("promotions-list");
    await expect(table.locator("tbody tr")).toHaveCount(2);
    const edges = await table.locator("tr").evaluateAll((rows) => rows.map((row) => [...row.children].map((cell) => { const box = cell.getBoundingClientRect(); return [Math.round(box.left), Math.round(box.right)]; })));
    expect(edges[0]).toHaveLength(6);
    expect(edges[1]).toEqual(edges[0]);
    expect(edges[2]).toEqual(edges[0]);
    if (process.env["PROMO_HEADINGS_SHOTS"]) await page.screenshot({ path: `e2e/promo-headings/screenshots/${process.env["PROMO_HEADINGS_SHOTS"]}-${name}.png` });
  });
}
