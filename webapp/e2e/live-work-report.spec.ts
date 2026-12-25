import { expect, test, type Page } from "@playwright/test";
import { ADMIN, fakeTripServer, signIn } from "./live-fake";

/** Reports › Admin work on live: changes of a zone (AuditEntry.zoneId, contract 0.18.294), names and roles of the team. */
const at = () => new Date(Date.now() - 60_000).toISOString();
const row = (auditId: string, actorId: string, over: object = {}) => ({ auditId, at: at(), actor: "admin", actorId, action: "config.publish", targetType: "config", targetId: "pricing", result: "committed", after: { version: 3 }, requestId: auditId, ...over });
const ROWS = [
  row("w1", "A1", { actorRole: "super", zoneId: "Z001" }),
  row("w2", "A1", { actorRole: "super", zoneId: "standard-SE" }),
  row("w3", "A1", { actorRole: "super" }),
  row("w4", "A1", { actorRole: "super", zoneId: "standard-FR" }),
  row("w5", "adm_01JXYZABCDEF", { actorRole: "finance", zoneId: "Z002" }),
  row("w7", "adm_01JXYZZZZZZZ", { actorRole: "ops", zoneId: "FR-OLD" }),
  row("w8", "adm_01JXYZZZZZZZ", { actorRole: "ops", zoneId: "Z099" }),
  row("w6", "system", { actor: "system" }),
];

async function open(page: Page, permissions: string[]) {
  await fakeTripServer(page, { admin: { permissions: [...ADMIN.permissions, "audit.read", ...permissions] }, audit: ROWS });
  await signIn(page, "Dashboard");
  await page.goto("/reports?tab=work&period=today");
  return page.getByRole("table", { name: "Admin work" });
}

test("live Admin work: the changes of the country's zones, its standard and of no zone count; the name and the role are the admin's", async ({ page }) => {
  const table = await open(page, ["team.read"]);
  const mine = table.getByRole("row").filter({ hasText: "Nora Lind" });
  await expect(mine.getByRole("cell").nth(1)).toHaveText("Super admin");
  // Three changes, one of them without a zone: said, so nobody reads it as a change of this country.
  await expect(mine.getByRole("cell").nth(2)).toHaveText("3 · Zone: Not known (1)");
  const other = table.getByRole("row").filter({ hasText: "Admin adm_…ABCDEF" });
  await expect(other.getByRole("cell").nth(1)).toHaveText("Finance");
  await expect(other.getByRole("cell").nth(2)).toHaveText("1");
  // A zone that is no longer in the zone list: FR-OLD is France's, Z099 does not say its country.
  await expect(table.getByRole("row").filter({ hasText: "Operations" }).getByRole("cell").nth(2)).toHaveText("1 · Zone: Not known (1)");
  await expect(table.locator("tbody tr")).toHaveCount(3);
  await other.getByRole("button").click();
  await expect(page.locator(".rp-person-head")).toContainText("Finance");
  await expect(page.locator(".rp-timeline")).not.toContainText("Zone: Not known");
});

test("live Admin work: a change without a zone is marked in one admin's list, the others are not", async ({ page }) => {
  await open(page, ["team.read"]);
  await page.goto("/reports?tab=work&period=today&admin=A1");
  const items = page.locator(".rp-timeline li");
  await expect(items).toHaveCount(3);
  await expect(items.filter({ hasText: "Zone: Not known" })).toHaveCount(1);
  await expect(items.first().locator(".rp-what b")).toHaveText("Settings: Settings published");
});

test("live Admin work for France: the old zone of France is there, without a mark", async ({ page }) => {
  await open(page, ["team.read"]);
  await page.goto("/reports?tab=work&period=today&country=FR");
  const mine = page.getByRole("table", { name: "Admin work" }).getByRole("row").filter({ hasText: "Operations" });
  await expect(mine.getByRole("cell").nth(2)).toHaveText("2 · Zone: Not known (1)");
});

test("live Admin work without the right to see the team: own name, no call for the team list", async ({ page }) => {
  const calls: string[] = [];
  page.on("request", (request) => { if (new URL(request.url()).pathname.endsWith("/admin/agents")) calls.push(request.url()); });
  const table = await open(page, []);
  await expect(table.getByRole("row").filter({ hasText: "Nora Lind" })).toHaveCount(1);
  expect(calls).toEqual([]);
});
