import { expect, test, type Locator, type Page, type Route } from "@playwright/test";
import { ADMIN, API, fakeSettings, fakeTripServer, signIn } from "./live-fake";

/**
 * A whole number takes digits only: "10,000" and "10.000" can mean two numbers, so they are asked again and nothing is
 * sent. A refused box puts the saved number back, so no half typed number is published later.
 */
const CORS = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "GET,POST,PUT,PATCH,DELETE,OPTIONS", "access-control-expose-headers": "*" };
const WHOLE = "Enter a whole number.";
const DECIMAL = "Enter a number like 12.5, without spaces or thousands separators.";
type Call = { method: string; path: string; body: Record<string, unknown> };
type Doc = Record<string, unknown>;

async function open(page: Page, path: string) {
  await page.setViewportSize({ width: 1440, height: 1100 });
  await fakeTripServer(page, { admin: { language: "en", role: "super", permissions: [...ADMIN.permissions, "settings.read", "settings.edit", "settings.publish", "dispatch.edit"] } } as never);
  const server = await fakeSettings(page);
  for (const [key, entry] of server.docs) if (key.startsWith("pricing:")) (entry.document as Doc)["pickupLock"] = { meters: 300, source: "own" };
  const google: Call[] = [];
  let budget = { dailyLimit: 2000, quotesPerDay: 1000 };
  await page.route(`${API}/api/v1/admin/maps/google-budget`, (route: Route) => {
    const request = route.request();
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers: CORS });
    if (request.method() === "PUT") {
      budget = request.postDataJSON();
      google.push({ method: "PUT", path: "google-budget", body: budget });
    }
    return route.fulfill({ status: 200, headers: { ...CORS, "content-type": "application/json" }, body: JSON.stringify({ ...budget, roadLinesPerDay: budget.dailyLimit - budget.quotesPerDay, today: { day: "2027-01-01", quotes: 12, roadLines: 7 } }) });
  });
  await signIn(page, "Dashboard");
  await page.goto(path);
  return () => [...(server.sent as Call[]), ...google].filter((call) => call.method !== "GET");
}
/** Key by key, as a person types. */
async function type(box: Locator, text: string) {
  await expect(box).toBeEnabled();
  await box.click();
  await box.fill("");
  await box.pressSequentially(text, { delay: 30 });
  await box.blur();
}
const messageOf = async (page: Page, box: Locator) => page.locator(`[id="${await box.getAttribute("aria-describedby")}"]`);

const PRICING = "/pricing?scope=standard-SE&zone=standard-SE&tab=";
const TIPS = { path: `${PRICING}extras`, command: "admin.pricing.saveCountry" };
const FEES = { path: `${PRICING}fees`, command: "admin.pricing.publish" };
const RULES = { path: "/dispatch?zone=Z002&tab=rides", command: "admin.dispatch.publish" };
const BOOKINGS = { path: "/dispatch?zone=Z002&tab=reservations", command: "admin.dispatch.publish" };
const BOXES = [
  { ...TIPS, label: "Sign-in SMS per day, at most" },
  { ...TIPS, label: "Daily limit (SMS per 24 hours, all other countries together)" },
  { ...TIPS, label: "Per calling code (SMS per 24 hours)" },
  { ...TIPS, label: "All sign-in SMS per minute, at most" },
  { ...FEES, label: "Shortest trip" },
  { ...FEES, label: "Set pickup circle: price kept, no new lookup within" },
  { ...RULES, label: "Pickup move limit" },
  { ...RULES, label: "Shortest ride (m)" },
  { ...BOOKINGS, label: "Rider reminder, minutes before pickup" },
];
for (const { path, command, label } of BOXES) test(`${label}: a text that is not digits only is refused, the saved number stays, nothing can be sent`, async ({ page }) => {
  const sent = await open(page, path);
  const box = page.getByLabel(label, { exact: true }).first();
  const save = page.locator(`[data-command="${command}"]:visible`).first();
  for (const text of ["10,000", "10.000", "1,500", "1,000", "10 000"]) {
    await type(box, text);
    await expect(box).toHaveValue(text);
    await expect(box).toHaveAttribute("aria-invalid", "true");
    await expect(await messageOf(page, box)).toHaveText(WHOLE);
    if (await save.count()) await expect(save).toBeDisabled();
  }
  expect(sent()).toEqual([]);
});

for (const label of ["Sign-in SMS per day, at most", "Shortest trip"]) test(`${label}: a pasted "1,500" is refused and a good number right after it is taken`, async ({ page }) => {
  const at = BOXES.find((item) => item.label === label)!;
  await open(page, at.path);
  const box = page.getByLabel(label, { exact: true }).first();
  await box.fill("1,500");
  await expect(box).toHaveValue("1,500");
  await expect(await messageOf(page, box)).toHaveText(WHOLE);
  await type(box, " 1500 ");
  await expect(box).not.toHaveAttribute("aria-invalid", "true");
  await expect(page.locator(`[data-command="${at.command}"]:visible`).first()).toBeEnabled();
});

