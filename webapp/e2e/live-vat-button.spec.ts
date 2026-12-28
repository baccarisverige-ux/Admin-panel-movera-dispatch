import { expect, test, type Page } from "@playwright/test";
import { fakeTripServer, signIn } from "./live-fake";

/**
 * The button "VAT number" on the row of the document that carries it (owner 2026-12-26, pictures vat-1 and vat-2): the F-tax
 * certificate in Sweden, the Kbis in France, at every state of the document. The window shows the document beside the VAT
 * answer and the number, and saves them on the company (PUT /admin/fleets/{fleetId}/seller-details).
 */
const CORS = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "GET,POST,PUT,PATCH,OPTIONS", "access-control-expose-headers": "*" };
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
const RIGHTS = ["overview.read", "drivers.read", "drivers.activate", "documents.approve", "trips.read", "zones.read"];
const SAVE = "/admin/fleets/F1/seller-details";
type Options = { country?: "SE" | "FR"; status?: string; answer?: { vatRegistered: boolean; vatNumber?: string }; permissions?: string[]; oldServer?: boolean; noFleet?: boolean };

async function open(page: Page, options: Options = {}) {
  const country = options.country ?? "SE";
  const status = options.status ?? "in_review";
  const paper = country === "SE" ? { documentId: "DOCT", type: "tax_settings" } : { documentId: "DOCK", type: "company_registration" };
  const state = await fakeTripServer(page, { admin: { permissions: options.permissions ?? RIGHTS } });
  const bo = state.drivers.find((item) => item.driverId === "D1000")!;
  bo.country = country as never;
  bo.documents = [
    { documentId: "DOCP", type: country === "SE" ? "taxi_traffic_permit" : "vtc_register_certificate", status: "in_review", hasFile: true },
    ...(country === "SE" ? [{ documentId: "DOCK", type: "company_registration", status: "in_review", hasFile: true }] : []),
    { ...paper, status, hasFile: true },
  ] as typeof bo.documents;
  state.fleets[0] = { ...state.fleets[0]!, address: "Storgatan 1", version: 4, ...options.answer } as typeof state.fleets[0];
  const sent: Record<string, unknown>[] = [];
  const answers: { status: number; body: unknown }[] = [];
  await page.route(/\/api\/v1\/admin\/(document-numbers|documents\/DOC[PKT]\/file|fleets\/F1\/seller-details)(\?.*)?$/, (route) => {
    const request = route.request();
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers: CORS });
    const path = new URL(request.url()).pathname.replace("/api/v1", "");
    const json = (code: number, body: unknown) => route.fulfill({ status: code, headers: { ...CORS, "content-type": "application/json" }, body: JSON.stringify(body) });
    if (path.endsWith("/file")) return route.fulfill({ status: 200, headers: { ...CORS, "content-type": "image/png" }, body: PNG });
    const fleet = state.fleets[0]! as (typeof state.fleets)[0] & { vatRegistered?: boolean; vatNumber?: string };
    if (path === "/admin/document-numbers") {
      if (options.oldServer) return json(404, { code: "not_found", message: "No.", requestId: "r", retryable: false, reason: "operation_not_enabled" });
      return json(200, { items: [{ documentId: paper.documentId, documentType: paper.type, documentStatus: status, field: "vat", state: fleet.vatRegistered === undefined ? "missing" : "recorded", ...(options.noFleet ? {} : { fleetId: "F1" }) }] });
    }
    const body = request.postDataJSON() as Record<string, unknown>;
    sent.push(body);
    const queued = answers.shift();
    if (queued) return json(queued.status, queued.body);
    const { expectedVersion: _seen, reason: _why, ...change } = body;
    state.fleets[0] = { ...fleet, ...change, version: fleet.version + 1 } as typeof state.fleets[0];
    return json(200, state.fleets[0]);
  });
  await page.setViewportSize({ width: 1440, height: 1000 });
  await signIn(page);
  await page.goto("/drivers/D1000?tab=documents");
  const row = page.locator(`tr[data-document-type="${paper.type}"]`);
  await expect(row).toBeVisible();
  return { state, sent, answers, row, button: row.getByRole("button", { name: "VAT number", exact: true }), dialog: page.getByRole("dialog", { name: "VAT number" }) };
}

for (const [country, status] of [["SE", "in_review"], ["SE", "approved"], ["SE", "rejected"], ["FR", "in_review"], ["FR", "approved"]] as const) test(`${country}, ${status}: the button is on that row only, and the grey line is gone`, async ({ page }) => {
  const { row, button } = await open(page, { country, status });
  await expect(button).toBeVisible();
  await expect(page.getByRole("button", { name: "VAT number", exact: true })).toHaveCount(1);
  await expect(row.getByText("VAT answer missing")).toBeVisible();
  await expect(row.getByText("Filled in when the document is approved.")).toHaveCount(0);
});

