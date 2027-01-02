import { expect, test, type Locator, type Page, type Route } from "@playwright/test";
import { ACTIVE_TRIP, ADMIN, API, COMPLETED_TRIP, SOS_INCIDENT, VEHICLE, fakeSettings, fakeTripServer, signIn, type Incident } from "./live-fake";

/**
 * A Save beside a number box that is asked again waits, as on Pricing and Dispatch: else the page sends the number from
 * before, while another one stands in the box.
 */
const CORS = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*" };
const PERMISSIONS = [...ADMIN.permissions, "settings.read", "settings.edit", "settings.publish", "dispatch.edit", "alerts.manage", "incidents.read", "safety.edit", "zones.read", "support.read", "support.reply", "vehicles.edit", "vehicles.read"];
type Sent = { method: string; path: string; body: any };

async function open(page: Page, path: string): Promise<Sent[]> {
  await page.setViewportSize({ width: 1440, height: 1100 });
  await fakeTripServer(page, { admin: { language: "en", role: "super", permissions: PERMISSIONS }, incidents: [{ ...SOS_INCIDENT }] as Incident[] } as never);
  const server = await fakeSettings(page);
  for (const [key, entry] of server.docs) if (key.startsWith("pricing:")) (entry.document as Record<string, unknown>)["pickupLock"] = { meters: 300, source: "own" };
  const at = "2026-11-05T10:00:00Z";
  const tools: Record<string, unknown[]> = {
    "radar-zones": [{ radarZoneId: "rz_city", country: "SE", zoneId: "Z002", name: "City", polygon: [[59.3, 18.0], [59.3, 18.1], [59.35, 18.1]], version: 1, createdAt: at, updatedAt: at }],
    "radar-rules": [{ ruleId: "rr_fast", country: "SE", name: "Fast", radarZoneIds: ["rz_city"], seconds: 20, maxDrivers: 5, repeat: false, version: 1, createdAt: at, updatedAt: at }],
  };
  await page.route(/\/api\/v1\/admin\/dispatch\//, (route: Route) => {
    const method = route.request().method();
    if (method === "OPTIONS") return route.fulfill({ status: 204, headers: CORS });
    const rows = tools[new URL(route.request().url()).pathname.split("/")[5]!] ?? [];
    return route.fulfill({ status: 200, headers: CORS, json: method === "GET" ? { items: rows } : { ...(rows[0] as object), ...route.request().postDataJSON(), version: 2 } });
  });
  const sent: Sent[] = [];
  page.on("request", (request) => { if (request.url().startsWith(API) && !["GET", "OPTIONS"].includes(request.method())) sent.push({ method: request.method(), path: new URL(request.url()).pathname, body: request.postDataJSON() }); });
  await signIn(page, "Dashboard");
  await page.goto(path);
  return sent;
}
async function type(box: Locator, text: string) {
  await box.click();
  await box.fill("");
  await box.pressSequentially(text, { delay: 20 });
  await box.blur();
}
async function confirm(page: Page) {
  const modal = page.locator(".modal.open").last();
  const button = modal.getByRole("button", { name: "Confirm", exact: true });
  await button.waitFor();
  const reason = modal.getByLabel("Reason", { exact: true });
  if (await reason.count()) await reason.selectOption({ index: 1 });
  await button.click();
}

test("Alerts, an own rule: Save waits while the minutes are asked again", async ({ page }) => {
  const sent = await open(page, "/alerts?view=rules");
  await page.getByRole("button", { name: /New rule/ }).first().click();
  await page.getByRole("textbox", { name: "Rule name" }).fill("Few cars");
  const save = page.getByRole("button", { name: "Save rule" });
  for (const name of ["Rule minutes", "Rule number"]) {
    const box = page.getByRole("textbox", { name, exact: true });
    const before = await box.inputValue();
    await type(box, "1,500");
    await expect(box).toHaveAttribute("aria-invalid", "true");
    await expect(save, name).toBeDisabled();
    await type(box, before);
    await expect(save, name).toBeEnabled();
  }
  await type(page.getByRole("textbox", { name: "Rule minutes", exact: true }), "15");
  await save.click();
  await confirm(page);
  await expect.poll(() => sent.filter((call) => call.path.includes("/alerts/")).map((call) => JSON.stringify(call.body).match(/"forMin":([\d.]+)/)?.[1])).toEqual(["15"]);
});

