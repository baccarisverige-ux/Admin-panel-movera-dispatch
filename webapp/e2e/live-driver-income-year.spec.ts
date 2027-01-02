import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { moneyAdmin, refusal, serve } from "./live-money-fake";

/**
 * Finance › Driver income (year) (contract driverIncomeYear, DAC7): what the accountant gets. Every amount is the
 * server's, under the right column, from the year down to one trip; the reads and the CSV ask for exactly the period
 * and the detail chosen, in the country of the top bar. The clock stands in June 2027, so the year shown first is
 * 2026.
 */
const ZERO = { amountMinor: 0, currency: "SEK" };
const totals = (rides: number, grossFares: number, netEarnings: number, more: Record<string, number> = {}) => ({
  rides, ...Object.fromEntries(["tips", "bonuses", "adjustments", "pickupPay", "feeShare", "moveraCommission", "moveraFees", "cashCollectedByDriver", "paidOutByMovera"].map((field) => [field, { ...ZERO, amountMinor: more[field] ?? 0 }])),
  grossFares: { ...ZERO, amountMinor: grossFares }, netEarnings: { ...ZERO, amountMinor: netEarnings },
  ...(more["moveraCredit"] === undefined ? {} : { moveraCredit: { ...ZERO, amountMinor: more["moveraCredit"] } }),
});
const YEAR = totals(3, 125_050, 98_765, { moveraCredit: 1_500, moveraCommission: 25_010, moveraFees: 300, tips: 2_000, bonuses: 4_000, adjustments: -1_275, pickupPay: 700, feeShare: 800, cashCollectedByDriver: 60_000, paidOutByMovera: 38_765 });
/** The same totals in the order of the columns: Rides, Fares, Earnings, Movera promotion, Cleaning fees, … */
const YEAR_TEXT = ["3", "1 250,50 kr", "987,65 kr", "15,00 kr", "0,00 kr", "250,10 kr", "3,00 kr", "20,00 kr", "40,00 kr", "-12,75 kr", "7,00 kr", "8,00 kr", "600,00 kr", "387,65 kr"];
const taxi = { kind: "company", payeeId: "F1", name: "Söder Taxi AB", orgNumber: "556000-0001", address: "Ringvägen 1, Stockholm", country: "SE", currency: "SEK", bank: null, driverIds: ["D1000", "D1001"] };
const QUARTERS = [1, 2, 3, 4].map((quarter) => ({ quarter, ...(quarter === 2 ? totals(3, 125_050, 98_765) : totals(0, 0, 0)) }));
const DAY = { day: "2026-05-04", ...totals(2, 80_050, 60_000) };
const TRIPS = [
  { localTime: "2026-05-04T08:15", lineKind: "trip", tripId: "T2001", zoneId: "Z001", paymentMethod: "cash", ...totals(1, 50_050, 40_000) },
  { localTime: "2026-05-04T17:40", lineKind: "credit", tripId: null, zoneId: null, paymentMethod: null, ...totals(0, 0, 20_000, { bonuses: 20_000 }) },
];
const page1 = (detail: string) => {
  const days = [{ ...DAY, ...(detail === "trips" ? { trips: TRIPS } : {}) }];
  const months = [{ month: "2026-05", ...totals(3, 125_050, 98_765), ...(detail === "month" ? {} : { days }) }];
  return { ...taxi, ...YEAR, partial: true, quarters: QUARTERS, ...(detail === "quarter" ? {} : { months }) };
};
const SOLO = { ...taxi, kind: "driver", payeeId: "D7", name: "", orgNumber: null, driverIds: ["D7"], ...totals(1, 10_000, 8_000), quarters: QUARTERS };

