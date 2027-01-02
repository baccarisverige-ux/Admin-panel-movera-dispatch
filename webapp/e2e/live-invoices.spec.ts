import { expect, test, type Page, type Route } from "@playwright/test";
import { ADMIN, API, FLEET, fakeSettings, fakeTripServer, signIn } from "./live-fake";

/**
 * v0.18.226 P1b admin step (contract.json#sellerDetails, #sellerDetails.invoice; Fable admin plan A, B, C):
 * Settings › Invoices (unset says no invoice can be made; the issued-by-Movera switch needs all three texts; save asks a
 * reason), the fleet's company (seller) details (edit with a reason; history; the address-missing words) and the trip's
 * invoice panel in its three states (refused with the reason, "Create invoice" behind a confirm without a number, made
 * with View / Download PDF / credit notes). The routes are answered here (registered after the shared fake, so they win).
 * INVOICE_SHOTS=<dir> saves the review screenshots in Swedish.
 */
const SHOTS = process.env.INVOICE_SHOTS;
const PERMS = [...ADMIN.permissions, "settings.read", "settings.edit", "settings.publish", "drivers.activate", "drivers.viewSensitive"];
const CORS = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "GET,POST,PUT,PATCH,OPTIONS", "access-control-expose-headers": "*" };
const json = (route: Route, status: number, body: unknown) => route.fulfill({ status, headers: { ...CORS, "content-type": "application/json" }, body: JSON.stringify(body) });

async function swedish(page: Page) {
  await page.getByTestId("language-quick-switch").getByRole("button", { name: /Svenska/ }).click();
  await expect(page.locator("html")).toHaveAttribute("lang", "sv");
}
/** An element screenshot without the sticky top bar across a tall panel (Fable A2). */
const NO_TOPBAR = ".topbar { position: static !important; }";

test("Settings › Invoices: unset says no invoice can be made; ON needs all three texts; save sends the version and a reason", async ({ page }) => {
  await fakeTripServer(page, { admin: { permissions: PERMS } } as never);
  await fakeSettings(page);
  let saved: Record<string, unknown> = { country: "SE", version: 1, vatRatePct: null, lineRules: {}, exemptText: null, onBehalfOn: false, onBehalfText: null, invoiceRetentionYears: null, platformRetentionYears: null };
  const puts: Record<string, unknown>[] = [];
  await page.route(`${API}/api/v1/admin/invoice-settings/**`, async (route) => {
    const request = route.request();
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers: CORS });
    if (request.method() === "PUT") {
      const body = request.postDataJSON() as Record<string, unknown>;
      puts.push(body);
      const { expectedVersion: _v, reason: _r, ...values } = body;
      saved = { ...saved, ...values, version: Number(saved["version"]) + 1 };
    }
    return json(route, 200, saved);
  });
  await signIn(page);
  if (SHOTS) await swedish(page);
  await page.goto("/settings");
  const panel = page.getByTestId("invoice-settings");
  await expect(panel.getByTestId("invoice-settings-unset")).toBeVisible();
  // Fable A1: plain line names, the code small beside them.
  await expect(panel.locator("tr[data-line-type='minimum_adjust']")).toContainText(SHOTS ? /\S/ : "Raised to the minimum");
  if (SHOTS) await expect(panel).toContainText("Fakturor · Sverige");
  await expect(panel.getByTestId("invoice-line-rules").locator("tr[data-line-type]")).toHaveCount(22);
  if (!SHOTS) await expect(panel.locator("tr[data-line-type='delay']")).toContainText("Long ride");
  if (SHOTS) { await panel.scrollIntoViewIfNeeded(); await panel.screenshot({ path: `${SHOTS}/1-settings-unset-sv.png`, style: NO_TOPBAR }); }
  // The switch ON without its texts: refused on screen, Save stays off.
  await panel.getByTestId("invoice-on-behalf").check();
  await expect(panel.getByTestId("invoice-settings-issue")).toBeVisible();
  await expect(panel.locator("button[data-command='admin.server.invoiceSettings']")).toBeDisabled();
  await panel.getByTestId("invoice-on-behalf").uncheck();
  await panel.getByLabel("The country's VAT rate (%)", { exact: true }).fill("6");
  for (const row of await panel.locator("tr[data-line-type] select").all()) await row.selectOption("country_rate");
  await panel.locator("tr[data-line-type='tip'] select").selectOption("no_vat");
  await panel.locator("button[data-command='admin.server.invoiceSettings']").click();
  const dialog = page.getByTestId("invoice-settings-dialog");
  await expect(dialog.locator("button.primary-btn")).toBeDisabled();
  await dialog.locator("textarea").fill("Accountant's answer");
  await dialog.locator("button.primary-btn").click();
  // Fable A3: lines + VAT rate set = invoices possible (server rule); the exempt sentence is still missing → its own note.
  await expect(panel.getByTestId("invoice-settings-unset")).toHaveCount(0);
  await expect(panel.getByTestId("invoice-settings-exempt-missing")).toBeVisible();
  expect(puts).toHaveLength(1);
  expect(puts[0]).toMatchObject({ expectedVersion: 1, vatRatePct: 6, onBehalfOn: false, onBehalfText: null, reason: "Accountant's answer" });
  expect((puts[0]!["lineRules"] as Record<string, unknown>)["tip"]).toEqual({ rule: "no_vat" });
  if (SHOTS) { await expect(panel).toContainText("Fakturor · Sverige"); await panel.screenshot({ path: `${SHOTS}/2-settings-saved-sv.png`, style: NO_TOPBAR }); }
});

