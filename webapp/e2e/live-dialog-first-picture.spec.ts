import { expect, test, type Page, type Route } from "@playwright/test";
import { ADMIN, API, COMPLETED_TRIP, RIDERS, fakeSettings, fakeTripServer, signIn } from "./live-fake";

/**
 * A dialog that is opened again starts empty from the first picture the browser draws, not a moment later: what was
 * typed, chosen or refused the time before is not there, and a press in that first moment sends nothing of it.
 */
const CORS = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "GET,POST,PUT,PATCH,DELETE,OPTIONS", "access-control-expose-headers": "*" };
const json = (route: Route, status: number, body: unknown) => route.fulfill({ status, headers: { ...CORS, "content-type": "application/json" }, body: JSON.stringify(body) });
const SEK = (amountMinor: number) => ({ amountMinor, currency: "SEK" });
const TRIP = { ...COMPLETED_TRIP, tripId: "T2008", paymentMethod: "cash", fare: SEK(300000), moneySplit: { riderPaid: SEK(300000), driverTotal: SEK(6365), movera: SEK(1435), debtCollected: SEK(0), refunded: SEK(0) } };
type Picture = { boxes: string[]; chosen: number; error: string; sendable: boolean };

/** Takes the next dialog's first picture in the very moment it is drawn, and presses its send button there and then. */
const watch = (page: Page) => page.evaluate(() => {
  const w = window as unknown as { first: Picture | null };
  w.first = null;
  new MutationObserver((_, self) => {
    const form = document.querySelector<HTMLFormElement>("[role=dialog] form.live-dialog");
    if (!form) return;
    self.disconnect();
    const send = form.querySelector<HTMLButtonElement>("button[type=submit]")!;
    w.first = {
      boxes: [...form.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>("input:not([type=radio]):not([type=checkbox]), textarea")].map((box) => box.value),
      chosen: form.querySelectorAll("input:checked").length,
      error: form.querySelector(".live-error, [role=alert]")?.textContent ?? "",
      sendable: !send.disabled,
    };
    send.click();
  }).observe(document.body, { childList: true, subtree: true });
});
const first = async (page: Page) => { await page.waitForTimeout(400); return page.evaluate(() => (window as unknown as { first: Picture | null }).first); };

async function rides(page: Page, answer: [number, unknown]) {
  await page.setViewportSize({ width: 1440, height: 900 });
  await fakeTripServer(page, { admin: { permissions: [...ADMIN.permissions, "settings.read", "trips.intervene", "payments.refund", "finance.read", "finance.edit", "approval.decide"] }, trips: [structuredClone(TRIP)] as never, riders: [{ ...RIDERS[0] }, { ...RIDERS[1] }] });
  await fakeSettings(page);
  const sent: unknown[] = [];
  await page.route(`${API}/api/v1/admin/trips/T2008/refund`, (route) => {
    if (route.request().method() !== "POST") return route.fallback();
    sent.push(route.request().postDataJSON());
    return json(route, ...answer);
  });
  await signIn(page, "Dashboard");
  await page.goto("/trips/T2008");
  const open = page.getByRole("button", { name: "Refund", exact: true });
  const dialog = page.getByRole("dialog", { name: "Refund trip" });
  const fill = async () => { await dialog.getByLabel("Amount (kr)").fill("250"); await dialog.getByLabel("Reason (required)").fill("Detour"); await dialog.getByLabel("Goodwill").check(); };
  return { sent, open, dialog, fill, send: dialog.getByRole("button", { name: "Refund", exact: true }) };
}
const WAITS: [number, unknown] = [202, { status: "pending_approval", approvalId: "apr_9" }];
const REFUSED: [number, unknown] = [409, { code: "conflict", message: "Not now.", requestId: "r-409", retryable: false }];
const EMPTY: Picture = { boxes: ["", ""], chosen: 0, error: "", sendable: false };

test("Refund, opened for the first time: empty, and nothing can be sent", async ({ page }) => {
  const { sent, open, dialog } = await rides(page, WAITS);
  await expect(open).toBeVisible();
  await watch(page);
  await open.click();
  await expect(dialog).toBeVisible();
  expect(await first(page)).toEqual(EMPTY);
  expect(sent).toEqual([]);
});