async function open(page: Page) {
  await moneyAdmin(page, ["finance.read"]);
  const reads = await serve(page, "/admin/finance/driver-income", (call) => {
    const query = new URLSearchParams(call.query);
    const detail = query.get("detail")!;
    return { body: { year: Number(query.get("year")), detail, items: query.get("cursor") ? [SOLO] : [page1(detail)], nextCursor: query.get("cursor") || query.get("payeeId") ? null : "c2", generatedAt: "2027-06-15T10:00:00Z" } };
  });
  await page.goto("/driver-income");
  await expect(page.getByTestId("driver-income-payees")).toBeVisible();
  return reads;
}
const line = (page: Page, table: string, name: string) => page.getByTestId(table).getByRole("row").filter({ has: page.getByRole("rowheader", { name }) }).getByRole("cell");
/** The label's text runs on into its options, so the filter is found by the start of the label. */
const filter = (page: Page, label: string) => page.locator(".di-controls label").filter({ hasText: new RegExp(`^${label}`) }).locator("select");
const choose = (page: Page, label: string, value: string) => filter(page, label).selectOption(value);

test("last year first: every amount under its own column, a deduction with its minus, the rest on Load more", async ({ page }) => {
  const reads = await open(page);
  await expect(filter(page, "Year")).toHaveValue("2026");
  const heads = page.getByTestId("driver-income-payees").getByRole("columnheader");
  await expect(heads).toHaveText([/^Payee$/, /^Rides/, /^Fares/, /^Earnings/, /^Movera promotion/, /^Cleaning fees/, /^Movera commission/, /^Movera fee share/, /^Tips/, /^Bonuses/, /^Pay changes/, /^Pickup pay/, /^Fee share/, /^Cash in the car/, /^Paid out/]);
  await expect(line(page, "driver-income-payees", "Söder Taxi AB")).toHaveText(YEAR_TEXT);
  await expect(page.getByRole("rowheader", { name: "Söder Taxi AB" })).toContainText("Company · 556000-0001 · 2 drivers · Only your zones");
  await page.getByRole("button", { name: "Load more" }).click();
  await expect(line(page, "driver-income-payees", "D7").nth(1)).toHaveText("100,00 kr");
  await expect(page.getByRole("button", { name: "Load more" })).toHaveCount(0);
  expect(reads.map((call) => call.query)).toEqual(["year=2026&detail=quarter&country=SE&limit=50", "year=2026&detail=quarter&country=SE&cursor=c2&limit=50"]);
});

test("one payee: the quarters and the year's total; another year starts again from the list", async ({ page }) => {
  const reads = await open(page);
  await page.getByRole("button", { name: "Söder Taxi AB" }).click();
  const payee = page.getByTestId("driver-income-payee");
  await expect(payee).toContainText("Company · 556000-0001 · Ringvägen 1, Stockholm · SE · SEK");
  await expect(line(page, "driver-income-months", "Q2").nth(2)).toHaveText("987,65 kr");
  await expect(line(page, "driver-income-months", "Q3").nth(2)).toHaveText("0,00 kr");
  await expect(line(page, "driver-income-months", "Total 2026")).toHaveText(YEAR_TEXT);
  await choose(page, "Year", "2025");
  await expect(payee).toHaveCount(0);
  await expect(page.getByTestId("driver-income-payees")).toBeVisible();
  expect(reads.map((call) => call.query)).toEqual(["year=2026&detail=quarter&country=SE&limit=50", "year=2025&detail=quarter&country=SE&limit=50"]);
});

