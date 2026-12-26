import { expect, test, type Page, type Route } from "@playwright/test";
import { ADMIN, API, fakeTripServer, signIn } from "./live-fake";

/**
 * R10 (contract v0.18.301, payoutHold.bankChange.whoMayShorten): Payments › Card, "Pause after a bank change", and the
 * driver page's Release early: a Super admin gives a code and a reason to make the pause shorter or end it; longer needs
 * no code; another admin reads that only the Super admin can change it.
 */
const CORS = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "GET,POST,PUT,PATCH,DELETE,OPTIONS" };
const json = (route: Route, status: number, body: unknown) => route.fulfill({ status, headers: { ...CORS, "content-type": "application/json" }, body: JSON.stringify(body) });
const PERMISSIONS = [...ADMIN.permissions, "finance.edit", "settings.publish"];

async function open(page: Page, role: string, path: string) {
  const state = await fakeTripServer(page, { admin: { role, permissions: PERMISSIONS } });
  const driver = state.drivers.find((d) => d.driverId === "D1001") as Record<string, unknown>;
  driver["bankHold"] = { since: "2026-12-24T10:00:00Z", until: "2026-12-27T10:00:00Z", newLast4: "2222", oldLast4: "1111", notices: [] };
  const sent: unknown[] = [];
  let hours = 72;
  await page.route(`${API}/api/v1/admin/payments/bank-change-hold`, async (route) => {
    const req = route.request();
    if (req.method() === "OPTIONS") return route.fulfill({ status: 204, headers: CORS });
    if (req.method() === "PUT") {
      const body = req.postDataJSON() as { hours: number; totpCode?: string };
      sent.push(body);
      if (body.hours < hours && body.totpCode !== "123456") return json(route, 403, { code: "forbidden", message: "Server English", reason: "invalid_totp_code", retryable: false });
      hours = body.hours;
    }
    return json(route, 200, { hours, updatedAt: "2026-12-24T10:00:00Z" });
  });
  await page.route(`${API}/api/v1/admin/drivers/D1001/bank-hold/release`, async (route) => {
    if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers: CORS });
    sent.push(route.request().postDataJSON());
    delete driver["bankHold"];
    return route.fulfill({ status: 204, headers: CORS });
  });
  await signIn(page);
  await page.goto(path);
  return sent;
}
test("the hours: shorter asks a Super admin for the code, longer does not", async ({ page }) => {
  const sent = await open(page, "super", "/payments?tab=card");
  const card = page.getByTestId("bank-hold-setting");
  const save = card.getByRole("button", { name: "Save" });
  await card.getByTestId("bank-hold-hours").fill("24");
  await card.getByLabel("Reason").fill("shorter now");
  await expect(save).toBeDisabled();
  await card.getByLabel("Your 6-digit code").fill("654321");
  await save.click();
  await expect(card).toContainText("That code is not right. Wait for a new code and try again.");
  await card.getByLabel("Your 6-digit code").fill("123456");
  await save.click();
  await expect(card).toContainText("Saved.");
  await card.getByTestId("bank-hold-hours").fill("100");
  await expect(card.getByLabel("Your 6-digit code")).toHaveCount(0);
  await card.getByLabel("Reason").fill("longer now");
  await save.click();
  await expect.poll(() => sent).toEqual([
    { hours: 24, reason: "shorter now", totpCode: "654321" },
    { hours: 24, reason: "shorter now", totpCode: "123456" },
    { hours: 100, reason: "longer now" },
  ]);
});

test("the hours, another admin: shorter says who may, and cannot be saved; longer can", async ({ page }) => {
  const sent = await open(page, "config", "/payments?tab=card");
  const card = page.getByTestId("bank-hold-setting");
  await card.getByTestId("bank-hold-hours").fill("0");
  await expect(card).toContainText("Only the Super admin can change this.");
  await expect(card.getByRole("button", { name: "Save" })).toHaveCount(0);
  await card.getByTestId("bank-hold-hours").fill("100");
  await card.getByLabel("Reason").fill("longer now");
  await card.getByRole("button", { name: "Save" }).click();
  await expect.poll(() => sent).toEqual([{ hours: 100, reason: "longer now" }]);
});

test("Release early: a Super admin gives the reason and the code", async ({ page }) => {
  const sent = await open(page, "super", "/drivers/D1001");
  const box = page.getByTestId("bank-hold");
  const release = box.getByRole("button", { name: "Release early" });
  await box.getByLabel("Reason").fill("driver called");
  await expect(release).toBeDisabled();
  await box.getByLabel("Your 6-digit code").fill("123456");
  await release.click();
  await expect.poll(() => sent).toEqual([{ reason: "driver called", totpCode: "123456" }]);
  await expect(box).toHaveCount(0);
});

test("Release early, another admin: no button, and the text says who may", async ({ page }) => {
  await open(page, "finance", "/drivers/D1001");
  const box = page.getByTestId("bank-hold");
  await expect(box).toContainText("Only the Super admin can change this.");
  await expect(box.getByRole("button", { name: "Release early" })).toHaveCount(0);
});
