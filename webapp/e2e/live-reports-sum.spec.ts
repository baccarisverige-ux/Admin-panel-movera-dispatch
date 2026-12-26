import { expect, test } from "@playwright/test";
import { ADMIN, fakeTripServer, kpiDays, signIn } from "./live-fake";

/**
 * A number box shows its whole sum. The sums are this test's own (one zone's day from the fake server), so the result
 * never depends on the hour, as the demo's growing sum does (words.spec.ts).
 */
// Long enough to need a second line at both widths (at 1280 a box here has room for "12 345 678,90 kr").
const BIG = "123 456 789,10 kr";
const plain = (text: string) => text.replace(/\s/g, " ");

for (const [where, width, height] of [["1280", 1280, 900], ["phone", 390, 844]] as const) {
  test(`a sum above ten million is shown whole in its number box, ${where}`, async ({ page }) => {
    await fakeTripServer(page, { admin: { permissions: [...ADMIN.permissions, "finance.read"] } });
    await page.route("**/api/v1/admin/kpis?*", (route) => {
      if (route.request().method() !== "GET") return route.fallback();
      const asked = new URL(route.request().url()).searchParams;
      const days = kpiDays(asked.get("fromDate")!, asked.get("toDate")!).map((day) => ({ ...day, gross: day.zoneId === "Z001" ? 12_345_678_910 : 0 }));
      return route.fulfill({ status: 200, headers: { "access-control-allow-origin": "*", "content-type": "application/json" }, body: JSON.stringify({ days, generatedAt: "2026-10-27T10:00:00Z" }) });
    });
    await page.setViewportSize({ width, height });
    await signIn(page);
    await page.goto("/reports?tab=money");
    const cards = page.getByTestId("live-money-report").getByRole("region", { name: "Numbers" }).locator(".rp-card");
    const sumOf = (label: string) => cards.filter({ has: page.getByRole("button", { name: `What is ${label}?` }) }).locator("b");
    await expect(sumOf("Bookings")).toHaveText(BIG);
    await page.evaluate(() => document.fonts.ready.then(() => undefined));

    /** The text line by line as it is drawn, and whether anything of it is hidden or outside the box. */
    const drawn = (label: string) => sumOf(label).evaluate((box) => {
      const card = box.parentElement!.getBoundingClientRect();
      const lines = new Map<number, string>();
      let outside = false;
      const walker = document.createTreeWalker(box, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node; node = walker.nextNode()) for (let at = 0; at < node.textContent!.length; at += 1) {
        const range = document.createRange();
        range.setStart(node, at);
        range.setEnd(node, at + 1);
        const glyph = range.getBoundingClientRect();
        if (node.textContent![at]!.trim() && (glyph.right > card.right || glyph.left < card.left || glyph.bottom > card.bottom)) outside = true;
        const top = Math.round(glyph.top);
        lines.set(top, (lines.get(top) ?? "") + node.textContent![at]);
      }
      return { lines: [...lines.values()], outside, cut: box.scrollWidth > box.clientWidth + 1 };
    });
    const big = await drawn("Bookings");
    expect(big.cut, "nothing of the sum is hidden").toBe(false);
    expect(big.outside, "the sum stays inside its box").toBe(false);
    // Wrapped only between groups of digits: the lines put together are the sum, and each line ends at a space.
    expect(plain(big.lines.join(""))).toBe(BIG);
    for (const line of big.lines.slice(0, -1)) expect(plain(line)).toMatch(/ $/);
    // A short sum keeps its one line.
    const short = await drawn("Refunds");
    expect(short.lines.map(plain)).toEqual(["10,00 kr"]);
    expect(short.cut).toBe(false);
  });
}
