import { expect, test } from "@playwright/test";
import { fakeTripServer, signIn } from "./live-fake";

/** Every red button of the admin (class "dash-btn danger") must be easy to read: white on red, or red on white, at least 4.5:1. */
const PLACES = {
  // Surge, category delete, devices, sessions, blocked pairs, driver country, hidden data, safety, group archive.
  plain: (button: string) => button,
  "alert box": (button: string) => `<div class="al-actions">${button}</div>`,
  "running ride check": (button: string) => `<div class="dx-alerts"><ul><li class="rc-live">${button}</li></ul></div>`,
  "alarm sound box": (button: string) => `<div class="incident-alarm"><div class="incident-sound" style="position:static">${button}</div></div>`,
};

test("red buttons can be read, also under the mouse", async ({ page }) => {
  await fakeTripServer(page);
  await signIn(page);
  await page.goto("/pricing");
  await expect(page.locator(".page, .pricing").first()).toBeVisible();
  for (const [place, wrap] of Object.entries(PLACES)) {
    for (const size of ["", " small"]) {
      await page.evaluate((html) => {
        document.getElementById("red-test")?.remove();
        const box = document.createElement("div");
        box.id = "red-test";
        box.style.cssText = "position:fixed;top:200px;left:300px;z-index:9999;padding:20px;background:#fff";
        box.innerHTML = html;
        document.body.append(box);
      }, wrap(`<button type="button" class="dash-btn${size} danger">Stop now</button>`));
      const button = page.locator("#red-test button");
      const contrast = () => button.evaluate((el) => {
        const light = (color: string) => {
          const [r, g, b] = color.match(/[\d.]+/g)!.slice(0, 3).map((v) => { const c = Number(v) / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });
          return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
        };
        const style = getComputedStyle(el);
        const [a, b] = [light(style.color), light(style.backgroundColor)];
        return Math.round(((Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)) * 100) / 100;
      });
      await page.mouse.move(5, 5);
      const rest = await contrast();
      await button.hover();
      const hover = await contrast();
      console.log(`${place}${size}: ${rest} hover ${hover}`);
      expect.soft(rest, `${place}${size}`).toBeGreaterThanOrEqual(4.5);
      expect.soft(hover, `${place}${size}, mouse over it`).toBeGreaterThanOrEqual(4.5);
    }
  }
});