test("the sign-in SMS limit: the page names the new number only when it is taken", async ({ page }) => {
  await open(page, `${PRICING}extras`);
  const box = page.getByLabel("Sign-in SMS per day, at most", { exact: true }).first();
  await type(box, "10,000");
  await expect(page.getByText(/Sign-in SMS per day: 200 →/)).toHaveCount(0);
  await type(box, "10000");
  await expect(page.getByText("Sign-in SMS per day: 200 → 10000").first()).toBeVisible();
});

test("Google budget: a refused text is not saved, in both boxes, with a comma, a point or a space", async ({ page }) => {
  const sent = await open(page, "/settings");
  const panel = page.getByTestId("google-budget");
  const save = panel.getByRole("button", { name: "Save Google budget" });
  for (const [label, texts] of [["Quotes per day", ["10,000", "10.000", "1,500", "10 000"]], ["Daily limit (Google calls)", ["100,000", "150 000", "150.000"]]] as const) {
    const box = panel.getByLabel(label, { exact: true });
    for (const text of texts) {
      await type(box, text);
      await expect(box).toHaveAttribute("aria-invalid", "true");
      await expect(panel.getByText(WHOLE)).toBeVisible();
      await expect(save).toBeDisabled();
    }
    await type(box, label === "Quotes per day" ? "1000" : "2000");
  }
  expect(sent()).toEqual([]);
  // A good number in one box waits while the other box is refused.
  await type(panel.getByLabel("Daily limit (Google calls)", { exact: true }), "3000");
  await type(panel.getByLabel("Quotes per day", { exact: true }), "1,500");
  await expect(save).toBeDisabled();
  await type(panel.getByLabel("Quotes per day", { exact: true }), "1500");
  await save.click();
  await expect.poll(() => sent().map((call) => call.body)).toEqual([{ dailyLimit: 3000, quotesPerDay: 1500 }]);
});

test("Request limits: a refused text keeps Save waiting, also with a good change beside it", async ({ page }) => {
  const sent = await open(page, "/settings");
  const panel = page.getByTestId("request-limits");
  const save = panel.getByRole("button", { name: "Save request limits" });
  await type(panel.getByLabel("Sign-in codes per phone number per hour", { exact: true }), "9");
  await expect(save).toBeEnabled();
  const box = panel.getByLabel("Sign-in codes per internet address per hour", { exact: true });
  for (const text of ["10,000", "30.000", "10 000"]) {
    await type(box, text);
    await expect(panel.getByText(WHOLE)).toBeVisible();
    await expect(save).toBeDisabled();
  }
  expect(sent()).toEqual([]);
});

test("guard: a box that takes decimals still does, a percent at most two of them", async ({ page }) => {
  await open(page, `${PRICING}commission`);
  const box = page.getByLabel("Movera commission", { exact: true }).first();
  for (const text of ["12,5", "12.25"]) {
    await type(box, text);
    await expect(box).not.toHaveAttribute("aria-invalid", "true");
  }
  await type(box, "1,500");
  await expect(box).toHaveAttribute("aria-invalid", "true");
  await expect(await messageOf(page, box)).toHaveText(DECIMAL);
  await expect(page.locator('[data-command="admin.pricing.publish"]:visible')).toHaveCount(0);
});

const DISPATCH = (tab: string) => ({ path: `/dispatch?zone=Z002&tab=${tab}`, command: "admin.dispatch.publish" });
// A distance, hours, minutes with a part, a factor: a comma or a point, at most two decimals, as a percent has.
const AGAIN = ["1,500", "1.500", "2.125"];
const PARTS = [
  { ...DISPATCH("rides"), label: "Free wait per stop", again: AGAIN },
  { ...DISPATCH("drivers"), label: "Work hours before rest", again: AGAIN },
  { ...DISPATCH("best"), label: "Farthest pickup", again: AGAIN },
  { ...DISPATCH("modes"), label: "Busy level for Radar", again: AGAIN },
  { ...DISPATCH("offers"), label: "Rider raise limit", again: ["1,500", "1.500"] },
  { ...DISPATCH("reservations"), label: "Long trip from", again: ["25,500", "25.500", "25.125"] },
];
for (const { path, command, label, again } of PARTS) test(`${label}: "1,500" is asked again and not read as 1.5, a part with a comma or a point is taken`, async ({ page }) => {
  const sent = await open(page, path);
  const box = page.getByRole("textbox", { name: label, exact: true }).first();
  const before = await box.inputValue();
  for (const text of again) {
    await type(box, text);
    await expect(box).toHaveValue(text);
    await expect(box).toHaveAttribute("aria-invalid", "true");
    await expect(await messageOf(page, box)).toHaveText(DECIMAL);
    const save = page.locator(`[data-command="${command}"]:visible`).first();
    if (await save.count()) await expect(save).toBeDisabled();
  }
  for (const text of ["1,5", "1.25", before]) {
    await type(box, text);
    const message = await box.getAttribute("aria-invalid") === "true" ? await (await messageOf(page, box)).textContent() : "";
    expect(message, text).not.toBe(DECIMAL);
  }
  expect(sent()).toEqual([]);
});
