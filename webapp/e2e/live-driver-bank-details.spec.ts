import { expect, test, type Page } from "@playwright/test";
import { ADMIN, API, DRIVER, fakeSettings, fakeTripServer, signIn } from "./live-fake";

/**
 * Contract v0.18.281 (contract.json#driverBankDetails) against a faked server: the driver page's masked bank and its one
 * reveal (Super admin, reason, code), and the zone's choice between Stripe and typed on Dispatch, Rides & stops.
 * Every number here is made up.
 */
const CORS = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*", "content-type": "application/json" };
const GOOD = "123456";
const SHOTS = process.env.PW_SHOTS;
if (SHOTS) test.use({ deviceScaleFactor: 2 });
const BANK = {
  status: "saved", kind: "se", country: "SE", last4: "2648", bankName: "SEB", changedAt: "2026-12-25T10:00:00Z", holdUntil: "2026-12-28T10:00:00Z", nameDiffers: true,
  history: [{ changedAt: "2026-12-25T10:00:00Z", kind: "se", last4: "2648", bankName: "SEB" }, { changedAt: "2026-11-01T10:00:00Z", kind: "se", last4: "1234", bankName: "Nordea" }],
  notices: [{ channel: "app", status: "sent" }, { channel: "sms_old", status: "pending" }],
};
const FULL = { kind: "se", holderName: "Anna Svensson", se: { clearingNumber: "5491", accountNumber: "7312648" }, revealedAt: "2026-12-25T11:00:00Z", changedAt: BANK.changedAt, holdUntil: BANK.holdUntil, manualHold: true, nameDiffers: true };

async function openDriver(page: Page, { role = "super", rights = ["finance.read"], masked = BANK as object | null, phone = false }: { role?: "super" | "finance"; rights?: string[]; masked?: object | null; phone?: boolean } = {}) {
  await page.setViewportSize({ width: 1440, height: 1100 });
  await fakeTripServer(page, { admin: { permissions: [...ADMIN.permissions.filter((one) => one !== "finance.read"), ...rights], role } });
  const asked: Record<string, unknown>[] = [];
  const reads: string[] = [];
  await page.route(`${API}/api/v1/admin/drivers/*/bank-details**`, (route) => {
    const request = route.request();
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers: CORS });
    const answer = (status: number, body: unknown) => route.fulfill({ status, headers: CORS, body: JSON.stringify(body) });
    if (request.method() === "GET") {
      reads.push(request.url());
      return masked ? answer(200, masked) : answer(404, { code: "not_found", message: "Not on.", requestId: "r", retryable: false, reason: "operation_not_enabled" });
    }
    const body = request.postDataJSON() as Record<string, unknown>;
    asked.push(body);
    return body["totpCode"] === GOOD ? answer(200, FULL) : answer(403, { code: "forbidden", message: "Wrong code.", requestId: "r", retryable: false, reason: "invalid_totp_code" });
  });
  await signIn(page, "Dashboard");
  if (phone) await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`/drivers/${DRIVER.driverId}`);
  await expect(page.getByTestId("payout-hold")).toBeVisible();
  return { box: page.getByTestId("driver-bank"), asked, reads };
}

test("a Super admin sees the masked bank, and the full number only after a reason and a right code", async ({ page }) => {
  await page.clock.install();
  const { box, asked } = await openDriver(page);
  await expect(box.getByTestId("driver-bank-masked")).toContainText("SEB •••• 2648");
  await expect(box).toContainText("The account holder's name is not the name in Movera.");
  await expect(box).toContainText("SMS to the old number: waiting");
  await expect(box.getByTestId("driver-bank-history")).toContainText("Nordea •••• 1234");
  await expect(page.locator("body")).not.toContainText("7312648");
  await box.getByRole("button", { name: "Reveal" }).click();
  const dialog = page.getByTestId("driver-bank-dialog");
  const show = dialog.getByRole("button", { name: "Show the full number" });
  await show.click();
  await expect(dialog.getByRole("alert")).toBeVisible();
  expect(asked).toEqual([]);
  await dialog.getByLabel("Reason", { exact: true }).fill("Pay by hand");
  await dialog.getByLabel("Your 6-digit code or a recovery code").fill("000000");
  await show.click();
  await expect(dialog).toContainText("That code is not right.");
  await expect(page.locator("body")).not.toContainText("7312648");
  await dialog.getByLabel("Your 6-digit code or a recovery code").fill(GOOD);
  await show.click();
  const full = box.getByTestId("driver-bank-full");
  await expect(full).toContainText("7312648");
  // What stops a payment by hand stands before the number.
  const text = await full.innerText();
  for (const before of ["Payouts are paused until", "An admin has paused", "The account holder's name"]) expect(text.indexOf(before)).toBeLessThan(text.indexOf("7312648"));
  expect(text).toContain("An admin has paused");
  expect(asked).toEqual([{ reason: "Pay by hand", totpCode: "000000" }, { reason: "Pay by hand", totpCode: GOOD }]);
  expect(await page.evaluate(() => JSON.stringify({ ...localStorage, ...sessionStorage }))).not.toContain("7312648");
  await page.clock.fastForward(61_000);
  await expect(full).toHaveCount(0);
  await expect(page.locator("body")).not.toContainText("7312648");
});

