import { expect, test } from "@playwright/test";
import { ADMIN, fakeSettings, fakeTripServer, signIn } from "./live-fake";

// L-INFO-SWITCH: the "i" inside a switch's label was drawn as a second switch and took its green colour, so a setting
// that is On looked Off. INFO_SWITCH_SHOTS=1 writes the pictures.
for (const [name, width] of [["computer", 1280], ["phone", 390]] as const) {
  test(`Tips & limits: every switch shows its own state and the i is an i (${name})`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await fakeTripServer(page, { admin: { language: "en", permissions: [...ADMIN.permissions, "settings.read", "settings.edit", "settings.publish"] } });
    await fakeSettings(page);
    await signIn(page, "Dashboard");
    await page.goto("/pricing?tab=extras&scope=standard-SE&zone=standard-SE");
    await expect(page.getByTestId("dont-match-on")).toBeAttached();
    await page.waitForTimeout(500); // the colours fade in
    const rows = await page.locator("label.mini-switch").evaluateAll((labels) => labels.map((label) => {
      const real = label.querySelector(":scope > span[aria-hidden]")!;
      const info = label.querySelector<HTMLElement>(":scope > .setting-info");
      const box = (node: Element) => node.getBoundingClientRect();
      return {
        name: label.querySelector("input")!.getAttribute("aria-label"), on: label.querySelector("input")!.checked,
        colour: getComputedStyle(real).backgroundColor,
        info: info ? { colour: getComputedStyle(info).backgroundColor, overlaps: box(info).left < box(real).right && box(real).left < box(info).right && box(info).top < box(real).bottom && box(real).top < box(info).bottom } : null,
      };
    }));
    expect(rows.filter((row) => row.info).length).toBeGreaterThan(8);
    const colours = (on: boolean) => [...new Set(rows.filter((row) => row.on === on).map((row) => row.colour))];
    expect(colours(true), "every switch that is on has one colour").toHaveLength(1);
    expect(colours(false), "every switch that is off has one colour").toHaveLength(1);
    expect(colours(true)[0]).not.toBe(colours(false)[0]);
    expect(rows.filter((row) => row.info && (row.info.colour !== "rgba(0, 0, 0, 0)" || row.info.overlaps)).map((row) => row.name)).toEqual([]);
    if (process.env["INFO_SWITCH_SHOTS"] === "1") for (const [id, file] of [["dont-match-on", "dont-match"], ["sos-contacts-sms", "emergency"]] as const) {
      await page.getByTestId(id).evaluate((node) => node.scrollIntoView({ block: "center" }));
      await page.screenshot({ path: `e2e/info-switch/screenshots/${file}-${name}.png` });
    }
  });
}
