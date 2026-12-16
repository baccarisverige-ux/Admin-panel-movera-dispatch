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

/* ---- owner 2026-12-16 "Ok do it so": the tag + filter "Licence number missing" inside the Onboarding list */

/** The to-do answer (GET /admin/document-numbers/todo); `mode` fail = 503, old = 404 operation_not_enabled. */
async function onboardingServer(page: Page, mode: "ready" | "fail" | "old" = "ready") {
  const base = await numbersServer(page, { permitStatus: "approved" });
  const todo = {
    items: [
      { kind: "licence_number_missing", documentId: "DOCA", documentType: "taxi_traffic_permit", driverId: "D1001", fleetId: "F9", fleetName: "Anna Taxi AB", country: "SE" },
      { kind: "licence_number_missing", documentId: "DOCP", documentType: "taxi_traffic_permit", driverId: "D1000", fleetId: "F1", fleetName: "Taxi Nord AB", country: "SE" },
      { kind: "licence_number_missing", documentId: "DOCZ", documentType: "taxi_traffic_permit", driverId: "D7777", fleetId: "F7", fleetName: "Långt Bort Taxi AB", country: "SE" },
    ],
  };
  const reads: string[] = [];
  await page.route(/\/api\/v1\/admin\/document-numbers\/todo(\?.*)?$/, async (route) => {
    const request = route.request();
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers: CORS });
    reads.push(new URL(request.url()).search);
    const reply = (status: number, body: unknown) => route.fulfill({ status, headers: { ...CORS, "content-type": "application/json" }, body: JSON.stringify(body) });
    if (mode === "old") return reply(404, { code: "not_found", message: "This operation is not enabled on this server.", requestId: "r-404n", retryable: false, reason: "operation_not_enabled" });
    if (mode === "fail") return reply(503, { code: "unavailable", message: "The server is busy.", requestId: "r-503t", retryable: false });
    return reply(200, { items: todo.items, total: todo.items.length });
  });
  return { ...base, todo, reads };
}

/** The queue rows (ids in order) and the "accounts not active yet" line, as the admin sees them. */
async function queueFacts(page: Page) {
  const ids = await page.locator("[data-testid=live-onboarding] button.link-button[data-driver-id]").evaluateAll((nodes) => nodes.map((node) => node.getAttribute("data-driver-id")));
  const line = await page.locator(".dx-head-text p").first().innerText();
  return { ids, line };
}

test("Onboarding default view: unchanged rows, order and count; a queue row in the to-do answer gets the red tag", async ({ page }) => {
  await onboardingServer(page);
  await signIn(page);
  await page.goto("/onboarding");
  await expect(page.getByTestId("licence-filter")).toContainText("Licence number missing");
  const withTodo = await queueFacts(page);
  // Anna (D1001, on hold) is in the queue and in the to-do answer: tagged. Bo (active) is not in the default queue.
  await expect(page.locator('button[data-driver-id="D1001"]').locator("xpath=ancestor::tr").getByTestId("licence-tag")).toContainText("Licence number missing");
  expect(withTodo.ids).not.toContain("D1000");
  await shot(page, "p1d-onboarding-default-tagged");
  // The same page against an older server: the same rows, order and count, no tag, no button.
  const page2 = await page.context().newPage();
  await onboardingServer(page2, "old");
  await signIn(page2);
  await page2.goto("/onboarding");
  await expect(page2.locator("[data-testid=live-onboarding]")).toBeVisible();
  await expect(page2.getByTestId("licence-filter")).toHaveCount(0);
  await expect(page2.getByTestId("licence-tag")).toHaveCount(0);
  expect(await queueFacts(page2)).toEqual(withTodo);
});

test("Onboarding filter: one row per to-do item (an active company, a not-loaded one with its link); saving the number drops the row", async ({ page }) => {
  const { todo, reads } = await onboardingServer(page);
  await signIn(page);
  await page.goto("/onboarding");
  await expect(page.getByTestId("licence-filter")).toContainText("3");
  await page.getByTestId("licence-filter").click();
  await expect(page).toHaveURL(/filter=licence/);
  const view = page.getByTestId("licence-filter-view");
  await expect(view.locator("[data-driver-id]")).toHaveCount(3);
  await expect(view).toContainText("Taxi Nord AB");
  await expect(view.locator('span[data-driver-id="D7777"]')).toContainText("Långt Bort Taxi AB");
  await expect(view.locator('span[data-driver-id="D7777"]').getByRole("link", { name: "Open documents" })).toHaveAttribute("href", "/drivers/D7777?tab=documents");
  expect(reads.at(-1)).toBe("?kind=licence_number_missing&country=SE");
  // The active company opens today's panel with its company documents: the red line and "Add licence number".
  await view.locator('button[data-driver-id="D1000"]').click();
  const panel = page.getByTestId("onboarding-selected");
  await expect(panel.locator('tr[data-document-type="taxi_traffic_permit"]').getByTestId("number-line")).toContainText("Licence number missing");
  // An active company with no renewal waiting: no "renewal waiting" banner (and no "missing" banner).
  await expect(panel.getByTestId("queue-renewal-banner")).toHaveCount(0);
  await expect(panel.locator(".live-activation-refused")).toHaveCount(0);
  await shot(page, "p1d-onboarding-filter-view");
  // Saving the number re-reads the to-do list: the company leaves it and the count drops.
  todo.items = todo.items.filter((item) => item.driverId !== "D1000");
  await panel.locator('tr[data-document-type="taxi_traffic_permit"]').getByRole("button", { name: "Add licence number" }).click();
  await page.getByTestId("licence-number-input").fill("TT 1");
  await page.getByTestId("licence-number-dialog").getByRole("button", { name: "Save licence number" }).click();
  await expect(view.locator("[data-driver-id]")).toHaveCount(2);
  await expect(page.getByTestId("licence-filter")).toContainText("2");
});

test("Onboarding against a failed to-do read (503): no button, no tag, the page as today; ?filter=licence is ignored", async ({ page }) => {
  await onboardingServer(page, "fail");
  await signIn(page);
  await page.goto("/onboarding?filter=licence");
  await expect(page.locator("[data-testid=live-onboarding]")).toBeVisible();
  await expect(page.locator('button[data-driver-id="D1001"]')).toBeVisible();
  await expect(page.getByTestId("licence-filter")).toHaveCount(0);
  await expect(page.getByTestId("licence-tag")).toHaveCount(0);
  await expect(page.getByTestId("licence-filter-view")).toHaveCount(0);
});

test("Onboarding steps view ignores ?filter=licence", async ({ page }) => {
  await onboardingServer(page);
  await signIn(page);
  await page.goto("/onboarding?view=steps&filter=licence");
  await expect(page.getByTestId("licence-filter")).toHaveCount(0);
  await expect(page.getByTestId("licence-filter-view")).toHaveCount(0);
});
