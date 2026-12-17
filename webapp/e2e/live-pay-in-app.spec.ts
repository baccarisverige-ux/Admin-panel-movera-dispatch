import { expect, test, type Page } from "@playwright/test";
import { ADMIN, API, fakeSettings, fakeTripServer, signIn } from "./live-fake";

/**
 * v0.18.229 P2 step K3 (contract.json#appPaymentMethods; owner order 2026-12-16), live build against a faked server:
 * Settings › Pay in the app reads GET /admin/config/country_rules?country=SE with appPaymentMethodsStatus and saves only
 * appPaymentMethods of Sweden's Standard (PUT + publish), every other field kept.
 * 1. The real default status (all not ready; Revolut Pay not offered in Sweden): every switch OFF and locked.
 * 2. A status that says Klarna is ready (possible only in tests): ON asks first with the method, the country and its facts.
 * 3. The approval wait: the field's own range, then the server's approve_wait_out_of_range shown with its text.
 */
const ALL = { admin: { ...ADMIN, permissions: [...ADMIN.permissions, "settings.read", "settings.edit", "settings.publish"] } };
const REAL = { klarna: { supported: true, ready: false }, revolut_pay: { supported: false, ready: false }, link: { supported: true, ready: false } };

/** The faked server of the settings flow, with the read-only status on the country_rules read and an optional refusal. */
async function server(page: Page, status: unknown, refuse?: (body: Record<string, unknown>) => string | null) {
  await fakeTripServer(page, ALL as never);
  const settings = await fakeSettings(page);
  await page.route(`${API}/api/v1/admin/config/country_rules**`, async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (request.method() === "GET" && !url.pathname.endsWith("/history") && url.searchParams.get("country") === "SE") {
      const entry = settings.docs.get("country_rules:standard-SE")!;
      return route.fulfill({ status: 200, headers: { "access-control-allow-origin": "*", "access-control-expose-headers": "*", "content-type": "application/json" }, body: JSON.stringify({ doc: "country_rules", ...entry, updatedAt: "2026-12-17T09:00:00Z", appPaymentMethodsStatus: status }) });
    }
    const body = (request.postDataJSON?.() ?? null) as Record<string, unknown> | null;
    const reason = request.method() === "PUT" && body && refuse ? refuse(body) : null;
    if (reason) return route.fulfill({ status: 400, headers: { "access-control-allow-origin": "*", "access-control-expose-headers": "*", "content-type": "application/json" }, body: JSON.stringify({ code: "invalid_request", message: "Refused.", requestId: "r-400", retryable: false, reason }) });
    return route.fallback();
  });
  return settings;
}

test("1 all locked with the server's real status: Klarna and Link not ready, Revolut Pay not offered in Sweden", async ({ page }) => {
  const settings = await server(page, REAL);
  await signIn(page);
  await page.goto("/settings");
  const panel = page.getByTestId("pay-in-app");
  await expect(panel.getByRole("heading")).toHaveText("Pay in the app · Sweden");
  for (const [method, name] of [["klarna", "Klarna"], ["revolut_pay", "Revolut Pay"], ["link", "Link"]] as const) {
    await expect(panel.getByRole("switch", { name: `${name} in Sweden` })).not.toBeChecked();
    await expect(panel.getByRole("switch", { name: `${name} in Sweden` })).toBeDisabled();
    await expect(panel.getByTestId(`pay-in-app-lock-${method}`)).toHaveText(method === "revolut_pay" ? "Not offered in Sweden: the payment company does not offer this method here." : "Not ready: the payment test for this method has not been done.");
  }
  expect(settings.sent.filter((s) => s.method !== "GET" && s.path.includes("country_rules"))).toEqual([]);
});

test("2 a ready Klarna (test status): ON asks first with the facts; only appPaymentMethods of Sweden's Standard is saved", async ({ page }) => {
  const settings = await server(page, { ...REAL, klarna: { supported: true, ready: true } });
  await signIn(page);
  await page.goto("/settings");
  const panel = page.getByTestId("pay-in-app");
  const klarna = panel.getByRole("switch", { name: "Klarna in Sweden" });
  await expect(klarna).toBeEnabled();
  await expect(panel.getByTestId("pay-in-app-lock-klarna")).toHaveCount(0);
  await expect(panel.getByRole("switch", { name: "Link in Sweden" })).toBeDisabled();
  await klarna.click();
  const dialog = page.getByTestId("pay-in-app-dialog");
  await expect(page.locator(".modal.open").getByRole("heading", { name: "Turn on Klarna in Sweden?" })).toBeVisible();
  await expect(dialog.getByTestId("pay-in-app-facts")).toContainText("The amount is held up to 28 days. Sweden (SEK) and France (EUR). Never for business rides.");
  await dialog.getByRole("button", { name: "Turn on" }).click();
  await expect(panel.getByRole("status")).toHaveText("Klarna is on in Sweden.");
  await expect(klarna).toBeChecked();
  const doc = settings.docs.get("country_rules:standard-SE")!.document;
  expect(doc["appPaymentMethods"]).toEqual({ klarna: { enabled: true } });
  expect((doc["tips"] as unknown[]).length).toBe(3);
  expect(settings.docs.get("country_rules:Z002")!.document["appPaymentMethods"]).toBeUndefined();
  const writes = settings.sent.filter((s) => s.method !== "GET" && s.path.includes("country_rules")).map((s) => `${s.method} ${s.path} ${String(s.body?.["country"])}`);
  expect(writes).toEqual(["PUT /api/v1/admin/config/country_rules SE", "POST /api/v1/admin/config/country_rules/publish SE"]);
});

test("3 the approval wait: field range first, then the server's approve_wait_out_of_range with its text; a good value saves", async ({ page }) => {
  const settings = await server(page, REAL, (body) => ((body["document"] as { appPaymentMethods?: { approveWaitSeconds?: number } }).appPaymentMethods?.approveWaitSeconds === 600 ? "approve_wait_out_of_range" : null));
  await signIn(page);
  await page.goto("/settings");
  const wait = page.getByTestId("pay-in-app-wait");
  const input = wait.getByTestId("pay-in-app-wait-input");
  const save = wait.getByRole("button", { name: "Save the time to approve" });
  await expect(input).toHaveValue("120");
  await input.fill("20");
  await expect(wait.getByTestId("pay-in-app-wait-problem")).toHaveText("The wait for approval must be from 30 seconds to 10 minutes.");
  await expect(save).toBeDisabled();
  await input.fill("600");
  await save.click();
  await expect(page.getByTestId("pay-in-app-failure")).toHaveText("The wait for approval must be from 30 seconds to 10 minutes.");
  await input.fill("90");
  await save.click();
  await expect(page.getByTestId("pay-in-app").getByRole("status")).toHaveText("Saved: 90 seconds to approve in Sweden.");
  expect(settings.docs.get("country_rules:standard-SE")!.document["appPaymentMethods"]).toEqual({ approveWaitSeconds: 90 });
});
