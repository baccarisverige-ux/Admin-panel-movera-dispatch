import { expect, test } from "@playwright/test";
import { ADMIN, fakeSettings, fakeTripServer, signIn } from "./live-fake";

// The server refuses a promotion of a country outside the admin's zones (403 zone_out_of_scope): the page says the
// zones are the cause, not the role. A missing right still says the role.
for (const [reason, words, other] of [
  ["zone_out_of_scope", "This is outside your zones.", "Your role cannot do that."],
  ["missing_permission", "Your role cannot do that.", "This is outside your zones."],
] as const) {
  for (const tab of ["promotions", "cards"] as const) {
    test(`Riders › Promotions, tab ${tab}: a refusal with ${reason}`, async ({ page }) => {
      await fakeTripServer(page, { admin: { language: "en", permissions: [...ADMIN.permissions, "settings.read", "riders.promotions", "riders.promotions.start"] } });
      await fakeSettings(page);
      await page.route(/\/admin\/promotion/, (route) => route.fulfill({ status: 403, headers: { "access-control-allow-origin": "*" }, json: { code: "forbidden", message: "Refused.", reason, requestId: "r1", retryable: false } }));
      await signIn(page, "Dashboard");
      await page.goto(`/riders/promotions?tab=${tab}`);
      await expect(page.getByText(words)).toBeVisible();
      await expect(page.getByText(other)).toHaveCount(0);
    });
  }
}
