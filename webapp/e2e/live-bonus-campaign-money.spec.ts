import { expect, test, type Page } from "@playwright/test";
import { moneyAdmin, pressTwice, refusal, serve, type Answer, type Sent } from "./live-money-fake";

/**
 * Drivers › Bonuses on the server's campaigns (contract bonusCampaigns): the amounts shown, the whole campaign a
 * "Start campaign" sends, and what Pause, Resume, End and Edit send. live-bonus-decimals.spec.ts holds the typed amount.
 */
test.use({ timezoneId: "Europe/Stockholm" });

const sek = (amountMinor: number) => ({ amountMinor, currency: "SEK" });
const AREA = [[59.33, 18.07], [59.33, 18.075], [59.335, 18.075], [59.335, 18.07]];
const RUSH = {
  bonusId: "B1", zoneId: "Z001", country: "SE", currency: "SEK", timeZone: "Europe/Stockholm", names: { sv: "Morgonrusning", fr: "Heure de pointe", en: "Morning rush" }, measure: "trips", target: 10, amount: sek(37_550),
  startDate: "2027-06-01", endDate: "2027-06-30", polygon: AREA, status: "active", state: "active", version: 4, createdAt: "2027-05-30T08:00:00Z", createdBy: "A1", updatedAt: "2027-05-30T08:00:00Z", driversWithProgress: 12, driversEarned: 3, paidTotal: sek(112_650),
};
const NIGHT = { ...RUSH, bonusId: "B2", zoneId: "Z002", names: { sv: "Natt", fr: "Nuit", en: "Night" }, measure: "online_hours", target: 20, amount: sek(50_000), status: "paused", state: "paused", driversEarned: 0, driversWithProgress: 1, paidTotal: sek(0) };
const PARIS = { ...RUSH, bonusId: "B3", zoneId: "FR-PC", country: "FR", currency: "EUR", amount: { amountMinor: 2_000, currency: "EUR" }, paidTotal: { amountMinor: 0, currency: "EUR" } };
const RIGHTS = ["finance.read", "drivers.bonuses", "settings.read"];
const detail = (page: Page) => page.getByTestId("campaign-detail");
const fact = (page: Page, name: string) => detail(page).locator("dl > div").filter({ has: page.locator("dt", { hasText: name }) }).locator("dd");

test("the list: target, amount, dates, state and what was paid, for this country only; the filters ask the server", async ({ page }) => {
  await moneyAdmin(page, RIGHTS);
  const reads = await serve(page, "/admin/bonuses", (call) => ({ body: { items: call.query.includes("state=paused") ? [NIGHT] : [RUSH, NIGHT, PARIS], nextCursor: null } }));
  await page.goto("/drivers?view=bonuses");
  await expect(page.getByTestId("campaign-B1").getByRole("cell")).toHaveText(["Morning rush", "Stockholm County", "10 trips", "375,50 kr", "01/06/2027 – 30/06/2027", "Running now", "12", "3", "1 126,50 kr", "Open"]);
  await expect(page.getByTestId("campaign-B2").getByRole("cell")).toHaveText(["Night", "Södermalm", "20 h online", "500,00 kr", "01/06/2027 – 30/06/2027", "Paused", "1", "0", "0,00 kr", "Open"]);
  await expect(page.getByTestId("campaign-B3")).toHaveCount(0);

  await page.getByRole("button", { name: "Paused", exact: true }).click();
  await expect(page.getByTestId("campaign-B1")).toHaveCount(0);
  await page.getByTestId("live-bonus-campaigns").getByRole("combobox").selectOption("Z002");
  await expect.poll(() => reads.map((call) => call.query)).toEqual(["limit=50", "state=paused&limit=50", "zoneId=Z002&state=paused&limit=50"]);
});

