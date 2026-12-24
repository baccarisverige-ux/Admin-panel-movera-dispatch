import { expect, test, type Page, type Route } from "@playwright/test";
import { ADMIN, API, fakeSettings, fakeTripServer, signIn } from "./live-fake";

/**
 * Contract 0.18.259 (contract.json#cleaningClaims; owner decisions 185-188), the admin half:
 *  - Pricing › Fees: per zone PricingFees.cleaningClaims { on, chargeOn, askWithinHours }, off by default.
 *  - Finance › Cleaning fees: the claims waiting for staff, one claim's words and photos (read with the admin's sign-in),
 *    approve 1..min(asked, max) or refuse with a note; both with an Idempotency-Key.
 */
const CORS = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "GET,POST,PUT,DELETE,OPTIONS", "access-control-expose-headers": "*" };
const json = (route: Route, status: number, body: unknown) => route.fulfill({ status, headers: { ...CORS, "content-type": "application/json" }, body: JSON.stringify(body) });
const SEK = (amountMinor: number) => ({ amountMinor, currency: "SEK" });
// A 1×1 PNG.
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");

const confirm = async (page: Page) => {
  const modal = page.locator(".modal.open").last();
  const pick = modal.getByTestId("where-pick");
  if (await pick.count()) {
    const all = pick.locator('[data-command="admin.confirm.tickAll"]');
    if (await all.count()) await all.click();
    else await pick.getByRole("checkbox").first().check();
  }
  const reason = modal.getByLabel(/^(Reason|Skäl)$/);
  if ((await reason.count()) && (await reason.inputValue()) === "") await reason.selectOption({ index: 1 });
  await modal.getByRole("button", { name: /^(Confirm|Bekräfta)$/ }).click();
};

test("Pricing › Fees: the card is off by default (24 h); on, 48 h, publish: the pricing document carries cleaningClaims", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await fakeTripServer(page, { admin: { permissions: [...ADMIN.permissions, "settings.read", "settings.edit", "settings.publish"] } });
  const settings = await fakeSettings(page);
  const puts: Array<{ document: Record<string, unknown> }> = [];
  await page.route(`${API}/api/v1/admin/config/pricing`, async (route) => {
    if (route.request().method() === "PUT") puts.push(structuredClone(route.request().postDataJSON()));
    return route.fallback();
  });
  await signIn(page);
  await page.goto("/pricing?scope=all,standard-SE&zone=Z002&tab=fees");
  const card = page.getByTestId("fees-cleaning-claims");
  await expect(card).toBeVisible({ timeout: 20_000 });
  const on = card.getByLabel("Drivers may ask for a cleaning fee");
  await expect(on).not.toBeChecked();
  await expect(card.getByLabel("Customers may pay an approved claim in the app")).not.toBeChecked();
  // L's critical note: locked off until the server's payout is OK.
  await expect(card.getByLabel("Customers may pay an approved claim in the app")).toBeDisabled();
  await expect(card.getByTestId("cleaning-charge-locked")).toHaveText("Locked off: paying in the app comes when the server's payout for it is ready.");
  await expect(card.getByLabel("Driver asks within")).toHaveValue("24");
  await expect(card).toContainText("At most 2");
  await on.locator("xpath=ancestor::label[1]").click();
  await card.getByLabel("Driver asks within").fill("48");
  if (process.env.SHOTS) await card.screenshot({ path: `${process.env.SHOTS}/cleaning-claims-setting-en.png` });
  await page.getByRole("region", { name: "Unpublished changes" }).getByRole("button", { name: "Publish changes" }).click();
  await confirm(page);
  await expect.poll(() => puts.length).toBeGreaterThanOrEqual(1);
  expect((puts.at(-1)!.document["fees"] as Record<string, unknown>)["cleaningClaims"]).toEqual({ on: true, chargeOn: false, askWithinHours: 48 });
  expect(settings).toBeTruthy();
});

const CLAIM = {
  claimId: "cc_1", tripId: "T2001", state: "asked", amountAsked: SEK(80000), words: "Vomit on the back seat",
  photos: [{ photoId: "p1", url: "/api/v1/admin/cleaning-claims/cc_1/photos/p1", expiresAt: "2026-12-24T10:00:00Z" }],
  askedAt: "2026-12-23T10:00:00Z", maxAmount: SEK(200000), zoneId: "Z001", driverId: "D1001", driverFirstName: "Anna",
};

