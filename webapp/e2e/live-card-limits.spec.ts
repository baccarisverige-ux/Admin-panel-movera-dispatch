import { expect, test, type Page } from "@playwright/test";
import { moneyAdmin, pressTwice, refusal, serve } from "./live-money-fake";

/**
 * Payments › Card › Card attempt limits and the card block on the rider's page (contract
 * cardPayments.cardTestingLimits): the numbers shown are the server's, and a save or an Unblock sends exactly what was
 * typed, with the reason.
 */
test.use({ timezoneId: "Europe/Stockholm" });

const LIMITS = { perHour: 3, perDay: 10, blockHours: 24, updatedAt: "2027-06-01T08:30:00Z" };
const card = (page: Page) => page.getByTestId("card-limits");
const box = (page: Page, field: string) => page.getByTestId(`card-limits-${field}`);

test("the limits are shown, a wrong number stops the save, and a save sends the three numbers and the reason", async ({ page }) => {
  await moneyAdmin(page, ["finance.read", "settings.publish"]);
  let now = { ...LIMITS };
  const calls = await serve(page, "/admin/payments/card-limits", (call) => {
    if (call.method === "PUT") {
      const { perHour, perDay, blockHours } = call.body as typeof LIMITS;
      now = { perHour, perDay, blockHours, updatedAt: "2027-06-15T10:00:00Z" };
    }
    return { body: now };
  });
  await page.goto("/payments?tab=card");
  await expect(box(page, "perHour")).toHaveValue("3");
  await expect(box(page, "perDay")).toHaveValue("10");
  await expect(box(page, "blockHours")).toHaveValue("24");
  await expect(card(page)).toContainText("Last change 1 Jun 2027, 10:30");
  await expect(card(page).getByRole("button", { name: "Save" })).toHaveCount(0);

  const save = card(page).getByRole("button", { name: "Save" });
  await box(page, "perHour").fill("12");
  await card(page).getByLabel("Reason").fill("Card testing last night");
  await expect(card(page)).toContainText("Refused attempts per day must be at least the number per hour.");
  await expect(save).toBeDisabled();
  await box(page, "perHour").fill("21");
  await expect(card(page)).toContainText("A whole number from 1 to 20.");
  await expect(save).toBeDisabled();
  await box(page, "perHour").fill("2");
  await box(page, "blockHours").fill("169");
  await expect(card(page)).toContainText("A whole number from 1 to 168.");
  await expect(save).toBeDisabled();

  await box(page, "blockHours").fill("48");
  await box(page, "perDay").fill("8");
  await card(page).getByLabel("Reason").fill("ab");
  await expect(save).toBeDisabled();
  await card(page).getByLabel("Reason").fill(" Card testing last night ");
  await save.click();
  await expect(card(page).getByRole("status")).toHaveText("Saved. The new limits count from the next card attempt.");
  await expect(card(page)).toContainText("Last change 15 Jun 2027, 12:00");
  await expect(box(page, "perDay")).toHaveValue("8");
  await expect(save).toHaveCount(0);
  expect(calls.filter((call) => call.method !== "GET").map(({ method, body }) => ({ method, body }))).toEqual([
    { method: "PUT", body: { perHour: 2, perDay: 8, blockHours: 48, reason: "Card testing last night" } },
  ]);
});

test("the server refuses the numbers: the reason is said and what was typed stays", async ({ page }) => {
  await moneyAdmin(page, ["finance.read", "settings.publish"]);
  let refuse = refusal(400, "invalid_request", "card_limits_invalid");
  await serve(page, "/admin/payments/card-limits", (call) => (call.method === "PUT" ? refuse : { body: LIMITS }));
  await page.goto("/payments?tab=card");
  await box(page, "perDay").fill("30");
  await card(page).getByLabel("Reason").fill("More room for families");
  await card(page).getByRole("button", { name: "Save" }).click();
  await expect(card(page).getByRole("status")).toHaveText("Refused attempts per day must be at least the number per hour.");
  await expect(box(page, "perDay")).toHaveValue("30");
  refuse = refusal(403, "forbidden");
  await card(page).getByRole("button", { name: "Save" }).click();
  await expect(card(page).getByRole("status")).toHaveText("Your role cannot do that.");
  await expect(card(page).getByLabel("Reason")).toHaveValue("More room for families");
});

test("an admin who may only read sees the numbers and cannot change them", async ({ page }) => {
  await moneyAdmin(page, ["finance.read"]);
  const calls = await serve(page, "/admin/payments/card-limits", () => ({ body: LIMITS }));
  await page.goto("/payments?tab=card");
  for (const [field, value] of [["perHour", "3"], ["perDay", "10"], ["blockHours", "24"]] as const) {
    await expect(box(page, field)).toHaveValue(value);
    await expect(box(page, field)).toBeDisabled();
  }
  await expect(card(page).getByRole("button")).toHaveCount(0);
  expect(calls.every((call) => call.method === "GET")).toBe(true);
});

/** The server counts only after the last Unblock, so right after one everything is 0. */
const NOTHING = { blocked: false, failuresLastHour: 0, failuresLastDay: 0, lastSources: [] };
const BLOCKED = { blocked: true, until: "2027-06-16T07:15:00Z", blockedAt: "2027-06-15T07:15:00Z", failuresLastHour: 3, failuresLastDay: 5, lastSources: ["hold", "setup_failed", "wallet_check"] };