test("down to one trip: month, day, trip, and only the opened payee's trips are read", async ({ page }) => {
  const reads = await open(page);
  await choose(page, "Details", "trips");
  await page.getByRole("button", { name: "Söder Taxi AB" }).click();
  await page.getByRole("button", { name: "2026-05", exact: true }).click();
  await expect(line(page, "driver-income-days", "2026-05-04").nth(1)).toHaveText("800,50 kr");
  await expect(line(page, "driver-income-days", "Total 2026-05").nth(1)).toHaveText("1 250,50 kr");
  await page.getByRole("button", { name: "2026-05-04" }).click();
  const trips = page.getByTestId("driver-income-trips").getByRole("row");
  await expect(trips.nth(1).getByRole("rowheader")).toHaveText("08:15 · T2001 · Pay in car · Z001");
  await expect(trips.nth(1).getByRole("cell").nth(1)).toHaveText("500,50 kr");
  await expect(trips.nth(2).getByRole("rowheader")).toContainText("17:40 · Bonus campaign");
  await expect(trips.nth(2).getByRole("cell").nth(2)).toHaveText("200,00 kr");
  await expect(line(page, "driver-income-trips", "Total 2026-05-04").nth(2)).toHaveText("600,00 kr");
  expect(reads.map((call) => call.query)).toEqual([
    "year=2026&detail=quarter&country=SE&limit=50",
    "year=2026&detail=day&country=SE&limit=50",
    "year=2026&detail=trips&month=2026-05&payeeId=F1&country=SE",
  ]);
  await page.getByRole("button", { name: "Back to the days" }).click();
  await page.getByRole("button", { name: "Back to the months" }).click();
  await page.getByRole("button", { name: "Back to all payees" }).click();
  await expect(page.getByTestId("driver-income-payees")).toBeVisible();
});

test("the accountant's file: the period and the detail chosen, the server's bytes, and all trips only with a month", async ({ page }) => {
  await open(page);
  const text = "payee;fares\nSöder Taxi AB;1250.50\n";
  const files = await serve(page, "/admin/finance/driver-income.csv", () => ({ text, type: "text/csv; charset=utf-8" }));
  const button = page.getByRole("button", { name: "Download CSV for accountant" });
  const take = async () => {
    const [file] = await Promise.all([page.waitForEvent("download"), button.click()]);
    expect(readFileSync(await file.path(), "utf8")).toBe(text);
    return file.suggestedFilename();
  };
  expect(await take()).toBe("movera-driver-income-2026-quarter.csv");
  await choose(page, "Details", "trips");
  await expect(page.getByTestId("driver-income-payees")).toBeVisible();
  await button.click();
  await expect(page.getByRole("alert")).toContainText("Pick a month or open a payee to see all trips.");
  expect(files).toHaveLength(1);
  await choose(page, "Month", "2026-05");
  await expect(page.getByTestId("driver-income-payees")).toBeVisible();
  expect(await take()).toBe("movera-driver-income-2026-05-trips.csv");
  await expect(page.getByRole("alert")).toHaveCount(0);
  expect(files.map((call) => call.query)).toEqual(["year=2026&detail=quarter&country=SE", "year=2026&detail=trips&month=2026-05&country=SE"]);
});

test("too much for one page, a refused file and an empty year each say so, never an empty report", async ({ page }) => {
  await moneyAdmin(page, ["finance.read"]);
  let answer = refusal(400, "invalid_request", "income_detail_too_big");
  await serve(page, "/admin/finance/driver-income", () => answer);
  await serve(page, "/admin/finance/driver-income.csv", () => refusal(403, "forbidden"));
  await page.goto("/driver-income");
  await expect(page.getByRole("alert")).toContainText("Too many trips to show at once. Pick a month.");
  await expect(page.getByTestId("driver-income-empty")).toHaveCount(0);
  answer = { body: { year: 2026, detail: "quarter", items: [], nextCursor: null, generatedAt: "2027-06-15T10:00:00Z" } };
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByTestId("driver-income-empty")).toHaveText("No earnings in this year.");
  await page.getByRole("button", { name: "Download CSV for accountant" }).click();
  await expect(page.getByRole("alert")).toContainText("Your role cannot do that.");
});

test("all trips of an opened payee, without a month: the accountant's file is asked for that payee only", async ({ page }) => {
  await open(page);
  const files = await serve(page, "/admin/finance/driver-income.csv", () => ({ text: "payee;fares\n", type: "text/csv; charset=utf-8" }));
  await choose(page, "Details", "trips");
  await page.getByRole("button", { name: "Söder Taxi AB" }).click();
  await expect(page.getByTestId("driver-income-payee")).toBeVisible();
  const [file] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Download CSV for accountant" }).click()]);
  expect(file.suggestedFilename()).toBe("movera-driver-income-2026-trips.csv");
  expect(files.map((call) => call.query)).toEqual(["year=2026&detail=trips&payeeId=F1&country=SE"]);
});

