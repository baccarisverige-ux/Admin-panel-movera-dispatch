import { expect, test, type Page } from "@playwright/test";
import { ADMIN, fakeTripServer, kpiDays, signIn } from "./live-fake";

/**
 * A long sum stays on ONE line in its number box: the letters get smaller until it fits, down to 15 px (the size the box
 * already uses for words, reports.css .rp-card-text). Only a sum too long even at 15 px breaks, between groups of digits,
 * and the currency never stands alone on a line. The sums are this test's own, never the demo clock's.
 */
const NORMAL = 21;
const SMALLEST = 15;

async function openSum(page: Page, grossMinor: number, width: number) {
  await fakeTripServer(page, { admin: { permissions: [...ADMIN.permissions, "finance.read"] } });
  await page.route("**/api/v1/admin/kpis?*", (route) => {
    if (route.request().method() !== "GET") return route.fallback();
    const asked = new URL(route.request().url()).searchParams;
    const days = kpiDays(asked.get("fromDate")!, asked.get("toDate")!).map((day) => ({ ...day, gross: day.zoneId === "Z001" ? grossMinor : 0 }));
    return route.fulfill({ status: 200, headers: { "access-control-allow-origin": "*", "content-type": "application/json" }, body: JSON.stringify({ days, generatedAt: "2026-10-27T10:00:00Z" }) });
  });
  await page.setViewportSize({ width, height: 900 });
  await signIn(page);
  await page.goto("/reports?tab=money");
}

const sumOf = (page: Page, label: string) => page.getByTestId("live-money-report").locator(".rp-card").filter({ has: page.getByRole("button", { name: `What is ${label}?` }) }).locator("b");

/** The sum as it is drawn: its lines, the size of its letters, and whether anything is hidden. */
const drawn = (page: Page, label: string) => sumOf(page, label).evaluate(async (box) => {
  await document.fonts.ready;
  await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
  const lines = new Map<number, string>();
  const walker = document.createTreeWalker(box, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) for (let at = 0; at < node.textContent!.length; at += 1) {
    const range = document.createRange();
    range.setStart(node, at);
    range.setEnd(node, at + 1);
    const top = Math.round(range.getBoundingClientRect().top);
    lines.set(top, (lines.get(top) ?? "") + node.textContent![at]!.replace(/\s/, " "));
  }
  return { lines: [...lines.values()], size: Number.parseFloat(getComputedStyle(box).fontSize), cut: box.scrollWidth > box.clientWidth + 1 };
});

for (const [where, width] of [["phone", 390], ["1280", 1280]] as const) {
  for (const [sum, minor] of [["12 345 678,90 kr", 1_234_567_890], ["123 456 789,10 kr", 12_345_678_910]] as const) {
    test(`${sum} stands on one line, ${where}`, async ({ page }) => {
      await openSum(page, minor, width);
      await expect(sumOf(page, "Bookings")).toHaveText(sum);
      const big = await drawn(page, "Bookings");
      expect(big.lines).toEqual([sum]);
      expect(big.cut).toBe(false);
      expect(big.size).toBeGreaterThanOrEqual(SMALLEST);
      expect(big.size).toBeLessThanOrEqual(NORMAL);
      // A short sum keeps its size.
      expect(await drawn(page, "Refunds")).toEqual({ lines: ["10,00 kr"], size: NORMAL, cut: false });
    });
  }
}

test("a sum too long even at the smallest size breaks between groups of digits, the currency never alone", async ({ page }) => {
  await openSum(page, 1_234_567_890_123_400, 390);
  await expect(sumOf(page, "Bookings")).toHaveText("12 345 678 901 234,00 kr");
  const huge = await drawn(page, "Bookings");
  expect(huge.size).toBe(SMALLEST);
  expect(huge.cut).toBe(false);
  expect(huge.lines.length).toBeGreaterThan(1);
  expect(huge.lines.join("")).toBe("12 345 678 901 234,00 kr");
  for (const line of huge.lines.slice(0, -1)) expect(line).toMatch(/\d $/);
  expect(huge.lines.at(-1)).toMatch(/^\d.* kr$/);
});

test("the letters follow the width of the window, both ways", async ({ page }) => {
  await openSum(page, 12_345_678_910, 1280);
  await expect(sumOf(page, "Bookings")).toHaveText("123 456 789,10 kr");
  const wide = await drawn(page, "Bookings");
  await page.setViewportSize({ width: 390, height: 900 });
  await expect.poll(async () => (await drawn(page, "Bookings")).size).toBeLessThan(wide.size);
  expect((await drawn(page, "Bookings")).lines).toEqual(["123 456 789,10 kr"]);
  await page.setViewportSize({ width: 1280, height: 900 });
  await expect.poll(async () => (await drawn(page, "Bookings")).size).toBe(wide.size);
});
