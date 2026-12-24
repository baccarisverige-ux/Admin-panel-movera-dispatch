import { expect, test, type Page } from "@playwright/test";
import { ADMIN, fakeTripServer, signIn } from "./live-fake";

/**
 * Release session 10:45 (row L-ADMIN-DETAIL-PAGE-KEPT; L's find on 50162f7e, the same shape as the trip page): every
 * page with an id in its path is one route, and React kept the page when only the id changed (a link, the support
 * dock or Back from record A to record B). A's typed wallet credit, note or payout must never stay on B, where one
 * press would give it to B; every such page is a new page after a move.
 */
const PERMS = { permissions: [...ADMIN.permissions, "finance.read", "finance.edit"] };
/** An in-app move, as a link does (no page load). */
const moveTo = (page: Page, path: string) => page.evaluate((to) => { history.pushState({}, "", to); dispatchEvent(new PopStateEvent("popstate")); }, path);
test.setTimeout(120_000);

/**
 * Release session 10:45 (row L-ADMIN-DETAIL-PAGE-KEPT): every page with an id is a NEW page after a move to another
 * id. Each heading of the page gets a mark; after the move no marked heading may be left (the shell has none there).
 */
for (const [from, to] of [
  ["/payments/payX1", "/payments/payX2"], ["/payouts/POX1", "/payouts/POX2"]
] as const) {
  test(`${from.split("/")[1]}: a move to another id gives a new page`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await fakeTripServer(page, { admin: { role: "super", permissions: [...PERMS.permissions, "settings.read", "payments.refund", "approval.decide", "support.read", "support.reply", "incidents.read", "team.read", "admins.read"] } });
    await signIn(page);
    await page.goto(from);
    await page.waitForLoadState("networkidle");
    await page.waitForTimeout(400);
    const marked = await page.evaluate(() => {
      let n = 0;
      // The page's own headings: the shell's lines inside #content (alarm sound, reconnecting, icons) may stay.
      for (const el of document.querySelectorAll("#content h1, #content h2, #content h3")) { (el as unknown as { __old?: boolean }).__old = true; n += 1; }
      return n;
    });
    expect(marked, "the page drew something").toBeGreaterThan(0);
    await moveTo(page, to);
    await page.waitForLoadState("networkidle");
    await page.waitForTimeout(400);
    const left = await page.evaluate(() => [...document.querySelectorAll("#content *")].filter((el) => (el as unknown as { __old?: boolean }).__old).length);
    expect(left).toBe(0);
  });
}
