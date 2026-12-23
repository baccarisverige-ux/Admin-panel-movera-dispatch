import { mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { expect, test, type Page } from "@playwright/test";
import react from "@vitejs/plugin-react";
import { build, type Rollup } from "vite";
import type { AutoMessagesSave } from "../src/support/autoMessages/model";

/**
 * Support > Settings > Automatic messages (owner 2026-12-22, picture job-19-admin-automatic-messages.png). The page is
 * not linked into Settings yet, so it is built on its own (auto-messages/harness.tsx) and served to the browser from
 * memory: the real component, the real styles, the stand-in adapter, no server.
 * AUTO_MESSAGES_SHOTS=1 writes the screenshots in auto-messages/screenshots.
 */
const HERE = fileURLToPath(new URL("./auto-messages/", import.meta.url));
const ORIGIN = "http://auto-messages.test";
const files = new Map<string, { body: string | Buffer; contentType: string }>();
const TYPES: Record<string, string> = { js: "text/javascript", css: "text/css", woff2: "font/woff2" };

test.beforeAll(async () => {
  test.setTimeout(120_000);
  const built = await build({
    root: HERE, configFile: false, logLevel: "error", publicDir: false, plugins: [react()],
    build: { write: false, target: "es2022", rollupOptions: { input: `${HERE}harness.tsx` } },
  });
  const output = (built as Rollup.RollupOutput).output;
  for (const item of output) files.set(`/${item.fileName}`, { body: item.type === "chunk" ? item.code : Buffer.from(item.source), contentType: TYPES[item.fileName.split(".").pop()!] ?? "application/octet-stream" });
  const entry = output.find((item) => item.type === "chunk" && item.isEntry)!.fileName;
  const styles = output.filter((item) => item.fileName.endsWith(".css")).map((item) => `<link rel="stylesheet" href="/${item.fileName}">`).join("");
  files.set("/", { contentType: "text/html", body: `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">${styles}</head><body><div id="root"></div><script type="module" src="/${entry}"></script></body></html>` });
});

async function open(page: Page, query = "") {
  await page.route(`${ORIGIN}/**`, (route) => {
    const file = files.get(new URL(route.request().url()).pathname);
    return file ? route.fulfill(file) : route.fulfill({ status: 404, body: "" });
  });
  await page.goto(`${ORIGIN}/${query}`);
  const box = page.getByTestId("auto-messages");
  await expect(box).toBeVisible();
  return box;
}
type Adapter = { saves: AutoMessagesSave[]; saveAsSomebodyElse: (country: "SE") => void };
/** Whether the page stops a closing tab now: a cancelable beforeunload dispatched in it, then defaultPrevented. */
const beforeUnloadStopped = (page: Page) => page.evaluate(() => { const event = new Event("beforeunload", { cancelable: true }); window.dispatchEvent(event); return event.defaultPrevented; });
const saves = (page: Page) => page.evaluate(() => (window as unknown as { adapter: Adapter }).adapter.saves);

test("the page is the approved picture: sections, texts, switches, times and the hour", async ({ page }) => {
  const box = await open(page);
  await expect(box.getByRole("heading")).toHaveText(["Automatic messages", "Beginning", "During the conversation", "End"]);
  await expect(box).toContainText("{name} becomes the first name.");
  const rows = [
    ["When the person writes", true, "Thank you for your message. We have received it and will answer you here as soon as we can."],
    ["When support takes the chat", true, "Hi, I am {name} from Movera Support. I will help you with this."],
    ["When support has not answered for 10 minutes", false, "Thank you for waiting. We are still working on your question."],
    ["When the person has not answered for 24 hours", false, "Do you still need help? Just write to us here."],
    ["When support presses Finish", true, "Your conversation is now finished. Thank you for contacting Movera. If you need more help, you are welcome to write to us again."],
  ] as const;
  for (const [name, on, text] of rows) {
    await expect(box.getByRole("switch", { name })).toBeChecked({ checked: on });
    // A switch, not a squashed circle: the panel's own checkbox styles must not win.
    expect(await box.getByRole("switch", { name }).boundingBox()).toMatchObject({ width: 38, height: 22 });
    await expect(box.getByLabel(`${name} (English)`)).toHaveValue(text);
  }
  await expect(box.getByRole("button", { name: "+ Add a message" })).toHaveCount(3);
  await expect(box.getByTestId("free-after").getByRole("combobox")).toHaveValue("60");
  await box.getByRole("button", { name: "Save" }).click();
  await expect(box.getByRole("status")).toHaveText("Everything is saved.");
  expect(await saves(page)).toEqual([]);
});

test("text, switch and time are saved together, in the language that was open", async ({ page }) => {
  const box = await open(page);
  await box.getByRole("button", { name: "Svenska" }).click();
  await box.getByLabel("When the person writes (Svenska)").fill("Tack! Vi svarar snart.");
  await box.getByRole("switch", { name: /support has not answered/ }).check();
  await box.getByLabel(/^Time: When support/).fill("60");
  // 60 stays 60 min while typing; the heading says what it means.
  await expect(box.getByLabel(/^Time: When support/)).toHaveValue("60");
  await expect(box).toContainText("When support has not answered for 1 hour");
  await box.getByLabel(/^Time: When the person/).fill("2");
  await box.getByLabel(/^Minutes or hours: When the person/).selectOption("min");
  await expect(box.getByRole("status")).toHaveText("Changes not saved");
  await box.getByRole("button", { name: "Save" }).click();
  await expect(box.getByRole("status")).toHaveText("Saved.");
  const [body] = await saves(page);
  expect(body).toMatchObject({ country: "SE", expectedRev: 1, autoFreeMinutes: 60 });
  expect(body!.messages[0]!.text).toMatchObject({ sv: "Tack! Vi svarar snart.", en: expect.stringContaining("Thank you for your message") });
  expect(body!.messages[2]).toMatchObject({ on: true, minutes: 60 });
  expect(body!.messages[3]).toMatchObject({ on: false, minutes: 2 });
});

test("add a message: choose when, all three languages needed, remove it again", async ({ page }) => {
  const box = await open(page);
  const during = box.getByRole("group", { name: "During the conversation" });
  await during.getByRole("button", { name: "+ Add a message" }).click();
  const added = during.locator(".am-box").last();
  await expect(added.getByRole("switch")).not.toBeChecked();
  await added.getByLabel("When it is sent").selectOption("person_silent");
  await added.getByLabel(/^Time:/).fill("");
  await box.getByRole("button", { name: "Save" }).click();
  await expect(box.getByRole("alert")).toContainText("Write a whole number, from 1 minute to 7 days");
  await added.getByLabel(/^Time:/).fill("3");
  await added.getByLabel(/^Minutes or hours:/).selectOption("h");
  await added.getByRole("textbox", { name: /\(English\)/ }).fill("Hello again");
  await box.getByRole("button", { name: "Save" }).click();
  await expect(box.getByRole("alert")).toHaveText("Write the text in Svenska: When the person has not answered for 3 hours");
  // The page opened the language that is missing.
  await added.getByRole("textbox", { name: /\(Svenska\)/ }).fill("Hej igen");
  await box.getByRole("button", { name: "Français" }).click();
  await added.getByRole("textbox", { name: /\(Français\)/ }).fill("Rebonjour");
  await box.getByRole("button", { name: "Save" }).click();
  await expect(box.getByRole("status")).toHaveText("Saved.");
  expect((await saves(page))[0]!.messages[5]).toMatchObject({ when: "person_silent", on: false, minutes: 180, text: { en: "Hello again", sv: "Hej igen", fr: "Rebonjour" } });
  // The standard messages cannot be removed, the added one can.
  await expect(box.getByRole("button", { name: "Remove this message" })).toHaveCount(1);
  await box.getByRole("button", { name: "Remove this message" }).click();
  await box.getByRole("button", { name: "Save" }).click();
  await expect.poll(async () => (await saves(page))[1]?.messages.length).toBe(5);
});

test("{name} is refused where nobody has the chat, and 30 messages is the most", async ({ page }) => {
  const box = await open(page);
  const text = box.getByLabel("When the person writes (English)");
  await expect(text).toHaveAttribute("maxlength", "1000");
  await text.fill("Hi {name}");
  await box.getByRole("button", { name: "Save" }).click();
  await expect(box.getByRole("alert")).toHaveText("{name} only works when support takes the chat or finishes it. Remove it from: When the person writes");
  expect(await saves(page)).toEqual([]);
  const add = box.getByRole("button", { name: "+ Add a message" });
  for (let count = 5; count < 30; count += 1) await add.last().click();
  await expect(box.locator(".am-box[data-when]")).toHaveCount(30);
  await expect(add).toHaveCount(0);
  await expect(box).toContainText("No more than 30 messages.");
});

test("a Super admin changes the hour: 30 minutes, 2 hours or an own number", async ({ page }) => {
  const box = await open(page);
  const free = box.getByTestId("free-after");
  await expect(free.getByRole("option")).toHaveText(["30 minutes", "1 hour", "2 hours", "Own number"]);
  await free.getByRole("combobox").selectOption("30");
  await box.getByRole("button", { name: "Save" }).click();
  await expect(box.getByRole("status")).toHaveText("Saved.");
  await free.getByRole("combobox").selectOption("own");
  await free.getByLabel(/^Time:/).fill("9");
  await box.getByRole("button", { name: "Save" }).click();
  await expect(box.getByRole("alert")).toHaveText("Write a whole number, from 10 minutes to 24 hours: Free a chat when support has not answered for");
  await free.getByLabel(/^Time:/).fill("45");
  await box.getByRole("button", { name: "Save" }).click();
  await expect.poll(async () => (await saves(page)).map((body) => body.autoFreeMinutes)).toEqual([30, 45]);
});

test("not a Super admin: sees the hour, cannot change it, and a save never carries it", async ({ page }) => {
  const box = await open(page, "?role=support");
  const free = box.getByTestId("free-after");
  await expect(free).toContainText("1 hour");
  await expect(free).toContainText("Only a Super admin can change this time.");
  await expect(free.locator("input, select, textarea, button")).toHaveCount(0);
  await box.getByRole("switch", { name: "When the person writes" }).uncheck();
  await box.getByRole("button", { name: "Save" }).click();
  await expect(box.getByRole("status")).toHaveText("Saved.");
  expect("autoFreeMinutes" in (await saves(page))[0]!).toBe(false);
});

test("an admin who cannot edit settings can only read, also the hour", async ({ page }) => {
  const box = await open(page, "?edit=0");
  await expect(box).toContainText("Only admins who can edit settings can change these.");
  for (const control of await box.locator("fieldset").locator("input, select, textarea").all()) await expect(control).toBeDisabled();
  await expect(box.getByRole("button", { name: /Save|Add a message/ })).toHaveCount(0);
  await expect(box).toContainText("10 min");
  await expect(box.getByTestId("free-after").locator("select")).toHaveCount(0);
});

test("unsaved changes survive Tickets and another country, and closing the tab asks first", async ({ page }) => {
  const box = await open(page);
  const text = box.getByLabel("When the person writes (English)");
  const nav = page.getByTestId("harness-nav");
  await text.fill("Half written");
  await nav.getByRole("button", { name: "Tickets" }).click();
  await expect(box).toHaveCount(0);
  await nav.getByRole("button", { name: "Settings" }).click();
  await expect(text).toHaveValue("Half written");
  await nav.getByRole("button", { name: "FR" }).click();
  await expect(text).toHaveValue(/^Thank you/);
  await expect(box.getByRole("status")).toHaveText("");
  await nav.getByRole("button", { name: "SE", exact: true }).click();
  await expect(text).toHaveValue("Half written");
  await expect(box.getByRole("status")).toHaveText("Changes not saved");
  // Away from Settings the browser still asks before the tab is closed.
  await nav.getByRole("button", { name: "Tickets" }).click();
  const asked: string[] = [];
  page.on("dialog", (dialog) => { asked.push(dialog.type()); void dialog.dismiss(); });
  await page.close({ runBeforeUnload: true });
  await expect.poll(() => asked).toEqual(["beforeunload"]);
  await nav.getByRole("button", { name: "Settings" }).click();
  await box.getByRole("button", { name: "Undo changes" }).click();
  await expect(text).toHaveValue(/^Thank you/);
  // After Undo the page no longer stops the tab from closing (drafts.ts removes its listener): read in the page itself,
  // in every engine.
  expect(await beforeUnloadStopped(page)).toBe(false);
  expect(asked).toHaveLength(1);
  // WebKit in Playwright does not close a page whose earlier close question was dismissed (ANSWERS-B 20:44 / 21:04):
  // the real close after Undo is shown on a fresh page, the same steps, with no question before it.
  const fresh = await page.context().newPage();
  const freshBox = await open(fresh);
  const freshText = freshBox.getByLabel("When the person writes (English)");
  await freshText.fill("Half written");
  expect(await beforeUnloadStopped(fresh)).toBe(true);
  await freshBox.getByRole("button", { name: "Undo changes" }).click();
  await expect(freshText).toHaveValue(/^Thank you/);
  expect(await beforeUnloadStopped(fresh)).toBe(false);
  const freshAsked: string[] = [];
  fresh.on("dialog", (dialog) => { freshAsked.push(dialog.type()); void dialog.dismiss(); });
  await fresh.close({ runBeforeUnload: true });
  await expect.poll(() => fresh.isClosed()).toBe(true);
  expect(freshAsked).toEqual([]);
});

// PROBE (not for merge): what closes a page with runBeforeUnload in WebKit.
const closes = async (page: Page) => { const asked: string[] = []; page.on("dialog", (d) => { asked.push(d.type()); void d.dismiss(); }); await page.close({ runBeforeUnload: true }); await expect.poll(() => page.isClosed(), { timeout: 8000 }).toBe(true); expect(asked).toEqual([]); };
test("safari probe 1: about:blank closes", async ({ page }) => { await page.goto("about:blank"); await closes(page); });
test("safari probe 2: the page untouched closes", async ({ page }) => { await open(page); await closes(page); });
test("safari probe 3: typed then Undo, no helper, closes", async ({ page }) => {
  const box = await open(page); const text = box.getByLabel("When the person writes (English)");
  await text.fill("Half written"); await box.getByRole("button", { name: "Undo changes" }).click(); await expect(text).toHaveValue(/^Thank you/); await closes(page);
});
test("safari probe 4: only the synthetic beforeunload helper, then close", async ({ page }) => { await open(page); expect(await beforeUnloadStopped(page)).toBe(false); await closes(page); });
test("safari probe 5: a second page in the context, untouched, closes", async ({ page }) => { await open(page); const fresh = await page.context().newPage(); await open(fresh); await closes(fresh); });

test("somebody else saved first: nothing is overwritten and the typed text stays", async ({ page }) => {
  const box = await open(page);
  const text = box.getByLabel("When the person writes (English)");
  await text.fill("Mine");
  await page.evaluate(() => (window as unknown as { adapter: Adapter }).adapter.saveAsSomebodyElse("SE"));
  await box.getByRole("button", { name: "Save" }).click();
  await expect(box.getByRole("alert")).toContainText("Somebody else saved first.");
  await expect(text).toHaveValue("Mine");
  await box.getByRole("button", { name: "Undo changes" }).click();
  await expect(box.getByRole("alert")).toHaveCount(0);
  await expect(text).toHaveValue(/^Thank you/);
});

const WORDS = {
  en: ["Automatic messages", "When support has not answered for 10 minutes", "Save", "Free a chat when support has not answered for", "English"],
  sv: ["Automatiska meddelanden", "När supporten inte har svarat på 10 minuter", "Spara", "Släpp en chatt när supporten inte har svarat på", "Svenska"],
  fr: ["Messages automatiques", "Quand le support n'a pas répondu depuis 10 minutes", "Enregistrer", "Libérer un chat quand le support n'a pas répondu depuis", "Français"],
} as const;
for (const lang of ["en", "sv", "fr"] as const) {
  for (const [size, viewport] of [["desktop", { width: 1280, height: 900 }], ["phone", { width: 375, height: 812 }]] as const) {
    test(`${lang} ${size}: all words in the language, nothing outside the screen`, async ({ browser }) => {
      const context = await browser.newContext({ viewport, deviceScaleFactor: 2 });
      const page = await context.newPage();
      const box = await open(page, `?lang=${lang}`);
      for (const word of WORDS[lang].slice(0, 4)) await expect(box).toContainText(word);
      await expect(box.getByRole("button", { name: WORDS[lang][4] })).toHaveAttribute("aria-pressed", "true");
      expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
      const outside = await box.locator("input, select, textarea, button, b").evaluateAll((items) => items.filter((item) => { const r = item.getBoundingClientRect(); return r.left < 0 || r.right > window.innerWidth; }).length);
      expect(outside).toBe(0);
      if (process.env.AUTO_MESSAGES_SHOTS) {
        mkdirSync(`${HERE}screenshots`, { recursive: true });
        await box.screenshot({ path: `${HERE}screenshots/${lang}-${size}.png` });
        if (lang === "en") {
          const other = await open(page, "?role=support");
          await other.getByTestId("free-after").screenshot({ path: `${HERE}screenshots/${lang}-${size}-not-super-admin.png` });
        }
      }
      await context.close();
    });
  }
}
