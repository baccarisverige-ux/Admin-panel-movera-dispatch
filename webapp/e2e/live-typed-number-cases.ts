import { expect, test, type Locator, type Page, type Route } from "@playwright/test";
import { ACTIVE_TRIP, ADMIN, API, COMPLETED_TRIP, VEHICLE, fakeSettings, fakeSurge, fakeTripServer, signIn } from "./live-fake";
import { defaultDoc } from "../src/drivers/onboardingSettings";

/**
 * A number means the same in every browser. A whole-number box takes digits only; the minutes of a surge at most two
 * decimals; a latitude or longitude at most six, with a comma or a point. Any other text stays as it was typed, is asked
 * again and nothing is sent. Run in an English and in a Swedish browser process (live-typed-numbers-english / -swedish).
 */
const CORS = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "GET,POST,PUT,PATCH,DELETE,OPTIONS", "access-control-expose-headers": "*" };
const json = (route: Route, status: number, body: unknown) => route.fulfill({ status, headers: { ...CORS, "content-type": "application/json" }, body: JSON.stringify(body) });
const ALL = { role: "super", permissions: [...ADMIN.permissions, "settings.read", "settings.edit", "settings.publish", "dispatch.edit", "trips.intervene", "riders.block", "support.reply", "finance.edit", "drivers.read", "drivers.activate", "documents.approve", "vehicles.edit", "zones.read"] };
/** Texts a whole-number box asks again. */
const AGAIN = ["1,5", "1.5", "1,500", "10,000", "10 000"];
type Call = { method: string; path: string; body: unknown };
type Box = {
  name: string; path: string; again?: string[]; good: [string, unknown][]; init?: Record<string, unknown>;
  answer?: (path: string, method: string, body: any) => unknown;
  ready?: (page: Page) => Promise<void>;
  box: (page: Page) => Locator;
  send: (page: Page) => Promise<void>;
  /** The value inside the request, or undefined when the request is not this box's. */
  value: (call: Call) => unknown;
};

async function confirm(page: Page) {
  const modal = page.locator(".modal.open").last();
  const button = modal.getByRole("button", { name: /^(Confirm|Save)$/ }).last();
  if (!(await button.waitFor({ timeout: 2_500 }).then(() => true, () => false))) return;
  const reason = modal.getByLabel("Reason", { exact: true });
  if (await reason.count()) {
    if ((await reason.evaluate((node) => node.tagName)) === "SELECT") { if (!(await reason.inputValue())) await reason.selectOption({ index: 1 }); }
    else if (!(await reason.inputValue())) await reason.fill("Checked by hand");
  }
  const typed = modal.getByLabel(/^Type .+ to confirm$/);
  if (await typed.count()) await typed.fill(((await modal.getByText(/^Type .+ to confirm$/).first().textContent()) ?? "").replace(/^Type | to confirm$/g, ""));
  await button.click({ timeout: 2_500 }).catch(() => undefined);
}
/**
 * True while a text is typed that is refused: its button is grey then, so there is nothing to press and nothing to confirm.
 * A button that is there and not grey is pressed as always. (Waiting for a grey button cost 5 s a text, half an hour a run.)
 */