test("a new campaign: every field goes to the server as typed, once, and the made campaign opens", async ({ page }) => {
  await moneyAdmin(page, RIGHTS);
  const calls = await serve(page, "/admin/bonuses", (call) => (call.method === "POST" ? { status: 201, body: { ...RUSH, ...(call.body as object), bonusId: "B9", state: "scheduled", version: 1, driversWithProgress: 0, driversEarned: 0, paidTotal: sek(0) } } : { body: { items: [], nextCursor: null } }));
  await serve(page, "/admin/bonuses/B9", () => ({ body: { ...RUSH, bonusId: "B9", state: "scheduled", version: 1, driversWithProgress: 0, driversEarned: 0, paidTotal: sek(0) } }));
  await serve(page, "/admin/bonuses/B9/drivers", () => ({ body: { items: [], nextCursor: null } }));
  await page.goto("/drivers?view=bonuses");
  await page.getByRole("button", { name: /^New campaign/ }).click();
  const form = page.getByTestId("campaign-create");
  await expect(form.getByTestId("campaign-max")).toHaveText("At most 2 000,00 kr (Pricing › Tips & limits).");
  const start = form.getByRole("button", { name: "Start campaign" });
  await start.click();
  await expect(form.getByRole("alert")).toHaveText("Write the name in Swedish, French and English (1 to 80 characters each).");
  await form.getByLabel("Name in Swedish", { exact: true }).fill(" Morgonrusning ");
  await form.getByLabel("Name in French", { exact: true }).fill("Heure de pointe");
  await form.getByLabel("Name in English", { exact: true }).fill("Morning rush");
  await form.getByLabel("Counts", { exact: true }).selectOption("online_hours");
  await form.getByLabel("Target (hours online)", { exact: true }).fill("201");
  await start.click();
  await expect(form.getByRole("alert")).toHaveText("The target must be a whole number: 1 to 500 trips, or 1 to 200 hours online.");
  await form.getByLabel("Target (hours online)", { exact: true }).fill("20");
  await form.getByLabel("Amount", { exact: true }).fill("2000,01");
  await start.click();
  await expect(form.getByRole("alert")).toHaveText("The amount is above this country's largest campaign bonus (Pricing › Tips & limits).");
  await form.getByLabel("Amount", { exact: true }).fill("2000");
  await form.getByLabel("Start date", { exact: true }).fill("2027-06-15");
  await form.getByLabel("End date", { exact: true }).fill("2027-06-20");
  await start.click();
  await expect(form.getByRole("alert")).toHaveText("Draw the area inside the zone: 3 to 500 points, every point inside the zone's outline.");
  await form.getByRole("button", { name: /file/i }).first().click();
  // A map file holds longitude first; the campaign's area goes out latitude first.
  const ring = [...AREA, AREA[0]!].map(([lat, lng]) => [lng, lat]);
  await form.getByLabel("Bonus area file").setInputFiles({ name: "area.geojson", mimeType: "application/geo+json", buffer: Buffer.from(JSON.stringify({ type: "Polygon", coordinates: [ring] })) });
  await expect(form.getByText("Area: 4 points")).toBeVisible();
  expect(calls.filter((call) => call.method === "POST")).toEqual([]);
  await start.click();
  await expect(detail(page).getByRole("heading", { level: 3 })).toContainText("Starts later");
  const made = calls.filter((call) => call.method === "POST");
  expect(made.map((call) => call.body)).toEqual([{ zoneId: "Z001", names: { sv: "Morgonrusning", fr: "Heure de pointe", en: "Morning rush" }, measure: "online_hours", target: 20, amount: sek(200_000), startDate: "2027-06-15", endDate: "2027-06-20", polygon: AREA }]);
  expect(made[0]!.key).toMatch(/.{8,}/);
});

