import { readFileSync } from "node:fs";

/**
 * 3A item 4 (owner 2026-12-23): the admin at 1280 and 1440 wide in Swedish and French. On every menu page no word is
 * cut (… or clipped), broken in two over lines, or drawn over another. WORDS_SHOTS=dir saves a marked picture of each
 * page with a finding.
 */
import { expect, test, type Page } from "@playwright/test";

const PATHS = [...readFileSync(new URL("../src/nav.ts", import.meta.url), "utf8").matchAll(/path: "(\/[^"]*)"/g)].map((m) => m[1]);
const OUT = process.env.WORDS_SHOTS ?? "";

/** One line on purpose: the first line of each message in the support and chat inbox lists. */
const ONE_LINE_ON_PURPOSE = ["small.sp-ticket-text"];

async function pickLanguage(page: Page, code: "fr" | "sv") {
  await page.getByTestId("profile-button").click();
  const menu = page.locator("#profile-menu");
  await expect(menu).toBeVisible();
  await menu.locator("select").selectOption(code);
  await menu.getByRole("button", { name: "Save language" }).click();
  await expect(menu).toBeHidden();
}

function find(): { kind: string; text: string; box: [number, number, number, number] }[] {
  const out: { kind: string; text: string; box: [number, number, number, number] }[] = [];
  const vis = (el: Element) => { const r = el.getBoundingClientRect(); const s = getComputedStyle(el); return r.width > 0 && r.height > 0 && s.visibility !== "hidden" && !el.closest(".sr-only, .visually-hidden, [aria-hidden='true'], .leaflet-container, .maplibregl-map, select, option, datalist, template"); };
  // The part of a box that is not clipped away by a scrolling or hiding parent.
  const clip = (el: Element, r: DOMRect): DOMRect | null => {
    let L = r.left, T = r.top, R = r.right, B = r.bottom;
    for (let e = el.parentElement; e; e = e.parentElement) {
      const s = getComputedStyle(e);
      if (s.overflowX !== "visible" || s.overflowY !== "visible") {
        const p = e.getBoundingClientRect();
        L = Math.max(L, p.left); T = Math.max(T, p.top); R = Math.min(R, p.right); B = Math.min(B, p.bottom);
      }
    }
    return R - L > 1 && B - T > 1 ? new DOMRect(L, T, R - L, B - T) : null;
  };
  // The same, counting only parents that hide what overflows (a scrolling box can still be scrolled to it).
  const hiddenBy = (el: Element, r: DOMRect): DOMRect | null => {
    let L = r.left, T = r.top, R = r.right, B = r.bottom;
    for (let e = el.parentElement; e; e = e.parentElement) {
      const s = getComputedStyle(e);
      const hides = (v: string) => v === "hidden" || v === "clip";
      if (hides(s.overflowX) || hides(s.overflowY)) {
        const p = e.getBoundingClientRect();
        if (hides(s.overflowX)) { L = Math.max(L, p.left); R = Math.min(R, p.right); }
        if (hides(s.overflowY)) { T = Math.max(T, p.top); B = Math.min(B, p.bottom); }
      }
    }
    return R - L > 1 && B - T > 1 ? new DOMRect(L, T, R - L, B - T) : null;
  };
  const leaves: Element[] = [];
  for (const el of Array.from(document.querySelectorAll("body *"))) {
    if (!vis(el)) continue;
    // Inside a closed <details> only its summary is seen.
    const closed = el.closest("details:not([open])");
    if (closed && !el.closest("summary")) continue;
    const own = Array.from(el.childNodes).filter((n) => n.nodeType === 3).map((n) => n.textContent ?? "").join("").trim();
    if (!own) continue;
    if (!clip(el, el.getBoundingClientRect())) continue;
    leaves.push(el);
    const s = getComputedStyle(el);
    const r = el.getBoundingClientRect();
    // Cut: the text is wider than its box and the rest is hidden (… or clipped).
    if ((el.scrollWidth > el.clientWidth + 1 && (s.overflow !== "visible" || s.textOverflow === "ellipsis" || s.overflowX !== "visible")) ) out.push({ kind: "cut", text: own.slice(0, 60) + "\t" + [el, el.parentElement].map((e) => e ? e.tagName.toLowerCase() + "." + (e.getAttribute("class") ?? "").trim().split(/\s+/).join(".") : "").join(" < "), box: [r.x + scrollX, r.y + scrollY, r.width, r.height] });
    // Cut by a parent: part of the text lies outside a box that hides what overflows.
    for (const n of Array.from(el.childNodes)) {
      if (n.nodeType !== 3 || !(n.textContent ?? "").trim()) continue;
      const range = document.createRange(); range.selectNodeContents(n);
      for (const q of Array.from(range.getClientRects())) {
        const c = hiddenBy(el, q);
        if (q.width > 2 && (!c || c.width < q.width - 1 || c.height < q.height - 2)) { out.push({ kind: "cut", text: own.slice(0, 60) + "\t" + [el, el.parentElement].map((e) => e ? e.tagName.toLowerCase() + "." + (e.getAttribute("class") ?? "").trim().split(/\s+/).join(".") : "").join(" < "), box: [q.x + scrollX, q.y + scrollY, q.width, q.height] }); break; }
      }
    }
    // A word broken over two lines.
    for (const n of Array.from(el.childNodes)) {
      if (n.nodeType !== 3) continue;
      const t = n.textContent ?? "";
      const re = /[\p{L}\p{N}]{4,}/gu; let m: RegExpExecArray | null;
      while ((m = re.exec(t))) {
        const range = document.createRange(); range.setStart(n, m.index); range.setEnd(n, m.index + m[0].length);
        const rects = Array.from(range.getClientRects()).filter((q) => q.width > 0);
        const tops = new Set(rects.map((q) => Math.round(q.top)));
        if (tops.size > 1) { const b = range.getBoundingClientRect(); out.push({ kind: "split word", text: m[0], box: [b.x + scrollX, b.y + scrollY, b.width, b.height] }); }
      }
    }
  }
  // Overlap: two texts' own glyph boxes meet.
  const textRect = (el: Element) => { const rs: DOMRect[] = []; for (const n of Array.from(el.childNodes)) if (n.nodeType === 3 && (n.textContent ?? "").trim()) { const r = document.createRange(); r.selectNodeContents(n); for (const q of Array.from(r.getClientRects())) { const c = clip(el, q); if (c) rs.push(c); } } return rs; };
  const boxes = leaves.map((el) => ({ el, rs: textRect(el) }));
  for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
    const a = boxes[i], b = boxes[j];
    if (a.el.contains(b.el) || b.el.contains(a.el)) continue;
    for (const p of a.rs) for (const q of b.rs) {
      const w = Math.min(p.right, q.right) - Math.max(p.left, q.left), h = Math.min(p.bottom, q.bottom) - Math.max(p.top, q.top);
      if (w > 2 && h > 3) { out.push({ kind: "overlap", text: `${(a.el.textContent ?? "").trim().slice(0, 30)} / ${(b.el.textContent ?? "").trim().slice(0, 30)}`, box: [Math.min(p.left, q.left) + scrollX, Math.min(p.top, q.top) + scrollY, Math.max(p.right, q.right) - Math.min(p.left, q.left), Math.max(p.bottom, q.bottom) - Math.min(p.top, q.top)] }); break; }
    }
  }
  return out;
}