test("the document on the left, the answer and the number on the right; saved from a document not approved yet", async ({ page }) => {
  const { row, button, dialog, sent } = await open(page);
  await button.click();
  await expect(dialog.locator("img.live-file")).toBeVisible();
  await expect(dialog.getByText("VAT registered", { exact: true })).toBeVisible();
  await expect(dialog.getByLabel("Yes")).not.toBeChecked();
  await expect(dialog.getByLabel("No", { exact: true })).not.toBeChecked();
  const save = dialog.getByRole("button", { name: "Save", exact: true });
  await expect(save).toBeDisabled();
  await dialog.getByLabel("Yes").check();
  await expect(save).toBeDisabled();
  await dialog.getByLabel("VAT number", { exact: true }).fill(" SE556611222201 ");
  await save.click();
  await expect(dialog).toHaveCount(0);
  expect(sent).toEqual([{ expectedVersion: 4, reason: "Typed from the document", vatRegistered: true, vatNumber: "SE556611222201" }]);
  await expect(row.getByText("VAT answer recorded")).toBeVisible();
  await expect(button).toBeVisible();
});

test("the stored answer is filled in; No is sent without a number, from an approved document", async ({ page }) => {
  const { button, dialog, sent } = await open(page, { status: "approved", answer: { vatRegistered: true, vatNumber: "SE556611222201" } });
  await button.click();
  await expect(dialog.getByLabel("Yes")).toBeChecked();
  await expect(dialog.getByLabel("VAT number", { exact: true })).toHaveValue("SE556611222201");
  await dialog.getByLabel("No", { exact: true }).check();
  await expect(dialog.getByLabel("VAT number", { exact: true })).toHaveCount(0);
  await dialog.getByRole("button", { name: "Save", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  expect(sent).toEqual([{ expectedVersion: 4, reason: "Typed from the approved document", vatRegistered: false }]);
});

test("nothing changed: nothing is sent and the window says so; Cancel sends nothing", async ({ page }) => {
  const { button, dialog, sent } = await open(page, { answer: { vatRegistered: true, vatNumber: "SE556611222201" } });
  await button.click();
  await dialog.getByRole("button", { name: "Save", exact: true }).click();
  await expect(dialog.getByRole("alert")).toHaveText("Nothing changed.");
  await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  expect(sent).toEqual([]);
});

test("a number the server refuses keeps the window and what was typed", async ({ page }) => {
  const { button, dialog, sent, answers } = await open(page);
  answers.push({ status: 503, body: { code: "unavailable", message: "The server is busy.", requestId: "r", retryable: false } });
  await button.click();
  await dialog.getByLabel("Yes").check();
  await dialog.getByLabel("VAT number", { exact: true }).fill("SE556611222201");
  await dialog.getByRole("button", { name: "Save", exact: true }).click();
  await expect(dialog.getByRole("alert")).toBeVisible();
  await expect(dialog.getByLabel("VAT number", { exact: true })).toHaveValue("SE556611222201");
  await dialog.getByRole("button", { name: "Save", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  expect(sent).toHaveLength(2);
});

test("changed by someone else meanwhile: the stored answer is shown again before anything is saved", async ({ page }) => {
  const { state, button, dialog, sent, answers } = await open(page);
  await button.click();
  await dialog.getByLabel("No", { exact: true }).check();
  answers.push({ status: 409, body: { code: "version_mismatch", message: "Changed.", requestId: "r", retryable: false } });
  state.fleets[0] = { ...state.fleets[0]!, version: 5, vatRegistered: true, vatNumber: "SE999999999901" } as typeof state.fleets[0];
  await dialog.getByRole("button", { name: "Save", exact: true }).click();
  await expect(dialog.getByRole("alert")).toHaveText("Someone else changed this record. It was reloaded; check it and try again.");
  await expect(dialog.getByLabel("VAT number", { exact: true })).toHaveValue("SE999999999901");
  await dialog.getByLabel("No", { exact: true }).check();
  await dialog.getByRole("button", { name: "Save", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  expect(sent.at(-1)).toEqual({ expectedVersion: 5, reason: "Typed from the document", vatRegistered: false });
});

for (const [name, options] of [["an older server", { oldServer: true }], ["no company on the document", { noFleet: true }], ["no right to change a company", { permissions: RIGHTS.filter((right) => right !== "drivers.activate") }]] as const) test(`no button: ${name}`, async ({ page }) => {
  const { row, button } = await open(page, options as Options);
  await expect(row.getByRole("button", { name: "Open", exact: true })).toBeVisible();
  await page.waitForTimeout(400);
  await expect(button).toHaveCount(0);
});

test("phone: the window fits, the document over the answer", async ({ page }) => {
  const { button, dialog } = await open(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await button.click();
  await dialog.getByLabel("Yes").check();
  await expect(dialog.getByLabel("VAT number", { exact: true })).toBeVisible();
  expect(await dialog.evaluate((element) => element.scrollWidth <= element.clientWidth + 1)).toBe(true);
});
