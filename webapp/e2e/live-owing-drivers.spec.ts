import { expect, test, type Page } from "@playwright/test";
import { moneyAdmin, refusal, serve, type Sent } from "./live-money-fake";

/**
 * Drivers › Owe Movera (contract debtModel.driverOwes): the amounts the list shows, and the exact request "Driver paid
 * Movera" sends. What a driver owes is money: the request carries the amount the admin saw and the amount typed, both
 * in minor units.
 */
test.use({ timezoneId: "Europe/Stockholm" });

const sek = (amountMinor: number) => ({ amountMinor, currency: "SEK" });
const ANNA = { driverId: "D1001", driverName: "Anna Berg", zoneId: "Z001", country: "SE", owed: sek(125_050), limit: sek(100_000), overLimit: true, lastPaidMoveraAt: "2027-05-31T22:30:00Z" };
const BO = { driverId: "D1000", driverName: "Bo Nord", zoneId: "Z002", country: "SE", owed: sek(81_250), limit: sek(100_000), overLimit: false };
const row = (page: Page, driverId: string) => page.locator(`[data-owing="${driverId}"]`);
const dialog = (page: Page) => page.getByTestId("paid-movera-dialog");
const save = (page: Page) => dialog(page).getByRole("button", { name: "Save" });
const write = async (page: Page, amount: string, reason: string) => {
  await dialog(page).getByLabel("Amount paid to Movera").fill(amount);
  await dialog(page).getByLabel("Reason").fill(reason);
};

test("the list shows what each driver owes, the limit and who is over it, and reads the rest on Load more", async ({ page }) => {
  await moneyAdmin(page, ["finance.read"]);
  const reads = await serve(page, "/admin/drivers-owing", (call) => (new URLSearchParams(call.query).get("cursor")
    ? { body: { items: [{ driverId: "D7", owed: { amountMinor: 500, currency: "SEK" }, limit: null, overLimit: false }], nextCursor: null } }
    : { body: { items: [ANNA, BO], nextCursor: "c2", total: 3 } }));
  await page.goto("/drivers?view=owing");

  await expect(row(page, "D1001").getByRole("cell")).toHaveText(["Anna Berg", "Stockholm County", "1 250,50 kr", "1 000,00 kr · Over the limit: no cash trips", "1 Jun 2027", ""]);
  await expect(row(page, "D1000").getByRole("cell")).toHaveText(["Bo Nord", "Södermalm", "812,50 kr", "1 000,00 kr", "—", ""]);
  await expect(row(page, "D1001").getByRole("link", { name: "Anna Berg" })).toHaveAttribute("href", "/drivers/D1001");
  await expect(page.getByTestId("owing-count")).toHaveText("2 of 3");
  // Reading is not writing: without finance.edit nobody can book a payment.
  await expect(page.getByRole("button", { name: "Driver paid Movera" })).toHaveCount(0);

  await page.getByRole("button", { name: "Load more" }).click();
  await expect(row(page, "D7").getByRole("cell")).toHaveText(["D7", "—", "5,00 kr", "Off", "—", ""]);
  await expect(page.getByTestId("owing-count")).toHaveText("3 of 3");
  await expect(page.getByRole("button", { name: "Load more" })).toHaveCount(0);
  expect(reads.map((call) => new URLSearchParams(call.query).get("cursor"))).toEqual([null, "c2"]);
  expect(reads.every((call) => call.method === "GET" && new URLSearchParams(call.query).get("limit") === "50")).toBe(true);
});

