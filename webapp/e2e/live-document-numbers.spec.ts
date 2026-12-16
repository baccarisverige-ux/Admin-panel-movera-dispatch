import { expect, test, type Page } from "@playwright/test";
import { fakeTripServer, signIn } from "./live-fake";

/**
 * v0.18.226 (contract.json#documentNumbers, P1d, owner 2026-12-16): Approve of a licence document needs the licence number
 * typed; Approve of a company registration / car registration needs the tick "matches the document" for the value the
 * company typed (shown from GET /admin/document-numbers); the red "Licence number missing" line and its add dialog; the
 * fleet page's licence number. An older server (404 operation_not_enabled) keeps today's dialog. SHOTS=<dir> saves
 * screenshots for the PR.
 */
const SHOTS = process.env.SHOTS;
const shot = async (page: Page, name: string) => {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true });
};
const CORS = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "GET,POST,PUT,PATCH,OPTIONS", "access-control-expose-headers": "*" };
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
type Sent = { method: string; path: string; body: Record<string, unknown> | null };
type Check = { documentId: string; documentType: string; documentStatus: string; field: string; state: string; value?: string; fleetId?: string; vehicleId?: string };
const PERMISSIONS = ["overview.read", "drivers.read", "drivers.activate", "documents.approve", "vehicles.edit", "trips.read", "zones.read"];

/** Bo (D1000) owns fleet F1 in Sweden; his company papers and the car V1's registration, with the number checks. */
async function numbersServer(page: Page, options: { permitStatus?: string; permissions?: string[]; checksFail?: boolean; oldServer?: boolean } = {}) {
  const state = await fakeTripServer(page, { admin: { permissions: options.permissions ?? PERMISSIONS } });
  const bo = state.drivers.find((item) => item.driverId === "D1000")!;
  bo.country = "SE" as never;
  bo.documents = [
    { documentId: "DOC5", type: "terms", status: "approved" },
    { documentId: "DOCP", type: "taxi_traffic_permit", status: options.permitStatus ?? "in_review", hasFile: true },
    { documentId: "DOCK", type: "company_registration", status: "in_review", hasFile: true },
  ] as typeof bo.documents;
  const car = state.vehicles.find((item) => item.vehicleId === "V1")!;
  (car as { documents?: unknown }).documents = [{ documentId: "DOCR", type: "vehicle_registration", status: "in_review", hasFile: true }];
  const checks: { driver: Check[]; vehicle: Check[] } = {
    driver: [
      { documentId: "DOCP", documentType: "taxi_traffic_permit", documentStatus: options.permitStatus ?? "in_review", field: "licenceNumber", state: "missing", fleetId: "F1" },
      { documentId: "DOCK", documentType: "company_registration", documentStatus: "in_review", field: "orgNumber", state: "missing", value: "556611-2222", fleetId: "F1" },
    ],
    vehicle: [{ documentId: "DOCR", documentType: "vehicle_registration", documentStatus: "in_review", field: "plate", state: "missing", value: "ABC 123", vehicleId: "V1", fleetId: "F1" }],
  };
  const sent: Sent[] = [];
  const answers: Record<string, { status: number; body: unknown }[]> = {};
  await page.route(/\/api\/v1\/admin\/(document-numbers|documents\/DOC[PKR]\/(file|review)|fleets\/F1\/licence-number)(\?.*)?$/, async (route) => {
    const request = route.request();
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers: CORS });
    const url = new URL(request.url());
    const path = url.pathname.replace("/api/v1", "");
    const reply = (status: number, body: unknown) => route.fulfill({ status, headers: { ...CORS, "content-type": "application/json" }, body: JSON.stringify(body) });
    if (path === "/admin/document-numbers") {
      if (options.oldServer) return reply(404, { code: "not_found", message: "This operation is not enabled on this server.", requestId: "r-404n", retryable: false, reason: "operation_not_enabled" });
      if (options.checksFail) return reply(503, { code: "unavailable", message: "The server is busy.", requestId: "r-503n", retryable: false });
      return reply(200, { items: url.searchParams.get("vehicleId") ? checks.vehicle : checks.driver });
    }
    if (path.endsWith("/file")) return route.fulfill({ status: 200, headers: { ...CORS, "content-type": "image/png" }, body: PNG });
    const body = (request.postDataJSON?.() ?? null) as Record<string, unknown> | null;
    sent.push({ method: request.method(), path, body });
    const queued = answers[path]?.shift();
    if (queued) return reply(queued.status, queued.body);
    if (path === "/admin/fleets/F1/licence-number") {
      state.fleets[0] = { ...state.fleets[0]!, licenceNumber: String(body?.["licenceNumber"]).toUpperCase(), version: state.fleets[0]!.version + 1 } as typeof state.fleets[0];
      checks.driver[0] = { ...checks.driver[0]!, state: "confirmed", value: String(body?.["licenceNumber"]).toUpperCase() };
      return reply(200, { fleetId: "F1", licenceNumber: state.fleets[0]!.licenceNumber, version: state.fleets[0]!.version });
    }
    const id = path.split("/")[3]!;
    return reply(200, { documentId: id, ownerId: "D1000", type: "x", status: body?.["decision"], version: 2 });
  });
  return { state, sent, checks, answers };
}

