import { expect, test } from "@playwright/test";
import { ADMIN, API, COMPLETED_TRIP, PAYOUTS, fakeSettings, fakeTripServer, signIn } from "./live-fake";

/**
 * v0.18.209 (contract.json#moveraCredit; Lane B job 1 step A-3; approved mockup Rules plan/mockups/lane-b-admin-ledger.png):
 * Payouts › Movera discount credit (ONE switch for the country picked at the top, default OFF, asks first) and the
 * Earnings ledger of the picked payout (full price, cash collected, Movera credit, driver earns; the week's balance).
 * Owner D6 (contract.json#moveraCredit.weeklyCap, .pairs): the weekly limit per driver in the same card, and Finance ›
 * Rider–driver pairs. Tax labels (contract.json#moveraCredit.labels): Movera's part reads "Movera promotion".
 * With the switch OFF and no credit data everything is as today (last test).
 * CREDIT_SHOTS=<dir> saves the review screenshots.
 */
const SHOTS = process.env.CREDIT_SHOTS;
const SEK = (amountMinor: number) => ({ amountMinor, currency: "SEK" });
const ALL = { admin: { permissions: [...ADMIN.permissions, "finance.edit", "settings.read", "settings.edit", "settings.publish"] } };

async function creditServer(page: Parameters<typeof fakeTripServer>[0]) {
  const trips = [
    { ...COMPLETED_TRIP, tripId: "48213", paymentMethod: "cash", fare: SEK(25000), driverEarnings: SEK(25000), moveraCredit: SEK(5000) },
    { ...COMPLETED_TRIP, tripId: "48207", paymentMethod: "cash", fare: SEK(18000), driverEarnings: SEK(18000) },
  ];
  const payout = { ...PAYOUTS[0]!, payoutId: "PY50", driverName: "A. Karlsson", amount: SEK(5000), status: "paid", paidAt: "2026-12-15T08:00:00Z", periodStart: "2026-12-07T23:00:00Z", periodEnd: "2026-12-14T23:00:00Z",
    lines: [{ code: "trips", amount: SEK(438000), count: 30 }, { code: "cash_collected", amount: SEK(-438000) }, { code: "movera_credit", amount: SEK(5000) }] };
  await fakeTripServer(page, { ...(ALL as object), trips, payouts: [payout] } as never);
  return fakeSettings(page);
}

test("the credit switch: OFF by default for the country at the top, asks first, saves only moveraCredit of that country", async ({ page }) => {
  const settings = await creditServer(page);
  await signIn(page);
  await page.goto("/payouts");
  const card = page.getByTestId("live-movera-credit");
  await expect(card).toContainText("Movera discount credit · Sweden");
  const toggle = card.getByTestId("movera-credit-switch");
  await expect(toggle).not.toBeChecked();
  await expect(card.getByTestId("movera-credit-pay-in-car")).toHaveText("Pay in car always works, whatever this switch says.");
  await expect(card.locator("select")).toHaveCount(0);
  if (SHOTS) await card.scrollIntoViewIfNeeded();
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/1-credit-switch-off.png` });
  await toggle.click();
  const dialog = page.getByTestId("movera-credit-dialog");
  await expect(dialog).toBeVisible();
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/2-credit-confirm.png` });
  await dialog.getByRole("button", { name: "Turn on" }).click();
  await expect(card.getByRole("status")).toHaveText("Movera discount credit is ON in Sweden.");
  await expect(toggle).toBeChecked();
  const doc = settings.docs.get("country_rules:standard-SE")!.document;
  expect(doc["moveraCredit"]).toEqual({ enabled: true });
  expect((doc["tips"] as unknown[]).length).toBe(3);
  expect(settings.docs.get("country_rules:Z002")!.document["moveraCredit"]).toBeUndefined();
});