test("the fleet's company (seller) details: address missing in words, edit with a reason sends only what changed, history", async ({ page }) => {
  const fleet = { ...FLEET, address: "", addressMissing: true };
  await fakeTripServer(page, { admin: { permissions: PERMS }, fleets: [fleet] } as never);
  const puts: Record<string, unknown>[] = [];
  await page.route(`${API}/api/v1/admin/fleets/F1/seller-details**`, async (route) => {
    const request = route.request();
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers: CORS });
    if (request.url().endsWith("/history")) return json(route, 200, { items: [{ at: "2026-12-16T10:00:00Z", by: "driver", before: { vatRegistered: null }, after: { vatRegistered: true, vatNumber: "SE556000000101" } }] });
    puts.push(request.postDataJSON() as Record<string, unknown>);
    return json(route, 200, { ...fleet, address: "Storgatan 1, 111 22 Stockholm", addressMissing: false, version: 4 });
  });
  await signIn(page);
  if (SHOTS) await swedish(page);
  await page.goto("/fleets/D1000?tab=fleets");
  const card = page.getByTestId("fleet-seller-details");
  await expect(card.getByTestId("seller-address")).toContainText(/Saknas|Missing/);
  await card.getByTestId("seller-history").locator("summary").click();
  await expect(card.getByTestId("seller-history")).toContainText("SE556000000101");
  if (SHOTS) { await card.scrollIntoViewIfNeeded(); await card.screenshot({ path: `${SHOTS}/3-fleet-seller-details-sv.png` }); }
  await card.locator("button[data-command='admin.server.fleetSellerDetails']").click();
  const dialog = page.getByTestId("fleet-seller-dialog");
  await expect(dialog.locator("input[maxlength='40']")).toHaveCount(0);
  await dialog.locator("select").selectOption("yes");
  await expect(dialog.locator("input[maxlength='40']")).toBeVisible();
  await dialog.locator("textarea").fill("Owner phoned");
  await dialog.locator("button.primary-btn").click();
  await expect(dialog.getByRole("alert")).toHaveText(/Enter the VAT number\.|Skriv momsregistreringsnumret\./);
  expect(puts).toHaveLength(0);
  await dialog.locator("select").selectOption("unknown");
  await dialog.locator("input").first().fill("Storgatan 1, 111 22 Stockholm");
  await dialog.locator("textarea").fill("Owner phoned");
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/4-fleet-seller-edit-sv.png` });
  await dialog.locator("button.primary-btn").click();
  await expect(dialog).toHaveCount(0);
  expect(puts).toEqual([{ expectedVersion: 3, reason: "Owner phoned", address: "Storgatan 1, 111 22 Stockholm" }]);
});

test("the trip's invoice panel: refused with the reason, then Create invoice behind a confirm without a number, then made", async ({ page }) => {
  await fakeTripServer(page, { admin: { permissions: PERMS } } as never);
  let status: Record<string, unknown> = { exists: false, creditNotes: 0, invoiceable: false, reason: "invoice_vat_rules_missing", details: ["base"] };
  const reads: string[] = [];
  await page.route(`${API}/api/v1/admin/trips/T2001/invoice**`, async (route) => {
    const request = route.request();
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers: CORS });
    const path = new URL(request.url()).pathname;
    reads.push(path);
    if (path.endsWith("/invoice/status")) return json(route, 200, status);
    if (path.endsWith("/invoice.pdf")) return route.fulfill({ status: 200, headers: { ...CORS, "content-type": "application/pdf", "content-disposition": 'attachment; filename="TNA-000001.pdf"' }, body: "%PDF-1.7 test" });
    status = { exists: true, number: "TNA-000001", issuedAt: "2026-12-16T10:00:00Z", creditNotes: 1, invoiceable: true };
    return json(route, 200, { invoice: { number: "TNA-000001", issuedAt: "2026-12-16T10:00:00Z", currency: "SEK", totals: { amountMinor: 52000 } }, creditNotes: [{ creditNoteId: "rcn_1", number: "TNA-000002", issuedAt: "2026-12-16T11:00:00Z", totals: { amountMinor: 1000 } }] });
  });
  await signIn(page);
  if (SHOTS) await swedish(page);
  await page.goto("/trips/T2001");
  const panel = page.getByTestId("trip-invoice");
  await expect(panel).toHaveAttribute("data-state", "blocked");
  await expect(panel.getByTestId("trip-invoice-blocked")).toContainText("base");
  if (SHOTS) { await panel.scrollIntoViewIfNeeded(); await panel.screenshot({ path: `${SHOTS}/5-trip-invoice-refused-sv.png` }); }
  // Settings completed: the panel offers Create invoice; the status read never made one.
  status = { exists: false, creditNotes: 0, invoiceable: true };
  await page.reload();
  await expect(panel).toHaveAttribute("data-state", "create");
  expect(reads.filter((p) => p.endsWith("/invoice"))).toHaveLength(0);
  if (SHOTS) { await panel.scrollIntoViewIfNeeded(); await panel.screenshot({ path: `${SHOTS}/6-trip-invoice-create-sv.png` }); }
  await panel.locator("button[data-command='admin.server.tripInvoiceCreate']").click();
  const confirm = page.getByTestId("trip-invoice-confirm");
  await expect(confirm).toContainText(/nästa fakturanummer|next invoice number/);
  await expect(confirm).not.toContainText("TNA-");
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/7-trip-invoice-confirm-sv.png` });
  await confirm.locator("button.primary-btn").click();
  await expect(panel).toHaveAttribute("data-state", "exists");
  await expect(panel.getByTestId("trip-invoice-number")).toContainText("TNA-000001");
  await expect(panel.getByTestId("trip-invoice-view")).toContainText("TNA-000002");
  const download = page.waitForEvent("download");
  await panel.locator("button[data-command='admin.server.tripInvoiceDownload']").nth(1).click();
  expect((await download).suggestedFilename()).toBe("TNA-000001.pdf");
  if (SHOTS) await panel.screenshot({ path: `${SHOTS}/8-trip-invoice-made-sv.png` });
});

test("step 2F: Fleet owners › VAT answer missing lists the company with an address but no VAT answer (address first)", async ({ page }) => {
  await fakeTripServer(page, { admin: { permissions: PERMS }, fleets: [{ ...FLEET, address: "Storgatan 1, 111 22 Stockholm", vatUnknown: true }] } as never);
  await signIn(page);
  if (SHOTS) await swedish(page);
  await page.goto("/fleets");
  const views = page.locator(".fd-views");
  const vat = views.locator("button").filter({ hasText: /VAT answer missing|Momssvar saknas/ });
  await expect(vat).toContainText("1");
  await expect(views.locator("button").filter({ hasText: /Address missing|Adress saknas/ })).toContainText("0");
  await vat.click();
  await expect(page.locator(".fd-table")).toContainText(FLEET.name as string);
  if (SHOTS) await page.addStyleTag({ content: NO_TOPBAR }).then(() => page.screenshot({ path: `${SHOTS}/9-fleet-owners-vat-missing-sv.png` }));
});