test("a rider blocked from card: until when and why, and Unblock sends the reason once", async ({ page }) => {
  await moneyAdmin(page, ["finance.read", "finance.edit"]);
  let block: object = BLOCKED;
  await serve(page, "/admin/riders/R501/card-block", () => ({ body: block }));
  const cleared = await serve(page, "/admin/riders/R501/card-block/clear", () => ({ body: (block = NOTHING) }));
  await page.goto("/riders/R501");
  const panel = page.getByTestId("live-rider-card-block");
  await expect(panel.getByRole("alert")).toHaveText("Card payments blocked until 16 Jun 2027, 09:15: too many refused card attempts. Pay in car still works.");
  await expect(panel).toContainText("Refused card attempts: 3 in the last hour, 5 in the last 24 hours.");
  await expect(panel.getByRole("listitem")).toHaveText(["Booking: card refused", "Card add refused by the bank", "Apple Pay / Google Pay check failed"]);
  const unblock = panel.getByRole("button", { name: "Unblock" });
  await expect(unblock).toBeDisabled();
  await panel.getByLabel("Reason").fill("New card, called the rider");
  await unblock.click();
  await expect(panel.getByRole("alert")).toHaveCount(0);
  await expect(unblock).toHaveCount(0);
  expect(cleared.map(({ method, body }) => ({ method, body }))).toEqual([{ method: "POST", body: { reason: "New card, called the rider" } }]);
});

test("without finance.edit the block is shown but nobody can lift it; a rider with no refused card shows nothing", async ({ page }) => {
  await moneyAdmin(page, ["finance.read"]);
  let block: object = BLOCKED;
  await serve(page, "/admin/riders/R501/card-block", () => ({ body: block }));
  await page.goto("/riders/R501");
  const panel = page.getByTestId("live-rider-card-block");
  await expect(panel.getByRole("alert")).toBeVisible();
  await expect(panel.getByRole("button")).toHaveCount(0);
  // Refused, but not often enough for a block: counted for the admin, no block said.
  block = { blocked: false, failuresLastHour: 1, failuresLastDay: 2, lastSources: ["hold", "setup_failed"] };
  await page.reload();
  await expect(panel).toContainText("Refused card attempts: 1 in the last hour, 2 in the last 24 hours.");
  await expect(panel.getByRole("alert")).toHaveCount(0);
  block = NOTHING;
  const read = page.waitForResponse((answer) => answer.url().endsWith("/riders/R501/card-block"));
  await page.reload();
  await read;
  await expect(page.getByRole("tab").first()).toBeVisible();
  await expect(panel).toHaveCount(0);
});

test("every save has a key of its own, also when the numbers go back to what was sent before", async ({ page }) => {
  await moneyAdmin(page, ["finance.read", "settings.publish"]);
  let now = { ...LIMITS };
  const calls = await serve(page, "/admin/payments/card-limits", (call) => {
    if (call.method === "PUT") now = { ...now, ...(call.body as typeof LIMITS) };
    return { body: now };
  });
  await page.goto("/payments?tab=card");
  const puts = () => calls.filter((call) => call.method === "PUT");
  for (const [nth, perDay] of ["12", "14", "12"].entries()) {
    await box(page, "perDay").fill(perDay);
    await card(page).getByLabel("Reason").fill("Card testing last night");
    await card(page).getByRole("button", { name: "Save" }).click();
    await expect(card(page).getByLabel("Reason")).toHaveCount(0);
    expect(puts()).toHaveLength(nth + 1);
  }
  expect(puts().map((call) => (call.body as typeof LIMITS).perDay)).toEqual([12, 14, 12]);
  expect(new Set(puts().map((call) => call.key)).size).toBe(3);
});

test("a refused Unblock says why and never Unblocked; the block and the reason stay", async ({ page }) => {
  await moneyAdmin(page, ["finance.read", "finance.edit"]);
  await serve(page, "/admin/riders/R501/card-block", () => ({ body: BLOCKED }));
  await serve(page, "/admin/riders/R501/card-block/clear", () => refusal(403, "forbidden"));
  await page.goto("/riders/R501");
  const panel = page.getByTestId("live-rider-card-block");
  await panel.getByLabel("Reason").fill("New card, called the rider");
  await panel.getByRole("button", { name: "Unblock" }).click();
  await expect(panel.getByRole("status")).toHaveText("Your role cannot do that.");
  await expect(panel.getByRole("alert")).toContainText("Card payments blocked until");
  await expect(panel.getByLabel("Reason")).toHaveValue("New card, called the rider");
});

test("Unblock pressed twice in the same instant is sent once", async ({ page }) => {
  await moneyAdmin(page, ["finance.read", "finance.edit"]);
  let block: object = BLOCKED;
  await serve(page, "/admin/riders/R501/card-block", () => ({ body: block }));
  const cleared = await serve(page, "/admin/riders/R501/card-block/clear", () => ({ body: (block = NOTHING) }));
  await page.goto("/riders/R501");
  const panel = page.getByTestId("live-rider-card-block");
  await panel.getByLabel("Reason").fill("New card, called the rider");
  await pressTwice(panel.getByRole("button", { name: "Unblock" }));
  await expect(panel.getByRole("alert")).toHaveCount(0);
  expect(cleared).toHaveLength(1);
});

test("an Unblock refused because the rider is not blocked any more says so, never Unblocked", async ({ page }) => {
  await moneyAdmin(page, ["finance.read", "finance.edit"]);
  await serve(page, "/admin/riders/R501/card-block", () => ({ body: BLOCKED }));
  const cleared = await serve(page, "/admin/riders/R501/card-block/clear", () => refusal(409, "conflict", "card_block_not_found"));
  await page.goto("/riders/R501");
  const panel = page.getByTestId("live-rider-card-block");
  await panel.getByLabel("Reason").fill("New card, called the rider");
  await panel.getByRole("button", { name: "Unblock" }).click();
  await expect(panel.getByRole("status")).toHaveText("This rider is not blocked any more. The page was reloaded.");
  await expect(panel.getByLabel("Reason")).toHaveValue("New card, called the rider");
  expect(cleared).toHaveLength(1);
});