test("the earnings ledger: each trip with full price, cash collected and Movera credit; the week's balance from the payout", async ({ page }) => {
  await creditServer(page);
  await signIn(page);
  await page.goto("/payouts");
  const ledger = page.getByTestId("live-credit-ledger");
  const first = ledger.locator("tr[data-trip='48213']");
  await expect(first).toContainText("250");
  await expect(first).toContainText("200");
  await expect(first.locator("td[data-credit]")).toContainText("+50");
  await expect(ledger.locator("tr[data-trip='48207'] td[data-credit]")).toHaveAttribute("data-credit", "0");
  const balance = ledger.getByTestId("credit-ledger-balance");
  await expect(balance.locator("[data-line='collected']")).toContainText("4 380");
  await expect(balance.locator("[data-line='movera_credit']")).toContainText("+50");
  await expect(balance.locator("[data-line='payout']")).toContainText("Weekly payout to driver (Movera promotion paid out)");
  // Tax labels: the column and the balance line read the contract's texts.line; each amount carries texts.ledgerLine.
  await expect(ledger.getByRole("columnheader", { name: "Movera promotion" })).toBeVisible();
  await expect(first.locator("td[data-credit]")).toHaveAttribute("title", "Promotion paid by Movera on behalf of the rider, part of the fare for trip 48213");
  await expect(balance.locator("[data-line='movera_credit']")).toContainText("Movera promotion, owed to the driver");
  await expect(page.getByTestId("live-payout-detail")).toContainText("Movera promotion");
  // Owner 2026-12-11: a payout with Movera's line explains how cash collected and that line go together.
  const help = "Cash collected counts the full fare: the rider's cash plus the Movera promotion. The Movera promotion line gives that part back, so the two together are the cash the driver really took.";
  await expect(page.getByTestId("payout-credit-lines-help")).toHaveText(help);
  await expect(ledger.getByTestId("credit-ledger-lines-help")).toHaveText(help);
  for (const part of [ledger, page.getByTestId("live-movera-credit")]) {
    await expect(part).not.toContainText(/bonus/i);
    await expect(part).not.toContainText("Credit from Movera");
  }
  await expect(page.getByTestId("live-payout-detail")).toBeVisible();
  if (SHOTS) await ledger.scrollIntoViewIfNeeded();
  if (SHOTS) await ledger.screenshot({ path: `${SHOTS}/3-earnings-ledger.png` });
});

const CORS = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "GET,POST,PUT,OPTIONS", "access-control-expose-headers": "*" };

