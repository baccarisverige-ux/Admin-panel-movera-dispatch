import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";

/**
 * 3A item 3 (owner 2026-12-23): on every page of the menu, texts under 4.5:1 (3:1 when large) and icons under 3:1
 * against what is behind them. Inactive controls are left out (WCAG 1.4.3).
 */
const PATHS = [...readFileSync(new URL("../src/nav.ts", import.meta.url), "utf8").matchAll(/path: "(\/[^"]*)"/g)].map((m) => m[1]);

/**
 * Owner question in the report (REPORT.md, 3A item 3), held until he answers: the rating stars (grey empty ones and the
 * gold ones) are under 3:1; the number beside them carries the rating.
 */
const ASKED_OWNER = ["span.gr-stars", "span.rd-stars"];

/** Runs in the page: every visible text and icon with its ratio. */
function measure(): string[] {
  type RGBA = [number, number, number, number];
  const parse = (c: string): RGBA => {
    const srgb = c.match(/color\(srgb ([^)]+)\)/);
    if (srgb) {
      const p = srgb[1].split(/[ /]+/).filter(Boolean).map(Number);
      return [p[0] * 255, p[1] * 255, p[2] * 255, p.length > 3 ? p[3] : 1];
    }
    const m = c.match(/rgba?\(([^)]+)\)/);
    if (!m) return [0, 0, 0, 0];
    const p = m[1].split(/[ ,/]+/).filter(Boolean).map(Number);
    return [p[0], p[1], p[2], p.length > 3 ? p[3] : 1];
  };
  const over = (top: RGBA, under: RGBA): RGBA => {
    const a = top[3];
    return [top[0] * a + under[0] * (1 - a), top[1] * a + under[1] * (1 - a), top[2] * a + under[2] * (1 - a), 1];
  };
  const lum = (c: RGBA) => {
    const ch = (v: number) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
    return 0.2126 * ch(c[0]) + 0.7152 * ch(c[1]) + 0.0722 * ch(c[2]);
  };
  const ratio = (a: RGBA, b: RGBA) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
  const hex = (c: RGBA) => "#" + c.slice(0, 3).map((v) => Math.round(v).toString(16).padStart(2, "0")).join("").toUpperCase();
  const background = (el: Element): RGBA | null => {
    const layers: RGBA[] = [];
    for (let e: Element | null = el; e; e = e.parentElement) {
      const s = getComputedStyle(e);
      if (s.backgroundImage !== "none") return null; // a picture or a gradient: not measured here
      const c = parse(s.backgroundColor);
      if (c[3] > 0) { layers.push(c); if (c[3] >= 1) break; }
    }
    let out: RGBA = [255, 255, 255, 1];
    for (const l of layers.reverse()) out = over(l, out);
    return out;
  };
  const opacity = (el: Element) => { let o = 1; for (let e: Element | null = el; e; e = e.parentElement) o *= Number(getComputedStyle(e).opacity); return o; };
  const inactive = (el: Element) => !!el.closest("button:disabled, input:disabled, select:disabled, textarea:disabled, [aria-disabled='true'], fieldset:disabled, .off");
  const shown = (el: Element) => { const r = el.getBoundingClientRect(); const s = getComputedStyle(el); return r.width > 0 && r.height > 0 && s.visibility !== "hidden" && !el.closest("[aria-hidden='true']:not(svg)"); };
  const where = (el: Element) => [el, el.parentElement].map((e) => e ? `${e.tagName.toLowerCase()}.${(e.getAttribute("class") ?? "").trim().split(/\s+/).join(".")}` : "").join(" < ");
  const out: string[] = [];
  const seen = new Set<string>();
  for (const el of Array.from(document.querySelectorAll("body *"))) {
    if (!shown(el) || inactive(el)) continue;
    // Over the map the ground is a map tile: not measured here.
    if (el.closest(".leaflet-container, .maplibregl-map, .mapboxgl-map, .gm-style")) continue;
    if (opacity(el) < 0.1) continue;
    // Read only by screen readers: not seen.
    if (el.closest(".sr-only, .visually-hidden")) continue;
    const isIcon = el.tagName.toLowerCase() === "svg";
    const own = Array.from(el.childNodes).filter((n) => n.nodeType === 3).map((n) => n.textContent ?? "").join("").trim();
    if (!isIcon && !own) continue;
    if (el.closest("svg") && !isIcon) continue;
    const s = getComputedStyle(el);
    const back = background(el);
    if (!back) continue;
    let fg = parse(isIcon ? (s.stroke !== "none" ? s.stroke : s.color) : s.color);
    if (isIcon && s.stroke === "none" && s.fill !== "none") fg = parse(s.fill);
    fg = [fg[0], fg[1], fg[2], fg[3] * opacity(el)];
    const shownFg = over(fg, back);
    const size = parseFloat(s.fontSize), bold = Number(s.fontWeight) >= 700;
    const least = isIcon || size >= 24 || (bold && size >= 18.66) ? 3 : 4.5;
    const r = ratio(shownFg, back);
    if (r < least - 0.005) {
      const line = `${isIcon ? "icon" : "text"}\t${r.toFixed(2)}\t${hex(shownFg)} on ${hex(back)}\t${isIcon ? (el.getAttribute("class") ?? "svg").split(" ").find((c) => c.startsWith("lucide-") && c !== "lucide-icon") ?? "svg" : own.slice(0, 50)}\t${where(el)}`;
      if (!seen.has(line)) { seen.add(line); out.push(line); }
    }
  }
  return out;
}

for (const path of PATHS) {
  test(`contrast ${path}`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.addInitScript(() => {
      localStorage.setItem("movera-admin-session", "nora");
      localStorage.setItem("movera-admin-activity", String(Date.now()));
    });
    await page.goto(path);
    await expect(page.locator("h2").first()).toBeVisible();
    await page.waitForTimeout(400);
    // Pulses that run a few times and stop are measured as they stay.
    await page.evaluate(() => { for (const a of document.getAnimations()) if (Number.isFinite(a.effect?.getComputedTiming().endTime)) a.finish(); });
    const low = (await page.evaluate(measure)).filter((l) => !ASKED_OWNER.some((w) => l.endsWith(w)));
    for (const l of low) console.log(`LOW\t${path}\t${l}`);
    expect(low).toEqual([]);
  });
}
