import { expect, test, type Page } from "@playwright/test";
import { ADMIN, API, TICKETS, fakeTripServer, signIn } from "./live-fake";

/**
 * Admin › Support › New message: one composed message is one request for the server. The Idempotency-Key stays the same
 * until the server answered or the message changed, so a press after a lost answer is the same send, not a second one.
 */
const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-expose-headers": "*", "content-type": "application/json" };
type Sent = { key: string | undefined; body: Record<string, unknown> };
type Answer = "lost" | "ok" | "error" | "refused";

/** Every real send (not the dry run) is kept with its key and answered as `answers` says (then ok). */
async function open(page: Page, answers: Answer[], wait?: Promise<void>) {
  await fakeTripServer(page, { admin: { permissions: [...ADMIN.permissions, "support.reply", "drivers.broadcast"] }, tickets: TICKETS.map((t) => ({ ...t })) });
  const sent: Sent[] = [];
  await page.route(`${API}/api/v1/admin/drivers/messages`, async (route) => {
    if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers: { ...cors, "access-control-allow-methods": "*" } });
    const body = route.request().postDataJSON() as Record<string, unknown>;
    if (body["dryRun"]) return route.fulfill({ status: 200, headers: cors, body: JSON.stringify({ queued: 2 }) });
    sent.push({ key: route.request().headers()["idempotency-key"], body });
    await wait;
    const answer = answers.shift() ?? "ok";
    if (answer === "lost") return route.abort("connectionreset");
    if (answer === "error") return route.fulfill({ status: 503, headers: cors, body: JSON.stringify({ code: "unavailable", message: "Try again.", retryable: true }) });
    if (answer === "refused") return route.fulfill({ status: 400, headers: cors, body: JSON.stringify({ code: "invalid_request", message: "Not valid.", reason: "invalid_body", retryable: false }) });
    return route.fulfill({ status: 202, headers: cors, body: JSON.stringify({ sendId: "snd_1", queued: 2, sentBy: "A1", sentAt: "2026-10-27T10:00:00Z" }) });
  });
  await signIn(page);
  await page.goto("/support");
  await compose(page, "Hello");
  return sent;
}
const box = (page: Page) => page.getByTestId("movera-composer");
const sendButton = (page: Page) => box(page).getByRole("button", { name: "Send", exact: true });
async function compose(page: Page, text: string) {
  if (!(await box(page).isVisible())) await page.getByTestId("movera-new").click();
  await box(page).getByLabel("Send to").selectOption("several");
  await box(page).getByLabel("Driver ids").fill("D1001, D1002");
  await box(page).getByLabel("Title").fill("Info");
  await box(page).getByLabel("Message", { exact: true }).fill(text);
  await box(page).getByRole("button", { name: "Next" }).click();
  await expect(page.getByTestId("movera-confirm")).toBeVisible();
}
const press = async (page: Page, sent: Sent[], total: number) => {
  await sendButton(page).click();
  await expect.poll(() => sent.length).toBe(total);
};

for (const first of ["lost", "error"] as const) {
  test(`no answer from the server (${first}): the next press has the same key and the same message`, async ({ page }) => {
    const sent = await open(page, [first]);
    await press(page, sent, 1);
    await expect(sendButton(page)).toBeEnabled();
    await press(page, sent, 2);
    await expect(page.getByText("Sent. 2 drivers will get it.")).toBeVisible();
    expect(sent[0]!.key).toBeTruthy();
    expect(sent[1]).toEqual(sent[0]);
  });
}

test("no answer, the box closed and the same message written again: still the same key", async ({ page }) => {
  const sent = await open(page, ["lost"]);
  await press(page, sent, 1);
  await expect(sendButton(page)).toBeEnabled();
  await page.getByTestId("movera-new").click();
  await expect(box(page)).toBeHidden();
  await compose(page, "Hello");
  await press(page, sent, 2);
  expect(sent[1]!.key).toBe(sent[0]!.key);
});

test("a changed message, and the same message after an answer, are new sends with a new key", async ({ page }) => {
  const sent = await open(page, ["lost", "refused"]);
  await press(page, sent, 1);
  await expect(sendButton(page)).toBeEnabled();
  await box(page).getByLabel("Message", { exact: true }).fill("Hello again");
  await press(page, sent, 2);
  await expect(sendButton(page)).toBeEnabled();
  await press(page, sent, 3);
  await expect(page.getByText("Sent. 2 drivers will get it.")).toBeVisible();
  await compose(page, "Hello again");
  await press(page, sent, 4);
  expect(new Set(sent.map((s) => s.key)).size).toBe(4);
});

test("the button is off while the message is sent; two presses at once are one send", async ({ page }) => {
  let release = () => {};
  const sent = await open(page, [], new Promise<void>((done) => { release = done; }));
  await sendButton(page).evaluate((b: HTMLButtonElement) => { b.click(); b.click(); });
  await expect(sendButton(page)).toBeDisabled();
  await page.waitForTimeout(300);
  release();
  await expect(page.getByText("Sent. 2 drivers will get it.")).toBeVisible();
  expect(sent).toHaveLength(1);
});

/** One rider has a call of its own (POST /admin/riders/{riderId}/message) and its own sentence. */
test("to one rider: no answer from the server, the next press is the same message; another text is a new one", async ({ page }) => {
  await fakeTripServer(page, { admin: { permissions: [...ADMIN.permissions, "support.reply", "drivers.broadcast"] }, tickets: TICKETS.map((t) => ({ ...t })) });
  const sent: Sent[] = [];
  await page.route(`${API}/api/v1/admin/riders/R501/message`, (route) => {
    if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers: { ...cors, "access-control-allow-methods": "*" } });
    sent.push({ key: route.request().headers()["idempotency-key"], body: route.request().postDataJSON() as Record<string, unknown> });
    return sent.length === 1 ? route.abort("connectionreset") : route.fulfill({ status: 201, headers: cors, body: JSON.stringify({ ticketId: "tck_new" }) });
  });
  await signIn(page);
  await page.goto("/support");
  const write = async (text: string) => {
    if (!(await box(page).isVisible())) await page.getByTestId("movera-new").click();
    await box(page).getByLabel("Send to").selectOption("rider");
    await box(page).getByLabel("Rider id").fill("R501");
    await box(page).getByLabel("Message", { exact: true }).fill(text);
    await box(page).getByRole("button", { name: "Next" }).click();
  };
  await write("We found your bag.");
  await press(page, sent, 1);
  await expect(sendButton(page)).toBeEnabled();
  await press(page, sent, 2);
  await expect(page.getByText("Sent. The rider gets it in the app.")).toBeVisible();
  expect(sent[0]!.key).toBeTruthy();
  expect(sent[1]).toEqual(sent[0]);
  await write("We found your phone.");
  await press(page, sent, 3);
  expect(sent[2]!.key).not.toBe(sent[0]!.key);
});