test("a payee with two currencies is two rows, and each opens its own amounts", async ({ page }) => {
  await moneyAdmin(page, ["finance.read"]);
  const inEuro = (row: object) => JSON.parse(JSON.stringify(row).replaceAll('"SEK"', '"EUR"').replaceAll("98765", "4321")) as object;
  await serve(page, "/admin/finance/driver-income", () => ({ body: { year: 2026, detail: "quarter", items: [page1("quarter"), inEuro(page1("quarter"))], nextCursor: null, generatedAt: "2027-06-15T10:00:00Z" } }));
  await page.goto("/driver-income");
  const payee = page.getByTestId("driver-income-payee");
  for (const [nth, currency, earnings] of [[1, "EUR", /^43,21\s€$/], [0, "SEK", /^987,65\skr$/]] as const) {
    await page.getByRole("button", { name: "Söder Taxi AB" }).nth(nth).click();
    await expect(payee).toContainText(`· ${currency}`);
    await expect(line(page, "driver-income-months", "Total 2026").nth(2)).toHaveText(earnings);
    await page.getByRole("button", { name: "Back to all payees" }).click();
  }
});

test("a line that is a payout is called Paid out, never a bonus", async ({ page }) => {
  await moneyAdmin(page, ["finance.read"]);
  const payout = { localTime: "2026-05-04T12:00", lineKind: "payout", tripId: null, zoneId: null, paymentMethod: null, ...totals(0, 0, 0, { paidOutByMovera: 38_765 }) };
  await serve(page, "/admin/finance/driver-income", (call) => {
    const row = page1(new URLSearchParams(call.query).get("detail")!);
    const months = "months" in row ? row.months!.map((m) => ({ ...m, ...("days" in m ? { days: m.days!.map((d) => ({ ...d, trips: [payout] })) } : {}) })) : undefined;
    return { body: { year: 2026, detail: "trips", items: [{ ...row, ...(months ? { months } : {}) }], nextCursor: null, generatedAt: "2027-06-15T10:00:00Z" } };
  });
  await page.goto("/driver-income");
  await choose(page, "Details", "trips");
  for (const name of ["Söder Taxi AB", "2026-05", "2026-05-04"]) await page.getByRole("button", { name, exact: true }).click();
  const paid = page.getByTestId("driver-income-trips").getByRole("row").nth(1);
  await expect(paid.getByRole("rowheader")).toHaveText(/^12:00 · Paid out/);
  await expect(paid.getByRole("cell").last()).toHaveText("387,65 kr");
});

test("the trips of a payee with two currencies are those of the opened currency", async ({ page }) => {
  await moneyAdmin(page, ["finance.read"]);
  const inEuro = (row: object) => JSON.parse(JSON.stringify(row).replaceAll('"SEK"', '"EUR"').replaceAll("40000", "4321")) as object;
  await serve(page, "/admin/finance/driver-income", (call) => {
    const row = page1(new URLSearchParams(call.query).get("detail")!);
    return { body: { year: 2026, detail: "trips", items: [row, inEuro(row)], nextCursor: null, generatedAt: "2027-06-15T10:00:00Z" } };
  });
  await page.goto("/driver-income");
  await choose(page, "Details", "trips");
  for (const [nth, earnings] of [[1, /^43,21\s€$/], [0, /^400,00\skr$/]] as const) {
    await page.getByRole("button", { name: "Söder Taxi AB" }).nth(nth).click();
    for (const name of ["2026-05", "2026-05-04"]) await page.getByRole("button", { name, exact: true }).click();
    await expect(line(page, "driver-income-trips", "T2001").nth(2)).toHaveText(earnings);
    for (const name of ["Back to the days", "Back to the months", "Back to all payees"]) await page.getByRole("button", { name }).click();
  }
});
