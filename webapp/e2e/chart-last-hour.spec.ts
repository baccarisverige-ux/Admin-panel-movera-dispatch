import { expect, test } from "@playwright/test";

/** The chart of one day by hour: on the two days of a clock change the day has 23 or 25 hours and its last label is 23:00. */
for (const [name, at] of [
  ["the clock goes forward (28 March 2027)", "2027-03-28T18:00:00Z"],
  ["the clock goes back (31 October 2027)", "2027-10-31T18:00:00Z"],
  ["a normal day", "2027-03-25T18:00:00Z"],
] as const) for (const width of [1280, 1440]) test(`${name}, ${width} wide: every hour under the chart is whole`, async ({ page }) => {
  await page.clock.install({ time: new Date(at) });
  await page.setViewportSize({ width, height: 900 });
  await page.addInitScript(() => { localStorage.setItem("movera-admin-session", "nora"); localStorage.setItem("movera-admin-activity", String(Date.now())); });
  await page.goto("/reports");
  const chart = page.locator(".earnings-chart svg").first();
  await expect(chart.locator("text", { hasText: /^\d\d:00$/ }).first()).toBeVisible();
  const hours = await chart.evaluate((svg) => {
    const edge = svg.getBoundingClientRect();
    return Array.from(svg.querySelectorAll("text")).filter((text) => /^\d\d:00$/.test(text.textContent ?? "")).map((text) => {
      const box = text.getBoundingClientRect();
      return { hour: text.textContent, whole: box.right <= edge.right && box.left >= edge.left };
    });
  });
  expect(hours[0]).toEqual({ hour: "00:00", whole: true });
  expect(hours.filter((hour) => !hour.whole)).toEqual([]);
});
