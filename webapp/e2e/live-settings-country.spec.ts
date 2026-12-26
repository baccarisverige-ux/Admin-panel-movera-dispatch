import { expect, test, type Page } from "@playwright/test";
import { ADMIN, API, fakeTripServer, signIn } from "./live-fake";

/** Incident and alert settings are per country: the page reads and saves the country the top bar shows. */
const ALL = { admin: { permissions: [...ADMIN.permissions, "incidents.read", "incidents.resolve", "alerts.manage"] } };
const confirm = async (page: Page) => {
  const dialog = page.getByRole("dialog");
  if (await dialog.isVisible().catch(() => false)) await dialog.getByRole("button", { name: "Confirm" }).click();
};

test("France used last, no country in the address: incident and alert settings are France's", async ({ page }) => {
  const state = await fakeTripServer(page, ALL);
  await signIn(page);
  await page.goto("/trips?country=FR");
  await expect(page.getByRole("heading", { level: 2, name: "Trips" })).toBeVisible();
  state.calls.length = 0;
  await page.goto("/incidents?view=settings");
  await expect(page.getByLabel("Settings for country")).toHaveValue("FR");
  await page.getByRole("switch", { name: /Live map on the case/ }).click();
  await page.getByRole("button", { name: "Save settings" }).click();
  await confirm(page);
  await expect.poll(() => state.calls.find((call) => call.method === "PUT" && call.path.includes("/admin/incidents/settings"))?.body).toMatchObject({ country: "FR" });
  await page.goto("/alerts?view=settings");
  await page.getByRole("tab", { name: "Settings" }).click();
  await page.getByRole("switch", { name: "Snooze" }).click();
  await page.getByRole("button", { name: "Save settings" }).click();
  await confirm(page);
  await expect.poll(() => state.calls.find((call) => call.method === "PUT" && call.path.includes("/admin/alerts/settings"))?.body).toMatchObject({ country: "FR" });
  const read = state.calls.filter((call) => call.method === "GET" && /incidents\/settings|alerts\/book/.test(call.path)).map((call) => /country=(\w+)/.exec(call.path)?.[1]);
  expect(new Set(read)).toEqual(new Set(["FR"]));
});

test("another country in the top bar: its own settings, never the unsaved or saved ones of the country before", async ({ page }) => {
  await fakeTripServer(page, ALL);
  const docs: Record<string, { rev: number; settings: Record<string, unknown> }> = { SE: { rev: 1, settings: { liveMap: true } }, FR: { rev: 1, settings: { liveMap: true } } };
  let slow = 0;
  await page.route(`${API}/api/v1/admin/incidents/settings**`, async (route) => {
    const request = route.request();
    if (request.method() === "OPTIONS") return route.fallback();
    const body = request.method() === "PUT" ? (request.postDataJSON() as { country: string; settings: Record<string, unknown> }) : null;
    const country = body?.country ?? new URL(request.url()).searchParams.get("country")!;
    if (body) docs[country] = { rev: docs[country]!.rev + 1, settings: body.settings };
    else await new Promise((done) => setTimeout(done, slow));
    await route.fulfill({ status: 200, headers: { "access-control-allow-origin": "*" }, json: docs[country] });
  });
  await signIn(page);
  await page.goto("/incidents?view=settings&country=SE");
  const map = page.getByRole("switch", { name: /Live map on the case/ });
  const country = page.getByLabel("Settings for country");
  await expect(map).toBeChecked();
  // Not saved for Sweden, then France: France's own value.
  await map.click();
  await expect(page.getByText("Changes not saved")).toBeVisible();
  await country.selectOption("FR");
  await expect(map).toBeChecked();
  await expect(page.getByText("Everything is saved")).toBeVisible();
  // Saved for France, then Sweden while its read is slow: Sweden's own value at once.
  await map.click();
  await page.getByRole("button", { name: "Save settings" }).click();
  await confirm(page);
  await expect.poll(() => docs["FR"]!.rev).toBe(2);
  await expect(page.getByText("Everything is saved")).toBeVisible();
  slow = 3_000;
  await country.selectOption("SE");
  await expect(country).toHaveValue("SE");
  expect(await map.isChecked()).toBe(true);
  expect(docs["SE"]!.rev).toBe(1);
});
