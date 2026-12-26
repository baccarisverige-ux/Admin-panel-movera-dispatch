import { expect, test, type Page } from "@playwright/test";
import { ACTIVE_TRIP, ADMIN, COMPLETED_TRIP, RIDERS, RIDE_CHECK_HELP, RIDE_CHECK_SILENT, fakeSettings, fakeTripServer, signIn, type Incident } from "./live-fake";

/**
 * What the rider or driver answered in Ride check (contract v0.18.285, safety.rideCheck.details), against a faked
 * server: the reason, the follow-up answers and the own words are in the Ride checks log, in the case and on the trip
 * page; the own words are never in the alarm or the case list. RIDE_ANSWERS_SHOTS=<dir> saves the pictures.
 */
const SAFETY = { permissions: [...ADMIN.permissions, "incidents.read", "safety.edit"] };
const SHOTS = process.env["RIDE_ANSWERS_SHOTS"];
const NOTE = "The gearbox stopped. <b>We stand</b> by the red house.";
const answers = [{ questionId: "car_safe_place", optionId: "yes" }, { questionId: "can_continue", optionId: "no" }];
const details = { reasonCode: "car_broke_down", answers, note: NOTE };
const trip = { ...ACTIVE_TRIP, tripId: "T2007", driverId: "D1001", driver: COMPLETED_TRIP.driver, rideCheck: { checkId: "rc-1", trigger: "long_stop", askedAt: "2026-10-26T09:40:00Z", answerBy: "2026-10-26T09:42:00Z", answers: { rider: "ok", driver: "ok" } } };
const rows = [
  { tripId: "T2007", zoneId: "Z001", checkId: "rc-1", side: "rider", trigger: "long_stop", origin: "server", shownAt: "2026-10-26T09:40:00Z", answer: "ok", answeredAt: "2026-10-26T09:40:30Z", incidentId: "inc_4", ...details },
  { tripId: "T2007", zoneId: "Z001", checkId: "rc-1", side: "driver", trigger: "long_stop", origin: "server", shownAt: "2026-10-26T09:40:00Z", answer: "ok", answeredAt: "2026-10-26T09:40:40Z", reasonCode: "traffic" },
];
const reported = { ...RIDE_CHECK_SILENT, raisedBy: "rider", tripId: "T2007", rideCheck: { checkId: "rc-1", trigger: "long_stop", by: "rider", answer: "reported", shownAt: "2026-10-26T09:40:00Z", answeredAt: "2026-10-26T09:40:30Z", ...details } };
const help = { ...RIDE_CHECK_HELP, rideCheck: { ...RIDE_CHECK_HELP.rideCheck, reasonCode: "accident", answers: [{ questionId: "anyone_hurt", optionId: "yes" }], note: "Private words of the driver" } };

async function open(page: Page, path: string, incidents: unknown[] = [reported], language?: string) {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await fakeTripServer(page, { admin: { ...SAFETY, ...(language ? { language } : {}) }, trips: [structuredClone(trip)] as never, riders: RIDERS.map((rider) => ({ ...rider })), rideChecks: rows, incidents: structuredClone(incidents) as Incident[] });
  await fakeSettings(page);
  await signIn(page, language === "sv" ? "Kontrollpanel" : language === "fr" ? "Tableau de bord" : "Dashboard");
  await page.goto(path);
}
const shot = async (page: Page, selector: string, name: string) => {
  if (!SHOTS) return;
  await page.locator(selector).first().scrollIntoViewIfNeeded();
  await page.locator(selector).first().screenshot({ path: `${SHOTS}/${name}.png` });
};

test("the Ride checks log shows the reason, the follow-up answers and the own words of each side", async ({ page }) => {
  await open(page, "/incidents?view=ridechecks");
  const row = page.locator(".rc-table tbody tr").first();
  await expect(row).toBeVisible();
  await shot(page, ".rc-table-wrap", "log");
  await expect(row).toContainText("The car broke down");
  await expect(row).toContainText("Is the car in a safe place? Yes");
  await expect(row).toContainText("Can you continue the trip? No");
  await expect(row).toContainText(NOTE);
  await expect(row).toContainText("Traffic or road works");
  expect(await page.locator(".rc-table-wrap").evaluate((wrap) => wrap.scrollWidth <= wrap.clientWidth + 1)).toBe(true);
});

test("a reported case: what was reported, never No answer, no alarm; the own words only in the case", async ({ page }) => {
  await open(page, "/incidents?case=inc_4");
  const part = page.locator(".rc-live");
  await expect(part).toBeVisible();
  await shot(page, ".op-case-view", "case-reported");
  const inList = page.locator(".op-case", { hasText: "inc_4" });
  await expect(inList).toContainText("Reported: The car broke down");
  await expect(inList).not.toContainText("gearbox");
  await expect(part).toContainText("Reported: The car broke down");
  await expect(part).toContainText("Can you continue the trip?");
  await expect(part).toContainText(NOTE);
  await expect(part.locator("dd b", { hasText: "We stand" })).toHaveCount(0);
  await expect(part).toContainText("The case opened without the alarm sound.");
  // The driver reported too: a trip has one case, so that answer is named here with the way to the list.
  const other = page.getByTestId("other-report");
  await expect(other).toHaveText("The driver answered the Ride check: Traffic or road works · Ride checks");
  await expect(other.getByRole("link", { name: "Ride checks" })).toHaveAttribute("href", "/incidents?view=ridechecks");
  await expect(page.locator(".op-case-view")).not.toContainText("No answer");
  await expect(page.locator(".incident-ring")).toHaveCount(0);
});

test("I need help with a reason: the alarm rings as before and never carries the own words", async ({ page }) => {
  await open(page, "/incidents?case=inc_3", [help]);
  await expect(page.locator(".rc-live")).toContainText("I need help · Accident or collision");
  await expect(page.locator(".rc-live")).toContainText("Private words of the driver");
  await expect(page.locator(".rc-live dd[data-worry=true]")).toHaveText("Yes");
  const ring = page.locator(".incident-ring[data-kind=ride_check]");
  await expect(ring).toContainText("Ride check · I need help");
  await expect(ring).not.toContainText("Private words");
});

test("the trip page: the trip tools and the timeline say what each side reported", async ({ page }) => {
  await open(page, "/trips/T2007");
  const tools = page.getByTestId("trip-ride-check");
  await expect(tools).toBeVisible();
  await shot(page, "[data-testid=trip-ride-check]", "trip-tools");
  await expect(tools).toContainText("Rider: Reported: The car broke down · Driver: Reported: Traffic or road works");
  await expect(tools).not.toContainText("gearbox");
  await expect(page.getByTestId("trip-timeline")).toContainText("Ride check, rider: The car broke down");
});

for (const [language, words] of [["sv", ["Rapporterat: Bilen gick sönder", "Med egna ord", "Ärendet öppnades utan larmljud."]], ["fr", ["Signalé : La voiture est tombée en panne", "Avec ses propres mots", "Le dossier s’est ouvert sans son d’alarme."]]] as const) {
  test(`the reported case in ${language}`, async ({ page }) => {
    await open(page, "/incidents?case=inc_4", [reported], language);
    await expect(page.locator(".rc-live")).toBeVisible();
    await shot(page, ".rc-live", `case-reported-${language}`);
    for (const word of words) await expect(page.locator(".rc-live")).toContainText(word);
    await expect(page.locator(".rc-live")).not.toContainText("Reported");
  });
}