test("the weekly limit: the contract's standard is shown, a value out of range is refused before saving, a good one saves only moveraCredit", async ({ page }) => {
  const settings = await creditServer(page);
  await signIn(page);
  await page.goto("/payouts");
  const cap = page.getByTestId("movera-credit-cap");
  const amount = cap.getByTestId("movera-credit-cap-amount");
  const save = cap.getByTestId("movera-credit-cap-save");
  await expect(amount).toHaveValue("1000");
  await expect(cap.getByTestId("movera-credit-pair-trips")).toHaveValue("5");
  await expect(cap.getByTestId("movera-credit-cap-none")).not.toBeChecked();
  await expect(save).toBeDisabled();
  await expect(cap.getByTestId("movera-credit-cap-help")).toHaveText("Over the limit, the Movera promotion on that trip is lowered and the rider pays the difference in the car. The driver never pays it.");
  if (SHOTS) await cap.scrollIntoViewIfNeeded();
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/4-weekly-limit.png` });
  // Out of range (the contract's range for Sweden is 0 to 10 000 kr): refused here, nothing is sent.
  await amount.fill("10001");
  await expect(cap.getByTestId("movera-credit-cap-problem")).toContainText("The weekly limit must be from");
  await expect(save).toBeDisabled();
  await amount.fill("abc");
  await expect(cap.getByTestId("movera-credit-cap-problem")).toHaveText("Type an amount like 1000 or 99.50.");
  await expect(save).toBeDisabled();
  await cap.getByTestId("movera-credit-pair-trips").fill("51");
  await expect(cap.getByTestId("movera-credit-pair-problem")).toHaveText("Type a whole number from 2 to 50.");
  expect(settings.sent.filter((call) => call.method !== "GET")).toEqual([]);
  // A good value: asks first, then saves the edited limits beside the switch (still OFF); every other key stays.
  await amount.fill("2500");
  await cap.getByTestId("movera-credit-pair-trips").fill("7");
  await expect(save).toBeEnabled();
  await save.click();
  const dialog = page.getByTestId("movera-credit-cap-dialog");
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "Save", exact: true }).click();
  await expect(cap.getByTestId("movera-credit-cap-notice")).toHaveText("Weekly limit saved for Sweden.");
  const doc = settings.docs.get("country_rules:standard-SE")!.document;
  expect(doc["moveraCredit"]).toEqual({ enabled: false, weeklyCapPerDriver: { amountMinor: 250000, currency: "SEK" }, pairTripsPerWeek: 7 });
  expect((doc["tips"] as unknown[]).length).toBe(3);
  await expect(page.getByTestId("movera-credit-switch")).not.toBeChecked();
  await expect(amount).toHaveValue("2500");
  expect(settings.docs.get("country_rules:Z002")!.document["moveraCredit"]).toBeUndefined();
});

test("the weekly limit: the server's 400 invalid_credit_cap is shown and nothing is saved", async ({ page }) => {
  const settings = await creditServer(page);
  await page.route(`${API}/api/v1/admin/config/country_rules`, async (route) => {
    if (route.request().method() !== "PUT") return route.fallback();
    return route.fulfill({ status: 400, headers: { ...CORS, "content-type": "application/json" }, body: JSON.stringify({ code: "invalid_request", message: "Invalid credit cap.", requestId: "r-cap", retryable: false, reason: "invalid_credit_cap" }) });
  });
  await signIn(page);
  await page.goto("/payouts");
  const cap = page.getByTestId("movera-credit-cap");
  await cap.getByTestId("movera-credit-cap-none").check();
  await cap.getByTestId("movera-credit-cap-save").click();
  await page.getByTestId("movera-credit-cap-dialog").getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByTestId("movera-credit-cap-failure")).toHaveText("The server refused the weekly limit: it must be in the country's currency and inside the allowed range.");
  expect(settings.docs.get("country_rules:standard-SE")!.document["moveraCredit"]).toBeUndefined();
});

test("Finance › Rider–driver pairs: ids, counts and money; country, period, number, paging, empty state, the server's invalid_period", async ({ page }) => {
  await creditServer(page);
  const asked: string[] = [];
  const pair = (riderId: string, driverId: string, trips: number, creditTrips: number, credit: number, weeksOver: number) => ({ riderId, driverId, trips, creditTrips, credit: SEK(credit), weeksOver, firstAt: "2026-11-17T08:00:00Z", lastAt: "2026-12-10T17:30:00Z" });
  await page.route(/\/api\/v1\/admin\/finance\/credit-pairs(\?.*)?$/, async (route) => {
    if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers: CORS });
    const url = new URL(route.request().url());
    asked.push(url.search);
    const answer = (status: number, body: unknown) => route.fulfill({ status, headers: { ...CORS, "content-type": "application/json" }, body: JSON.stringify(body) });
    if (url.searchParams.get("minTrips") === "9") return answer(400, { code: "invalid_request", message: "Invalid period.", requestId: "r-per", retryable: false, reason: "invalid_period" });
    const head = { country: url.searchParams.get("country"), from: "2026-11-16T23:00:00Z", to: "2026-12-14T23:00:00Z", threshold: Number(url.searchParams.get("minTrips") ?? 5) };
    if (url.searchParams.get("country") !== "SE") return answer(200, { ...head, items: [] });
    if (url.searchParams.get("cursor") === "next-1") return answer(200, { ...head, items: [pair("rid_c", "drv_2", 7, 7, 10500, 1)] });
    return answer(200, { ...head, items: [pair("rid_a", "drv_1", 11, 3, 4500, 2)], nextCursor: "next-1" });
  });
  await signIn(page);
  await page.goto("/credit-pairs");
  const view = page.getByTestId("live-credit-pairs");
  // The h1 of the top bar. The page itself loads a moment later with an h2 of the same words; asking for both is an error.
  await expect(page.getByRole("heading", { name: "Rider–driver pairs", level: 1 })).toBeVisible();
  // Level 2: the page's own title. The top bar (level 1) has the same words and is there before the page is loaded.
  await expect(page.getByRole("heading", { name: "Rider–driver pairs", level: 2 })).toBeVisible();
  await expect(view.getByTestId("credit-pairs-note")).toHaveText("This report only shows. It never blocks a trip or a Movera promotion; the weekly limit per driver does that.");
  await expect(view.getByTestId("credit-pairs-country")).toHaveValue("SE");
  const table = view.getByTestId("credit-pairs-table");
  const first = table.locator("tr[data-pair='rid_a|drv_1']");
  await expect(first).toContainText("rid_a");
  await expect(first).toContainText("drv_1");
  await expect(first).toContainText("11");
  await expect(first).toContainText("45");
  await expect(view.getByTestId("credit-pairs-period")).toContainText("5 trips together or more in one payout week");
  expect(asked[0]).toBe("?country=SE&limit=50");
  // Ids only: no name of the fake server's people is on the page.
  await expect(table).not.toContainText("Karlsson");
  // Paging with nextCursor.
  await view.getByRole("button", { name: "Load more" }).click();
  await expect(table.locator("tr[data-pair='rid_c|drv_2']")).toContainText("105");
  await expect(view.getByRole("button", { name: "Load more" })).toHaveCount(0);
  expect(asked).toContain("?country=SE&cursor=next-1&limit=50");
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/5-rider-driver-pairs.png` });
  // The number of trips: out of range is refused before the read; a good one is sent as minTrips.
  const before = asked.length;
  await view.getByTestId("credit-pairs-min-trips").fill("51");
  await expect(view.getByTestId("credit-pairs-problem")).toHaveText("Type a whole number from 2 to 50.");
  await expect(table).toHaveCount(0);
  expect(asked.length).toBe(before);
  await view.getByTestId("credit-pairs-min-trips").fill("8");
  await expect(view.getByTestId("credit-pairs-period")).toContainText("8 trips together or more in one payout week");
  expect(asked).toContain("?country=SE&minTrips=8&limit=50");
  // The period: one date alone, or more than 26 weeks, is refused before the read; a good period is sent.
  await view.getByTestId("credit-pairs-from").fill("2026-01-05");
  await expect(view.getByTestId("credit-pairs-problem")).toHaveText("Pick both dates, or none for the last 4 payout weeks.");
  await view.getByTestId("credit-pairs-to").fill("2026-12-06");
  await expect(view.getByTestId("credit-pairs-problem")).toHaveText("The period is not valid: From must be before To, and at most 26 weeks.");
  await view.getByTestId("credit-pairs-from").fill("2026-11-09");
  await expect(view.getByTestId("credit-pairs-problem")).toHaveCount(0);
  await expect(table).toBeVisible();
  expect(asked).toContain("?country=SE&from=2026-11-09T00%3A00%3A00.000Z&to=2026-12-07T00%3A00%3A00.000Z&minTrips=8&limit=50");
  // The server's own refusal (400 invalid_period) is shown in words.
  await view.getByTestId("credit-pairs-min-trips").fill("9");
  await expect(view.getByRole("alert")).toContainText("The period is not valid: From must be before To, and at most 26 weeks.");
  // Another country of the admin's scope: the empty state.
  await view.getByTestId("credit-pairs-min-trips").fill("");
  await view.getByTestId("credit-pairs-country").selectOption("FR");
  await expect(view.getByTestId("credit-pairs-empty")).toHaveText("No rider and driver rode together that often in this period.");
  // In the menu under Finance.
  await expect(page.getByRole("link", { name: "Rider–driver pairs" })).toBeVisible();
});