test("a driver paid Movera: the exact amounts are sent once, and the list shows what is left", async ({ page }) => {
  await moneyAdmin(page, ["finance.read", "finance.edit"]);
  let owed = BO.owed.amountMinor;
  await serve(page, "/admin/drivers-owing", () => ({ body: { items: [ANNA, { ...BO, owed: sek(owed) }], nextCursor: null, total: 2 } }));
  let answerNow = () => {};
  const held = new Promise<void>((resolve) => { answerNow = resolve; });
  const paid = await serve(page, "/admin/drivers/D1000/paid-movera", async (call) => {
    await held;
    owed -= (call.body as { amount: { amountMinor: number } }).amount.amountMinor;
    return { body: { ...BO, owed: sek(owed) } };
  });
  await page.goto("/drivers?view=owing");
  await row(page, "D1000").getByRole("button", { name: "Driver paid Movera" }).click();
  await expect(dialog(page)).toContainText("Bo Nord owes Movera 812,50 kr.");
  await expect(save(page)).toBeDisabled();

  await write(page, "812,51", "Swish 14 June");
  await expect(dialog(page)).toContainText("That is more than the driver owes Movera.");
  await expect(save(page)).toBeDisabled();
  await write(page, "0", "Swish 14 June");
  await expect(dialog(page)).toContainText("Enter an amount above 0.");
  await expect(save(page)).toBeDisabled();
  await write(page, "125,50", "   ");
  await expect(dialog(page)).toContainText("Write a reason.");
  await expect(save(page)).toBeDisabled();

  await write(page, "125,50", " Swish 14 June ");
  await dialog(page).getByRole("button", { name: "What will happen" }).click();
  await expect(dialog(page)).toContainText("Owes Movera: 812,50 kr → 687,00 kr");
  await save(page).dblclick();
  await expect(dialog(page).getByRole("button", { name: "Saving." })).toBeDisabled();
  answerNow();
  await expect(page.getByTestId("live-owing-drivers").getByRole("status")).toHaveText("Saved: Bo Nord paid Movera 125,50 kr. Now owes 687,00 kr.");
  await expect(dialog(page)).toHaveCount(0);
  await expect(row(page, "D1000").getByRole("cell").nth(2)).toHaveText("687,00 kr");
  await expect(row(page, "D1001").getByRole("cell").nth(2)).toHaveText("1 250,50 kr");
  expect(paid).toEqual([{ method: "POST", path: "/admin/drivers/D1000/paid-movera", query: "", key: expect.stringMatching(/.{8,}/), body: { expectedOwed: sek(81_250), amount: sek(12_550), reason: "Swish 14 June" } }]);
});

test("what he owes changed meanwhile: nothing is booked, the new amount is shown and goes into the next request", async ({ page }) => {
  await moneyAdmin(page, ["finance.read", "finance.edit"]);
  await serve(page, "/admin/drivers-owing", () => ({ body: { items: [BO], nextCursor: null, total: 1 } }));
  const fresh = { ...BO, owed: sek(50_000) };
  const paid: Sent[] = await serve(page, "/admin/drivers/D1000/paid-movera", (_call, nth) => (nth === 1 ? refusal(409, "conflict", "owed_changed", fresh) : { body: { ...fresh, owed: sek(0) } }));
  await page.goto("/drivers?view=owing");
  await row(page, "D1000").getByRole("button", { name: "Driver paid Movera" }).click();
  await write(page, "812,50", "Paid to the bank");
  await save(page).click();
  await expect(dialog(page).getByRole("alert")).toHaveText("What the driver owes changed to 500,00 kr. Check the amount and save again.");
  await expect(dialog(page)).toContainText("Bo Nord owes Movera 500,00 kr.");
  // The old amount is now more than he owes: it cannot be sent.
  await expect(save(page)).toBeDisabled();
  await write(page, "500", "Paid to the bank");
  await save(page).click();
  await expect(page.getByTestId("live-owing-drivers").getByRole("status")).toHaveText("Saved: Bo Nord paid Movera 500,00 kr. Now owes 0,00 kr.");
  expect(paid.map((call) => call.body)).toEqual([
    { expectedOwed: sek(81_250), amount: sek(81_250), reason: "Paid to the bank" },
    { expectedOwed: sek(50_000), amount: sek(50_000), reason: "Paid to the bank" },
  ]);
  expect(paid[1]!.key).not.toBe(paid[0]!.key);
});

test("no answer came: the same press sends the same request with the same key", async ({ page }) => {
  await moneyAdmin(page, ["finance.read", "finance.edit"]);
  await serve(page, "/admin/drivers-owing", () => ({ body: { items: [BO], nextCursor: null, total: 1 } }));
  const paid = await serve(page, "/admin/drivers/D1000/paid-movera", (_call, nth) => (nth === 1 ? refusal(500, "internal") : { body: { ...BO, owed: sek(51_250) } }));
  await page.goto("/drivers?view=owing");
  await row(page, "D1000").getByRole("button", { name: "Driver paid Movera" }).click();
  await write(page, "300", "Swish 14 June");
  await save(page).click();
  await expect(dialog(page).getByRole("alert")).toBeVisible();
  await expect(save(page)).toBeEnabled();
  // Perhaps the server did book it: the same key lets it answer the first request instead of booking a second one.
  await save(page).click();
  await expect(page.getByTestId("live-owing-drivers").getByRole("status")).toHaveText("Saved: Bo Nord paid Movera 300,00 kr. Now owes 512,50 kr.");
  expect(paid).toHaveLength(2);
  expect(paid[1]).toEqual(paid[0]);
  expect(paid[0]!.body).toEqual({ expectedOwed: sek(81_250), amount: sek(30_000), reason: "Swish 14 June" });
});

