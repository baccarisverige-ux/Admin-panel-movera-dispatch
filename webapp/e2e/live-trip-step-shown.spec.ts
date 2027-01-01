import { expect, test, type Page } from "@playwright/test";
import { ACTIVE_TRIP, ADMIN, fakeTripServer, signIn } from "./live-fake";

/** DEEP-ADMIN-CANCEL-ON-CHANGED-RIDE on the real pages: a step is for the ride its dialog showed. */
const CHANGED = "Someone changed this since you opened it. The page shows the newest version; make your change again.";
if (process.env.PW_SHOTS) test.use({ deviceScaleFactor: 2 });
const shot = async (page: Page, name: string) => { if (process.env.PW_SHOTS) await page.screenshot({ path: `${process.env.PW_SHOTS}/${name}.png` }); };
const RIGHTS = { language: "en", permissions: [...ADMIN.permissions, "trips.intervene"] };
const ARRIVED = { ...ACTIVE_TRIP, status: "arrived" };
const BOOKED = { ...ACTIVE_TRIP, tripId: "T3001", kind: "scheduled", status: "accepted", version: 5, scheduledAt: "2099-01-01T08:00:00Z", reservation: { mode: "list", dispatchAt: "2099-01-01T07:40:00Z", freeChangeUntil: "2099-01-01T07:00:00Z", noDriver: false } };

test.describe.configure({ timeout: 90_000 });

async function openCancel(page: Page, trip: Record<string, unknown>, path: string, command: string) {
  await page.setViewportSize({ width: 1440, height: 1000 });
  const state = await fakeTripServer(page, { trips: [trip] as never, admin: RIGHTS as never });
  await signIn(page);
  await page.goto(path);
  await page.locator(`button[data-command="${command}"]`).click();
  const dialog = page.locator(".modal.open").last();
  await expect(dialog).toBeVisible();
  return { state, dialog };
}
/** The ride moves on at the server while the dialog is open. */
function change(state: Awaited<ReturnType<typeof fakeTripServer>>, more: Record<string, unknown>) {
  const now = state.trips[0] as Record<string, unknown>;
  state.trips[0] = { ...now, ...more, version: Number(now["version"]) + 1 } as never;
}
const writes = (state: Awaited<ReturnType<typeof fakeTripServer>>) => state.calls.filter((call) => call.method === "POST" && call.path.includes("/admin/trips/")).map((call) => call.path);

for (const reread of [false, true]) {
  test(`Cancel trip: the rider got in while the dialog was open${reread ? ", and the page behind it was read again" : ""}: nothing is sent and the page shows the newest ride`, async ({ page }) => {
    const { state, dialog } = await openCancel(page, ARRIVED, "/trips/T2002", "admin.trip.cancel");
    await dialog.getByLabel("Cancel reason").selectOption({ index: 1 });
    change(state, { status: "rider_onboard" });
    if (reread) {
      const before = state.calls.length;
      await expect.poll(() => state.calls.slice(before).some((call) => call.method === "GET" && call.path.includes("/admin/trips")), { timeout: 20_000 }).toBe(true);
      await page.waitForTimeout(1_000);
    }
    await shot(page, `order10-dialog${reread ? "-reread" : ""}`);
    await dialog.getByRole("button", { name: /^Confirm$/ }).click();
    await expect(page.getByText(CHANGED).first()).toBeVisible();
    expect(writes(state)).toEqual([]);
    await expect(page.getByText("Rider onboard").first()).toBeVisible();
    await page.getByText(CHANGED).first().scrollIntoViewIfNeeded();
    await shot(page, `order10-told${reread ? "-reread" : ""}`);
  });
}

test("Cancel trip: the ride is as the dialog showed: sent once", async ({ page }) => {
  const { state, dialog } = await openCancel(page, ARRIVED, "/trips/T2002", "admin.trip.cancel");
  await dialog.getByLabel("Cancel reason").selectOption({ index: 1 });
  await dialog.getByRole("button", { name: /^Confirm$/ }).click();
  await expect.poll(() => writes(state)).toEqual(["/api/v1/admin/trips/T2002/cancel"]);
});

for (const reread of [false, true]) {
  test(`Reservations: the driver gave the booked ride back and another has it${reread ? ", and the list was read again" : ""}: nothing is sent, the list shows the newest`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 1000 });
    const state = await fakeTripServer(page, { trips: [BOOKED] as never, admin: RIGHTS as never });
    await signIn(page);
    await page.goto("/reservations");
    const row = page.getByTestId("resv-T3001");
    await row.getByRole("button", { name: "Take the driver off" }).click();
    await row.getByLabel("Reason", { exact: true }).fill("He asked for it");
    change(state, { driverId: "D1000", driver: { driverId: "D1000", firstName: "Anna" } });
    if (reread) await expect(row.getByRole("link", { name: "Anna" })).toBeVisible({ timeout: 45_000 });
    await row.getByRole("button", { name: "Confirm" }).click();
    await expect(page.getByText(CHANGED)).toBeVisible();
    expect(writes(state)).toEqual([]);
    await expect(row.getByRole("link", { name: "Anna" })).toBeVisible();
    await shot(page, `order10-list${reread ? "-reread" : ""}`);
    // The admin looks again and makes the change on the ride as it is now: sent once.
    await row.getByRole("button", { name: "Take the driver off" }).click();
    await row.getByRole("button", { name: "Confirm" }).click();
    await expect.poll(() => writes(state)).toEqual(["/api/v1/admin/trips/T3001/reservation/unassign"]);
  });
}
