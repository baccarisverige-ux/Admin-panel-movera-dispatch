import { expect, test, type Page, type Route } from "@playwright/test";
import { ADMIN, API, fakeTripServer, signIn } from "./live-fake";

/** The Approvals page (owner 25 Dec): menu line with the number, list, history, window. Shapes: contract 0.18.320. */
const CORS = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "GET,POST,PUT,DELETE,OPTIONS", "access-control-expose-headers": "*" };
const json = (route: Route, status: number, body: unknown) => route.fulfill({ status, headers: { ...CORS, "content-type": "application/json" }, body: JSON.stringify(body) });
const SEK = (kr: number) => ({ amountMinor: kr * 100, currency: "SEK" });
const row = (approvalId: string, action: string, amount: number, extra: Record<string, unknown> = {}) => ({ approvalId, action, targetType: "trip", targetId: "T2001", status: "pending_approval", requestedBy: "A2", requestedByName: "Sara", requestedAt: "2026-12-25T09:00:00Z", amount: SEK(amount), ...extra });
type Row = ReturnType<typeof row> & Record<string, unknown>;

const WAITING: Row[] = [
  row("AP1", "trip.refund", 2500, { targetType: "refund", reason: "Price too high. A standard car came.", reasonCode: "goodwill" }),
  row("AP2", "money.payout_run", 48200, { targetType: "payout", targetId: "SE:2026-12-21", country: "SE", periodStart: "2026-12-14T07:00:00Z", periodEnd: "2026-12-21T07:00:00Z", run: { count: 5, total: [SEK(48200)] } }),
  row("AP3", "money.payout_adjustment", 2500, { targetType: "driver", targetId: "D1001", person: { type: "driver", id: "D1001", firstName: "Karim" }, moneyDirection: "taken" }),
  row("AP4", "money.driver_bonus", 2200, { requestedBy: ADMIN.adminId }),
];
const DONE: Row[] = [
  row("H1", "trip.refund", 2600, { status: "rejected", decidedBy: "A3", decidedByName: "Erik", decidedAt: "2026-12-24T12:05:00Z", closedBy: "admin", decisionNote: "The price is right." }),
  row("H2", "money.payout_create", 2400, { status: "expired", expiresAt: "2026-12-24T21:15:00Z" }),
  row("H3", "money.payout_run", 45900, { status: "rejected", decidedByName: "Erik", decidedAt: "2026-12-21T09:40:00Z", closedBy: "changed", decisionNote: "run_changed: changed" }),
];
const RIDE = { tripId: "T2001", at: "2026-12-24T18:00:00Z", status: "completed", pickupAddress: "Sergels torg 1", dropoffAddress: "Drottninggatan 5", price: SEK(2900), paidByRider: SEK(2900), paymentMethod: "cash", refunded: SEK(0) };

