/**
 * Owner 2026-12-25 ("Yes, only the names"): a role without zones.read reads the names of its own zones
 * (GET /admin/zones/names), so its lists, zone names, ride times and money are the server's. A zone read that fails
 * shows the error with Try again, never an empty page.
 */
import { expect, test, type Page, type Route } from "@playwright/test";
import { ACTIVE_TRIP, CANCELLED_TRIP, COMPLETED_TRIP, fakeTripServer, signIn, SEED_ZONES, SOS_INCIDENT, type Incident } from "./live-fake";

const ROLES = {
  support: ["overview.read", "trips.read", "trips.annotate", "riders.read", "riders.viewSensitive", "support.reply"],
  safety: ["overview.read", "trips.read", "trips.annotate", "riders.read", "riders.viewSensitive", "incidents.read", "safety.edit"],
  finance: ["overview.read", "riders.read", "finance.read", "finance.edit", "payments.refund", "audit.read", "approval.decide"],
  content: ["overview.read", "settings.read", "settings.edit"],
};
type Role = keyof typeof ROLES;
type Scope = { zones: "all" | string[]; countries?: string[] };
/** The permission each read needs, as the server's routes have it. */
const NEEDS: [RegExp, string][] = [
  [/^\/zones(\/[^/]+\/queue-area)?$|^\/airport/, "zones.read"],
  [/^\/(drivers|fleets|vehicles|document-numbers|car-catalogue|bonuses)(\/|$)/, "drivers.read"],
  [/^\/(trips|live\/drivers|dispatch)(\/|$)/, "trips.read"],
  [/^\/(riders|reviews\/queue|blocked-pairs)(\/|$)/, "riders.read"],
  [/^\/(payouts|payments|refunds|drivers-owing|finance|cleaning-claims)(\/|$)/, "finance.read"],
  [/^\/(tickets|chats|support\/settings)(\/|$)/, "support.reply"],
  [/^\/(incidents|ride-checks)(\/|$)/, "incidents.read"],
  [/^\/(config|content|ratings|reviews\/rules|legal|surge)(\/|$)/, "settings.read"],
  [/^\/risk/, "safety.edit"], [/^\/approvals/, "approval.decide"], [/^\/audit/, "audit.read"], [/^\/agents/, "team.read"],
];
const CORS = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*", "content-type": "application/json" };
const SEK = (amountMinor: number) => ({ amountMinor, currency: "SEK" });
const MONEY = Object.fromEntries(["grossFares", "tips", "bonuses", "adjustments", "pickupPay", "feeShare", "moveraCommission", "moveraFees", "netEarnings", "cashCollectedByDriver", "paidOutByMovera"].map((name) => [name, SEK(1000)]));
const JULY = { ...COMPLETED_TRIP, tripId: "TN1", zoneId: "TN-TC", createdAt: "2026-07-10T08:00:00Z", acceptedAt: "2026-07-10T08:01:00Z", updatedAt: "2026-07-10T08:31:00Z", fare: { amountMinor: 52000, currency: "TND" } };
const BOOKED = { ...ACTIVE_TRIP, tripId: "T3001", kind: "scheduled", status: "accepted", version: 5, scheduledAt: "2099-01-01T08:00:00Z", reservation: { mode: "list", dispatchAt: "2099-01-01T07:40:00Z", freeChangeUntil: "2099-01-01T07:00:00Z", noDriver: false } };

/** Every read answers as the server's routes do for the role; `fail` answers the zone reads with that status instead. */
async function open(page: Page, role: Role, path: string, options: { scope?: Scope; fail?: { zones?: number; names?: number } } = {}) {
  const scope = options.scope ?? { zones: "all" };
  const asked: string[] = [];
  await fakeTripServer(page, { admin: { role, permissions: ROLES[role], scope }, incidents: [{ ...SOS_INCIDENT }] as Incident[], trips: [COMPLETED_TRIP, ACTIVE_TRIP, CANCELLED_TRIP, JULY, BOOKED].map((trip) => ({ ...trip })) } as never);
  await page.route(/\/api\/v1\/admin\//, async (route: Route) => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname.replace("/api/v1/admin", "");
    if (request.method() !== "GET") return route.fallback();
    asked.push(path);
    const answer = (status: number, body: unknown) => route.fulfill({ status, headers: CORS, body: JSON.stringify(body) });
    const failed = path === "/zones" ? options.fail?.zones : path === "/zones/names" ? options.fail?.names : undefined;
    if (failed) return answer(failed, { code: "unavailable", message: "The server is busy.", requestId: "r-503", retryable: true });
    if (path === "/zones/names") {
      const own = SEED_ZONES().filter((zone) => (scope.zones === "all" || scope.zones.includes(zone.zoneId)) && (!scope.countries || scope.countries.includes(zone.country)));
      return answer(200, { zones: own.map(({ zoneId, names, country }) => ({ zoneId, names, country })) });
    }
    const need = NEEDS.find(([pattern]) => pattern.test(path))?.[1];
    if (need && !ROLES[role].includes(need)) return answer(403, { code: "forbidden", message: "You do not have permission to do that.", reason: "missing_permission", requestId: "r-403", retryable: false });
    if (path === "/trips" && url.searchParams.get("kind") === "scheduled") return answer(200, { items: [BOOKED], nextCursor: null });
    if (path === "/chats") return answer(200, { items: [{ tripId: "T2002", status: "in_trip", zoneId: "Z001", riderFirstName: "Omar", driverFirstName: "Anna", messageCount: 2, lastMessageAt: "2026-10-26T09:13:00Z", lastFrom: "driver" }], nextCursor: null });
    if (path === "/finance/driver-income") return answer(200, { year: 2025, detail: "quarter", items: [{ kind: "driver", payeeId: "D1001", name: "Anna Berg", orgNumber: null, address: null, country: "SE", currency: "SEK", bank: null, driverIds: ["D1001"], rides: 3, ...MONEY, quarters: [1, 2, 3, 4].map((quarter) => ({ quarter, rides: 1, ...MONEY })) }], nextCursor: null, generatedAt: "2026-12-25T00:00:00Z" });
    return route.fallback();
  });
  await signIn(page);
  await page.goto(path);
  return { asked, options };
}