test("switch OFF and no credit data: Payouts is as today — no promotion line, 0 in the ledger, nothing saved", async ({ page }) => {
  // The fake server's own payouts and trips: no moveraCredit on a trip, no movera_credit payout line, no moveraCredit block.
  await fakeTripServer(page, ALL as never);
  const settings = await fakeSettings(page);
  await signIn(page);
  await page.goto("/payouts");
  await expect(page.getByTestId("movera-credit-switch")).not.toBeChecked();
  await expect(page.getByTestId("movera-credit-cap-save")).toBeDisabled();
  const detail = page.getByTestId("live-payout-detail");
  await expect(detail).toBeVisible();
  await expect(detail).not.toContainText("Movera promotion");
  await expect(page.getByTestId("payout-credit-lines-help")).toHaveCount(0);
  await expect(page.getByTestId("credit-ledger-lines-help")).toHaveCount(0);
  const ledger = page.getByTestId("live-credit-ledger");
  await expect(ledger.getByTestId("credit-ledger-balance").locator("[data-line='movera_credit']")).not.toHaveClass(/plus/);
  await expect(ledger.locator("td.plus")).toHaveCount(0);
  for (const cell of await ledger.locator("td[data-credit]").all()) await expect(cell).toHaveAttribute("data-credit", "0");
  for (const part of [ledger, page.getByTestId("live-movera-credit")]) await expect(part).not.toContainText(/bonus/i);
  // Opening the page writes nothing: the stored country document is the one from before, without a moveraCredit key.
  expect(settings.sent.filter((call) => call.method !== "GET")).toEqual([]);
  expect(settings.docs.get("country_rules:standard-SE")!.document["moveraCredit"]).toBeUndefined();
});