test("licence document: Approve stays disabled until the licence number is typed; the typed text is sent", async ({ page }) => {
  const { sent } = await numbersServer(page);
  await signIn(page);
  await page.goto("/drivers/D1000?tab=documents");
  await page.locator('tr[data-document-type="taxi_traffic_permit"]').getByRole("button", { name: "Approve", exact: true }).click();
  const approve = page.getByRole("button", { name: "Approve", exact: true }).last();
  await expect(page.getByTestId("licence-number-approve")).toBeVisible();
  await page.getByTestId("expires-at").fill("30/06/2031");
  await expect(approve).toBeDisabled();
  await page.getByTestId("licence-number-approve").fill("   ");
  await expect(approve).toBeDisabled();
  await page.getByTestId("licence-number-approve").fill("TT 123-4567");
  await shot(page, "p1d-permit-approve-dialog");
  await expect(approve).toBeEnabled();
  await approve.click();
  await expect.poll(() => sent.at(-1)).toEqual({ method: "POST", path: "/admin/documents/DOCP/review", body: { decision: "approved", expiresAt: "2031-06-30T00:00:00.000Z", licenceNumber: "TT 123-4567" } });
});

test("company registration: the org number from the checks + the tick; 409 org_number_changed shows the new value and unticks", async ({ page }) => {
  const { sent, checks, answers } = await numbersServer(page);
  await signIn(page);
  await page.goto("/drivers/D1000?tab=documents");
  await page.locator('tr[data-document-type="company_registration"]').getByRole("button", { name: "Approve", exact: true }).click();
  const approve = page.getByRole("button", { name: "Approve", exact: true }).last();
  await expect(page.getByTestId("number-shown")).toHaveText("Org. number typed by the company: 556611-2222");
  await expect(approve).toBeDisabled();
  await page.getByTestId("number-tick-box").check();
  await shot(page, "p1d-org-number-tick-dialog");
  // The org number changed meanwhile: the server says so; the dialog reads the checks again and unticks.
  answers["/admin/documents/DOCK/review"] = [{ status: 409, body: { code: "conflict", message: "The org number changed since the page was loaded. Reload and check it again.", requestId: "r-409k", retryable: false, reason: "org_number_changed" } }];
  checks.driver[1] = { ...checks.driver[1]!, value: "556611-3333" };
  await approve.click();
  await expect(page.getByRole("alert")).toContainText("The org number changed since the page was loaded. Check it again.");
  await expect(page.getByTestId("number-shown")).toHaveText("Org. number typed by the company: 556611-3333");
  await expect(page.getByTestId("number-tick-box")).not.toBeChecked();
  await expect(approve).toBeDisabled();
  await page.getByTestId("number-tick-box").check();
  await approve.click();
  await expect.poll(() => sent.at(-1)).toEqual({ method: "POST", path: "/admin/documents/DOCK/review", body: { decision: "approved", confirm: { orgNumber: "556611-3333" } } });
});

