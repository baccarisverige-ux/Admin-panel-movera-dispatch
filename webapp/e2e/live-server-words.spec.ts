import { expect, test, type Page } from "@playwright/test";
import { ADMIN, fakeTripServer, signIn } from "./live-fake";

/**
 * The server's card alerts and refusals in the admin's language, known by their key or reason (live/cardAlertWords.ts):
 * the same title on Payments and Alerts, the server's detail line under it, an unknown alert with the server's title.
 * SERVER_WORDS_SHOTS=1 writes the screenshots.
 */
const SHOTS = process.env["SERVER_WORDS_SHOTS"] === "1";
if (SHOTS) test.use({ deviceScaleFactor: 2 });
const CORS = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "GET,POST,OPTIONS" };
const RIGHTS = { permissions: [...ADMIN.permissions, "finance.edit", "alerts.manage"] };
const SINCE = "2026-10-27T09:30:00Z";
/** key, the server's title, its detail, and our Swedish and French title (null = the server's stays). */
const ALERTS: [string, string, string, { sv: string; fr: string } | null][] = [
  ["refund_outside:ch_1:5000", "A card refund was made outside Movera", "pi_1 · 5000 refunded at Stripe, 0 by Movera", { sv: "En kortåterbetalning gjordes utanför Movera", fr: "Un remboursement par carte a été fait hors de Movera" }],
  ["card_job_stuck:T2001", "A card payment step keeps failing", "T2001: no answer", { sv: "Ett steg i en kortbetalning misslyckas om och om igen", fr: "Une étape d'un paiement par carte échoue sans cesse" }],
  ["company_payout_stop:D1001:F1", "A company driver's payout waits: the money goes to the company", "This driver drives for the company Norr Taxi and is not its owner, so nothing is sent to the driver.", { sv: "Utbetalningen till en förare i en flotta väntar", fr: "Le versement d'un chauffeur de flotte est en attente" }],
  ["hold_outside:pi_2", "A hold was captured outside the server", "T2001: ours 21000, at Stripe 21000 SEK", { sv: "En kortreservation ändrades utanför Movera", fr: "Une empreinte de carte a été modifiée hors de Movera" }],
  ["dispute:dp_1", "Card dispute (chargeback) on a ride", "dp_1 · fraudulent", { sv: "Korttvist (återdebitering) på en resa", fr: "Litige de carte (rétrofacturation) sur une course" }],
  ["transfer_refused:card_payout:PY1", "Stripe refused a driver card payout transfer", "PY1: account closed", { sv: "PY1", fr: "PY1" }],
  ["erased_disputed:DB1", "A disputed card debt of an erased account waits for an admin", "DB1 · 120.00 SEK", { sv: "En bestriden kortskuld på ett raderat konto väntar på en admin", fr: "Une dette carte contestée d’un compte effacé attend un administrateur" }],
  ["payout_schedule:payout_restore:acct_1:H1", "A driver's Stripe payouts stay manual after a bank change pause", "acct_1: check it in Stripe", { sv: "En förares utbetalningsschema i Stripe återställdes inte efter ett bankbyte: kontrollera det i Stripe", fr: "Le calendrier de versement Stripe d’un chauffeur n’a pas été rétabli après un changement de banque : vérifiez dans Stripe" }],
  ["brand_new:1", "A brand new server alert", "x_1", null],
];

async function open(page: Page, code: "sv" | "fr") {
  await page.setViewportSize({ width: 1440, height: 1100 });
  await fakeTripServer(page, {
    admin: RIGHTS,
    serverAlerts: ALERTS.map(([key, title, detail], i) => ({ alertId: `card:${key}.k${i}`, causeKey: `card:${key}`, kind: "payment_failed", level: "important", title, titleT: { t: title, a: [] }, detail, detailT: { t: "{0}", a: [detail] }, zoneId: "Z001", country: "SE", since: SINCE, state: "open" })),
  });
  await page.route("**/api/v1/admin/payments/card", (route) => route.request().method() === "OPTIONS" ? route.fulfill({ status: 204, headers: CORS }) : route.fulfill({
    status: 200, headers: { ...CORS, "content-type": "application/json" },
    body: JSON.stringify({ debts: [], disputes: [], heldShares: [], transfers: [], accounts: [], alerts: ALERTS.map(([alertKey, title, detail]) => ({ alertKey, zoneId: "Z001", tripId: null, driverId: null, title, detail, createdAt: SINCE, closedAt: null })) }),
  }));
  await signIn(page);
  await page.getByTestId("language-quick-switch").getByRole("button", { name: code === "sv" ? /Svenska/ : /Français/ }).click();
  await expect(page.locator("html")).toHaveAttribute("lang", code);
}

for (const code of ["sv", "fr"] as const) {
  test(`Payments and Alerts show the same title in ${code}, with the server's detail under it`, async ({ page }) => {
    await open(page, code);
    await page.goto("/payments");
    await page.getByRole("tab", { name: code === "sv" ? "Misslyckade och nya försök" : "Échecs et nouvelles tentatives" }).click();
    const card = page.getByTestId("card-alerts");
    const rows = card.getByTestId("card-alert");
    await expect(rows).toHaveCount(ALERTS.length);
    const titles: string[] = [];
    for (const [i, [, server, detail, ours]] of ALERTS.entries()) {
      const title = rows.nth(i).locator("b").first();
      await expect(title).toContainText(ours ? ours[code] : server);
      if (ours) await expect(title).not.toContainText(server);
      await expect(rows.nth(i).locator("small")).toHaveText(detail);
      const [above, below] = [await title.boundingBox(), await rows.nth(i).locator("small").boundingBox()];
      expect(below!.y, "the detail is under the title").toBeGreaterThanOrEqual(above!.y + above!.height);
      titles.push((await title.innerText()).trim());
    }
    if (SHOTS) {
      await page.setViewportSize({ width: 1440, height: 2100 });
      await card.evaluate((node) => node.scrollIntoView({ block: "end" }));
    }
    if (SHOTS) await card.screenshot({ path: `e2e/server-words/screenshots/payments-${code}.png` });
    await page.goto("/alerts");
    const list = page.locator(".al-row");
    await expect(list).toHaveCount(ALERTS.length);
    expect((await list.locator(".al-row-text > b").allInnerTexts()).map((text) => text.trim()).sort()).toEqual([...titles].sort());
    for (const [, , detail] of ALERTS) await expect(page.getByText(detail, { exact: true }).first()).toBeVisible();
    if (SHOTS) await page.screenshot({ path: `e2e/server-words/screenshots/alerts-${code}.png`, fullPage: true });
  });
}