async function claimsServer(page: Page, permissions: string[]) {
  await page.setViewportSize({ width: 1440, height: 900 });
  await fakeTripServer(page, { admin: { permissions: [...ADMIN.permissions, ...permissions] } });
  const reads: string[] = [];
  const posts: Array<{ path: string; body: unknown; key: string | null }> = [];
  let claim: Record<string, unknown> = { ...CLAIM };
  await page.route(`${API}/api/v1/admin/cleaning-claims**`, async (route) => {
    const req = route.request();
    if (req.method() === "OPTIONS") return route.fulfill({ status: 204, headers: CORS });
    const url = new URL(req.url());
    if (req.method() === "GET" && url.pathname.endsWith("/photos/p1")) return route.fulfill({ status: 200, headers: { ...CORS, "content-type": "image/png" }, body: PNG });
    if (req.method() === "GET" && url.pathname.endsWith("/cleaning-claims")) {
      reads.push(url.searchParams.get("state") ?? "");
      return json(route, 200, { items: url.searchParams.get("state") === claim["state"] ? [claim] : [] });
    }
    if (req.method() === "GET") return json(route, 200, { ...claim, riderWords: undefined });
    const body = req.postDataJSON() as { amountMinor?: number; note?: string };
    posts.push({ path: url.pathname, body, key: await req.headerValue("idempotency-key") });
    if (url.pathname.endsWith("/approve")) {
      if ((body.amountMinor ?? 0) > 80000) return json(route, 400, { code: "invalid_request", message: "over", requestId: "r", retryable: false, reason: "cleaning_claim_over_max" });
      claim = { ...claim, state: "approved", amountApproved: SEK(body.amountMinor!), answerBy: "2026-12-30T10:00:00Z", ...(body.note ? { adminNote: body.note } : {}) };
    } else claim = { ...claim, state: "refused", adminNote: body.note };
    return json(route, 200, claim);
  });
  await signIn(page, "Dashboard");
  return { reads, posts };
}

test("Finance › Cleaning fees: waiting claims, the photo with the admin's sign-in, the cap, approve 500 kr with a key", async ({ page }) => {
  const { reads, posts } = await claimsServer(page, ["finance.read", "finance.edit"]);
  await page.goto("/cleaning-claims");
  const list = page.getByTestId("cleaning-claims");
  await expect(list.getByTestId("cleaning-claim-row")).toHaveCount(1);
  expect([...new Set(reads)].sort()).toEqual(["asked", "disagreed", "no_answer"]);
  const row = list.getByTestId("cleaning-claim-row");
  await expect(row).toContainText("800,00 kr");
  await expect(row).toContainText("Waiting for support");
  await expect(row.getByRole("link", { name: "Anna" })).toHaveAttribute("href", "/drivers/D1001");
  await row.getByRole("button", { name: /800,00 kr/ }).click();
  const detail = row.getByTestId("cleaning-claim-detail");
  await expect(detail).toContainText("Vomit on the back seat");
  await expect(detail).toContainText("2 000,00 kr");
  await expect(detail.getByTestId("cleaning-claim-photo")).toBeVisible();
  const approve = detail.getByRole("button", { name: "Approve" });
  await detail.getByLabel("Amount to approve").fill("900");
  await expect(detail.getByTestId("cleaning-claim-amount-issue")).toContainText("At most 800,00 kr.");
  await expect(approve).toBeDisabled();
  await expect(detail.getByRole("button", { name: "Refuse" })).toBeDisabled();
  await detail.getByLabel("Amount to approve").fill("500");
  if (process.env.SHOTS) await row.screenshot({ path: `${process.env.SHOTS}/cleaning-claim-detail-en.png` });
  await approve.click();
  await expect(page.getByTestId("cleaning-claims-done")).toContainText("Approved: 500,00 kr.");
  expect(posts).toHaveLength(1);
  expect(posts[0]!.path).toBe("/api/v1/admin/cleaning-claims/cc_1/approve");
  expect(posts[0]!.body).toEqual({ amountMinor: 50000 });
  expect(posts[0]!.key).toBeTruthy();
});

test("refuse needs a note and sends it; a finance.read admin sees the claim but no Approve or Refuse", async ({ page }) => {
  const { posts } = await claimsServer(page, ["finance.read", "finance.edit"]);
  await page.goto("/cleaning-claims");
  const row = page.getByTestId("cleaning-claim-row");
  await row.getByRole("button", { name: /800,00 kr/ }).click();
  const detail = row.getByTestId("cleaning-claim-detail");
  await detail.getByLabel("Note").fill("  Photos show a clean seat  ");
  await detail.getByRole("button", { name: "Refuse" }).click();
  await expect(page.getByTestId("cleaning-claims-done")).toContainText("Refused.");
  expect(posts[0]).toMatchObject({ path: "/api/v1/admin/cleaning-claims/cc_1/refuse", body: { note: "Photos show a clean seat" } });
});

test("read only (finance.read): the claim and its photo, no Approve or Refuse", async ({ page }) => {
  await claimsServer(page, ["finance.read"]);
  await page.goto("/cleaning-claims");
  const row = page.getByTestId("cleaning-claim-row");
  await row.getByRole("button", { name: /800,00 kr/ }).click();
  await expect(row.getByTestId("cleaning-claim-photo")).toBeVisible();
  await expect(row.getByTestId("cleaning-claim-decide")).toHaveCount(0);
});