test("car registration: the plate from the checks + the tick", async ({ page }) => {
  const { sent } = await numbersServer(page);
  await signIn(page);
  await page.goto("/vehicles/V1");
  await page.locator('tr[data-document-type="vehicle_registration"]').getByRole("button", { name: "Approve", exact: true }).click();
  const approve = page.getByRole("button", { name: "Approve", exact: true }).last();
  await expect(page.getByTestId("number-shown")).toHaveText("Plate typed by the company: ABC 123");
  await page.getByTestId("expires-at").fill("30/06/2031");
  await expect(approve).toBeDisabled();
  await page.getByTestId("number-tick-box").check();
  await shot(page, "p1d-plate-tick-dialog");
  await approve.click();
  await expect.poll(() => sent.at(-1)).toEqual({ method: "POST", path: "/admin/documents/DOCR/review", body: { decision: "approved", expiresAt: "2031-06-30T00:00:00.000Z", confirm: { plate: "ABC 123" } } });
});

test("reject is unchanged: note required, no number, no tick", async ({ page }) => {
  const { sent } = await numbersServer(page);
  await signIn(page);
  await page.goto("/drivers/D1000?tab=documents");
  await page.locator('tr[data-document-type="company_registration"]').getByRole("button", { name: "Reject", exact: true }).click();
  await expect(page.getByTestId("number-tick")).toHaveCount(0);
  const reject = page.getByRole("button", { name: "Reject", exact: true }).last();
  await expect(reject).toBeDisabled();
  await page.getByLabel("Note (required)").fill("Unreadable");
  await reject.click();
  await expect.poll(() => sent.at(-1)).toEqual({ method: "POST", path: "/admin/documents/DOCK/review", body: { decision: "rejected", note: "Unreadable" } });
});

test("an approved permit without a number: red 'Licence number missing' + 'Add licence number' (drivers.activate) → PATCH with a reason", async ({ page }) => {
  const { sent } = await numbersServer(page, { permitStatus: "approved" });
  await signIn(page);
  await page.goto("/drivers/D1000?tab=documents");
  const line = page.locator('tr[data-document-type="taxi_traffic_permit"]').getByTestId("number-line");
  await expect(line).toContainText("Licence number missing");
  await expect(line).toHaveAttribute("data-tone", "red");
  await line.getByRole("button", { name: "Add licence number" }).click();
  const dialog = page.getByTestId("licence-number-dialog");
  await expect(page.getByTestId("licence-number-reason")).toHaveValue("Typed from the approved document");
  const save = dialog.getByRole("button", { name: "Save licence number" });
  await expect(save).toBeDisabled();
  await page.getByTestId("licence-number-input").fill("tt 777");
  await page.getByTestId("licence-number-reason").fill("ab");
  await expect(save).toBeDisabled();
  await page.getByTestId("licence-number-reason").fill("Typed from the approved document");
  await shot(page, "p1d-licence-missing-add-dialog");
  await save.click();
  await expect.poll(() => sent.at(-1)).toEqual({ method: "PATCH", path: "/admin/fleets/F1/licence-number", body: { expectedVersion: 3, licenceNumber: "tt 777", reason: "Typed from the approved document" } });
  await expect(page.locator('tr[data-document-type="taxi_traffic_permit"]').getByTestId("number-line")).toContainText("Number checked");
  await expect(page.locator('tr[data-document-type="taxi_traffic_permit"]').getByTestId("number-line")).toHaveAttribute("data-tone", "neutral");
});

test("without drivers.activate the red line shows but no add button", async ({ page }) => {
  await numbersServer(page, { permitStatus: "approved", permissions: PERMISSIONS.filter((p) => p !== "drivers.activate") });
  await signIn(page);
  await page.goto("/drivers/D1000?tab=documents");
  const line = page.locator('tr[data-document-type="taxi_traffic_permit"]').getByTestId("number-line");
  await expect(line).toContainText("Licence number missing");
  await expect(line.getByRole("button", { name: "Add licence number" })).toHaveCount(0);
});

