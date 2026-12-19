import { expect, test, type Page, type Route } from "@playwright/test";
import { API, fakeTripServer } from "./live-fake";

/**
 * v0.18.226 (contract.json#adminTwoFactor; fix plan 13a, owner Q6): admin two-step sign-in against the faked server,
 * in Swedish. The code step, the forced set-up (QR, then the recovery codes once), Team › Two-step sign-in (super
 * admin: the switch) and the reset of another admin. Each step also saves its screenshot (docs/gates/two-factor/).
 */
test.use({ locale: "sv-SE" });
const SHOTS = "docs/gates/two-factor";
const CORS = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "GET,POST,PUT,PATCH,DELETE,OPTIONS" };
const json = (route: Route, status: number, body: unknown) => route.fulfill({ status, headers: { ...CORS, "content-type": "application/json" }, body: JSON.stringify(body) });
const CODES = ["k7m2p-q9xr4", "b3n8t-w2hz6", "c5v9j-m4kq7", "d2x6r-p8nw3", "e9h4s-t3mc5", "f6q2y-v7kb8", "g4w8n-x2pd9", "h3z7m-k5rt2", "j8c4v-n6sq3", "m2t9x-w4hb7"];
const SESSION = (admin: Record<string, unknown>) => ({ accessToken: "access-1", refreshToken: "refresh-1", expiresIn: 900, actor: "admin", admin });

async function fillSignIn(page: Page) {
  await page.goto("/");
  await page.locator('input[type="email"]').fill("owner@movera.se");
  await page.locator('input[type="password"]').fill("correct-horse");
  await page.locator('button[type="submit"]').click();
}