async function server(page: Page, { waiting = WAITING, done = DONE, details = true, changed = false, permissions = [...ADMIN.permissions, "approval.decide"] as string[], language = "en" } = {}) {
  await page.setViewportSize({ width: 1440, height: 900 });
  await fakeTripServer(page, { admin: { permissions, language } });
  const say = <T extends Row>(item: T): T => (language === "fr" ? { ...item, ...(item.reason ? { reason: "Prix trop élevé. Une voiture standard est venue." } : {}), ...(item.decisionNote === "The price is right." ? { decisionNote: "Le prix est juste." } : {}) } : item);
  let open = waiting.map(say);
  let closed = done.map(say);
  const posts: Array<{ path: string; body: unknown; key?: string }> = [];
  await page.route(`${API}/api/v1/admin/approvals**`, async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    if (req.method() === "OPTIONS") return route.fulfill({ status: 204, headers: CORS });
    const [, id, decision] = /approvals\/([^/]+)(?:\/(approve|reject))?$/.exec(url.pathname) ?? [];
    if (id && decision) {
      posts.push({ path: url.pathname, body: req.postDataJSON(), key: req.headers()["idempotency-key"] });
      const it = open.find((o) => o.approvalId === id)!;
      const ended = { ...it, status: decision === "approve" && !changed ? "approved" : "rejected", decidedByName: "Nora", decidedAt: "2026-12-25T10:00:00Z", closedBy: changed ? "changed" : "admin" } as Row;
      open = open.filter((o) => o !== it);
      closed = [ended, ...closed];
      return json(route, 200, ended);
    }
    if (id) {
      const it = [...open, ...closed].find((o) => o.approvalId === id);
      if (!details || !it) return json(route, 404, { code: "not_found", message: "Not found", requestId: "r", retryable: false, ...(details ? { reason: "approval_not_found" } : {}) });
      const run = it.action === "money.payout_run";
      return json(route, 200, {
        approval: it,
        ...(run ? { payouts: { items: it.status === "pending_approval" ? [{ payoutId: "P1", driverId: "D1", driverFirstName: "Karim", rides: 41, amount: SEK(12400), status: "pending" }] : [], total: [SEK(48200)], complete: it.status === "pending_approval" } } : { person: { type: "rider", id: "R501", firstName: "Anna" }, ride: RIDE, payer: "movera" }),
        earlier: { items: run ? [] : [row("E1", "trip.refund", 300, { status: "approved" })], more: false },
      });
    }
    const wanted = url.searchParams.getAll("status");
    if (wanted.includes("pending_approval")) return json(route, 200, { items: open, nextCursor: null });
    return url.searchParams.get("cursor") ? json(route, 200, { items: closed.slice(2), nextCursor: null }) : json(route, 200, { items: closed.slice(0, 2), nextCursor: closed.length > 2 ? "c1" : null });
  });
  await signIn(page, language === "fr" ? "Tableau de bord" : "Dashboard");
  return { posts };
}
const menuLine = (page: Page) => page.locator('nav.nav a[href^="/approvals"]');
const waitingRow = (page: Page, name: string) => page.getByTestId("approvals-waiting").getByRole("listitem").filter({ hasText: name });

test("the menu line carries the number of waiting requests; at zero there is no number", async ({ page }) => {
  await server(page);
  await expect(menuLine(page).getByTestId("menu-count")).toHaveText("4");
  await menuLine(page).click();
  await expect(page.getByRole("heading", { name: "Approvals", exact: true }).first()).toBeVisible();
  await expect(page.getByTestId("approvals-waiting").getByRole("listitem")).toHaveCount(4);
});

test("nothing waits: no number, and the page says so", async ({ page }) => {
  await server(page, { waiting: [], done: [] });
  await page.goto("/approvals");
  await expect(page.getByText("Nothing waits.")).toBeVisible();
  await expect(menuLine(page)).toBeVisible();
  await expect(menuLine(page).getByTestId("menu-count")).toHaveCount(0);
});

