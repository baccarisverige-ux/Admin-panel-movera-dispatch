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

/** An approval of several amounts carries them as `run` (contract.json#adminApproval.partB): they stand where the one amount stood. */
const ROW = {
  en: { hand: "Payout made by hand", week: "Weekly payout run", of: (n: number) => `${n} payouts` },
  sv: { hand: "Manuell utbetalning", week: "Veckans utbetalningsk\u00f6rning", of: (n: number) => `${n} utbetalningar` },
  fr: { hand: "Paiement manuel", week: "Versement hebdomadaire", of: (n: number) => `${n} paiements` },
} as const;
const EUR = (amountMinor: number) => ({ amountMinor, currency: "EUR" });
const plain = async (text: Promise<string | null>) => ((await text) ?? "").replace(/[\u00a0\u202f]/g, " ");
const EURO = "2,00 \u20ac", KRONA = "450,00 kr";
const rowsOf = (language: keyof typeof ROW) => {
  const { hand, week, of } = ROW[language];
  const waiting = { ...request("payout_changed"), status: "pending_approval", requestedBy: "A2" };
  return [
    ["by hand, euro first", { ...waiting, amount: EUR(200), run: { count: 2, total: [EUR(200), SEK(45_000)] } }, `${hand} \u00b7 ${of(2)}: ${EURO} + ${KRONA}`],
    ["by hand, kronor first", { ...waiting, amount: EUR(200), run: { count: 2, total: [SEK(45_000), EUR(200)] } }, `${hand} \u00b7 ${of(2)}: ${KRONA} + ${EURO}`],
    ["a weekly run", { ...waiting, action: "money.payout_run", amount: SEK(45_000), run: { count: 3, total: [SEK(45_000)] } }, `${week} \u00b7 ${of(3)}: ${KRONA}`],
    ["a run without a total yet", { ...waiting, action: "money.payout_run", amount: SEK(45_000), run: { count: 3, total: [] } }, `${week} \u00b7 ${KRONA}`],
    ["by hand, one amount", { ...waiting, amount: SEK(45_000) }, `${hand} \u00b7 ${KRONA}`],
  ] as const;
};
for (const language of ["en", "sv", "fr"] as const) for (const [name, item, start] of rowsOf(language)) test(`${language}, ${name}: the amounts stand after the name, all of them and each once`, async ({ page }) => {
  const { box } = await queue(page, item, {}, language);
  const row = box.getByTestId("approval-row");
  await expect(row).toBeVisible();
  const text = await plain(row.textContent());
  expect(text.startsWith(`${start} \u00b7 SE:2026-12-14 \u00b7 `), `${text} starts with ${start}`).toBe(true);
  expect(text.split(KRONA).length - 1, "the krona amount is said once").toBe(1);
});

test("the requester's line of a request with several amounts shows them all too", async ({ page }) => {
  const { box } = await queue(page, { ...request("payout_changed"), requestedBy: ADMIN.adminId, ...rejectedBy("payout_changed"), amount: EUR(200), run: { count: 2, total: [EUR(200), SEK(45_000)] } }, {});
  const line = box.getByTestId("approval-mine-closed");
  await expect(line).toBeVisible();
  expect(await plain(line.textContent())).toBe(`Payout made by hand \u00b7 2 payouts: ${EURO} + ${KRONA} \u00b7 Rejected \u00b7 ${WHY.payout_changed}`);
});

const FEE = { approvalId: "apr_1", action: "trip.refund", targetType: "trip", targetId: "T9", requestedAt: "2026-12-17T09:00:00Z", amount: SEK(20_000) };
const ENDED = { status: "rejected", decidedBy: "A1", decidedAt: "2026-12-17T10:00:00Z", decisionNote: "refund_changed: fee_payment T9 amount 20000 to 15000" };
for (const language of ["en", "sv", "fr"] as const) test(`${language}: a waiting refund whose payment changed: who asked reads the one sentence, not the server's line`, async ({ page }) => {
  const { box } = await queue(page, { ...FEE, requestedBy: ADMIN.adminId, ...ENDED }, {}, language);
  const line = box.getByTestId("approval-mine-closed");
  await expect(line).toContainText(NOT_APPROVED[language]);
  await expect(line).not.toContainText(/refund_changed|fee_payment|20000|Reason:/);
});
test("Approve, and the server ends the refund because its payment changed: the page says so, never Approved", async ({ page }) => {
  const { box } = await queue(page, { ...FEE, status: "pending_approval", requestedBy: "A2" }, ENDED);
  await box.getByRole("button", { name: "Approve", exact: true }).click();
  await expect(box.getByRole("status")).toHaveText(NOT_APPROVED.en);
  await expect(box.getByTestId("approval-row")).toHaveCount(0);
});