test("Q6 sv: the code step after the password; the right code signs in", async ({ page }) => {
  await fakeTripServer(page, { admin: { language: "sv" } });
  const sent: unknown[] = [];
  await page.route(`${API}/api/v1/admin/auth/sign-in`, async (route) => {
    if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers: CORS });
    const body = route.request().postDataJSON() as Record<string, unknown>;
    sent.push(body);
    if (body["totpCode"] === undefined) return json(route, 401, { code: "unauthenticated", message: "x", requestId: "r", retryable: false, reason: "totp_required" });
    return route.fallback();
  });
  await fillSignIn(page);
  await expect(page.getByTestId("totp-code")).toBeVisible();
  await expect(page.getByText("Använd en återställningskod i stället")).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/sv-1-sign-in-code.png` });
  await page.getByTestId("totp-code").fill("123456");
  await page.locator('button[type="submit"]').click();
  await expect(page.getByTestId("totp-code")).toHaveCount(0);
  expect(sent.at(-1)).toMatchObject({ email: "owner@movera.se", totpCode: "123456" });
});

test("Q6 sv: required + not set up: forced set-up with QR, the 10 recovery codes once, then signed in", async ({ page }) => {
  const state = await fakeTripServer(page, { admin: { language: "sv" } });
  let confirmed = false;
  await page.route(`${API}/api/v1/admin/auth/**`, async (route) => {
    const req = route.request();
    if (req.method() === "OPTIONS") return route.fulfill({ status: 204, headers: CORS });
    const path = new URL(req.url()).pathname;
    if (path.endsWith("/admin/auth/sign-in") && !confirmed) return json(route, 401, { code: "unauthenticated", message: "x", requestId: "r", retryable: false, reason: "totp_enrol_required", details: ["enrolToken:te1.abc.def"] });
    if (path.endsWith("/admin/auth/totp/enrol")) {
      expect(req.headers()["authorization"]).toBe("Bearer te1.abc.def");
      return json(route, 200, { secret: "JBSWY3DPEHPK3PXPJBSWY3DP", otpauthUrl: "otpauth://totp/Movera%20Admin%3Aowner%40movera.se?secret=JBSWY3DPEHPK3PXPJBSWY3DP&issuer=Movera%20Admin&algorithm=SHA1&digits=6&period=30", expiresAt: "2026-12-17T10:10:00Z" });
    }
    if (path.endsWith("/admin/auth/totp/enrol/confirm")) {
      confirmed = true;
      return json(route, 200, { ...SESSION({ adminId: "A1", email: "owner@movera.se", name: "Owner", role: "super", permissions: ["overview.read", "team.read", "team.edit"], scope: { zones: "all" }, idleTimeoutSeconds: 900, approvalExempt: true, language: "sv", ...state.admin }), recoveryCodes: CODES });
    }
    return route.fallback();
  });
  await fillSignIn(page);
  await expect(page.getByTestId("totp-enrol")).toBeVisible();
  await page.getByRole("button", { name: "Starta" }).click();
  await expect(page.getByTestId("totp-qr")).toBeVisible();
  await expect(page.getByTestId("totp-secret")).toHaveText("JBSW Y3DP EHPK 3PXP JBSW Y3DP");
  await page.screenshot({ path: `${SHOTS}/sv-2-forced-set-up-qr.png` });
  await page.getByLabel("6-siffrig kod från appen").fill("654321");
  await page.getByRole("button", { name: "Slutför konfigurationen" }).click();
  await expect(page.getByTestId("totp-recovery-codes")).toBeVisible();
  for (const c of CODES) await expect(page.getByText(c)).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/sv-3-recovery-codes.png` });
  await page.getByRole("button", { name: "Jag har sparat mina återställningskoder" }).click();
  await expect(page.getByTestId("totp-recovery-codes")).toHaveCount(0);
});

test("Q6 sv: Team › Two-step sign-in (super admin: the switch) and Reset of another admin", async ({ page }) => {
  await fakeTripServer(page, { admin: { language: "sv", role: "super", permissions: ["overview.read", "team.read", "team.edit"] } });
  const resets: unknown[] = [];
  await page.route(`${API}/api/v1/admin/**`, async (route) => {
    const req = route.request();
    if (req.method() === "OPTIONS") return route.fulfill({ status: 204, headers: CORS });
    const path = new URL(req.url()).pathname;
    if (path === "/api/v1/admin/auth/totp") return json(route, 200, { enrolled: true, enrolledAt: "2026-12-16T09:00:00Z", recoveryCodesLeft: 9, required: false });
    if (path === "/api/v1/admin/security/two-factor") return json(route, 200, { required: false, updatedAt: "2026-12-16T09:00:00Z" });
    if (path === "/api/v1/admin/agents/A2/totp/reset") {
      resets.push(req.postDataJSON());
      return route.fulfill({ status: 204, headers: CORS });
    }
    return route.fallback();
  });
  await page.goto("/");
  await page.locator('input[type="email"]').fill("owner@movera.se");
  await page.locator('input[type="password"]').fill("correct-horse");
  await page.locator('button[type="submit"]').click();
  await expect(page.locator('input[type="password"]')).toHaveCount(0);
  await page.goto("/team");
  await expect(page.getByTestId("two-factor-security")).toBeVisible();
  await expect(page.getByTestId("totp-mine")).toContainText("Återställningskoder kvar: 9");
  await expect(page.getByRole("button", { name: "Kräv tvåstegsinloggning för alla administratörer" })).toBeVisible();
  await page.getByTestId("two-factor-security").screenshot({ path: `${SHOTS}/sv-4-team-two-step.png` });
  await page.getByTestId("totp-reset").getByRole("button", { name: "Återställ tvåstegsinloggning" }).click();
  await page.getByTestId("totp-reset").getByLabel("Din 6-siffriga kod").fill("112233");
  await page.getByTestId("totp-reset").getByLabel("Skäl").fill("tappade telefonen");
  await page.getByTestId("totp-reset").screenshot({ path: `${SHOTS}/sv-5-reset.png` });
  await page.getByTestId("totp-reset").getByRole("button", { name: "Återställ tvåstegsinloggning" }).click();
  await expect(page.getByText("Tvåstegsinloggningen återställdes.", { exact: false })).toBeVisible();
  expect(resets).toEqual([{ totpCode: "112233", reason: "tappade telefonen" }]);
});
