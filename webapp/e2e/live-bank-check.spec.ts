import { expect, test, type Page, type Route } from "@playwright/test";
import { ADMIN, API, DRIVER, FLEET, PAYOUTS, fakeTripServer, signIn } from "./live-fake";

/**
 * The driver's bank in the admin (contract.json#driverBankDetails; owner 2026-12-26, pictures bank-step-1 to 3), against a
 * stand-in server: "Open" handles only the statement (Mark clear), "Bank details" compares it with what the driver typed
 * and decides the bank. Every name and number is made up.
 */
const CORS = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*" };
const IBAN = "FR76 3000 6000 0112 3456 7890 189";
const SHOTS = process.env.PW_SHOTS;
if (SHOTS) test.use({ deviceScaleFactor: 2 });
type Json = Record<string, unknown>;
const PAPER = `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="420"><rect width="640" height="420" fill="#fff"/><g font-family="Arial"><text x="30" y="50" font-size="26" font-weight="700">Relevé d'identité bancaire</text><text x="30" y="90" font-size="16" fill="#777">Example bank</text><text x="30" y="150" font-size="16">Titulaire du compte</text><text x="30" y="176" font-size="20" font-weight="700">Karim Exemple</text><text x="30" y="226" font-size="16">IBAN</text><text x="30" y="252" font-size="20" font-weight="700">${IBAN}</text></g></svg>`;

type Start = { statement?: "in_review" | "clear" | "rejected" | "approved" | null; renewal?: "in_review" | "clear"; typed?: boolean; state?: string; rights?: string[]; decide?: (route: Route, state: Bank) => Promise<void> | null; person?: boolean; pending?: boolean };
type Bank = { statement: string | null; renewal: string | null; typed: boolean; state: string; bankId: string; sent: { path: string; body: Json }[]; reads: number };