async function openCampaign(page: Page, item: typeof RUSH, answer: (call: Sent) => ReturnType<typeof refusal>) {
  await moneyAdmin(page, RIGHTS);
  let now = item;
  await serve(page, "/admin/bonuses", () => ({ body: { items: [now], nextCursor: null } }));
  const sent: Sent[] = [];
  const write = (call: Sent) => {
    sent.push(call);
    const made = answer(call);
    if ("body" in made && !made.status) now = made.body as typeof RUSH;
    return made;
  };
  await serve(page, "/admin/bonuses/B1", (call) => (call.method === "GET" ? { body: now } : write(call)));
  for (const action of ["pause", "resume", "end"]) await serve(page, `/admin/bonuses/B1/${action}`, write);
  await serve(page, "/admin/bonuses/B1/drivers", (call) => (call.query.includes("cursor=c2")
    ? { body: { items: [{ driverId: "D7", firstName: "", progress: { done: 1, target: 10 }, earned: false }], nextCursor: null } }
    : { body: { items: [{ driverId: "D1001", firstName: "Anna", progress: { done: 10, target: 10 }, earned: true, earnedAt: "2027-06-14T20:15:00Z" }], nextCursor: "c2" } }));
  await page.goto("/drivers?view=bonuses");
  await page.getByTestId("campaign-B1").getByRole("button", { name: "Open" }).click();
  await expect(detail(page)).toBeVisible();
  return sent;
}
const sentAs = (sent: Sent[]) => sent.map(({ method, path, body }) => ({ method, path, body }));

test("one campaign: the money, who earned it, and Pause, Resume and End with the version the admin saw", async ({ page }) => {
  let version = RUSH.version;
  const sent = await openCampaign(page, RUSH, (call) => {
    version += 1;
    const state = call.path.endsWith("/pause") ? "paused" : call.path.endsWith("/resume") ? "active" : "ended";
    return { body: { ...RUSH, version, status: state, state } };
  });
  await expect(fact(page, "Amount")).toHaveText("375,50 kr");
  await expect(fact(page, "Earned it")).toHaveText("3");
  await expect(fact(page, "Paid so far")).toHaveText("1 126,50 kr");
  const people = detail(page).getByRole("table", { name: "Drivers' progress" }).getByRole("row");
  await expect(people.nth(1).getByRole("cell")).toHaveText(["Anna", "10 of 10 trips", "Yes", "14 Jun 2027, 22:15"]);
  await detail(page).getByRole("button", { name: "Load more" }).click();
  await expect(people.nth(2).getByRole("cell")).toHaveText(["D7", "1 of 10 trips", "Not yet", "—"]);

  await detail(page).getByRole("button", { name: "Pause campaign" }).click();
  await expect(detail(page).getByRole("status")).toHaveText("Campaign paused. Nothing counts until you resume it.");
  await detail(page).getByRole("button", { name: "Resume campaign" }).click();
  await expect(detail(page).getByRole("status")).toHaveText("Campaign running again. The drivers keep their progress.");
  // End asks first; Cancel sends nothing.
  await detail(page).getByRole("button", { name: "End campaign" }).click();
  const ask = detail(page).getByRole("alertdialog");
  await expect(ask).toContainText("bonuses already earned stay paid. It cannot start again.");
  await ask.getByRole("button", { name: "Cancel" }).click();
  await expect(ask).toHaveCount(0);
  expect(sent).toHaveLength(2);
  await detail(page).getByRole("button", { name: "End campaign" }).click();
  await ask.getByRole("button", { name: "End campaign" }).click();
  await expect(detail(page).getByRole("status")).toHaveText("Campaign ended.");
  for (const name of ["Pause campaign", "Resume campaign", "End campaign", "Edit"]) await expect(detail(page).getByRole("button", { name })).toHaveCount(0);
  expect(sentAs(sent)).toEqual([
    { method: "POST", path: "/admin/bonuses/B1/pause", body: { expectedVersion: 4 } },
    { method: "POST", path: "/admin/bonuses/B1/resume", body: { expectedVersion: 5 } },
    { method: "POST", path: "/admin/bonuses/B1/end", body: { expectedVersion: 6 } },
  ]);
});

