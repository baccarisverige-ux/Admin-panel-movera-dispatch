import { expect, test, type Page } from "@playwright/test";
import { fakeSettings, fakeTripServer, signIn } from "./live-fake";

/**
 * C9 (settings really saved), part A, in the real page: Dispatch › Cancel reasons offers a standard driver reason that
 * the country's published list does not hold; a click on Switch on and a publish send the Standard its list with the
 * reason in its standard place and no title; a zone with its own longer list keeps it and is not sent.
 */
const confirm = async (page: Page) => {
  const modal = page.locator(".modal.open").last();
  const pick = modal.getByTestId("where-pick");
  if (await pick.count()) {
    const all = pick.locator('[data-command="admin.confirm.tickAll"]');
    if (await all.count()) await all.click();
    else for (const box of await pick.getByRole("checkbox").all()) await box.check();
  }
  const reason = modal.getByLabel(/^(Reason|Skäl)$/);
  if ((await reason.count()) && (await reason.inputValue()) === "") await reason.selectOption({ index: 1 });
  await modal.getByRole("button", { name: /^(Confirm|Bekräfta)$/ }).click();
};

test("C9-A: a standard driver reason is switched on again; only the Standard's list changes and no title is written", async ({ page }) => {
  await fakeTripServer(page);
  const server = await fakeSettings(page);
  const standard = server.docs.get("driver_app_config:standard-SE")!;
  const own = server.docs.get("driver_app_config:Z002")!;
  const lists = standard.document["cancelReasons"] as Record<string, string[]>;
  standard.document = { ...standard.document, cancelReasons: { ...lists, driverBeforeTrip: ["rider_not_at_pickup", "other_before_start"] } };
  standard.version = standard.liveVersion;
  await signIn(page);
  await page.goto("/dispatch?view=reasons");
  const before = page.getByRole("list", { name: "Driver, before the trip reasons" });
  await expect(before.getByRole("button", { name: /^Switch on: / })).toHaveCount(4);
  await before.getByRole("button", { name: "Switch on: Rider asked to cancel" }).click();
  await expect(before.getByRole("button", { name: /^Switch on: / })).toHaveCount(3);
  await page.getByRole("region", { name: "Publish" }).getByRole("button", { name: "Publish now" }).click();
  await confirm(page);
  await expect.poll(() => server.sent.filter((s) => s.method === "POST" && s.path.endsWith("/driver_app_config/publish")).length).toBeGreaterThan(0);
  const puts = server.sent.filter((s) => s.method === "PUT" && s.path.endsWith("/driver_app_config"));
  expect(puts.map((s) => s.body!["zoneId"] ?? `standard-${String(s.body!["country"])}`)).toEqual(["standard-SE"]);
  const sentDoc = puts[0]!.body!["document"] as Record<string, unknown>;
  expect((sentDoc["cancelReasons"] as Record<string, string[]>)["driverBeforeTrip"]).toEqual(["rider_requested_cancel", "rider_not_at_pickup", "other_before_start"]);
  expect(JSON.stringify(sentDoc["texts"] ?? {})).not.toContain("cancelReason.rider_requested_cancel");
  expect({ ...sentDoc, cancelReasons: undefined }).toEqual({ ...standard.document, cancelReasons: undefined, usesStandard: undefined });
  expect((own.document["cancelReasons"] as Record<string, string[]>)["driverBeforeTrip"]).toEqual(lists["driverBeforeTrip"]);
});