let refused = false;
let grey = false;
async function press(button: Locator) {
  grey = refused && (await button.isDisabled({ timeout: 2_500 }).catch(() => false));
  if (!grey) await button.click({ timeout: 2_500 }).catch(() => undefined);
}
const topic = { code: "payment", on: true, firstReplyMin: 60, solveHours: 24 };
const support = { country: "SE", rev: 1, replies: [], topics: [topic], deletionFollowUpDays: 30 };
const trace = { enabled: true, apps: { driver: true, rider: true, admin: true }, keepDays: 30, everyMinutes: 10, defaultHours: 24 };
const sentry = { configured: true, apps: { rider: true, driver: true, admin: true }, keepDays: 90, netErrors: { rider: false, driver: false, admin: false } };
const at = (...keys: (string | number)[]) => (body: any) => keys.reduce((value, key) => value?.[key], body);
const supportBox = (name: string, label: string | null, key: string): Box => ({
  name, good: [["15", 15]], path: "/support?view=settings", answer: (p, m, body) => (p === "/admin/support/settings" ? (m === "PUT" ? { ...support, ...body, rev: 2 } : support) : undefined),
  ready: async (page) => { if (!(await page.getByTestId("live-support-settings").waitFor({ timeout: 4_000 }).then(() => true, () => false))) await page.getByRole("tab", { name: "Settings" }).or(page.getByRole("button", { name: "Settings", exact: true })).first().click(); },
  box: (page) => (label ? page.getByTestId("live-support-settings").getByLabel(new RegExp(`${label}$`)).first() : page.getByTestId("deletion-follow-up-days").locator("input")),
  send: async (page) => press(page.getByTestId("live-support-settings").getByRole("button", { name: /^Save/ }).last()),
  value: (call) => (call.method === "PUT" && call.path === "/admin/support/settings" ? (label ? at("topics", 0, key) : at(key))(call.body) : undefined),
});
const errorsAnswer = (p: string, m: string, body: any) => (p === "/admin/sentry/settings" ? { ...sentry, ...body } : p === "/admin/traces/settings" ? { ...trace, ...body } : p.startsWith("/admin/sentry/") || p.startsWith("/admin/traces") ? { items: [], nextCursor: null } : undefined);
const traceBox = (label: string, key: string): Box => ({
  name: `Bug traces: ${label}`, good: [["15", 15]], path: "/errors", answer: errorsAnswer, box: (page) => page.getByTestId("trace-settings").getByLabel(label, { exact: true }),
  send: async (page) => page.keyboard.press("Tab"), value: (call) => (call.method === "PUT" && call.path === "/admin/traces/settings" ? at(key)(call.body) : undefined),
});
const vehicleBox = (label: string, key: string, good: number, again: string[]): Box => ({
  name: `Car: ${label}`, path: "/vehicles/V1", again, good: [[String(good), good]], init: { vehicles: [{ ...VEHICLE }] }, answer: (p, m, body) => (m === "PATCH" && p.startsWith("/admin/vehicles/") ? { ...VEHICLE, ...body, version: 2 } : undefined),
  box: (page) => page.getByLabel(label, { exact: true }), send: async (page) => press(page.getByRole("button", { name: "Save vehicle compliance" })),
  value: (call) => (call.method === "PATCH" ? at(key)(call.body) : undefined),
});

async function openSurge(page: Page) {
  const layer = page.getByRole("button", { name: "Surge layer" }).first();
  if ((await layer.getAttribute("aria-pressed")) !== "true") await layer.click();
  // The zones are drawn in the map's picture: a click inside the northern one opens its pop-up.
  const map = page.locator(".maplibregl-canvas").first();
  const area = (await map.boundingBox())!;
  await expect(async () => {
    await map.click({ position: { x: area.width * 0.674, y: area.height * 0.467 }, timeout: 2_000 });
    await expect(page.getByTestId("surge-quick-popup")).toBeVisible({ timeout: 1_000 });
  }).toPass({ timeout: 30_000 });
}
const surgeMinutes = (call: Call) => {
  const body = call.body as { startAt?: string; endAt?: string } | null;
  return call.method === "PUT" && /\/zones\/[^/]+\/surge$/.test(call.path) ? (Date.parse(body?.endAt ?? "") - Date.parse(body?.startAt ?? "")) / 60_000 : undefined;
};

const AI = "Support AI";
const aiLimits = { answersPerTicket: 6, answersPerPersonDay: 21, usdPerDay: 1, usdPerMonth: 30, maxMessageChars: 900, answerSeconds: 14, pauseAfterErrors: 4, pauseMinutes: 12 };
const aiSaved = { rev: 3, countries: { SE: false, FR: false, TN: false }, model: "model-a", limits: aiLimits, ready: false, missing: ["key"], models: ["model-a"], testers: [] };
const aiBox = (label: string, key: keyof typeof aiLimits, again: string[], good: [string, unknown][]): Box => ({
  ...supportBox(`${AI}: ${label}`, null, ""), again, good, answer: (p, m, body) => (p === "/admin/support/ai" ? (m === "PUT" ? { ...aiSaved, ...body, rev: 4 } : aiSaved) : p === "/admin/support/settings" ? support : undefined),
  box: (page) => page.getByTestId("support-ai-settings").getByLabel(label), send: async (page) => press(page.getByTestId("support-ai-settings").getByRole("button", { name: "Save settings" })),
  value: (call) => (call.method === "PUT" && call.path === "/admin/support/ai" ? at("limits", key)(call.body) : undefined),
});
const cardSaved = { perHour: 3, perDay: 12, blockHours: 24, updatedAt: "2026-12-24T10:00:00Z" };
/** Payments, Card: a setting with its own Save and its own reason. */
const cardPage = (name: string, panel: string, box: string, path: string, saved: Record<string, unknown>, key: string, again: string[], good: [string, unknown][]): Box => ({
  name, again, good, path: "/payments?tab=card", answer: (p, m, body) => (p === path ? (m === "PUT" ? { ...saved, ...body } : saved) : undefined),
  box: (page) => page.getByTestId(box),
  send: async (page) => {
    const reason = page.getByTestId(panel).getByLabel("Reason");
    if (await reason.count()) await reason.fill("Checked by hand");
    const code = page.getByTestId(panel).getByLabel("Your 6-digit code");
    if (await code.count()) await code.fill("123456");
    await press(page.getByTestId(panel).getByRole("button", { name: "Save", exact: true }));
  },
  value: (call) => (call.method === "PUT" && call.path === path ? at(key)(call.body) : undefined),
});
const GROUPED = ["1,000", "1.000", "10.000", "10 000", "1,5"];