test("Edit sends only what changed: a later end date; a date after 92 days is refused before it is sent", async ({ page }) => {
  const sent = await openCampaign(page, RUSH, (call) => ({ body: { ...RUSH, ...(call.body as object), version: 5 } }));
  await detail(page).getByRole("button", { name: "Edit" }).click();
  const edit = page.getByTestId("campaign-edit");
  await edit.getByLabel("End date", { exact: true }).fill("2027-09-01");
  await edit.getByRole("button", { name: "Save" }).click();
  await expect(detail(page).getByRole("alert")).toHaveText("Check the dates: the start is today or later, the end is not before the start, at most 92 days.");
  expect(sent).toEqual([]);
  await edit.getByLabel("End date", { exact: true }).fill("2027-07-10");
  await edit.getByRole("button", { name: "Save" }).click();
  await expect(detail(page).getByRole("status")).toHaveText("Campaign saved.");
  await expect(fact(page, "Dates")).toHaveText("01/06/2027 – 10/07/2027");
  await expect(edit).toHaveCount(0);
  expect(sentAs(sent)).toEqual([{ method: "PUT", path: "/admin/bonuses/B1", body: { expectedVersion: 4, endDate: "2027-07-10" } }]);
});

test("another admin changed it first: the page says so and never that it was paused", async ({ page }) => {
  const sent = await openCampaign(page, RUSH, () => refusal(409, "version_mismatch"));
  await detail(page).getByRole("button", { name: "Pause campaign" }).click();
  await expect(detail(page).getByRole("alert")).toHaveText("Someone else changed this record. It was reloaded; check it and try again.");
  await expect(detail(page).getByRole("status")).toHaveCount(0);
  await expect(detail(page).getByRole("heading", { level: 3 })).toContainText("Running now");
  expect(sent).toHaveLength(1);
});

test("an admin without drivers.bonuses can read a campaign but change nothing", async ({ page }) => {
  await moneyAdmin(page, ["finance.read"]);
  await serve(page, "/admin/bonuses", () => ({ body: { items: [RUSH], nextCursor: null } }));
  await serve(page, "/admin/bonuses/B1", () => ({ body: RUSH }));
  await serve(page, "/admin/bonuses/B1/drivers", () => ({ body: { items: [], nextCursor: null } }));
  await page.goto("/drivers?view=bonuses");
  await expect(page.getByRole("button", { name: /^New campaign/ })).toBeDisabled();
  await page.getByTestId("campaign-B1").getByRole("button", { name: "Open" }).click();
  await expect(fact(page, "Paid so far")).toHaveText("1 126,50 kr");
  for (const name of ["Pause campaign", "End campaign", "Edit"]) await expect(detail(page).getByRole("button", { name })).toHaveCount(0);
});

/** The form "New campaign", filled in for `zone` (or the one that stands there), ready to be started. */
async function fillCampaign(page: Page, zone?: { zoneId: string; area: number[][] }) {
  await page.getByRole("button", { name: /^New campaign/ }).click();
  const form = page.getByTestId("campaign-create");
  if (zone) await form.getByLabel("Zone", { exact: true }).selectOption(zone.zoneId);
  for (const label of ["Name in Swedish", "Name in French", "Name in English"]) await form.getByLabel(label, { exact: true }).fill("Morning rush");
  await form.getByLabel("Target (trips)", { exact: true }).fill("10");
  await form.getByLabel("Amount", { exact: true }).fill("375,50");
  await form.getByLabel("Start date", { exact: true }).fill("2027-06-15");
  await form.getByLabel("End date", { exact: true }).fill("2027-06-20");
  await form.getByRole("button", { name: /file/i }).first().click();
  const area = zone?.area ?? AREA;
  const ring = [...area, area[0]!].map(([lat, lng]) => [lng, lat]);
  await form.getByLabel("Bonus area file").setInputFiles({ name: "area.geojson", mimeType: "application/geo+json", buffer: Buffer.from(JSON.stringify({ type: "Polygon", coordinates: [ring] })) });
  await expect(form.getByText("Area: 4 points")).toBeVisible();
  return form;
}

/** Drivers › Bonuses with no campaign yet; every POST is kept and answered by `answer`. */
async function emptyBonuses(page: Page, answer: (call: Sent) => Answer | Promise<Answer>) {
  await moneyAdmin(page, RIGHTS);
  const calls = await serve(page, "/admin/bonuses", (call) => (call.method === "POST" ? answer(call) : { body: { items: [], nextCursor: null } }));
  await serve(page, "/admin/bonuses/B9", () => ({ body: { ...RUSH, bonusId: "B9" } }));
  await serve(page, "/admin/bonuses/B9/drivers", () => ({ body: { items: [], nextCursor: null } }));
  await page.goto("/drivers?view=bonuses");
  return () => calls.filter((call) => call.method === "POST");
}
const made = (call: Sent): Answer => ({ status: 201, body: { ...RUSH, ...(call.body as object), bonusId: "B9", version: 1 } });
const SODERMALM = { zoneId: "Z002", area: [[59.3, 18.05], [59.3, 18.055], [59.305, 18.055], [59.305, 18.05]] };

