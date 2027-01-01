import { expect, test, type Page, type Route } from "@playwright/test";
import { ADMIN, API, fakeTripServer } from "./live-fake";

/**
 * A second admin presses Approve in the queue: the answer is always 200 with the request (contract.json#adminApproval),
 * and its `status` says what happened. A request the server rejected at that moment (the payout or the run changed since
 * it was asked) is said as not approved, never as approved; the requester reads the server's sentence without its code.
 */
const CORS = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "GET,POST,PUT,PATCH,DELETE,OPTIONS" };
const json = (route: Route, status: number, body: unknown) => route.fulfill({ status, headers: { ...CORS, "content-type": "application/json" }, body: JSON.stringify(body) });
const SEK = (amountMinor: number) => ({ amountMinor, currency: "SEK" });
const WHY = { payout_changed: "The payout changed since it was asked. Ask again.", run_changed: "The run changed since it was asked. Ask again." } as const;
const NOT_APPROVED = {
  en: "Not approved: it changed since it was asked. The requester must ask again.",
  sv: "Inte godk\u00e4nd: den har \u00e4ndrats sedan den beg\u00e4rdes. Den som beg\u00e4rde m\u00e5ste be om den igen.",
  fr: "Non approuv\u00e9e : elle a chang\u00e9 depuis la demande. Le demandeur doit la refaire.",
} as const;
type Reason = keyof typeof WHY;
const request = (reason: Reason) => ({ approvalId: "apr_1", action: reason === "run_changed" ? "money.payout_run" : "money.payout_create", targetType: "payout", targetId: "SE:2026-12-14", requestedAt: "2026-12-17T09:00:00Z", amount: SEK(1_000_000) });
const rejectedBy = (reason: Reason) => ({ status: "rejected", decidedBy: "A1", decidedAt: "2026-12-17T10:00:00Z", decisionNote: `${reason}: ${WHY[reason]}` });

/** The queue with one waiting request of a colleague; `decided` is what the server makes of it. */
async function queue(page: Page, item: Record<string, unknown>, decided: Record<string, unknown>, language: keyof typeof NOT_APPROVED = "en") {
  await fakeTripServer(page, { admin: { language, role: "super", permissions: [...ADMIN.permissions, "finance.read", "finance.edit", "approval.decide"] } });
  let now: Record<string, unknown> = item;
  const pressed: string[] = [];
  await page.route(`${API}/api/v1/admin/payments/second-approval`, (route) => json(route, 200, { on: true, maxMinor: { SEK: 200000 }, defaults: { on: true, maxMinor: { SEK: 200000 } } }));
  await page.route((url) => url.pathname.startsWith("/api/v1/admin/approvals"), (route) => {
    const req = route.request();
    if (req.method() === "OPTIONS") return route.fulfill({ status: 204, headers: CORS });
    const url = new URL(req.url());
    if (req.method() === "POST") {
      pressed.push(url.pathname.split("/").pop()!);
      now = { ...now, ...decided };
      return json(route, 200, now);
    }
    return json(route, 200, { items: now.status === url.searchParams.get("status") ? [now] : [] });
  });
  await page.goto("/");
  await page.locator('input[type="email"]').fill("owner@movera.se");
  await page.locator('input[type="password"]').fill("correct-horse");
  await page.locator('button[type="submit"]').click();
  await expect(page.locator('input[type="password"]')).toHaveCount(0);
  await page.goto("/payments?tab=rules");
  const box = page.getByTestId("approvals-queue");
  await expect(box).toBeVisible();
  return { box, pressed };
}

for (const reason of ["payout_changed", "run_changed"] as const) {
  test(`Approve, and the server rejects it (${reason}): the page says so, never Approved, and the request no longer waits`, async ({ page }) => {
    const { box, pressed } = await queue(page, { ...request(reason), status: "pending_approval", requestedBy: "A2" }, rejectedBy(reason));
    await box.getByRole("button", { name: "Approve", exact: true }).click();
    await expect(box.getByRole("status")).toHaveText(NOT_APPROVED.en);
    await expect(box.getByText("Approved.", { exact: true })).toHaveCount(0);
    await expect(box.getByTestId("approval-row")).toHaveCount(0);
    expect(pressed).toEqual(["approve"]);
  });
  test(`the requester reads why (${reason}): the server's sentence, without its code`, async ({ page }) => {
    const { box } = await queue(page, { ...request(reason), requestedBy: ADMIN.adminId, ...rejectedBy(reason) }, {});
    const line = box.getByTestId("approval-mine-closed");
    await expect(line).toContainText(`Rejected \u00b7 ${WHY[reason]}`);
    await expect(line).not.toContainText(reason);
  });
}

for (const [language, approve] of [["sv", "Godk\u00e4nn"], ["fr", "Approuver"]] as const) test(`${language}: the same answer in the admin's language`, async ({ page }) => {
  const { box } = await queue(page, { ...request("payout_changed"), status: "pending_approval", requestedBy: "A2" }, rejectedBy("payout_changed"), language);
  await box.getByRole("button", { name: approve, exact: true }).click();
  await expect(box.getByRole("status")).toHaveText(NOT_APPROVED[language]);
});

test("Approve, and the server approves it: Approved, as before", async ({ page }) => {
  const { box } = await queue(page, { ...request("payout_changed"), status: "pending_approval", requestedBy: "A2" }, { status: "approved", decidedBy: "A1" });
  await box.getByRole("button", { name: "Approve", exact: true }).click();
  await expect(box.getByRole("status")).toHaveText("Approved.");
});

test("Reject says Rejected, and a colleague's own note is shown as written", async ({ page }) => {
  const { box, pressed } = await queue(page, { ...request("payout_changed"), status: "pending_approval", requestedBy: "A2" }, { status: "rejected", decidedBy: "A1", decisionNote: "no" });
  await box.getByRole("button", { name: "Reject", exact: true }).click();
  await expect(box.getByRole("status")).toHaveText("Rejected.");
  expect(pressed).toEqual(["reject"]);
});
