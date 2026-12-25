// Picture only: node e2e/approvals-details/shoot.mjs [names], with `npx vite --port 4391` running.
import { createRequire } from "node:module";
const { chromium } = createRequire(import.meta.url)("playwright");
const OUT = "docs/gates/approvals-details-picture";
const SHOTS = {
  "1-list": "",
  ...Object.fromEntries(["refund", "bonus", "run", "adjust"].flatMap((k, i) => [["A-under-the-row", "row"], ["B-window", "window"]].map(([n, w]) => [`${i + 2}-${k === "adjust" ? "take-money" : k}-${n}`, `open=${k}&way=${w}`]))),
  "6-add-money-A-under-the-row": "open=adjust&way=row&money=add",
  "6-add-money-B-window": "open=adjust&way=window&money=add",
  "7-sentences-all-kinds": "page=sentences",
  "history": "page=history&clean=1",
  "history-window": "page=history&open=done&way=window&clean=1",
  "sentences-clean": "page=sentences&clean=1",
};
const browser = await chromium.launch(process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {});
const only = process.argv.slice(2);
for (const [name, q] of Object.entries(SHOTS)) {
  if (only.length && !only.includes(name)) continue;
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, locale: "fr-FR" });
  page.on("pageerror", (e) => console.log(name, e.message));
  await page.goto(`http://127.0.0.1:4391/e2e/approvals-details/index.html?${q}`, { waitUntil: "networkidle" });
  await page.evaluate(() => document.fonts.ready.then(() => document.activeElement?.blur()));
  // A window stands over one phone screen; the legend comes under that screen, outside the page.
  if (q.includes("way=window")) {
    const card = await page.evaluate(() => document.querySelector(".modal-card").scrollHeight);
    const high = Math.max(844, Math.ceil((card + 40) * 1.12));
    await page.setViewportSize({ width: 390, height: high });
    await page.addStyleTag({ content: `.modal { height: ${high}px; bottom: auto; position: absolute; } #root { position: relative; } .ap-page { height: ${high - 64}px; overflow: hidden; }` });
  }
  await page.screenshot({ path: `${OUT}/${name}.png`, fullPage: true });
  await page.close();
}
await browser.close();
