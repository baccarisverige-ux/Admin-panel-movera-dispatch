import { expect, test, type Page } from "@playwright/test";
import { ADMIN, fakeSettings, fakeTripServer, signIn } from "./live-fake";

// L-INFO-SWITCH: the "i" inside a switch's label was drawn as a second switch and took its green colour, so a setting
// that is On looked Off. INFO_SWITCH_SHOTS=1 writes the pictures.
async function switches(page: Page) {
  await page.waitForTimeout(500); // the colours fade in
  return page.locator("label.mini-switch").evaluateAll((labels) => labels.map((label) => {
    const real = label.querySelector(":scope > span[aria-hidden]")!;
    const info = label.querySelector<HTMLElement>(":scope > .setting-info");
    const box = (node: Element) => node.getBoundingClientRect();
    return {
      name: label.querySelector("input")!.getAttribute("aria-label"), on: label.querySelector("input")!.checked,
      colour: getComputedStyle(real).backgroundColor,
      info: info ? { colour: getComputedStyle(info).backgroundColor, overlaps: box(info).left < box(real).right && box(real).left < box(info).right && box(info).top < box(real).bottom && box(real).top < box(info).bottom } : null,
    };
  }));
}
type Row = Awaited<ReturnType<typeof switches>>[number];
const wrongInfo = (rows: Row[]) => rows.filter((row) => row.info && (row.info.colour !== "rgba(0, 0, 0, 0)" || row.info.overlaps)).map((row) => row.name);
const isGreen = (colour: string) => { const [r, g, b] = colour.match(/\d+/g)!.map(Number) as [number, number, number]; return g > r + 40 && g > b + 20; };

async function open(page: Page, width: number, path: string) {
  await page.setViewportSize({ width, height: 900 });
  await fakeTripServer(page, { admin: { language: "en", permissions: [...ADMIN.permissions, "settings.read", "settings.edit", "settings.publish"] } });
  await fakeSettings(page);
  await signIn(page, "Dashboard");
  await page.goto(path);
}
async function shot(page: Page, file: string) {
  if (process.env["INFO_SWITCH_SHOTS"] === "1") await page.screenshot({ path: `e2e/info-switch/screenshots/${file}.png` });
}

for (const [name, width] of [["computer", 1280], ["phone", 390]] as const) {
  test(`Tips & limits: every switch shows its own state and the i is an i (${name})`, async ({ page }) => {
    await open(page, width, "/pricing?tab=extras&scope=standard-SE&zone=standard-SE");
    await expect(page.getByTestId("dont-match-on")).toBeAttached();
    const rows = await switches(page);
    expect(rows.filter((row) => row.info).length).toBeGreaterThan(5);
    expect(rows.filter((row) => row.on).length).toBeGreaterThan(0);
    expect(rows.filter((row) => row.on !== isGreen(row.colour)).map((row) => row.name), "green when on, not green when off").toEqual([]);
    expect(wrongInfo(rows)).toEqual([]);
    for (const [id, file] of [["dont-match-on", "dont-match"], ["sos-contacts-sms", "emergency"]] as const) {
      await page.getByTestId(id).evaluate((node) => node.scrollIntoView({ block: "center" }));
      await shot(page, `${file}-${name}`);
    }
  });

  test(`Smart surge: the switch is green when on, grey when off, and the i is an i (${name})`, async ({ page }) => {
    await open(page, width, "/pricing?zone=Z001&tab=surge");
    const box = page.getByRole("checkbox", { name: "Smart surge on" });
    await expect(box).toBeAttached();
    await expect(box).toBeEnabled();
    const seen: boolean[] = [];
    for (let turn = 0; turn < 2; turn += 1) {
      const row = (await switches(page)).find((item) => item.name === "Smart surge on")!;
      expect(isGreen(row.colour)).toBe(row.on);
      expect(row.info).not.toBeNull();
      expect(wrongInfo([row])).toEqual([]);
      seen.push(row.on);
      await box.evaluate((node) => node.scrollIntoView({ block: "center" }));
      if (row.on) await shot(page, `surge-${name}`);
      if (turn === 0) await box.evaluate((node: HTMLInputElement) => node.click());
    }
    expect(seen.sort()).toEqual([false, true]);
  });
}