/**
 * v0.18.209 owner 2026-12-11 (contract.json#moveraCredit.taximeter.setting, .payoutParts; Fable build order D): the
 * country setting "Taximeter line (full fare as fixed price)" next to the credit switch (default OFF, needs the credit
 * ON) and the payout's Movera parts per trip with their CSV.
 */
test("the taximeter line: OFF by default, disabled while the credit is OFF; with the credit ON it asks first and saves only moveraCredit.taximeterLine", async ({ page }) => {
  const settings = await creditServer(page);
  await signIn(page);
  await page.goto("/payouts");
  const card = page.getByTestId("live-movera-credit");
  const line = card.getByTestId("taximeter-line-switch");
  await expect(card.getByTestId("live-taximeter-line")).toContainText("Taximeter line (full fare as fixed price)");
  await expect(line).not.toBeChecked();
  await expect(line).toBeDisabled();
  await expect(card.getByTestId("taximeter-line-needs-credit")).toHaveText("Turn the Movera discount credit on first.");
  if (SHOTS) await card.scrollIntoViewIfNeeded();
  if (SHOTS) await card.screenshot({ path: `${SHOTS}/6-taximeter-line-needs-credit.png` });
  // The credit on first, then the line.
  await card.getByTestId("movera-credit-switch").click();
  await page.getByTestId("movera-credit-dialog").getByRole("button", { name: "Turn on" }).click();
  await expect(card.getByTestId("movera-credit-switch")).toBeChecked();
  await expect(line).toBeEnabled();
  await line.click();
  const dialog = page.getByTestId("taximeter-line-dialog");
  await expect(dialog).toContainText("key the full fare in the taximeter as a fixed price");
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/7-taximeter-line-confirm.png` });
  await dialog.getByRole("button", { name: "Turn on" }).click();
  await expect(card.getByTestId("live-taximeter-line").getByRole("status")).toHaveText("Taximeter line is ON in Sweden.");
  await expect(line).toBeChecked();
  const doc = settings.docs.get("country_rules:standard-SE")!.document;
  expect(doc["moveraCredit"]).toEqual({ enabled: true, taximeterLine: { enabled: true } });
  expect((doc["tips"] as unknown[]).length).toBe(3);
  expect(settings.docs.get("country_rules:Z002")!.document["moveraCredit"]).toBeUndefined();
});

test("the payout's Movera parts: one row per trip with date, time, receipt number and signed amount; the CSV of the same rows", async ({ page }) => {
  const trips = [{ ...COMPLETED_TRIP, tripId: "48213", paymentMethod: "cash", fare: SEK(25000), driverEarnings: SEK(25000), moveraCredit: SEK(5000) }];
  const payout = { ...PAYOUTS[0]!, payoutId: "PY51", driverName: "A. Karlsson", amount: SEK(3500), status: "pending", periodStart: "2026-12-07T23:00:00Z", periodEnd: "2026-12-14T23:00:00Z",
    lines: [{ code: "trips", amount: SEK(438000), count: 30 }, { code: "cash_collected", amount: SEK(-438000) }, { code: "movera_credit", amount: SEK(3500) }],
    moveraParts: [
      { tripId: "48190", endedAt: "2026-12-06T20:05:00Z", receiptNumber: "SE-2026-000990", amount: SEK(-1500) },
      { tripId: "48213", endedAt: "2026-12-09T08:12:00Z", receiptNumber: "SE-2026-001041", amount: SEK(5000) },
    ] };
  await fakeTripServer(page, { ...(ALL as object), trips, payouts: [payout] } as never);
  await fakeSettings(page);
  await signIn(page);
  await page.goto("/payouts");
  const parts = page.getByTestId("live-payout-movera-parts");
  await expect(parts).toContainText("Invoice/credit Movera per trip");
  await expect(parts.locator("tr[data-trip='48213']")).toContainText("SE-2026-001041");
  await expect(parts.locator("tr[data-trip='48213']")).toContainText("50");
  await expect(parts.locator("tr[data-trip='48190']")).toHaveClass(/minus/);
  if (SHOTS) await parts.scrollIntoViewIfNeeded();
  if (SHOTS) await page.getByTestId("live-payout-detail").screenshot({ path: `${SHOTS}/8-payout-movera-parts.png` });
  const download = page.waitForEvent("download");
  await parts.getByTestId("payout-movera-parts-csv").click();
  const file = await download;
  expect(file.suggestedFilename()).toBe("movera-payout-PY51-movera-parts.csv");
  const text = await (await import("node:fs/promises")).readFile((await file.path())!, "utf8");
  expect(text.replace(/^﻿/, "").trimEnd().split("\r\n")).toEqual([
    "payoutId;tripId;endedAt;receiptNumber;amount;currency",
    "PY51;48190;2026-12-06T20:05:00Z;SE-2026-000990;-15.00;SEK",
    "PY51;48213;2026-12-09T08:12:00Z;SE-2026-001041;50.00;SEK",
  ]);
});

test("v0.18.261 Rider–driver pairs: the wallet part and the same-person sign; ONE such ride is shown at once (weeksOver 0); an older server shows neither", async ({ page }) => {
  await creditServer(page);
  let newServer = true;
  const asked: string[] = [];
  const pair = (riderId: string, driverId: string, extra: Record<string, unknown>) => ({ riderId, driverId, trips: 6, creditTrips: 2, credit: SEK(3000), weeksOver: 1, firstAt: "2026-11-17T08:00:00Z", lastAt: "2026-12-10T17:30:00Z", ...extra });
  await page.route(/\/api\/v1\/admin\/finance\/credit-pairs(\?.*)?$/, async (route) => {
    if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers: CORS });
    const url = new URL(route.request().url());
    asked.push(url.search);
    const head = { country: "SE", from: "2026-11-16T23:00:00Z", to: "2026-12-14T23:00:00Z", threshold: 5 };
    const answer = (items: unknown[]) => route.fulfill({ status: 200, headers: { ...CORS, "content-type": "application/json" }, body: JSON.stringify({ ...head, items }) });
    if (!newServer) return answer([pair("rid_a", "drv_1", {})]);
    if (url.searchParams.get("samePerson") === "true") return answer([pair("rid_s", "drv_s", { trips: 1, creditTrips: 0, credit: SEK(0), weeksOver: 0, walletPaid: SEK(18900), walletTrips: 1, samePerson: "same_phone" })]);
    return answer([pair("rid_a", "drv_1", { walletPaid: SEK(0), walletTrips: 0, samePerson: "none" })]);
  });
  await signIn(page);
  await page.goto("/credit-pairs");
  const view = page.getByTestId("live-credit-pairs");
  const table = view.getByTestId("credit-pairs-table");
  await expect(table.locator("tr[data-pair='rid_a|drv_1']")).toContainText("No sign");
  await expect(table.locator("thead")).toContainText("Same person?");
  const warn = view.getByTestId("credit-pairs-same-person");
  await expect(warn).toHaveAttribute("role", "alert");
  await expect(warn).toContainText("The rider and the driver may be the same person");
  const one = warn.locator("tr[data-same-pair='rid_s|drv_s']");
  await expect(one).toContainText("Same phone");
  await expect(one).toContainText("189");
  expect(asked[0]).toBe("?country=SE&limit=50");
  expect(asked).toContain("?country=SE&limit=50&samePerson=true");
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/6-same-person.png` });
  // An older server: the three fields are missing and samePerson is ignored: no column, no list.
  newServer = false;
  await page.reload();
  await expect(view.getByTestId("credit-pairs-table").locator("tr[data-pair='rid_a|drv_1']")).toBeVisible();
  await expect(view.getByTestId("credit-pairs-table").locator("thead")).not.toContainText("Same person?");
  await expect(view.getByTestId("credit-pairs-same-person")).toHaveCount(0);
});