test("beside the full number stands whether the bank is approved", async ({ page }) => {
  let state = "in_review";
  const { box } = await openDriver(page);
  await page.route(`${API}/api/v1/admin/drivers/*/bank-details/reveal`, (route) => (route.request().method() === "OPTIONS" ? route.fallback() : route.fulfill({ status: 200, headers: CORS, body: JSON.stringify({ ...FULL, state }) })));
  for (const [next, word] of [["in_review", "In review"], ["refused", "Rejected"], ["statement_missing", "Missing bank statement"], ["approved", "Approved"]] as const) {
    state = next;
    await box.getByRole("button", { name: "Reveal" }).click();
    const dialog = page.getByTestId("driver-bank-dialog");
    await dialog.getByLabel("Reason", { exact: true }).fill("Pay by hand");
    await dialog.getByLabel("Your 6-digit code or a recovery code").fill(GOOD);
    await dialog.getByRole("button", { name: "Show the full number" }).click();
    await expect(box.getByTestId("driver-bank-approval")).toHaveText(`Bank details: ${word}`);
    const text = await box.getByTestId("driver-bank-full").innerText();
    expect(text.indexOf(word)).toBeLessThan(text.indexOf("7312648"));
    await box.getByTestId("driver-bank-full").getByRole("button").click();
  }
});

test("Finance sees the masked bank with no reveal", async ({ page }) => {
  const { box } = await openDriver(page, { role: "finance" });
  await expect(box.getByTestId("driver-bank-masked")).toBeVisible();
  await expect(box.getByRole("button", { name: "Reveal" })).toHaveCount(0);
});

test("without finance.read the box is not there and the server is not asked", async ({ page }) => {
  const { box, reads } = await openDriver(page, { role: "finance", rights: [] });
  await expect(box).toHaveCount(0);
  expect(reads).toEqual([]);
});

test("a server without it, or a driver without a typed bank, shows no box", async ({ page }) => {
  const { box, reads } = await openDriver(page, { masked: null });
  await expect.poll(() => reads.length).toBeGreaterThan(0);
  await expect(box).toHaveCount(0);
});

test("phone: the masked bank and the reveal fit the page", async ({ page }) => {
  const { box } = await openDriver(page, { phone: true });
  await box.scrollIntoViewIfNeeded();
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/bank-phone.png` });
  await box.getByRole("button", { name: "Reveal" }).click();
  const dialog = page.getByTestId("driver-bank-dialog");
  await dialog.getByLabel("Reason", { exact: true }).fill("Pay by hand");
  await dialog.getByLabel("Your 6-digit code or a recovery code").fill(GOOD);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/bank-phone-dialog.png` });
  await dialog.getByRole("button", { name: "Show the full number" }).click();
  await expect(box.getByTestId("driver-bank-full")).toBeVisible();
  if (SHOTS) await box.screenshot({ path: `${SHOTS}/bank-phone-full.png` });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

const KEY = "driver_app_config:Z002";
async function openZone(page: Page, { role = "super", contract = "0.18.321", saved }: { role?: "super" | "ops"; contract?: string; saved?: string } = {}) {
  await page.setViewportSize({ width: 1440, height: 1100 });
  await fakeTripServer(page, { admin: { permissions: [...ADMIN.permissions, "settings.read", "settings.edit", "settings.publish", "dispatch.edit"], role } });
  const settings = await fakeSettings(page);
  await page.route(`${API}/healthz`, (route) => route.fulfill({ status: 200, headers: CORS, body: JSON.stringify({ status: "ok", contract }) }));
  const entry = settings.docs.get(KEY)!;
  settings.docs.set(KEY, { ...entry, live: { ...entry.document }, document: { ...entry.document, ...(saved ? { bankDetails: { mode: saved } } : {}) } });
  const tries: Record<string, unknown>[] = [];
  await page.route(`${API}/api/v1/admin/config/driver_app_config/publish`, (route) => {
    if (route.request().method() === "OPTIONS") return route.fallback();
    tries.push(route.request().postDataJSON() as Record<string, unknown>);
    return route.fallback();
  });
  await signIn(page, "Dashboard");
  await page.goto("/dispatch?zone=Z002&tab=rides");
  const card = page.getByRole("region", { name: "How drivers add their bank", exact: true });
  await expect(card).toBeVisible();
  return { card, tries, live: () => settings.docs.get(KEY)!.live?.["bankDetails"] };
}

test("a Super admin lets a zone's drivers type their bank, with a reason and a code; the bank payouts switch does not move", async ({ page }) => {
  const { card, tries, live } = await openZone(page);
  await expect(card.getByTestId("bank-mode-state")).toHaveText("Stripe");
  if (SHOTS) await card.screenshot({ path: `${SHOTS}/mode-card.png` });
  await card.getByRole("button", { name: "Let drivers type their bank" }).click();
  const dialog = page.getByTestId("bank-mode-dialog");
  await dialog.getByLabel("Reason", { exact: true }).fill("Test reason");
  await dialog.getByLabel("Your 6-digit code or a recovery code").fill(GOOD);
  await dialog.getByRole("button", { name: "Let drivers type their bank" }).click();
  await expect(card.getByTestId("bank-mode-state")).toHaveText("Typed in the app");
  expect(live()).toEqual({ mode: "typed" });
  expect(tries).toEqual([expect.objectContaining({ note: "Test reason", totpCode: GOOD })]);
  await expect(page.getByTestId("bank-payouts-state")).toHaveText("Off");
});

test("Operations sees the choice and a waiting change, with no button", async ({ page }) => {
  const { card, tries } = await openZone(page, { role: "ops", saved: "typed" });
  await expect(card.getByTestId("bank-mode-state")).toHaveText("Stripe");
  await expect(card.getByTestId("bank-mode-note")).toBeVisible();
  await expect(card.locator('[data-command^="admin.server.bank"]')).toHaveCount(0);
  expect(tries).toEqual([]);
});

test("a server with the bank payouts switch but without typed banks (0.18.300) has no choice and no button", async ({ page }) => {
  const { card } = await openZone(page, { contract: "0.18.300" });
  await expect(card).toContainText("This server does not have this choice yet.");
  await expect(card.locator('[data-command^="admin.server.bank"]')).toHaveCount(0);
});