test("Alerts, an own rule: Cancel and a new rule begin without the text that was asked again", async ({ page }) => {
  await open(page, "/alerts?view=rules");
  for (const round of [1, 2]) {
    await page.getByRole("button", { name: /New rule/ }).first().click();
    await page.getByRole("textbox", { name: "Rule name" }).fill("Few cars");
    await expect(page.getByRole("textbox", { name: "Rule minutes", exact: true })).toHaveValue("10");
    await expect(page.getByRole("button", { name: "Save rule" }), `round ${round}`).toBeEnabled();
    await type(page.getByRole("textbox", { name: "Rule minutes", exact: true }), "1,500");
    await page.getByRole("button", { name: "Cancel", exact: true }).click();
  }
});

test("Incidents, settings: Save waits beside a good change, and Undo takes the refused text away", async ({ page }) => {
  const sent = await open(page, "/incidents?view=settings");
  const take = page.getByRole("textbox", { name: /take within$/ }).first();
  const solve = page.getByRole("textbox", { name: /solve within$/ }).first();
  const [takeWas, solveWas] = [await take.inputValue(), await solve.inputValue()];
  const save = page.getByRole("button", { name: "Save settings" });
  const undo = page.getByRole("button", { name: "Undo changes" });
  await type(solve, "77");
  await expect(save).toBeEnabled();
  await type(take, "1,500");
  await expect(take).toHaveAttribute("aria-invalid", "true");
  await expect(save).toBeDisabled();
  await undo.click();
  await expect(take).toHaveValue(takeWas);
  await expect(solve).toHaveValue(solveWas);
  // A refused text alone can be taken away too.
  await type(take, "1,500");
  await expect(undo).toBeEnabled();
  await undo.click();
  await expect(take).toHaveValue(takeWas);
  await expect(undo).toBeDisabled();
  await type(take, "3");
  await save.click();
  await confirm(page);
  await expect.poll(() => sent.filter((call) => call.path.endsWith("/incidents/settings")).map((call) => JSON.stringify(call.body).match(/"takeMin":([\d.]+),"solveMin":([\d.]+)/)?.slice(1))).toEqual([["3", solveWas]]);
});

test("Dispatch, a radar zone rule: Save waits while a number is asked again", async ({ page }) => {
  const sent = await open(page, "/dispatch/radar?zone=Z002&tab=radar");
  await page.getByTestId("radar-zone-rules").getByRole("button", { name: "Edit" }).first().click();
  const save = page.getByRole("button", { name: "Save rule" });
  for (const [name, good] of [["Rule most drivers", "7"], ["Rule radar time", "25"]] as const) {
    const box = page.getByRole("textbox", { name, exact: true });
    await type(box, "10,000");
    await expect(box).toHaveAttribute("aria-invalid", "true");
    await expect(save, name).toBeDisabled();
    await type(box, good);
    await expect(save, name).toBeEnabled();
  }
  await save.click();
  await confirm(page);
  await expect.poll(() => sent.filter((call) => call.path.includes("radar-rules")).map((call) => [call.body.maxDrivers, call.body.seconds])).toEqual([[7, 25]]);
});

test("Pricing, the pickup circle: a refused text leaves nothing to publish on another tab", async ({ page }) => {
  const sent = await open(page, "/pricing?scope=standard-SE&zone=standard-SE&tab=fees");
  const box = page.getByLabel("Set pickup circle: price kept, no new lookup within", { exact: true });
  await type(box, "10,000");
  await page.getByRole("tab", { name: /Commission/ }).first().click();
  await expect(page.getByLabel("Movera commission", { exact: true }).first()).toBeVisible();
  await expect(page.locator('[data-command="admin.pricing.publish"]:visible')).toHaveCount(0);
  expect(sent.filter((call) => call.path.includes("/config/"))).toEqual([]);
});

test("Support settings: Undo takes a refused text away, and Save works again", async ({ page }) => {
  const settings = { country: "SE", rev: 1, replies: [], topics: [{ code: "payment", on: true, firstReplyMin: 60, solveHours: 24 }], deletionFollowUpDays: 30 };
  const sent = await open(page, "/trips");
  await page.route(`${API}/api/v1/admin/support/settings**`, (route) => {
    const method = route.request().method();
    return method === "OPTIONS" ? route.fulfill({ status: 204, headers: CORS }) : route.fulfill({ status: 200, headers: CORS, json: method === "PUT" ? { ...settings, ...route.request().postDataJSON(), rev: 2 } : settings });
  });
  await page.goto("/support?view=settings");
  const form = page.getByTestId("live-support-settings");
  await page.getByRole("tab", { name: "Settings" }).or(page.getByRole("button", { name: "Settings", exact: true })).or(form).first().waitFor();
  if (!(await form.isVisible())) await page.getByRole("tab", { name: "Settings" }).or(page.getByRole("button", { name: "Settings", exact: true })).first().click();
  const first = form.getByRole("textbox", { name: /first answer$/ });
  const solve = form.getByRole("textbox", { name: /solve$/ });
  const undo = form.getByRole("button", { name: "Undo changes" });
  const save = form.getByRole("button", { name: "Save settings" });
  await type(solve, "30");
  await type(first, "1,5");
  await expect(first).toHaveAttribute("aria-invalid", "true");
  await expect(save).toBeDisabled();
  await undo.click();
  await expect(first).toHaveValue("60");
  await expect(solve).toHaveValue("24");
  // A refused text alone can be taken away too.
  await type(first, "1,5");
  await undo.click();
  await expect(first).toHaveValue("60");
  await expect(undo).toBeDisabled();
  await type(solve, "36");
  await save.click();
  await expect.poll(() => sent.filter((call) => call.path.endsWith("/support/settings")).map((call) => [call.body.topics[0].firstReplyMin, call.body.topics[0].solveHours])).toEqual([[60, 36]]);
});

