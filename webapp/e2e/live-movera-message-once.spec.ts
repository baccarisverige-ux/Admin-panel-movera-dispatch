import { expect, test, type Page } from "@playwright/test";
import { ADMIN, API, fakeTripServer, signIn } from "./live-fake";

/** Support › "New message" from Movera: one message goes out once, also when the server's answer to it is lost. */
const HEADERS = { "access-control-allow-origin": "*", "content-type": "application/json" };

/** Keeps one send per Idempotency-Key, as the server does; the first answer never reaches the page. */
async function compose(page: Page, path: string) {
  await fakeTripServer(page, { admin: { permissions: [...ADMIN.permissions, "support.reply", "drivers.broadcast"] } });
  const saved = new Map<string, Record<string, unknown>>();
  let calls = 0;
  await page.route(`${API}/api/v1${path}`, async (route) => {
    if (route.request().method() !== "POST") return route.fallback();
    const body = route.request().postDataJSON() as Record<string, unknown>;
    if (body["dryRun"]) return route.fulfill({ status: 200, headers: HEADERS, body: JSON.stringify({ queued: 2 }) });
    saved.set((await route.request().headerValue("idempotency-key"))!, body);
    calls += 1;
    return calls === 1 ? route.abort() : route.fulfill({ status: 202, headers: HEADERS, body: JSON.stringify({ queued: 2 }) });
  });
  await signIn(page);
  await page.goto("/support");
  await page.getByRole("button", { name: "New message" }).click();
  const form = page.getByTestId("movera-composer");
  const write = async (to: "one" | "several", ids: string) => {
    await form.getByLabel("Send to").selectOption(to);
    await form.getByLabel("Driver ids").fill(ids);
    await form.getByLabel("Title").fill("Road closed");
    await form.getByLabel("Message", { exact: true }).fill("Take the other road.");
    await form.getByRole("button", { name: "Next" }).click();
  };
  const send = () => form.getByRole("button", { name: "Send", exact: true }).click();
  return { form, write, send, saved: () => [...saved.values()], calls: () => calls };
}

test("to several drivers: Send pressed again after a lost answer is one send", async ({ page }) => {
  const { form, write, send, saved, calls } = await compose(page, "/admin/drivers/messages");
  await write("several", "D1001 D1002");
  await send();
  await expect(form.getByRole("alert")).toBeVisible();
  const said = await form.getByRole("alert").textContent();
  await send();
  await expect(form).toHaveCount(0);
  expect(calls()).toBe(2);
  expect(saved()).toEqual([{ driverIds: ["D1001", "D1002"], title: "Road closed", body: "Take the other road." }]);
  expect(said).toContain("The server did not confirm it in time.");
});

test("to one driver: the same; another text is another message", async ({ page }) => {
  const { form, write, send, saved } = await compose(page, "/admin/drivers/D1001/message");
  await write("one", "D1001");
  await send();
  await expect(form.getByRole("alert")).toBeVisible();
  await form.getByLabel("Message", { exact: true }).fill("The road is open again.");
  await send();
  await expect(form).toHaveCount(0);
  await page.getByRole("button", { name: "New message" }).click();
  await write("one", "D1001");
  await send();
  await expect(form).toHaveCount(0);
  expect(saved().map((one) => one["text"])).toEqual(["Take the other road.", "The road is open again."]);
});