async function fake(page: Page, start: Start = {}) {
  const typed = start.typed ?? true;
  const bank: Bank = { statement: start.statement === undefined ? "in_review" : start.statement, renewal: start.renewal ?? null, typed, state: start.state ?? (typed ? "in_review" : "none"), bankId: "BK1", sent: [], reads: 0 };
  const others = ["company_registration", "vtc_register_certificate", "rc_pro_insurance"];
  const view = () => ({
    ...DRIVER, driverId: "D3001", firstName: "Karim", lastName: "Exemple", country: "FR", cityId: "paris", zoneIds: ["FR-PC"], accountStatus: start.pending ? "pending" : "active", fleet: start.person ? undefined : { fleetId: "F3", name: "Exemple VTC", role: "owner", status: "approved", linkedAt: "2026-10-20T10:00:00Z" }, accountType: start.person ? "driver" : "fleet",
    requiredDocuments: [], requiredFleetDocuments: start.person ? [] : [...others, "bank_statement"],
    documents: [...(start.person ? [] : others.map((type, i) => ({ documentId: `C${i}`, type, status: "approved", expiresAt: "2028-05-01T00:00:00Z" }))), ...(bank.statement ? [{ documentId: "B1", type: "bank_statement", status: bank.statement }] : []), ...(bank.renewal ? [{ documentId: "B2", type: "bank_statement", status: bank.renewal, renewalOf: "B1" }] : [])],
    bankReview: { state: bank.state, ...(bank.typed ? { last4: "0189" } : {}) }, version: 3,
  });
  await fakeTripServer(page, { drivers: [view() as unknown as typeof DRIVER], fleets: [{ ...FLEET, fleetId: "F3", name: "Exemple VTC", country: "FR", cityId: "paris", ownerDriverId: "D3001", ownerName: "Karim Exemple" }], admin: { permissions: start.rights ?? [...ADMIN.permissions, "drivers.read", "documents.approve"] } });
  await page.route(`${API}/api/v1/admin/**`, async (route) => {
    const request = route.request();
    const p = new URL(request.url()).pathname.replace("/api/v1", "");
    if (request.method() === "OPTIONS") return route.fallback();
    const json = (status: number, body: unknown) => route.fulfill({ status, headers: { ...CORS, "content-type": "application/json" }, body: JSON.stringify(body) });
    if (p === "/admin/drivers" && request.method() === "GET") return json(200, { items: [view()], nextCursor: null });
    if (p === "/admin/drivers/D3001") return json(200, view());
    if (/^\/admin\/documents\/B[12]\/file$/.test(p)) return route.fulfill({ status: 200, headers: { ...CORS, "content-type": "image/svg+xml" }, body: PAPER });
    if (p === "/admin/drivers/D3001/bank-details/review") {
      bank.reads += 1;
      const newest = bank.renewal ? { documentId: "B2", status: bank.renewal, version: 5 } : bank.statement ? { documentId: "B1", status: bank.statement, version: 3 } : null;
      return json(200, { statement: newest, bank: bank.typed ? { bankId: bank.bankId, holderName: "Karim Exemple", iban: { iban: IBAN.replaceAll(" ", "") } } : null, state: bank.state });
    }
    const review = /^\/admin\/documents\/(B[12])\/review$/.exec(p);
    if (review || p === "/admin/drivers/D3001/bank/review") {
      const body = request.postDataJSON() as Json;
      bank.sent.push({ path: p, body });
      const own = start.decide?.(route, bank);
      if (own) return own;
      if (review) { if (review[1] === "B2") bank.renewal = String(body["decision"]); else bank.statement = String(body["decision"]); }
      else { bank.state = String(body["decision"]); if (bank.state === "approved") bank.statement = "approved"; }
      return json(200, { documentId: "B1", ownerId: "D3001", type: "bank_statement", status: bank.statement, version: 4 });
    }
    return route.fallback();
  });
  await page.setViewportSize({ width: 1440, height: 1000 });
  await signIn(page);
  return bank;
}
const row = (page: Page) => page.locator('[data-document-type="bank_statement"]');
const windowOf = (page: Page) => page.getByRole("dialog", { name: "Bank details", exact: true });
const documents = (page: Page) => page.goto("/drivers/D3001?tab=documents&country=FR");
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const shot = async (page: Page, name: string) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png` }); };

test("bank row: In review, with Open and Bank details and no decision of its own", async ({ page }) => {
  await fake(page);
  await documents(page);
  await expect(row(page)).toContainText("In review");
  await expect(row(page).getByRole("button")).toHaveText(["Open", "Bank details"]);
  await expect(page.getByText("3 of 4 approved")).toBeVisible();
  await shot(page, "step-1");
});

test("Open: only the statement; Mark clear leaves the bank not approved", async ({ page }) => {
  const bank = await fake(page);
  await documents(page);
  await row(page).getByRole("button", { name: "Open", exact: true }).click();
  const open = page.getByRole("dialog").last();
  await expect(open.locator("img")).toBeVisible();
  await expect(open.locator(".actions").getByRole("button")).toHaveText(["Mark clear", "Reject"]);
  await expect(open).not.toContainText("Typed by the driver");
  await shot(page, "step-2");
  await button(page, "Mark clear").click();
  await page.getByRole("dialog").last().getByRole("button", { name: "Mark clear", exact: true }).click();
  await expect(row(page)).toContainText("Clear, not approved");
  expect(bank.sent).toEqual([{ path: "/admin/documents/B1/review", body: { decision: "clear" } }]);
  expect(bank.reads).toBe(0);
  await expect(page.getByText("3 of 4 approved")).toBeVisible();
  await shot(page, "step-2-after");
});

test("Open, Reject: a note is needed and stays in the admin", async ({ page }) => {
  const bank = await fake(page);
  await documents(page);
  await row(page).getByRole("button", { name: "Open", exact: true }).click();
  await button(page, "Reject").click();
  const ask = page.getByRole("dialog").last();
  await expect(ask).toContainText("The note stays in the admin. The driver does not see it.");
  await expect(ask).not.toContainText("The driver sees the note");
  await expect(ask.getByRole("button", { name: "Reject", exact: true })).toBeDisabled();
  await ask.getByRole("textbox").first().fill("Cut off");
  await ask.getByRole("button", { name: "Reject", exact: true }).click();
  await expect(row(page)).toContainText("Rejected");
  expect(bank.sent).toEqual([{ path: "/admin/documents/B1/review", body: { decision: "rejected", note: "Cut off" } }]);
});

test("Open after Mark clear keeps only Reject; after the bank is approved it has no buttons", async ({ page }) => {
  await fake(page, { statement: "clear" });
  await documents(page);
  await row(page).getByRole("button", { name: "Open", exact: true }).click();
  await expect(page.getByRole("dialog").last().locator(".actions").getByRole("button")).toHaveText(["Reject"]);
});

test("an approved bank: the row says Approved, Open and Bank details have no decision", async ({ page }) => {
  await fake(page, { statement: "approved", state: "approved" });
  await documents(page);
  await expect(row(page)).toContainText("Approved");
  await row(page).getByRole("button", { name: "Open", exact: true }).click();
  await expect(page.getByRole("dialog").last().locator("img")).toBeVisible();
  await expect(page.getByRole("dialog").last().locator(".actions")).toHaveCount(0);
  await page.keyboard.press("Escape");
  await row(page).getByRole("button", { name: "Bank details" }).click();
  await expect(windowOf(page)).toContainText(IBAN);
  await expect(windowOf(page).getByRole("button", { name: "Approve", exact: true })).toBeDisabled();
});

test("Bank details: the statement beside what the driver typed; Approve names both", async ({ page }) => {
  const bank = await fake(page, { statement: "clear" });
  await documents(page);
  await row(page).getByRole("button", { name: "Bank details" }).click();
  const sides = windowOf(page).locator("figure");
  await expect(sides.nth(0)).toContainText("Bank statement · Clear");
  await expect(sides.nth(0).locator("img")).toBeVisible();
  await expect(sides.nth(1)).toContainText("Typed by the driver");
  await expect(sides.nth(1)).toContainText("Karim Exemple");
  await expect(sides.nth(1)).toContainText(IBAN);
  // The whole number is readable: nothing sticks out of its half of the window.
  expect(await sides.nth(1).evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
  await shot(page, "step-3");
  await windowOf(page).getByRole("button", { name: "Approve", exact: true }).click();
  expect(bank.sent).toEqual([]);
  await page.getByRole("dialog").last().getByRole("button", { name: "Approve", exact: true }).click();
  await expect(row(page)).toContainText("Approved");
  await expect(windowOf(page)).toHaveCount(0);
  expect(bank.sent).toEqual([{ path: "/admin/drivers/D3001/bank/review", body: { decision: "approved", documentId: "B1", documentVersion: 3, bankId: "BK1" } }]);
  expect(bank.reads).toBe(1);
});

test("Bank details, Reject: the note is needed and stays in the admin", async ({ page }) => {
  const bank = await fake(page, { statement: "clear" });
  await documents(page);
  await row(page).getByRole("button", { name: "Bank details" }).click();
  await windowOf(page).getByRole("button", { name: "Reject", exact: true }).click();
  const ask = page.getByRole("dialog").last();
  await expect(ask).toContainText("The note stays in the admin. The driver does not see it.");
  await expect(ask.getByRole("button", { name: "Reject", exact: true })).toBeDisabled();
  await ask.getByRole("textbox").first().fill("Another name");
  await ask.getByRole("button", { name: "Reject", exact: true }).click();
  await expect(row(page)).toContainText("Rejected");
  expect(bank.sent[0]?.body).toEqual({ decision: "rejected", note: "Another name", documentId: "B1", documentVersion: 3, bankId: "BK1" });
});

for (const [name, start, says] of [
  ["the driver typed nothing", { statement: "clear", typed: false }, "Missing bank details"],
  ["no statement was sent", { statement: null }, "Missing bank statement"],
  ["the statement is not clear yet", { statement: "in_review" }, "Bank statement · In review"],
  ["the statement was rejected", { statement: "rejected" }, "Bank statement · Rejected"],
] as const) test(`Bank details is locked: ${name}`, async ({ page }) => {
  await fake(page, start);
  await documents(page);
  await row(page).getByRole("button", { name: "Bank details" }).click();
  await expect(windowOf(page)).toContainText(says);
  await expect(windowOf(page).getByRole("button", { name: "Approve", exact: true })).toBeDisabled();
  await expect(windowOf(page).getByRole("button", { name: "Reject", exact: true })).toBeDisabled();
  await shot(page, `locked-${says.replaceAll(/[^a-z]+/gi, "-").toLowerCase()}`);
});

test("details typed without a statement: the row is there with Missing and Bank details", async ({ page }) => {
  await fake(page, { statement: null, person: true });
  await documents(page);
  await expect(row(page)).toContainText("Missing");
  await expect(row(page).getByRole("button")).toHaveText(["Bank details"]);
});

test("a new file on an older statement: Mark clear is for the new file, and nothing says the old one stays valid", async ({ page }) => {
  const bank = await fake(page, { statement: "clear", renewal: "in_review" });
  await documents(page);
  await expect(row(page)).toContainText("In review");
  await expect(page.getByTestId("renewal-row")).not.toContainText("stays valid");
  await row(page).getByRole("button", { name: "Compare and review" }).click();
  await page.getByRole("dialog").last().getByRole("button", { name: "Mark clear", exact: true }).click();
  await page.getByRole("dialog").last().getByRole("button", { name: "Mark clear", exact: true }).click();
  await expect(row(page)).toContainText("Clear, not approved");
  expect(bank.sent).toEqual([{ path: "/admin/documents/B2/review", body: { decision: "clear" } }]);
});

test("the bank changed while it was checked: nothing is decided, the window says so and shows the new one", async ({ page }) => {
  let once = true;
  const bank = await fake(page, { statement: "clear", decide: (route, state) => {
    if (!once) return null;
    once = false;
    state.bankId = "BK2";
    return route.fulfill({ status: 409, headers: { ...CORS, "content-type": "application/json" }, body: JSON.stringify({ code: "conflict", message: "Changed.", requestId: "r", retryable: false, reason: "bank_changed" }) });
  } });
  await documents(page);
  await row(page).getByRole("button", { name: "Bank details" }).click();
  await windowOf(page).getByRole("button", { name: "Approve", exact: true }).click();
  await page.getByRole("dialog").last().getByRole("button", { name: "Approve", exact: true }).click();
  await expect(windowOf(page)).toContainText("The driver changed the bank or the statement. Check again.");
  await expect.poll(() => bank.reads).toBe(2);
  await windowOf(page).getByRole("button", { name: "Approve", exact: true }).click();
  await page.getByRole("dialog").last().getByRole("button", { name: "Approve", exact: true }).click();
  await expect(row(page)).toContainText("Approved");
  expect(bank.sent.map((one) => one.body["bankId"])).toEqual(["BK1", "BK2"]);
});

test("the full number is only in the open window: read once, gone when it closes, in no storage", async ({ page }) => {
  const bank = await fake(page, { statement: "clear" });
  await documents(page);
  await expect(row(page)).toBeVisible();
  expect(bank.reads).toBe(0);
  await row(page).getByRole("button", { name: "Bank details" }).click();
  await expect(windowOf(page)).toContainText(IBAN);
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await page.keyboard.press("Escape");
  await expect(page.locator("body")).not.toContainText(IBAN);
  expect(bank.reads).toBe(1);
  expect(await page.evaluate(() => JSON.stringify({ ...localStorage, ...sessionStorage }))).not.toContain("7890189");
});

test("without the right to check papers there is no Bank details", async ({ page }) => {
  const bank = await fake(page, { statement: "clear", rights: ["overview.read", "drivers.read", "zones.read"] });
  await documents(page);
  await expect(row(page)).toContainText("Clear, not approved");
  await expect(row(page).getByRole("button")).toHaveCount(0);
  expect(bank.reads).toBe(0);
});

test("Earnings: the bank's state and the same button, no decision and no note field", async ({ page }) => {
  await fake(page, { statement: "clear" });
  await page.goto("/drivers/D3001?tab=earnings&country=FR");
  await expect(page.getByTestId("live-bank-status")).toHaveText("Clear, not approved");
  await expect(page.getByTestId("bank-note")).toHaveCount(0);
  await expect(button(page, "Approved")).toHaveCount(0);
  await expect(button(page, "Rejected")).toHaveCount(0);
  await shot(page, "earnings");
  await button(page, "Bank details").click();
  await expect(windowOf(page)).toContainText(IBAN);
});

for (const [name, path] of [["Onboarding", "/onboarding?country=FR"], ["the fleet owner's page", "/fleets/D3001?tab=documents&country=FR"]] as const) test(`${name} has the same row, with no decision of its own`, async ({ page }) => {
  await fake(page, { statement: "clear", pending: true });
  await page.goto(path);
  await expect(row(page)).toContainText("Clear, not approved");
  await expect(row(page).getByRole("button")).toHaveText(["Open", "Bank details"]);
});

test("phone: the window fits, one part under the other", async ({ page }) => {
  await fake(page, { statement: "clear" });
  await documents(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await row(page).getByRole("button", { name: "Bank details" }).click();
  await expect(windowOf(page)).toContainText(IBAN);
  await page.waitForTimeout(500);
  expect(await windowOf(page).evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
  await shot(page, "phone");
});

test("Payouts: the card shows the bank's state and last 4, and the server's refusal has its sentence", async ({ page }) => {
  await fakeTripServer(page, { admin: { permissions: [...ADMIN.permissions, "finance.edit"] }, payouts: [{ ...PAYOUTS[0]!, bankReview: { state: "in_review", last4: "0189" } }, { ...PAYOUTS[0]!, payoutId: "PY2", bankReview: { state: "approved", last4: "7466" } }, { ...PAYOUTS[0]!, payoutId: "PY3", bankReview: { state: "none" } }, { ...PAYOUTS[0]!, payoutId: "PY4" }] as unknown as typeof PAYOUTS });
  await page.route("**/api/v1/admin/payouts/*/paid", (route) => (route.request().method() === "OPTIONS" ? route.fallback() : route.fulfill({ status: 409, headers: { ...CORS, "content-type": "application/json" }, body: JSON.stringify({ code: "conflict", message: "Not approved.", requestId: "r", retryable: false, reason: "bank_not_approved" }) })));
  await page.setViewportSize({ width: 1440, height: 1000 });
  await signIn(page);
  await page.goto("/payouts");
  const line = page.getByTestId("payout-bank");
  await expect(line).toHaveText("Bank details: •••• 0189 · In review");
  await page.getByTestId("live-payout-detail").getByRole("button", { name: "Mark as paid" }).click();
  await expect(page.getByTestId("payout-paid-error")).toHaveText("The driver's bank is not approved. This payout cannot be paid yet.");
  if (SHOTS) await page.getByTestId("live-payout-detail").screenshot({ path: `${SHOTS}/payout.png` });
  for (const [id, text] of [["PY2", "Bank details: •••• 7466 · Approved"], ["PY3", "Bank details: Missing"], ["PY4", "Bank details: Not connected yet"]] as const) {
    await page.locator(`tr[data-payout=${id}]`).click();
    await expect(line).toHaveText(text);
  }
});
