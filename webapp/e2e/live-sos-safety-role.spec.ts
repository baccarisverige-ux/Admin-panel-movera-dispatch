import { expect, test } from "@playwright/test";
import { API, SOS_INCIDENT, fakeTripServer, signIn } from "./live-fake";
import type { ServerIncident as Incident } from "../src/live/incidents";

/** An SOS for the Safety role (contract.json#adminMasking.sosReveal.who): it reads cases, never the drivers or cars list. */
const SAFETY = ["overview.read", "trips.read", "trips.annotate", "riders.read", "riders.viewSensitive", "incidents.read", "safety.edit"];

test("Safety admin without the drivers right: the driver's name, car and plate on the SOS, and the phones with the logged click", async ({ page }) => {
  const state = await fakeTripServer(page, { admin: { role: "safety", permissions: SAFETY }, incidents: [{ ...SOS_INCIDENT, driver: { name: "Anna Berg", car: "Volvo V60, Black", plate: "ABC123" } } as Incident] });
  await page.route(new RegExp(`${API.replace(/[.]/g, "\\.")}/api/v1/admin/(live/)?(drivers|vehicles)(\\?|$)`), (route) => (route.request().method() === "OPTIONS" ? route.fallback() : route.fulfill({ status: 403, headers: { "access-control-allow-origin": "*" }, json: { code: "forbidden", message: "No.", requestId: "r-403", retryable: false, reason: "missing_permission" } })));
  await signIn(page);
  await page.goto("/incidents?case=inc_1");
  const people = page.getByRole("region", { name: "People and trip" });
  // The click works for this role and its call is the logged one.
  await people.getByRole("button", { name: "Reveal both phones (SOS)" }).click();
  await expect.poll(() => state.calls.filter((call) => call.method === "POST" && call.path === "/api/v1/admin/incidents/inc_1/reveal-contacts").length).toBe(1);
  await expect(page.getByTestId("incident-revealed-contacts")).toContainText("+46701110001");
  await expect(people).toContainText("Driver Anna Berg");
  await expect(people).toContainText("Car ABC123 · Volvo V60, Black");
  // The case is taken and read again: the driver stays on the card.
  await page.getByRole("button", { name: "Take", exact: true }).click();
  const dialog = page.getByRole("dialog");
  if (await dialog.isVisible().catch(() => false)) await dialog.getByRole("button", { name: "Confirm" }).click();
  await expect(page.getByRole("article").first()).toContainText("inc_1 · Taken");
  await expect(people).toContainText("Driver Anna Berg");
});
