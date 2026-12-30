import { expect, test, type Page, type Route } from "@playwright/test";
import { defaultDoc } from "../src/drivers/onboardingSettings";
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

type Start = { statement?: "in_review" | "clear" | "rejected" | "approved" | null; renewal?: "in_review"; typed?: boolean; decided?: "approved" | "refused"; rights?: string[]; decide?: (route: Route, state: Bank) => Promise<void> | null; person?: boolean; oldDate?: boolean; pending?: boolean };
type Bank = { statement: string | null; renewal: string | null; typed: boolean; decided: string | null; bankId: string; sent: { path: string; body: Json }[]; reads: number };

async function fake(page: Page, start: Start = {}) {
  const typed = start.typed ?? true;
  const bank: Bank = { statement: start.statement === undefined ? "in_review" : start.statement, renewal: start.renewal ?? null, typed, decided: start.decided ?? null, bankId: "BK1", sent: [], reads: 0 };
  const others = ["company_registration", "vtc_register_certificate", "rc_pro_insurance"];
  // contract.json#driverBankDetails.review (0.18.332): the bank's state and its newest statement; a clear statement is stored as an approved document.
  const newest = () => bank.renewal ?? bank.statement ?? "none";
  const state = () => (newest() === "rejected" ? "refused" : bank.decided ?? (!bank.typed ? "none" : newest() === "none" ? "statement_missing" : "in_review"));
  const view = () => ({
    ...DRIVER, driverId: "D3001", firstName: "Karim", lastName: "Exemple", country: "FR", cityId: "paris", zoneIds: ["FR-PC"], accountStatus: start.pending ? "pending" : "active", fleet: start.person ? undefined : { fleetId: "F3", name: "Exemple VTC", role: "owner", status: "approved", linkedAt: "2026-10-20T10:00:00Z" }, accountType: start.person ? "driver" : "fleet",
    requiredDocuments: [], requiredFleetDocuments: start.person ? [] : [...others, "bank_statement"],
    documents: [...(start.person ? [] : others.map((type, i) => ({ documentId: `C${i}`, type, status: "approved", expiresAt: "2028-05-01T00:00:00Z" }))), ...(bank.statement ? [{ documentId: "B1", type: "bank_statement", status: bank.statement === "clear" ? "approved" : bank.statement, ...(start.oldDate ? { expiresAt: "2027-03-01T00:00:00Z" } : {}) }] : []), ...(bank.renewal ? [{ documentId: "B2", type: "bank_statement", status: bank.renewal, renewalOf: "B1" }] : [])],
    bankReview: { state: state(), statement: newest(), ...(bank.typed ? { last4: "0189" } : {}) }, version: 3,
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
      const file = bank.renewal ? { documentId: "B2", status: bank.renewal, version: 5 } : bank.statement ? { documentId: "B1", status: bank.statement, version: 3 } : null;
      return json(200, { statement: file, bank: bank.typed ? { bankId: bank.bankId, kind: "iban", changedAt: "2026-12-24T10:00:00Z", holderName: "Karim Exemple", iban: { iban: IBAN.replaceAll(" ", "") } } : null, state: state() });
    }
    const review = /^\/admin\/documents\/(B[12])\/review$/.exec(p);
    if (review || p === "/admin/drivers/D3001/bank/review") {
      const body = request.postDataJSON() as Json;
      bank.sent.push({ path: p, body });
      const own = start.decide?.(route, bank);
      if (own) return own;
      if (review) { bank.statement = String(body["decision"]); bank.renewal = null; }
      else { bank.decided = body["decision"] === "approved" ? "approved" : "refused"; if (bank.decided === "approved") bank.statement = "approved"; }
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
  await shot(page, "step-2-after");
});

test("a bank statement never expires: no Expires and no date, in the row, in Open and in Mark clear, whatever the country's settings list", async ({ page }) => {
  await fake(page, { oldDate: true });
  await page.route(`${API}/api/v1/admin/config/onboarding**`, (route) => {
    if (route.request().method() !== "GET") return route.fallback();
    const country = (new URL(route.request().url()).searchParams.get("country") ?? "FR") as "SE" | "FR";
    return route.fulfill({ status: 200, headers: { ...CORS, "content-type": "application/json" }, body: JSON.stringify({ doc: "onboarding", country, version: 1, liveVersion: 1, document: { ...defaultDoc(country), expiringTypes: ["rc_pro_insurance", "bank_statement"] } }) });
  });
  await documents(page);
  await expect(page.locator('[data-document-type="rc_pro_insurance"]')).toContainText("Expires");
  await expect(row(page)).toContainText("In review");
  await expect(row(page)).not.toContainText("Expires");
  await expect(row(page).locator("td").nth(2)).toHaveText("—");
  await row(page).getByRole("button", { name: "Open", exact: true }).click();
  const open = page.getByRole("dialog").last();
  await expect(open.locator("img")).toBeVisible();
  await expect(open).not.toContainText(/expir|valid until/i);
  await expect(open.locator("input")).toHaveCount(0);
  await button(page, "Mark clear").click();
  const confirm = page.getByRole("dialog").last();
  await expect(confirm.getByRole("button", { name: "Mark clear", exact: true })).toBeEnabled();
  await expect(page.getByTestId("expires-at")).toHaveCount(0);
  await expect(confirm.locator("input[type=date]")).toHaveCount(0);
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
  await fake(page, { statement: "approved", decided: "approved" });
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
  // A bank is decided once: after that both buttons are locked until the driver sends something new.
  await row(page).getByRole("button", { name: "Bank details" }).click();
  await expect(windowOf(page)).toContainText(IBAN);
  await expect(windowOf(page).getByRole("button", { name: "Approve", exact: true })).toBeDisabled();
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

test("a driver without a company: the paper is a Bank statement, not a company's, and never Extra", async ({ page }) => {
  await fake(page, { person: true });
  await documents(page);
  await expect(row(page).locator("td").first()).toHaveText("Bank statement");
  await row(page).getByRole("button", { name: "Open", exact: true }).click();
  await expect(page.getByRole("dialog", { name: "Bank statement" })).toBeVisible();
  await button(page, "Mark clear").click();
  const confirm = page.getByRole("dialog").last();
  await expect(confirm).toContainText("Bank statement.");
  await confirm.getByRole("button", { name: "Mark clear", exact: true }).click();
  await expect(row(page)).toContainText("Clear, not approved");
  await row(page).getByRole("button", { name: "Bank details" }).click();
  await expect(windowOf(page).locator("img")).toHaveAttribute("alt", "Bank statement");
  await expect(page.locator("body")).not.toContainText("Company bank");
  await page.goto("/drivers/D3001?tab=overview&country=FR");
  await expect(page.getByRole("tab", { name: "Overview" })).toHaveAttribute("aria-selected", "true");
  await page.waitForTimeout(1500);
  await expect(page.locator("body")).not.toContainText("Company bank");
});

test("a company owner's paper keeps its name, without Extra", async ({ page }) => {
  await fake(page);
  await documents(page);
  await expect(row(page).locator("td").first()).toHaveText("Company bank details (RIB)");
  await row(page).getByRole("button", { name: "Open", exact: true }).click();
  await expect(page.getByRole("dialog", { name: "Company bank details (RIB)" })).toBeVisible();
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

for (const [reason, says] of [["bank_changed", "The driver changed the bank or the statement. Check again."], ["bank_already_decided", "This bank is already approved or rejected."]] as const) test(`${reason}: nothing is decided, the window says so and reads again`, async ({ page }) => {
  let once = true;
  const bank = await fake(page, { statement: "clear", decide: (route, state) => {
    if (!once) return null;
    once = false;
    state.bankId = "BK2";
    return route.fulfill({ status: 409, headers: { ...CORS, "content-type": "application/json" }, body: JSON.stringify({ code: "conflict", message: "Changed.", requestId: "r", retryable: false, reason }) });
  } });
  await documents(page);
  await row(page).getByRole("button", { name: "Bank details" }).click();
  await windowOf(page).getByRole("button", { name: "Approve", exact: true }).click();
  await page.getByRole("dialog").last().getByRole("button", { name: "Approve", exact: true }).click();
  await expect(windowOf(page)).toContainText(says);
  await expect.poll(() => bank.reads).toBe(2);
  await windowOf(page).getByRole("button", { name: "Approve", exact: true }).click();
  await page.getByRole("dialog").last().getByRole("button", { name: "Approve", exact: true }).click();
  await expect(row(page)).toContainText("Approved");
  expect(bank.sent.map((one) => one.body["bankId"])).toEqual(["BK1", "BK2"]);
});

test("Mark clear is refused when the file was not opened: the Open window says so, nothing is clear, and after opening it is", async ({ page }) => {
  // The stand-in server keeps which statement files were opened (GET .../file); its first opening is "missed".
  const opened = new Set<string>();
  let first = true;
  const bank = await fake(page, { decide: (route) => {
    const id = /\/admin\/documents\/(B[12])\/review$/.exec(new URL(route.request().url()).pathname)?.[1];
    if (!id || opened.has(id)) return null;
    return route.fulfill({ status: 409, headers: { ...CORS, "content-type": "application/json" }, body: JSON.stringify({ code: "conflict", message: "Open the file before you approve it.", requestId: "r", retryable: false, reason: "not_opened" }) });
  } });
  await page.route(`${API}/api/v1/admin/documents/*/file`, (route) => {
    const id = /\/documents\/(B[12])\/file$/.exec(new URL(route.request().url()).pathname)?.[1];
    if (id && !first) opened.add(id);
    first = false;
    return route.fallback();
  });
  await documents(page);
  await row(page).getByRole("button", { name: "Open", exact: true }).click();
  await expect(page.getByRole("dialog").last().locator("img")).toBeVisible();
  await button(page, "Mark clear").click();
  await page.getByRole("dialog").last().getByRole("button", { name: "Mark clear", exact: true }).click();
  await expect(page.getByText("Open the file before you approve it.")).toBeVisible();
  expect(bank.statement).toBe("in_review");
  await page.getByRole("dialog").last().getByRole("button", { name: "Cancel", exact: true }).click();
  await page.getByRole("dialog").last().getByRole("button", { name: "Close" }).click();
  await expect(row(page)).toContainText("In review");
  await row(page).getByRole("button", { name: "Open", exact: true }).click();
  await expect(page.getByRole("dialog").last().locator("img")).toBeVisible();
  await expect.poll(() => opened.has("B1")).toBe(true);
  await button(page, "Mark clear").click();
  await page.getByRole("dialog").last().getByRole("button", { name: "Mark clear", exact: true }).click();
  await expect(row(page)).toContainText("Clear, not approved");
  expect(bank.sent.map((one) => one.path)).toEqual(["/admin/documents/B1/review", "/admin/documents/B1/review"]);
});

test("Bank details: when the driver sent a new file, the window says so and shows the new file", async ({ page }) => {
  let once = true;
  let files = 0;
  const bank = await fake(page, { statement: "clear", decide: (route) => {
    if (!once) return null;
    once = false;
    return route.fulfill({ status: 409, headers: { ...CORS, "content-type": "application/json" }, body: JSON.stringify({ code: "version_mismatch", message: "The driver sent a new file after you opened it. Open it again before you approve.", requestId: "r", retryable: false, projection: { documentId: "B1", ownerId: "D3001", type: "bank_statement", status: "in_review", version: 4 } }) });
  } });
  await page.route(`${API}/api/v1/admin/documents/B1/file`, (route) => { files += 1; return route.fallback(); });
  await documents(page);
  await row(page).getByRole("button", { name: "Bank details" }).click();
  await expect(windowOf(page).locator("img")).toBeVisible();
  await windowOf(page).getByRole("button", { name: "Approve", exact: true }).click();
  await page.getByRole("dialog").last().getByRole("button", { name: "Approve", exact: true }).click();
  await expect(windowOf(page)).toContainText("The driver sent a new file after you opened this one. Open the new file, then approve.");
  await expect.poll(() => bank.reads).toBe(2);
  await expect.poll(() => files).toBe(2);
  expect(bank.decided).toBeNull();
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

test("Onboarding on live data: nothing there approves a bank by itself", async ({ page }) => {
  await fake(page, { statement: "clear", pending: true });
  await page.goto("/onboarding?country=FR");
  await expect(row(page)).toBeVisible();
  await expect(page.getByRole("region", { name: "Bank verification" })).toHaveCount(0);
  await expect(page.locator('[data-command="admin.driver.bankReview"]')).toHaveCount(0);
  await expect(row(page).getByRole("button", { name: "Bank details", exact: true })).toBeVisible();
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

const PAYOUT = { ...PAYOUTS[0]!, amount: { amountMinor: 42000, currency: "SEK" } };
async function payouts(page: Page, list: object[]) {
  await fakeTripServer(page, { admin: { permissions: [...ADMIN.permissions, "finance.edit"] }, payouts: list as unknown as typeof PAYOUTS });
  await page.route("**/api/v1/admin/payouts/*/paid", (route) => (route.request().method() === "OPTIONS" ? route.fallback() : route.fulfill({ status: 409, headers: { ...CORS, "content-type": "application/json" }, body: JSON.stringify({ code: "conflict", message: "Not approved.", requestId: "r", retryable: false, reason: "bank_not_approved" }) })));
  await page.setViewportSize({ width: 1440, height: 1000 });
  await signIn(page);
  await page.goto("/payouts");
  const detail = page.getByTestId("live-payout-detail");
  return { detail, line: page.getByTestId("payout-bank"), pay: detail.getByRole("button", { name: "Mark as paid" }), pick: (id: string) => page.locator(`tr[data-payout=${id}]`).click() };
}
const NOT_YET = "The bank is not approved. This payout cannot be paid yet.";

test("Payouts: without an approved bank there is no Mark as paid, and the card says why", async ({ page }) => {
  const { detail, line, pay, pick } = await payouts(page, [
    { ...PAYOUT, bankReview: { state: "in_review", statement: "clear", last4: "0189" } },
    { ...PAYOUT, payoutId: "PY2", bankReview: { state: "approved", statement: "approved", last4: "7466" } },
    { ...PAYOUT, payoutId: "PY3", bankReview: { state: "none", statement: "none" } },
    { ...PAYOUT, payoutId: "PY4", bankReview: { state: "refused", statement: "rejected", last4: "0189" } },
    { ...PAYOUT, payoutId: "PY5", payee: { kind: "company", fleetId: "F1", name: "Taxi Nord AB" }, bankReview: { state: "statement_missing", statement: "none", last4: "1111" } },
  ]);
  for (const [id, text, may] of [["PY1", "Bank details: •••• 0189 · Clear, not approved", false], ["PY2", "Bank details: •••• 7466 · Approved", true], ["PY3", "Bank details: Missing", false], ["PY4", "Bank details: •••• 0189 · Rejected", false], ["PY5", "Bank details: •••• 1111 · Missing", false]] as const) {
    await pick(id);
    await expect(line).toHaveText(text);
    await expect(pay).toHaveCount(may ? 1 : 0);
    await expect(detail.getByText(NOT_YET)).toHaveCount(may ? 0 : 1);
    await expect(page.getByTestId("payout-paid-reason")).toHaveCount(0);
    if (id === "PY1" && SHOTS) await detail.screenshot({ path: `${SHOTS}/payout.png` });
  }
});

// v0.18.343 (contract.json#priceDisplay.payoutSummary.markPaidBelowZero): Mark as paid is hidden on a payout below 0 only;
// a payout of exactly 0 is not below 0 and keeps it (no bank stop either: nothing is sent).
const BELOW_ZERO_NOTE = 'This driver owes Movera on this payout. Use "Driver paid Movera" with the amount received.';
test("Payouts: the server's refusal has its sentence; an older server and a payout of 0 keep the button; below 0 has the note and no button", async ({ page }) => {
  const { detail, line, pay, pick } = await payouts(page, [{ ...PAYOUT }, { ...PAYOUT, payoutId: "PY2", amount: { amountMinor: -5000, currency: "SEK" }, bankReview: { state: "none", statement: "none" } }, { ...PAYOUT, payoutId: "PY3", amount: { amountMinor: 0, currency: "SEK" }, bankReview: { state: "none", statement: "none" } }]);
  await pick("PY1");
  await expect(line).toHaveText("Bank details: Not connected yet");
  await pay.click();
  await expect(page.getByTestId("payout-paid-error")).toHaveText(NOT_YET);
  await expect(page.getByTestId("payout-bank-hold-ask")).toHaveCount(0);
  await pick("PY2");
  await expect(pay).toHaveCount(0);
  await expect(detail.getByTestId("payout-below-zero")).toHaveText(BELOW_ZERO_NOTE);
  await expect(detail.getByText(NOT_YET)).toHaveCount(0);
  await pick("PY3");
  await expect(pay).toHaveCount(1);
  await expect(detail.getByTestId("payout-below-zero")).toHaveCount(0);
  await expect(detail.getByText(NOT_YET)).toHaveCount(0);
});

/* The tab Banks inside Drivers (owner 2026-12-26, picture bank-list-2; contract.json#driverBankDetails.review.list). */
const LIST = [
  { driverId: "D3001", name: "Karim Exemple", country: "FR", state: "in_review", statement: "in_review", waitingSince: "2026-12-23T10:00:00Z", last4: "0189" },
  { driverId: "D3002", name: "Anna Exempel", country: "SE", state: "in_review", statement: "clear", waitingSince: "2026-12-24T10:00:00Z", last4: "7466" },
  { driverId: "D3003", name: "Bo Exempel", country: "SE", state: "in_review", statement: "in_review", waitingSince: "2026-12-26T10:00:00Z", last4: "1234" },
  { driverId: "D3004", name: "Eva Exempel", country: "SE", state: "refused", statement: "rejected", last4: "5555" },
  { driverId: "D3005", name: "Lars Exempel", country: "SE", state: "statement_missing", statement: "none", last4: "6666" },
  { driverId: "D3006", name: "Maja Exempel", country: "SE", state: "approved", statement: "approved", last4: "7777" },
];
async function banks(page: Page, start: Start & { answer?: number; empty?: boolean; more?: boolean; onlyStatement?: boolean } = {}) {
  const bank = await fake(page, { statement: "clear", ...start });
  const asked: URLSearchParams[] = [];
  await page.route(`${API}/api/v1/admin/bank-reviews**`, (route) => {
    if (route.request().method() === "OPTIONS") return route.fallback();
    const query = new URL(route.request().url()).searchParams;
    asked.push(query);
    const json = (status: number, body: unknown) => route.fulfill({ status, headers: { ...CORS, "content-type": "application/json" }, body: JSON.stringify(body) });
    if (start.answer) return json(start.answer, { code: start.answer === 404 ? "not_found" : "unavailable", message: "No.", requestId: "r", retryable: false });
    const all = start.empty ? [] : start.onlyStatement ? [{ driverId: "D3001", name: "Karim Exemple", country: "FR", state: "none", statement: "in_review" }] : LIST.map((one) => (one.driverId === "D3001" && bank.decided ? { ...one, state: bank.decided, waitingSince: undefined } : one));
    const of = (filter: string) => all.filter((one) => (filter === "all" ? true : filter === "waiting" ? one.state === "in_review" : filter === "not_approved" ? one.state !== "approved" : filter === "rejected" ? one.state === "refused" : one.state === "approved"));
    const picked = of(query.get("filter") ?? "waiting");
    const second = query.get("cursor") === "next";
    return json(200, { items: start.more ? (second ? picked.slice(1) : picked.slice(0, 1)) : picked, counts: { waiting: of("waiting").length, approved: of("approved").length, notApproved: of("not_approved").length, rejected: of("rejected").length, all: all.length }, nextCursor: start.more && !second ? "next" : null });
  });
  return { bank, asked, tab: page.getByRole("tab", { name: /Banks/ }), rows: page.getByTestId("bank-reviews-table").locator("tbody tr"), chip: (name: string) => page.getByRole("group", { name: "Banks" }).getByRole("button", { name, exact: true }) };
}

test("Drivers has the tab Banks with the number that waits; Waiting is chosen first", async ({ page }) => {
  const { tab, rows, chip, asked } = await banks(page);
  await page.goto("/drivers");
  await expect(tab).toHaveText(/Banks\s*3/);
  await tab.click();
  await expect(chip("Waiting")).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("group", { name: "Banks" }).getByRole("button")).toHaveText(["Waiting3", "Approved1", "Not approved5", "Rejected1", "All6"]);
  await expect(page.getByTestId("bank-reviews-table").locator("th")).toHaveText(["Driver", "Country", "Bank statement", "Waiting since", "Actions"]);
  await expect(rows).toHaveCount(3);
  await expect(rows.nth(0)).toContainText(/Karim Exemple.*France.*In review.*23 Dec 2026.*Bank details/);
  await expect(rows.nth(1).locator("td").nth(2)).toHaveText("Clear");
  expect(asked.every((query) => query.get("filter") === "waiting")).toBe(true);
  await shot(page, "banks");
});

test("Banks: each filter shows its own banks", async ({ page }) => {
  const { rows, chip } = await banks(page);
  await page.goto("/drivers?view=banks");
  for (const [name, count, first] of [["Approved", 1, "Maja Exempel"], ["Not approved", 5, "Karim Exemple"], ["Rejected", 1, "Eva Exempel"], ["All", 6, "Karim Exemple"], ["Waiting", 3, "Karim Exemple"]] as const) {
    await chip(name).click();
    await expect(chip(name)).toHaveAttribute("aria-pressed", "true");
    await expect(rows).toHaveCount(count);
    await expect(rows.first()).toContainText(first);
  }
});

test("Banks: the same window decides, then the list and its numbers are read again", async ({ page }) => {
  const { tab, rows, bank } = await banks(page);
  await page.goto("/drivers?view=banks");
  await rows.first().getByRole("button", { name: "Bank details", exact: true }).click();
  await windowOf(page).getByRole("button", { name: "Approve", exact: true }).click();
  await page.getByRole("dialog").last().getByRole("button", { name: "Approve", exact: true }).click();
  await expect(rows).toHaveCount(2);
  await expect(tab).toHaveText(/Banks\s*2/);
  expect(bank.sent).toHaveLength(1);
});

test("Banks: an empty list says so, and the next page is read on request", async ({ page }) => {
  await banks(page, { empty: true });
  await page.goto("/drivers?view=banks");
  await expect(page.getByText("No drivers match.")).toBeVisible();
  // Nobody waits: no number on the tab (owner 2026-12-26).
  await expect(page.getByRole("tab", { name: /Banks/ })).toHaveText(/^\s*Banks\s*$/);
});

test("Banks: a driver who sent only a statement stands under Not approved and All, not Waiting; the window says what is missing", async ({ page }) => {
  const { rows, chip, tab } = await banks(page, { person: true, typed: false, statement: "in_review", onlyStatement: true });
  await page.goto("/drivers?view=banks");
  await expect(page.getByText("No drivers match.")).toBeVisible();
  await expect(tab).toHaveText(/^\s*Banks\s*$/);
  for (const name of ["Not approved", "All"]) {
    await chip(name).click();
    await expect(rows).toHaveCount(1);
    await expect(rows.locator("td")).toHaveText(["Karim Exemple", "France", "In review", "—", "Bank details"]);
  }
  await rows.getByRole("button", { name: "Bank details", exact: true }).click();
  await expect(windowOf(page)).toContainText("Missing bank details");
  await expect(windowOf(page).getByRole("button", { name: "Approve", exact: true })).toBeDisabled();
  await expect(windowOf(page).getByRole("button", { name: "Reject", exact: true })).toBeDisabled();
});

test("Banks: Load more adds the next page", async ({ page }) => {
  const { rows } = await banks(page, { more: true });
  await page.goto("/drivers?view=banks");
  await expect(rows).toHaveCount(1);
  await page.getByRole("button", { name: "Load more" }).click();
  await expect(rows).toHaveCount(3);
});

test("Banks is not there on a server without the list, nor without the right to check papers", async ({ page }) => {
  const { tab, asked } = await banks(page, { answer: 404 });
  await page.goto("/drivers?view=banks");
  await expect(page.getByRole("tab", { name: "Drivers", exact: true })).toHaveAttribute("aria-selected", "true");
  await expect.poll(() => asked.length).toBeGreaterThan(0);
  await expect(tab).toHaveCount(0);
});

test("Banks without the right: no tab and no question to the server", async ({ page }) => {
  const { tab, asked } = await banks(page, { rights: ["overview.read", "drivers.read", "zones.read"] });
  await page.goto("/drivers?view=banks");
  await expect(page.getByRole("tab", { name: "Drivers", exact: true })).toBeVisible();
  await page.waitForTimeout(500);
  await expect(tab).toHaveCount(0);
  expect(asked).toEqual([]);
});

test("Banks: a failed read says so and offers Try again", async ({ page }) => {
  const { tab } = await banks(page, { answer: 503 });
  await page.goto("/drivers?view=banks");
  await expect(tab).toBeVisible();
  await expect(page.getByRole("button", { name: "Try again" }).first()).toBeVisible();
  await expect(tab).not.toHaveText(/\d/);
});