test("Car, year and seats: an empty or 0 box sends nothing, says why, and a good number goes", async ({ page }) => {
  const sent = await open(page, "/trips");
  await page.route(`${API}/api/v1/admin/vehicles**`, (route) => {
    const method = route.request().method();
    return method === "OPTIONS" ? route.fulfill({ status: 204, headers: CORS }) : route.fulfill({ status: 200, headers: CORS, json: method === "GET" ? { items: [VEHICLE], nextCursor: null } : { ...VEHICLE, ...route.request().postDataJSON(), version: 2 } });
  });
  await page.goto("/vehicles/V1");
  const save = page.getByRole("button", { name: "Save vehicle compliance" });
  for (const [label, was, low] of [["Year", "2022", "at least 1950"], ["Seats", "4", "at least 1"]] as const) {
    const box = page.getByLabel(label, { exact: true });
    await expect(box).toHaveValue(was);
    for (const [text, said] of [["", "Enter a whole number."], ["0", low]] as const) {
      await box.fill(text);
      await expect(save).toBeDisabled();
      await expect(page.locator("small.num-field-error")).toHaveText(said);
      await expect(box).toHaveValue(text);
    }
    await box.fill(was);
    await expect(save).toBeEnabled();
  }
  await page.getByLabel("Seats", { exact: true }).fill("6");
  await save.click();
  await confirm(page);
  await expect.poll(() => sent.filter((call) => call.method === "PATCH").map((call) => [call.body.year, call.body.seats])).toEqual([[2022, 6]]);
});

for (const [label, button, first, next, key, sentAs] of [
  ["Waiting minutes", "Save waiting time", "121", "1500", "waitingSeconds", [7260, 90000]],
  ["Driver pay", "Save driver pay", "90", "150", "driverPay", [{ amountMinor: 9000, currency: "SEK" }, { amountMinor: 15000, currency: "SEK" }]],
  // The same digit typed over the sent one.
  ["Waiting minutes", "Save waiting time", "7", "75", "waitingSeconds", [420, 4500]],
  ["Driver pay", "Save driver pay", "9", "95", "driverPay", [{ amountMinor: 900, currency: "SEK" }, { amountMinor: 9500, currency: "SEK" }]],
] as const) test(`Trip, ${label}: the next number typed while the last save is still on its way is sent whole${next.startsWith(first) ? " (it begins with the sent one)" : ""}`, async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1100 });
  await fakeTripServer(page, { admin: { role: "super", permissions: [...PERMISSIONS, "trips.intervene", "payments.refund", "finance.edit"] }, trips: [{ ...ACTIVE_TRIP, tripId: "T2007", driverId: "D1001", driver: COMPLETED_TRIP.driver }] } as never);
  const sent: unknown[] = [];
  let answer: (() => void) | null = null;
  await page.route(`${API}/api/v1/admin/trips/T2007/adjust`, async (route) => {
    if (route.request().method() === "POST") {
      sent.push(route.request().postDataJSON()[key]);
      if (sent.length === 1) await new Promise<void>((done) => { answer = done; });
    }
    return route.fallback();
  });
  await signIn(page, "Dashboard");
  await page.goto("/trips/T2007");
  const box = page.getByLabel(label, { exact: true });
  const save = page.getByRole("button", { name: button });
  await box.fill(first);
  await save.click();
  await confirm(page);
  await expect.poll(() => sent.length).toBe(1);
  await box.press("Control+a");
  await box.pressSequentially(next.slice(0, -1));
  answer!();
  await expect(page.locator('[data-command-button][aria-busy="true"]')).toHaveCount(0);
  await page.waitForTimeout(500); // the page has read the trip again
  await box.press("End");
  await box.press(next.slice(-1));
  await expect(box).toHaveValue(next);
  await save.click();
  await confirm(page);
  await expect.poll(() => sent).toEqual(sentAs);
});