const BOXES: Box[] = [
  aiBox("Answers in one conversation", "answersPerTicket", GROUPED, [["15", 15]]),
  aiBox("Answers to one person in 24 hours", "answersPerPersonDay", GROUPED, [["1000", 1000]]),
  aiBox("Longest message (characters)", "maxMessageChars", [...GROUPED, "5,000"], [["5000", 5000]]),
  aiBox("Wait for an answer (seconds)", "answerSeconds", GROUPED, [["15", 15]]),
  aiBox("Pause after errors in a row", "pauseAfterErrors", GROUPED, [["15", 15]]),
  aiBox("Length of the pause (minutes)", "pauseMinutes", GROUPED, [["1000", 1000]]),
  aiBox("Most for one day (US dollars)", "usdPerDay", ["1,500", "1.500", "10 000"], [["1,5", 1.5], ["2.25", 2.25]]),
  aiBox("Most for one month (US dollars)", "usdPerMonth", ["10,000", "10.000", "1,500", "10 000"], [["10000", 10000], ["30,5", 30.5]]),
  cardPage("Card attempts: per hour", "card-limits", "card-limits-perHour", "/admin/payments/card-limits", cardSaved, "perHour", ["10.000", "1.000", "10,000"], [["10", 10]]),
  cardPage("Card attempts: per day", "card-limits", "card-limits-perDay", "/admin/payments/card-limits", cardSaved, "perDay", ["10.000", "1,000", "10 000"], [["100", 100]]),
  cardPage("Card attempts: block time", "card-limits", "card-limits-blockHours", "/admin/payments/card-limits", cardSaved, "blockHours", ["100.000", "1.000", "100,000"], [["100", 100]]),
  cardPage("Pause after a bank change: hours", "bank-hold-setting", "bank-hold-hours", "/admin/payments/bank-change-hold", { hours: 72, updatedAt: "2026-12-24T10:00:00Z" }, "hours", ["100.000", "1.000", "100,000"], [["100", 100], ["24", 24]]),
  { name: "Account deletion: erase after", path: "/riders", again: ["100.000", "100,000", "45.0"], good: [["100", 100]], box: (page) => page.getByTestId("deletion-setting").getByLabel("Erase after (days)"),
    send: async (page) => press(page.getByTestId("deletion-setting").getByRole("button", { name: "Save", exact: true })), value: (call) => (call.method === "PUT" && call.path.includes("country_rules") ? at("document", "accountDeletion", "eraseAfterDays")(call.body) : undefined) },
  { name: "Trip: waiting minutes", good: [["15", 900], [" 20 ", 1200], ["121", 7260], ["1500", 90000]], path: "/trips/T2007", init: { trips: [{ ...ACTIVE_TRIP, tripId: "T2007", driverId: "D1001", driver: COMPLETED_TRIP.driver }] },
    box: (page) => page.getByLabel("Waiting minutes"), send: async (page) => press(page.getByRole("button", { name: "Save waiting time" })),
    value: (call) => (call.method === "POST" && call.path.endsWith("/adjust") ? at("waitingSeconds")(call.body) : undefined) },
  { name: "Movera credit: trips that make a pair", good: [["15", 15]], path: "/payouts", box: (page) => page.getByTestId("movera-credit-pair-trips"), send: async (page) => press(page.getByTestId("movera-credit-cap-save")),
    value: (call) => (call.method === "PUT" && call.path.includes("country_rules") ? at("document", "moveraCredit", "pairTripsPerWeek")(call.body) : undefined) },
  { name: "Pay in the app: time to approve", path: "/settings", box: (page) => page.getByTestId("pay-in-app-wait-input"), again: [...AGAIN, "1,20"], good: [["150", 150]], send: async (page) => press(page.getByRole("button", { name: "Save the time to approve" })),
    value: (call) => (call.method === "PUT" && call.path.includes("country_rules") ? at("document", "appPaymentMethods", "approveWaitSeconds")(call.body) : undefined) },
  { name: "Rider: pause days", good: [["15", 15]], path: "/riders/R501", box: (page) => page.getByTestId("rider-moderation").getByLabel("Pause days"), send: async (page) => press(page.getByTestId("rider-moderation").getByRole("button", { name: "Pause", exact: true })),
    answer: (p, m) => (m === "POST" && p.endsWith("/moderation") ? { riderId: "R501", version: 9 } : undefined), value: (call) => (call.path.endsWith("/moderation") ? at("pauseDays")(call.body) : undefined) },
  supportBox("Support: first answer", "first answer", "firstReplyMin"),
  supportBox("Support: solve", "solve", "solveHours"),
  supportBox("Support: deletion follow-up days", null, "deletionFollowUpDays"),
  { name: "Errors: keep the view log", good: [["15", 15]], path: "/errors", answer: errorsAnswer, box: (page) => page.getByLabel("Keep the view log (days)"), send: async (page) => page.keyboard.press("Tab"),
    value: (call) => (call.method === "PUT" && call.path === "/admin/sentry/settings" ? at("keepDays")(call.body) : undefined) },
  traceBox("Keep traces (days)", "keepDays"), traceBox("Send every N minutes", "everyMinutes"), traceBox("On for (hours)", "defaultHours"),
  vehicleBox("Year", "year", 2021, [...AGAIN, "2,021"]), vehicleBox("Seats", "seats", 6, AGAIN),
  { name: "New category seats", path: "/pricing", again: [...AGAIN, "0,5"], good: [["6", 6]], answer: (p, m, body) => (m !== "GET" && p.startsWith("/admin/categories") ? { categoryId: "x", ...body } : undefined),
    ready: async (page) => { await page.getByRole("button", { name: /^Categories/ }).click(); const d = page.getByRole("dialog", { name: "Manage categories" }); await d.getByRole("button", { name: "New category" }).click(); await d.getByLabel("New category name").fill("Test car"); for (const l of ["Swedish", "French", "English"]) await d.getByLabel(`New category line · Short line in ${l}`).fill("x y z"); },
    box: (page) => page.getByLabel("New category seats"), send: async (page) => press(page.getByRole("dialog", { name: "Manage categories" }).getByRole("button", { name: "Add category" })),
    value: (call) => (call.method === "POST" && call.path.startsWith("/admin/categories") ? at("seats")(call.body) : undefined) },
  { name: "Event: latitude", path: "/dispatch?view=events", again: ["59,3312345", "1.059,33", "59 33"], good: [["59,33", 59.33], ["59.331234", 59.331234], ["-33,5", -33.5]], init: {}, answer: (p, m, body) => (p.startsWith("/admin/dispatch/") ? (m === "GET" ? { items: [] } : { eventId: "e1", version: 1, ...body }) : undefined),
    ready: async (page) => { await page.getByRole("button", { name: "New event" }).click(); const e = page.getByRole("region", { name: "Event" }); await e.getByLabel("Event name").fill("Final"); await e.getByLabel("Event starts").fill("2030-11-07T20:00"); await e.getByLabel("Event ends").fill("2030-11-07T23:30"); await e.getByLabel("Event longitude").fill("18"); for (const l of ["sv", "fr", "en"]) { await e.getByLabel(`Title for drivers (${l})`).fill("T"); await e.getByLabel(`Description for drivers (${l})`).fill("D"); } },
    box: (page) => page.getByLabel("Event latitude"), send: async (page) => press(page.getByRole("button", { name: "Save event" })), value: (call) => (call.method === "POST" && call.path.endsWith("/events") ? at("location", "lat")(call.body) : undefined) },
  { name: "Event: longitude", path: "/dispatch?view=events", again: ["9,5123456", "1.018,06", "18 06"], good: [["9,5", 9.5], ["18.06", 18.06], ["18,068581", 18.068581]], init: {}, answer: (p, m, body) => (p.startsWith("/admin/dispatch/") ? (m === "GET" ? { items: [] } : { eventId: "e1", version: 1, ...body }) : undefined),
    ready: async (page) => { await page.getByRole("button", { name: "New event" }).click(); const e = page.getByRole("region", { name: "Event" }); await e.getByLabel("Event name").fill("Final"); await e.getByLabel("Event starts").fill("2030-11-07T20:00"); await e.getByLabel("Event ends").fill("2030-11-07T23:30"); await e.getByLabel("Event latitude").fill("59"); for (const l of ["sv", "fr", "en"]) { await e.getByLabel(`Title for drivers (${l})`).fill("T"); await e.getByLabel(`Description for drivers (${l})`).fill("D"); } },
    box: (page) => page.getByLabel("Event longitude"), send: async (page) => press(page.getByRole("button", { name: "Save event" })), value: (call) => (call.method === "POST" && call.path.endsWith("/events") ? at("location", "lng")(call.body) : undefined) },
  { name: "Document: valid months", good: [["15", 15]], path: "/onboarding?view=steps", answer: (p, m, body) => (p.startsWith("/admin/config/onboarding") ? { doc: "onboarding", country: "SE", version: 1, liveVersion: 1, document: body?.document ?? defaultDoc("SE") } : undefined),
    ready: async (page) => { await page.getByRole("button", { name: /^Edit Driving licence/ }).click(); },
    box: (page) => page.getByTestId("valid-months").locator("input"), send: async (page) => { await press(page.getByTestId("type-dialog").getByRole("button", { name: "Save", exact: true })); await press(page.getByRole("button", { name: /^(Publish|Save and publish|Publish now)/ }).first()); },
    value: (call) => (call.method === "PUT" && call.path.startsWith("/admin/config/onboarding") ? at("document", "validMonths", "driving_license")(call.body) : undefined) },
  { name: "Category seats (edit)", path: "/pricing", again: [...AGAIN, "0,5"], good: [["6", 6]], answer: (p, m, body) => (m !== "GET" && p.startsWith("/admin/categories") ? { categoryId: "x", ...body } : undefined),
    ready: async (page) => { await page.getByRole("button", { name: /^Categories/ }).click(); await page.getByRole("dialog", { name: "Manage categories" }).getByRole("button", { name: "Edit Comfort" }).click(); },
    box: (page) => page.getByLabel("Category seats", { exact: true }), send: async (page) => press(page.getByRole("dialog", { name: "Manage categories" }).getByRole("button", { name: /^Save/ })),
    value: (call) => (call.method !== "GET" && call.path.startsWith("/admin/categories") ? at("seats")(call.body) : undefined) },
  { name: "Surge pop-up: minutes", path: "/?tab=live", again: ["7,525", "1,500", "10,000", "10 000"], good: [["15", 15]], ready: openSurge,
    box: (page) => page.getByTestId("surge-quick-popup").getByLabel("Surge minutes"), send: async (page) => press(page.getByTestId("surge-quick-popup").getByRole("button", { name: "OK", exact: true })),
    value: surgeMinutes },
  // A surge ends at a time, so a part of a minute is a real length; the pop-up closes after each start.
  ...[["7,5", 7.5], ["7.5", 7.5]].map(([text, minutes]): Box => ({ name: `Surge pop-up: ${text} minutes`, path: "/?tab=live", again: [], good: [[String(text), minutes]], ready: openSurge,
    box: (page) => page.getByTestId("surge-quick-popup").getByLabel("Surge minutes"), send: async (page) => press(page.getByTestId("surge-quick-popup").getByRole("button", { name: "OK", exact: true })),
    value: surgeMinutes })),
];