test("checks call fails (503): Approve of the licence document stays blocked with the error line; Reject still works", async ({ page }) => {
  const { sent } = await numbersServer(page, { checksFail: true });
  await signIn(page);
  await page.goto("/drivers/D1000?tab=documents");
  await page.locator('tr[data-document-type="taxi_traffic_permit"]').getByRole("button", { name: "Approve", exact: true }).click();
  await expect(page.getByTestId("numbers-failed")).toHaveText("The number to check could not be read. Try again before approving.");
  await page.getByTestId("expires-at").fill("30/06/2031");
  await expect(page.getByRole("button", { name: "Approve", exact: true }).last()).toBeDisabled();
  await page.getByRole("button", { name: "Cancel" }).click();
  await page.locator('tr[data-document-type="taxi_traffic_permit"]').getByRole("button", { name: "Reject", exact: true }).click();
  await expect(page.getByTestId("numbers-failed")).toHaveCount(0);
  await page.getByLabel("Note (required)").fill("Unreadable");
  await page.getByRole("button", { name: "Reject", exact: true }).last().click();
  await expect.poll(() => sent.at(-1)).toEqual({ method: "POST", path: "/admin/documents/DOCP/review", body: { decision: "rejected", note: "Unreadable" } });
});

test("re-upload of the permit when the company already has a number: prefilled; cleared = Approve disabled", async ({ page }) => {
  const { sent, checks } = await numbersServer(page);
  checks.driver[0] = { ...checks.driver[0]!, state: "confirmed", value: "TT 123-4567" };
  await signIn(page);
  await page.goto("/drivers/D1000?tab=documents");
  await page.locator('tr[data-document-type="taxi_traffic_permit"]').getByRole("button", { name: "Approve", exact: true }).click();
  const field = page.getByTestId("licence-number-approve");
  await expect(field).toHaveValue("TT 123-4567");
  await page.getByTestId("expires-at").fill("30/06/2031");
  const approve = page.getByRole("button", { name: "Approve", exact: true }).last();
  await shot(page, "p1d-permit-prefilled");
  await field.fill("");
  await expect(approve).toBeDisabled();
  await field.fill("TT 123-4567");
  await approve.click();
  await expect.poll(() => sent.at(-1)).toEqual({ method: "POST", path: "/admin/documents/DOCP/review", body: { decision: "approved", expiresAt: "2031-06-30T00:00:00.000Z", licenceNumber: "TT 123-4567" } });
});

test("older server (404 operation_not_enabled): today's dialog and today's body", async ({ page }) => {
  const { sent } = await numbersServer(page, { oldServer: true });
  await signIn(page);
  await page.goto("/drivers/D1000?tab=documents");
  await page.locator('tr[data-document-type="company_registration"]').getByRole("button", { name: "Approve", exact: true }).click();
  await expect(page.getByTestId("number-tick")).toHaveCount(0);
  await expect(page.getByTestId("licence-field")).toHaveCount(0);
  await page.getByRole("button", { name: "Approve", exact: true }).last().click();
  await expect.poll(() => sent.at(-1)).toEqual({ method: "POST", path: "/admin/documents/DOCK/review", body: { decision: "approved" } });
});

test("fleet page: the licence number with Edit (reason dialog)", async ({ page }) => {
  const { state, sent } = await numbersServer(page);
  state.fleets[0] = { ...state.fleets[0]!, licenceNumber: "TT 123-4567" } as typeof state.fleets[0];
  await signIn(page);
  await page.goto("/fleets/D1000");
  await expect(page.getByTestId("owner-licence-number")).toHaveText("TT 123-4567");
  await shot(page, "p1d-fleet-page-licence-number");
  await page.getByRole("button", { name: "Edit licence number" }).click();
  await expect(page.getByTestId("licence-number-input")).toHaveValue("TT 123-4567");
  await page.getByTestId("licence-number-input").fill("TT 123-4568");
  await page.getByTestId("licence-number-reason").fill("Typo on the first entry");
  await page.getByTestId("licence-number-dialog").getByRole("button", { name: "Save licence number" }).click();
  await expect.poll(() => sent.at(-1)).toEqual({ method: "PATCH", path: "/admin/fleets/F1/licence-number", body: { expectedVersion: 3, licenceNumber: "TT 123-4568", reason: "Typo on the first entry" } });
});