test("no answer came and the amount is changed: nothing more is sent until the admin has decided", async ({ page }) => {
  await moneyAdmin(page, ["finance.read", "finance.edit"]);
  await serve(page, "/admin/drivers-owing", () => ({ body: { items: [BO], nextCursor: null, total: 1 } }));
  const paid = await serve(page, "/admin/drivers/D1000/paid-movera", () => refusal(500, "internal"));
  await page.goto("/drivers?view=owing");
  await row(page, "D1000").getByRole("button", { name: "Driver paid Movera" }).click();
  await write(page, "300", "Swish 14 June");
  await save(page).click();
  await expect(save(page)).toBeEnabled();
  await write(page, "350", "Swish 14 June");
  await save(page).click();
  await expect(dialog(page).getByRole("alert")).toHaveText("An earlier request got no answer. Choose what to do with it in the box at the top first.");
  expect(paid.map((call) => call.body)).toEqual([{ expectedOwed: sek(81_250), amount: sek(30_000), reason: "Swish 14 June" }]);
});

test("dinars have three decimals: 12,350 is sent as 12350, and a fourth decimal is refused", async ({ page }) => {
  await moneyAdmin(page, ["finance.read", "finance.edit"]);
  const tnd = (amountMinor: number) => ({ amountMinor, currency: "TND" });
  await serve(page, "/admin/drivers-owing", () => ({ body: { items: [{ driverId: "D9", driverName: "Sami", zoneId: "TN-TC", country: "TN", owed: tnd(20_500), limit: null, overLimit: false }], nextCursor: null } }));
  const paid = await serve(page, "/admin/drivers/D9/paid-movera", () => ({ body: { driverId: "D9", driverName: "Sami", owed: tnd(8_150), limit: null, overLimit: false } }));
  await page.goto("/drivers?view=owing");
  await expect(row(page, "D9").getByRole("cell").nth(2)).toHaveText("20.500 DT");
  await row(page, "D9").getByRole("button", { name: "Driver paid Movera" }).click();
  await write(page, "12,3500", "Cash at the office");
  await expect(dialog(page)).toContainText("Type the amount the driver paid.");
  await expect(save(page)).toBeDisabled();
  await write(page, "12,350", "Cash at the office");
  await save(page).click();
  await expect(page.getByTestId("live-owing-drivers").getByRole("status")).toHaveText("Saved: Sami paid Movera 12.350 DT. Now owes 8.150 DT.");
  expect(paid.map((call) => call.body)).toEqual([{ expectedOwed: tnd(20_500), amount: tnd(12_350), reason: "Cash at the office" }]);
});

test("the list cannot be read: it says so, never that nobody owes, and Try again reads it", async ({ page }) => {
  await moneyAdmin(page, ["finance.read"]);
  let up = false;
  await serve(page, "/admin/drivers-owing", () => (up ? { body: { items: [], nextCursor: null, total: 0 } } : refusal(403, "forbidden")));
  await page.goto("/drivers?view=owing");
  const panel = page.getByTestId("live-owing-drivers");
  await expect(panel.getByRole("alert")).toContainText("Your role cannot do that.");
  await expect(panel).not.toContainText("No driver owes Movera.");
  up = true;
  await panel.getByRole("button", { name: "Try again" }).click();
  await expect(panel).toContainText("No driver owes Movera.");
});

test("before it is saved, the explanation names the amount that will be sent, not the whole debt", async ({ page }) => {
  await moneyAdmin(page, ["finance.read", "finance.edit"]);
  await serve(page, "/admin/drivers-owing", () => ({ body: { items: [BO], nextCursor: null, total: 1 } }));
  await page.goto("/drivers?view=owing");
  await row(page, "D1000").getByRole("button", { name: "Driver paid Movera" }).click();
  await write(page, "125,50", "Swish 14 June");
  await dialog(page).getByRole("button", { name: "What will happen" }).click();
  await expect(dialog(page)).toContainText("Bo Nord paid Movera 125,50 kr another way (Swish, bank).");
  await expect(dialog(page)).toContainText("it records that the driver already paid Movera 125,50 kr by hand.");
});

test("the zone picked at the top goes with the list read, also on Load more", async ({ page }) => {
  await moneyAdmin(page, ["finance.read"]);
  const reads = await serve(page, "/admin/drivers-owing", (call) => ({ body: call.query.includes("cursor=c2") ? { items: [], nextCursor: null } : { items: [BO], nextCursor: "c2", total: 1 } }));
  await page.goto("/drivers?view=owing&country=SE&scope=Z002");
  await expect(row(page, "D1000")).toBeVisible();
  await page.getByRole("button", { name: "Load more" }).click();
  await expect(page.getByRole("button", { name: "Load more" })).toHaveCount(0);
  expect(reads.map((call) => call.query)).toEqual(["limit=50&zoneId=Z002", "limit=50&zoneId=Z002&cursor=c2"]);
});