async function type(box: Locator, text: string) {
  await box.click();
  await box.press("Control+a");
  await box.press("Delete");
  await box.pressSequentially(text, { delay: 20 });
}

export function typedNumberCases(language: string) {
  test.describe.configure({ mode: "parallel" });
  for (const item of BOXES) test(`${language} browser · ${item.name}: only the number that was typed is sent`, async ({ page }) => {
    test.setTimeout(90_000);
    await page.setViewportSize({ width: 1440, height: 1000 });
    await fakeTripServer(page, { admin: { ...ALL }, ...(item.init ?? {}) } as never);
    const calls: Call[] = [];
    await fakeSettings(page);
    await fakeSurge(page);
    await page.route(`${API}/api/v1/admin/**`, (route) => {
      const request = route.request();
      if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers: CORS });
      const url = new URL(request.url());
      const path = url.pathname.replace("/api/v1", "");
      const body = request.method() === "GET" ? null : (request.postDataJSON() as unknown);
      calls.push({ method: request.method(), path: path + url.search, body });
      const found = item.answer?.(path, request.method(), body);
      return found === undefined ? route.fallback() : json(route, 200, found);
    });
    await signIn(page, "Dashboard");
    await page.goto(item.path);
    await item.ready?.(page);
    const box = item.box(page);
    await expect(box).toBeVisible({ timeout: 15_000 });
    const sent = () => calls.map(item.value).filter((value) => value !== undefined);
    for (const text of item.again ?? AGAIN) {
      await type(box, text);
      await expect.soft(box, `${text} stays as typed`).toHaveValue(text);
      await page.waitForTimeout(150); // the button has the state of this text
      refused = true;
      grey = false;
      await item.send(page);
      refused = false;
      if (!grey) await confirm(page);
      await page.waitForTimeout(300);
      expect.soft(sent(), `${text} sends nothing`).toEqual([]);
      calls.length = 0;
      if (test.info().errors.length) return;
    }
    for (const [text, number] of item.good) {
      calls.length = 0;
      await type(box, text);
      await item.send(page);
      await confirm(page);
      await expect.poll(sent, { message: `${text} is sent as it was typed` }).toEqual([number]);
      await page.waitForTimeout(300);
      if (item.name.startsWith("Event")) { await item.ready?.(page); }
    }
  });

  test(`${language} browser · an event saved with a longer latitude is never asked again for it`, async ({ page }) => {
    const text = { sv: "T", fr: "T", en: "T" };
    const saved = { eventId: "ev_1", version: 1, country: "SE", name: "Final", location: { lat: 59.37251234567, lng: 18.0002 }, startsAt: "2030-11-07T19:00:00.000Z", endsAt: "2030-11-07T22:30:00.000Z", on: true, details: { title: text, description: text } };
    await fakeTripServer(page, { admin: { ...ALL } } as never);
    await fakeSettings(page);
    const sent: unknown[] = [];
    await page.route(`${API}/api/v1/admin/dispatch/events**`, (route) => {
      const method = route.request().method();
      if (method === "OPTIONS") return route.fulfill({ status: 204, headers: CORS });
      if (method !== "GET") sent.push((route.request().postDataJSON() as { location: unknown }).location);
      return json(route, 200, method === "GET" ? { items: [saved] } : { ...saved, version: 2 });
    });
    await signIn(page, "Dashboard");
    await page.goto("/dispatch?view=events");
    await page.getByRole("button", { name: "Edit", exact: true }).first().click();
    await expect(page.getByLabel("Event latitude")).toHaveValue("59.37251234567");
    await type(page.getByLabel("Event longitude"), "18,5");
    await press(page.getByRole("button", { name: "Save event" }));
    await confirm(page);
    await expect.poll(() => sent).toEqual([{ lat: 59.37251234567, lng: 18.5 }]);
  });

  test(`${language} browser · waiting minutes: an emptied box sends nothing and shows the trip's own minutes again`, async ({ page }) => {
    await fakeTripServer(page, { admin: { ...ALL }, trips: [{ ...ACTIVE_TRIP, tripId: "T2007", driverId: "D1001", driver: COMPLETED_TRIP.driver }] } as never);
    await signIn(page, "Dashboard");
    await page.goto("/trips/T2007");
    const box = page.getByLabel("Waiting minutes");
    const before = await box.inputValue();
    expect(before, "minutes, or empty when the trip has none").toMatch(/^\d*$/);
    await box.fill("");
    await expect(page.getByRole("button", { name: "Save waiting time" })).toBeDisabled();
    await expect(page.getByTestId("waiting-block")).toHaveText("Enter a whole number.");
    await box.fill("-5");
    await expect(page.getByTestId("waiting-block")).toHaveText("at least 0");
    await box.fill("");
    await box.blur();
    await expect(box).toHaveValue(before);
  });
}
