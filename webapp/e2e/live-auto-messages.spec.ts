import { fileURLToPath } from "node:url";
import { expect, test, type Page } from "@playwright/test";
import { ADMIN, fakeTripServer, signIn } from "./live-fake";

/**
 * Support > Settings > Automatic messages against the server routes of contract v0.18.231 (supportDesk.autoMessages,
 * supportDesk.autoFree): one rev for the whole SupportSettings, everything OFF at the start, the hour for a Super admin.
 */
const WHENS = ["person_wrote", "support_took", "support_silent", "person_silent", "finished"];
const start = () => ({
  country: "SE", rev: 1, agents: [{ adminId: "A2", name: "Erik Ek" }], replies: [], deletionFollowUpDays: 30, autoFreeMinutes: 60,
  topics: ["help", "payment"].map((code) => ({ code, on: true, firstReplyMin: 60, solveHours: 24 })),
  autoMessages: WHENS.map((when) => ({ id: when, when, on: false, ...(when.endsWith("silent") ? { minutes: 10 } : {}), text: { en: `${when} en`, sv: `${when} sv`, fr: `${when} fr` } })),
});

async function openSettings(page: Page, role: "super" | "support") {
  await fakeTripServer(page, { admin: { ...ADMIN, role, permissions: [...ADMIN.permissions, "support.reply", "settings.read", "settings.edit"] } });
  let stored: Record<string, unknown> = start();
  const puts: Record<string, unknown>[] = [];
  const headers = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*" };
  await page.route("**/api/v1/admin/support/settings**", async (route) => {
    const request = route.request();
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    if (request.method() === "PUT") {
      const { expectedRev, ...body } = request.postDataJSON() as Record<string, unknown>;
      puts.push({ expectedRev, ...body });
      if (expectedRev !== stored["rev"]) return route.fulfill({ status: 409, headers, json: { code: "version_mismatch", message: "Changed.", requestId: "r1", retryable: false } });
      stored = { ...stored, ...body, rev: Number(stored["rev"]) + 1 };
    }
    return route.fulfill({ status: 200, headers, json: stored });
  });
  await signIn(page);
  await page.goto("/support");
  await page.getByRole("button", { name: "Settings" }).first().click();
  const box = page.getByTestId("auto-messages");
  await expect(box).toBeVisible();
  return { box, puts, change: (next: Record<string, unknown>) => { stored = { ...stored, ...next, rev: Number(stored["rev"]) + 1 }; } };
}

test("everything is off at the start; a Super admin switches one on and changes the hour; topics go back unchanged", async ({ page }) => {
  const { box, puts } = await openSettings(page, "super");
  for (const item of await box.getByRole("switch").all()) await expect(item).not.toBeChecked();
  // AUTO_MESSAGES_SHOTS=1 writes the page as it stands in the real Settings.
  if (process.env.AUTO_MESSAGES_SHOTS) await page.screenshot({ path: fileURLToPath(new URL("./auto-messages/screenshots/in-settings.png", import.meta.url)), fullPage: true });
  await box.getByRole("switch", { name: "When support takes the chat" }).check();
  await box.getByTestId("free-after").getByRole("combobox").selectOption("30");
  await box.getByRole("button", { name: "Save" }).click();
  await expect(box.getByRole("status")).toHaveText("Saved.");
  expect(puts).toHaveLength(1);
  expect(puts[0]).toMatchObject({ country: "SE", expectedRev: 1, topics: start().topics, replies: [], deletionFollowUpDays: 30, autoFreeMinutes: 30 });
  expect((puts[0]!["autoMessages"] as { on: boolean }[]).map((m) => m.on)).toEqual([false, true, false, false, false]);
});

test("the topics below and the messages share one version: saving one after the other works, both ways", async ({ page }) => {
  const { box, puts } = await openSettings(page, "super");
  const other = page.getByTestId("live-support-settings");
  await other.getByLabel("Deletion follow-up alert after (days)").fill("40");
  await other.getByRole("button", { name: "Save settings" }).click();
  await expect(other).toContainText("Support settings saved.");
  await box.getByRole("switch", { name: "When the person writes" }).check();
  await box.getByRole("button", { name: "Save" }).click();
  await expect(box.getByRole("status")).toHaveText("Saved.");
  await other.getByLabel("Deletion follow-up alert after (days)").fill("41");
  await other.getByRole("button", { name: "Save settings" }).click();
  await expect.poll(() => puts.map((body) => [body["expectedRev"], body["deletionFollowUpDays"], "autoMessages" in body])).toEqual([[1, 40, false], [2, 40, true], [3, 41, false]]);
  await expect(box.getByRole("switch", { name: "When the person writes" })).toBeChecked();
});

test("not a Super admin: sees the hour, cannot change it, and the save does not send it", async ({ page }) => {
  const { box, puts } = await openSettings(page, "support");
  await expect(box.getByTestId("free-after")).toContainText("1 hour");
  await expect(box.getByTestId("free-after").locator("input, select")).toHaveCount(0);
  await box.getByRole("switch", { name: "When the person writes" }).check();
  await box.getByRole("button", { name: "Save" }).click();
  await expect(box.getByRole("status")).toHaveText("Saved.");
  expect("autoFreeMinutes" in puts[0]!).toBe(false);
});

test("somebody else saved first: nothing is sent; Tickets and back keeps what was typed", async ({ page }) => {
  const { box, puts, change } = await openSettings(page, "super");
  const text = box.getByLabel("When the person writes (English)");
  await text.fill("Mine");
  await page.getByRole("button", { name: "Tickets", exact: true }).click();
  await expect(box).toHaveCount(0);
  await page.getByRole("button", { name: "Settings" }).first().click();
  await expect(text).toHaveValue("Mine");
  change({ deletionFollowUpDays: 90 });
  await box.getByRole("button", { name: "Save" }).click();
  await expect(box.getByRole("alert")).toContainText("Somebody else saved first.");
  await expect(text).toHaveValue("Mine");
  expect(puts).toEqual([]);
});

test("a list from before the reopened message offers it in the choice of an added message under End, and keeps every other message as it was", async ({ page }) => {
  const { box, puts } = await openSettings(page, "super");
  const end = box.getByRole("group", { name: "End", exact: true });
  await expect(box).not.toContainText("When support opens the conversation again");
  await end.getByRole("button", { name: "Add a message" }).click();
  await end.getByRole("combobox").selectOption({ label: "When support opens the conversation again" });
  await expect(end.getByLabel("When support opens the conversation again (English)")).toHaveValue("Support opened your conversation again.");
  // There is one such message: a second added one cannot be the same.
  await end.getByRole("button", { name: "Add a message" }).click();
  await expect(end.getByRole("combobox")).toHaveCount(1);
  await end.getByRole("button", { name: "Remove" }).last().click();
  await expect(box.getByRole("switch", { name: "When support opens the conversation again" })).not.toBeChecked();
  await box.getByRole("switch", { name: "When support opens the conversation again" }).check();
  await box.getByRole("button", { name: "Save" }).click();
  await expect(box.getByRole("status")).toHaveText("Saved.");
  const sent = puts[0]!["autoMessages"] as Record<string, unknown>[];
  expect(JSON.stringify(sent.slice(0, 5))).toBe(JSON.stringify(start().autoMessages));
  expect(sent.slice(5)).toEqual([{ id: "reopened", when: "reopened", on: true, text: { en: "Support opened your conversation again.", sv: "Supporten har öppnat ditt ärende igen.", fr: "L'assistance a rouvert votre conversation." } }]);
});