const CASES: [Role, string, string][] = [
  ["support", "/", "1 234,00"], ["support", "/trips", "T2001"], ["support", "/riders", "R501"], ["support", "/reservations", "Sergels torg"], ["support", "/support", "Charged too much"], ["support", "/chat", "Omar"], ["support", "/dispatch/map", "Trips in the book 2"], ["support", "/trips/T2001", "Stockholm County"], ["support", "/riders/R501", "Ida"], ["support", "/tickets/TK1", "The driver took a long way."],
  ["safety", "/", "1 234,00"], ["safety", "/trips", "T2001"], ["safety", "/riders", "R501"], ["safety", "/reservations", "Sergels torg"], ["safety", "/incidents", "1 unclaimed SOS"], ["safety", "/risk?tab=fraud", "2 people flagged"],
  ["finance", "/", "1 234,00"], ["finance", "/riders", "R501"], ["finance", "/riders/R501", "Ida"], ["finance", "/payments", "T2001"], ["finance", "/payments/pay_T2001", "520,00"], ["finance", "/payouts", "2026-10-19"], ["finance", "/driver-income", "Anna Berg"], ["finance", "/reports?tab=money", "Stockholm County"],
  ["content", "/", "1 234,00"],
];
for (const [role, path, text] of CASES) test(`${role} sees ${path}`, async ({ page }) => {
  await open(page, role, path);
  if (path.startsWith("/tickets/")) {
    // A conversation opens in the chat window, and only by a touch: an address alone shows the list.
    await page.getByTestId("live-ticket-list").getByRole("listitem").first().getByRole("button").click();
    return expect(page.getByTestId("chat-pop")).toContainText(text);
  }
  await expect(page.locator("main")).toContainText(text);
});

test("a ride in another country: its zone name, its local time and its own currency", async ({ page }) => {
  await open(page, "support", "/trips/TN1");
  const main = page.locator("main");
  await expect(main).toContainText("Greater Tunis");
  await expect(main).toContainText("10 Jul 2026, 09:00");
  await expect(main).toContainText("Rider paid52.000 DT");
  await expect(main).not.toContainText("520,00 kr");
});

for (const [word, scope, path] of [["one zone", { zones: ["Z001"] }, "/support"], ["one country", { zones: "all", countries: ["SE"] }, "/support"], ["every zone, one named in the address", { zones: "all" }, "/support?scope=Z001"]] as [string, Scope, string][]) test(`support of ${word} sees the tickets`, async ({ page }) => {
  await open(page, "support", path, { scope });
  await expect(page.locator("main")).toContainText("Charged too much");
});

for (const role of ["support", "safety", "finance", "content"] as const) test(`${role} of one zone: the zone picker has that zone and no other`, async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 900 });
  await open(page, role, "/", { scope: { zones: ["Z002"] } });
  await page.locator('[data-command="admin.ui.zones"].zone-trigger').click();
  const menu = page.locator(".zone-menu");
  await expect(menu).toContainText("Z002");
  await expect(menu).toContainText("Södermalm");
  await expect(menu).not.toContainText("Z001");
  await expect(page.locator(".country-switch button")).toHaveCount(1);
});

test("the Zones page stays closed for a role without zones.read", async ({ page }) => {
  await open(page, "support", "/zones");
  await expect(page.getByRole("heading", { level: 2, name: "No access" })).toBeVisible();
});

for (const [word, role, fail] of [["the zone list", "support", { zones: 503 }], ["the zone names", "support", { names: 503 }], ["the zone list", "finance", { zones: 500 }]] as [string, Role, { zones?: number; names?: number }][]) test(`${role}: when ${word} cannot be read the page says so with Try again, never an empty list`, async ({ page }) => {
  const path = role === "finance" ? "/payouts" : "/trips";
  const { options } = await open(page, role, "/waitlist");
  await expect(page.getByRole("heading", { level: 2 }).first()).toBeVisible();
  options.fail = fail;
  await page.goto(path);
  const main = page.locator("main");
  const line = main.getByRole("alert").filter({ has: page.getByRole("button", { name: "Try again" }) });
  await expect(line).toHaveCount(1);
  await expect(main).not.toContainText(role === "finance" ? "No payouts yet." : "No trips match.");
  options.fail = {};
  await line.getByRole("button", { name: "Try again" }).click();
  await expect(main).toContainText(role === "finance" ? "2026-10-19" : "T2001");
});

for (const [word, fail] of [["the zone list", { zones: 503 }], ["the zone names", { names: 503 }]] as [string, { zones?: number; names?: number }][]) test(`support: when ${word} cannot be read the Support page still shows the conversations the server gives`, async ({ page }) => {
  await open(page, "support", "/support", { fail });
  const main = page.locator("main");
  await expect(main).toContainText("Charged too much");
  await expect(main).not.toContainText("No tickets.");
});