test("the campaign goes to the zone that was chosen, not to the first one", async ({ page }) => {
  const posts = await emptyBonuses(page, made);
  const form = await fillCampaign(page, SODERMALM);
  await form.getByRole("button", { name: "Start campaign" }).click();
  await expect(detail(page)).toBeVisible();
  expect(posts().map((call) => call.body)).toEqual([expect.objectContaining({ zoneId: "Z002", polygon: SODERMALM.area, amount: sek(37_550) })]);
});

test("two campaigns are two requests, each with its own key", async ({ page }) => {
  const posts = await emptyBonuses(page, made);
  for (const nth of [1, 2]) {
    await (await fillCampaign(page)).getByRole("button", { name: "Start campaign" }).click();
    await expect(detail(page)).toBeVisible();
    expect(posts()).toHaveLength(nth);
    await detail(page).getByRole("button", { name: "Back" }).click();
  }
  expect(posts()[1]!.key).not.toBe(posts()[0]!.key);
});

test("Start campaign pressed twice in the same instant: one key, so the server makes one campaign", async ({ page }) => {
  let answerNow = () => {};
  const held = new Promise<void>((resolve) => { answerNow = resolve; });
  const posts = await emptyBonuses(page, async (call) => { await held; return made(call); });
  const form = await fillCampaign(page);
  await pressTwice(form.getByRole("button", { name: "Start campaign" }));
  await expect(form.getByRole("button", { name: "Start campaign" })).toBeDisabled();
  answerNow();
  await expect(detail(page)).toBeVisible();
  expect(new Set(posts().map((call) => call.key)).size).toBe(1);
  expect(new Set(posts().map((call) => JSON.stringify(call.body))).size).toBe(1);
});

test("a campaign the server refuses is never shown as made: the reason is said and the form stays", async ({ page }) => {
  await emptyBonuses(page, () => refusal(403, "forbidden"));
  const form = await fillCampaign(page);
  await form.getByRole("button", { name: "Start campaign" }).click();
  await expect(form.getByRole("alert")).toHaveText("Your role cannot do that.");
  await expect(form.getByLabel("Amount", { exact: true })).toHaveValue("375,50");
  await expect(page.getByText(/Campaign .* made\./)).toHaveCount(0);
});

test("a campaign refused with a conflict is never shown as made: the reason is said and the form stays", async ({ page }) => {
  await emptyBonuses(page, () => refusal(409, "conflict", "bonus_dates_invalid"));
  const form = await fillCampaign(page);
  await form.getByRole("button", { name: "Start campaign" }).click();
  await expect(form.getByRole("alert")).toHaveText("Check the dates: the start is today or later, the end is not before the start, at most 92 days.");
  await expect(form.getByLabel("Amount", { exact: true })).toHaveValue("375,50");
  await expect(page.getByText(/Campaign .* made\./)).toHaveCount(0);
});

test("a campaign sent again after a failed send is the same request with the same key, so no second campaign", async ({ page }) => {
  let works = false;
  const posts = await emptyBonuses(page, (call) => (works ? made(call) : refusal(503, "unavailable")));
  const form = await fillCampaign(page);
  const start = form.getByRole("button", { name: "Start campaign" });
  await start.click();
  await expect(form.getByRole("alert")).toBeVisible();
  const failed = posts().length;
  expect(failed).toBeGreaterThan(0);
  works = true;
  await start.click();
  await expect(detail(page)).toBeVisible();
  expect(posts()).toHaveLength(failed + 1);
  expect(new Set(posts().map((call) => call.key)).size).toBe(1);
  expect(new Set(posts().map((call) => JSON.stringify(call.body))).size).toBe(1);
});