for (const lang of ["sv", "fr"] as const) for (const width of [1280, 1440]) {
  test(`words ${lang} ${width}`, async ({ page }) => {
    test.setTimeout(600_000);
    await page.setViewportSize({ width, height: 900 });
    await page.addInitScript(() => { localStorage.setItem("movera-admin-session", "nora"); localStorage.setItem("movera-admin-activity", String(Date.now())); });
    await page.goto("/");
    await pickLanguage(page, lang);
    const all: string[] = [];
    for (const path of PATHS) {
      await page.goto(path);
      await page.waitForFunction((c) => document.documentElement.lang === c && document.querySelector(".topbar h1") !== null, lang, { timeout: 20_000 }).catch(() => {});
      await page.waitForTimeout(700);
      const found = await page.evaluate(find);
      const real = found.filter((f) => !ONE_LINE_ON_PURPOSE.some((w) => f.text.includes(`\t${w} <`)));
      for (const f of real) console.log(`WORDS\t${lang}\t${width}\t${path}\t${f.kind}\t${f.text}`);
      all.push(...real.map((f) => `${path} ${f.kind}: ${f.text.split("\t")[0]}`));
      if (found.length && OUT) {
        await page.evaluate((fs) => { for (const f of fs) { const d = document.createElement("div"); d.className = "zz-mark"; Object.assign(d.style, { position: "absolute", left: f.box[0] - 2 + "px", top: f.box[1] - 2 + "px", width: f.box[2] + 4 + "px", height: f.box[3] + 4 + "px", outline: "2px solid #e0007a", zIndex: "99999", pointerEvents: "none" }); document.body.appendChild(d); } }, found);
        await page.screenshot({ path: `${OUT}/${lang}-${width}${path.replace(/\//g, "_") || "_home"}.png`, fullPage: true });
      }
    }
    expect(all).toEqual([]);
  });
}