test("the list: + or − before each sum, no buttons on your own request; approve is one touch", async ({ page }) => {
  const { posts } = await server(page);
  await page.goto("/approvals");
  await expect(waitingRow(page, "Payout adjustment")).toContainText(/−2.500,00.kr/);
  await expect(waitingRow(page, "Trip refund")).toContainText(/\+2.500,00.kr/);
  await expect(waitingRow(page, "Weekly payout run")).toContainText("5 driver payouts · Sweden");
  await expect(waitingRow(page, "Payout adjustment")).toContainText("Karim");
  const own = waitingRow(page, "Driver bonus on a trip");
  await expect(own).toContainText("A second admin must approve. You asked for this change.");
  await expect(own.getByRole("button", { name: "Approve" })).toHaveCount(0);
  await waitingRow(page, "Trip refund").getByRole("button", { name: "Approve" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Approved." })).toBeVisible();
  await expect(page.getByTestId("approvals-waiting").getByRole("listitem")).toHaveCount(3);
  await expect(menuLine(page).getByTestId("menu-count")).toHaveText("3");
  await expect(page.getByTestId("approvals-history").getByRole("listitem").first()).toContainText("Approved by Nora");
  expect(posts).toHaveLength(1);
  expect(posts[0]!.path).toMatch(/AP1\/approve$/);
  expect(posts[0]!.key).toBeTruthy();
});

test("a touch opens the window with the details; refuse works there", async ({ page }) => {
  const { posts } = await server(page);
  await page.goto("/approvals");
  await waitingRow(page, "Trip refund").getByTestId("approval-open").click();
  const box = page.getByRole("dialog", { name: "Trip refund" });
  for (const text of ["Anna", "Sergels torg 1 → Drottninggatan 5", "Pay in car", "Goodwill: Movera pays", "chooses where the money goes", "Price too high. A standard car came.", "Earlier requests, same person"]) await expect(box).toContainText(text);
  await expect(box.getByTestId("line-refunded")).toContainText("None");
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/approvals-window-en.png` });
  await box.getByRole("button", { name: "Reject" }).click();
  await box.getByLabel("Reason for the refusal").fill("The price is right.");
  await box.getByRole("button", { name: "Reject" }).click();
  await expect(box).toHaveCount(0);
  await expect(page.getByRole("status").filter({ hasText: "Rejected." })).toBeVisible();
  expect(posts.map((p) => p.path.split("/").at(-1))).toEqual(["reject"]);
  expect(posts[0]!.body).toEqual({ note: "The price is right." });
});

test("refuse in the list: the first touch opens the reason and sends nothing; it may stay empty", async ({ page }) => {
  const { posts } = await server(page);
  await page.goto("/approvals");
  const refund = waitingRow(page, "Trip refund");
  await expect(refund.getByRole("textbox")).toHaveCount(0);
  await refund.getByRole("button", { name: "Reject" }).click();
  await expect(refund.getByLabel("Reason for the refusal")).toBeFocused();
  await expect(page.getByRole("textbox", { name: "Reason for the refusal" })).toHaveCount(1);
  expect(posts).toHaveLength(0);
  await refund.getByRole("button", { name: "Reject" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Rejected." })).toBeVisible();
  expect(posts.map((p) => p.body)).toEqual([{}]);
});

test("the weekly run: the payouts when the list is whole, else only count and total", async ({ page }) => {
  await server(page);
  await page.goto("/approvals");
  await waitingRow(page, "Weekly payout run").getByTestId("approval-open").click();
  const box = page.getByRole("dialog", { name: "Weekly payout run" });
  await expect(box).toContainText("Karim");
  await expect(box).toContainText("41 trips");
  await expect(box).toContainText(/Dec.* – .*Dec.* · Sweden/);
  await expect(box).not.toContainText("Who pays");
  await page.keyboard.press("Escape");
  await page.getByTestId("approvals-history").getByRole("button", { name: "Load more" }).click();
  const old = page.getByTestId("approvals-history").getByRole("listitem").filter({ hasText: "Weekly payout run" });
  await expect(old).toContainText("The list has changed since the request: nothing was paid.");
  await expect(old).not.toContainText("run_changed");
  await old.getByTestId("approval-open").click();
  await expect(box).toContainText("Total");
  await expect(box).not.toContainText("Karim");
  await expect(box.getByRole("button", { name: "Approve" })).toHaveCount(0);
});

test("the history: who refused, when and why; the window has no buttons", async ({ page }) => {
  await server(page);
  await page.goto("/approvals");
  const first = page.getByTestId("approvals-history").getByRole("listitem").first();
  await expect(first).toContainText("Rejected by Erik");
  await expect(first).toContainText("The price is right.");
  await first.getByTestId("approval-open").click();
  const box = page.getByRole("dialog", { name: "Trip refund" });
  await expect(box).toContainText("Reason for the refusal");
  await expect(box).not.toContainText("If you approve");
  await expect(box.getByRole("button", { name: "Reject" })).toHaveCount(0);
});

test("an older server without the details: the window shows what the row has, without an error", async ({ page }) => {
  await server(page, { details: false });
  await page.goto("/approvals");
  await waitingRow(page, "Trip refund").getByTestId("approval-open").click();
  const box = page.getByRole("dialog", { name: "Trip refund" });
  await expect(box).toContainText("Price too high. A standard car came.");
  await expect(box).toContainText("T2001");
  await expect(box.getByRole("alert")).toHaveCount(0);
  await expect(box).not.toContainText("Refunded");
  await expect(box.getByRole("button", { name: "Approve" })).toBeEnabled();
});

test("approved, but the list had changed: the page does not say approved", async ({ page }) => {
  await server(page, { changed: true });
  await page.goto("/approvals");
  await waitingRow(page, "Weekly payout run").getByRole("button", { name: "Approve" }).click();
  await expect(page.getByRole("status").filter({ hasText: "nothing was paid" })).toBeVisible();
  await expect(page.getByRole("status").filter({ hasText: "Approved." })).toHaveCount(0);
});

test("an admin who can only ask sees his own request and the reason of a refusal, and no buttons", async ({ page }) => {
  await server(page, { permissions: ["overview.read", "trips.read", "trips.intervene"], waiting: [WAITING[3]!], done: [{ ...DONE[0]!, requestedBy: ADMIN.adminId }] });
  await menuLine(page).click();
  await expect(page.getByTestId("approvals-waiting")).toContainText("A second admin must approve. You asked for this change.");
  await expect(page.getByTestId("approvals-history")).toContainText("The price is right.");
  await expect(page.getByRole("button", { name: "Approve" })).toHaveCount(0);
});

test("on a phone nothing is wider than the screen", async ({ page }) => {
  await server(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/approvals");
  await expect(page.getByTestId("approvals-waiting").getByRole("listitem")).toHaveCount(4);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/approvals-phone-en.png`, fullPage: true });
});