for (const [how, answer] of [["after a refund that waits", WAITS], ["after Cancel", WAITS], ["after a refusal and Cancel", REFUSED]] as const) test(`Refund, opened again ${how}: empty from the first picture, a press there sends nothing, and the same amount typed again stays`, async ({ page }) => {
  const { sent, open, dialog, fill, send } = await rides(page, answer);
  await open.click();
  await fill();
  if (how !== "after Cancel") await send.click();
  if (how === "after a refusal and Cancel") await expect(dialog.getByRole("alert")).toBeVisible();
  if (how !== "after a refund that waits") await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(dialog).toHaveCount(0);
  const before = sent.length;
  await watch(page);
  await open.click();
  expect(await first(page)).toEqual(EMPTY);
  expect(sent).toHaveLength(before);
  await fill();
  await expect(dialog.getByLabel("Amount (kr)")).toHaveValue("250");
  await expect(send).toBeEnabled();
});

test("Refund refused: the dialog stays open with everything typed, and says why", async ({ page }) => {
  const { sent, open, dialog, fill, send } = await rides(page, REFUSED);
  await open.click();
  await fill();
  await send.click();
  await expect(dialog.getByRole("alert")).toBeVisible();
  await expect(dialog.getByLabel("Amount (kr)")).toHaveValue("250");
  await expect(dialog.getByLabel("Reason (required)")).toHaveValue("Detour");
  await expect(dialog.getByLabel("Goodwill")).toBeChecked();
  await expect(send).toBeEnabled();
  expect(sent).toHaveLength(1);
});

test("Reject a paper, opened again for the same list: the note of the time before is not there and is not sent", async ({ page }) => {
  await fakeTripServer(page, { admin: { permissions: ["overview.read", "drivers.read", "documents.approve"] } });
  const sent: unknown[] = [];
  await page.route(`${API}/api/v1/admin/documents/*/review`, (route) => { if (route.request().method() !== "POST") return route.fallback(); sent.push(route.request().postDataJSON()); return route.fallback(); });
  await signIn(page);
  await page.goto("/drivers/D1001?tab=documents");
  const reject = page.getByTestId("live-documents").locator('tr[data-document-type="driving_license"]').getByRole("button", { name: "Reject" });
  await reject.click();
  const dialog = page.getByRole("dialog", { name: "Reject document" });
  await dialog.locator("textarea").fill("Not readable");
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(dialog).toHaveCount(0);
  await watch(page);
  await reject.click();
  expect(await first(page)).toEqual({ boxes: [""], chosen: 0, error: "", sendable: false });
  await expect(dialog.getByRole("button", { name: "Reject" })).toBeDisabled();
  expect(sent).toEqual([]);
});

/** Bo's own company, its licence number, and what is sent to change it. */
async function company(page: Page) {
  const state = await fakeTripServer(page, { admin: { permissions: ["overview.read", "drivers.read", "drivers.activate", "documents.approve", "vehicles.edit", "trips.read", "zones.read"] } });
  const number = (licenceNumber: string) => { state.fleets[0] = { ...state.fleets[0]!, licenceNumber, version: state.fleets[0]!.version + 1 } as typeof state.fleets[0]; };
  number("TT 123-4567");
  const sent: unknown[] = [];
  await page.route(`${API}/api/v1/admin/fleets/F1/licence-number`, (route) => { if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers: CORS }); sent.push(route.request().postDataJSON()); return json(route, 200, {}); });
  await signIn(page);
  await page.goto("/fleets/D1000");
  await expect(page.getByTestId("owner-licence-number")).toHaveText("TT 123-4567");
  return { number, sent, edit: page.getByRole("button", { name: "Edit licence number" }), dialog: page.getByTestId("licence-number-dialog"), box: page.getByTestId("licence-number-input"), why: page.getByTestId("licence-number-reason") };
}

test("Edit licence number, opened again after Cancel: the saved number stands there from the first picture, not the one typed before, and a press there sends nothing", async ({ page }) => {
  const { sent, edit, dialog, box, why } = await company(page);
  await edit.click();
  await expect(dialog.getByRole("button", { name: "Save licence number" })).toBeEnabled();
  await box.fill("XX 999");
  await why.fill("Typed for another company");
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(dialog).toHaveCount(0);
  await watch(page);
  await edit.click();
  expect(await first(page)).toEqual({ boxes: ["TT 123-4567", "Typed from the approved document"], chosen: 0, error: "", sendable: false });
  expect(sent).toEqual([]);
});

test("Edit licence number: the number is read again behind the dialog and has changed: what is being typed stays", async ({ page }) => {
  const { number, edit, box, why } = await company(page);
  await edit.click();
  await box.fill("TT 123-4568");
  await why.fill("Typo on the first entry");
  number("TT 777-0000");
  // The lists are read again when the connection comes back (also on a live event of another admin's change).
  await page.context().setOffline(true);
  await page.context().setOffline(false);
  await expect(page.getByTestId("owner-licence-number")).toHaveText("TT 777-0000");
  await expect(box).toHaveValue("TT 123-4568");
  await expect(why).toHaveValue("Typo on the first entry");
});