/** Pictures of the real page on a phone, in French: SHOTS=<folder>. */
test.describe("pictures", () => {
  test.use({ deviceScaleFactor: 2 });
  test("the page in French on a phone", async ({ page }) => {
    await server(page, { language: "fr" });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/approvals");
    await expect(page.getByRole("heading", { name: "Approbations" }).first()).toBeVisible();
    await expect(page.getByText("4 en attente d’un second administrateur")).toBeVisible();
    const shot = async (name: string, fullPage = false) => {
      await page.evaluate(() => { if (!document.querySelector(".modal.open")) window.scrollTo(0, 0); });
      if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}-phone-fr.png`, fullPage }); };
    await expect(waitingRow(page, "Versement hebdomadaire")).toContainText("5 versements");
    await expect(page.getByTestId("approvals-history").getByRole("button", { name: "Charger plus" })).toBeVisible();
    await shot("list-and-history", true);
    await page.getByTestId("approvals-history").getByRole("button", { name: "Charger plus" }).click();
    await expect(page.getByTestId("approvals-history")).toContainText("La liste a changé depuis la demande : rien n’a été payé.");
    await shot("history-more", true);
    const refund = waitingRow(page, "Remboursement de course");
    await refund.getByRole("button", { name: "Refuser" }).click();
    await expect(refund.getByLabel("Motif du refus")).toBeVisible();
    await shot("refuse-open");
    await refund.getByTestId("approval-open").click();
    const box = page.getByRole("dialog");
    await expect(box).toContainText("Le passager est remboursé de");
    await shot("window-waiting");
    await box.getByRole("button", { name: "Fermer" }).click();
    await page.getByTestId("approvals-history").getByTestId("approval-open").first().click();
    await expect(box).toContainText("Refusé par");
    await shot("window-finished");
  });
});
