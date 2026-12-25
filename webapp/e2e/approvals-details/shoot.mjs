// Picture only: node e2e/approvals-details/shoot.mjs, with `npx vite --port 4391` running.
import { createRequire } from "node:module";
const { chromium } = createRequire(import.meta.url)("playwright");
const OUT = "docs/gates/approvals-details-picture";
const SHOTS = {
  "1-list": "",
  ...Object.fromEntries(["refund", "bonus", "run"].flatMap((k, i) => [["A-under-the-row", "row"], ["B-window", "window"]].map(([n, w]) => [`${i + 2}-${k}-${n}`, `open=${k}&way=${w}`]))),
  "5-bank-as-built-driver-page": "bank=driver",
  "5-bank-proposal-as-request-A-under-the-row": "bank=request&open=bank&way=row",
  "5-bank-proposal-as-request-B-window": "bank=request&open=bank&way=window",
};
const browser = await chromium.launch(process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {});
for (const [name, q] of Object.entries(SHOTS)) {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, locale: "fr-FR" });
  page.on("pageerror", (e) => console.log(name, e.message));
  await page.goto(`http://127.0.0.1:4391/e2e/approvals-details/index.html?${q}`, { waitUntil: "networkidle" });
  await page.evaluate(() => document.fonts.ready.then(() => document.activeElement?.blur()));
  const inner = await page.evaluate(() => { const c = document.querySelector(".modal-card"); return c ? c.scrollHeight + 40 : 0; });
  if (inner > 844) await page.setViewportSize({ width: 390, height: Math.ceil(inner * 1.12) });
  await page.screenshot({ path: `${OUT}/${name}.png`, fullPage: true });
  await page.close();
}
await browser.close();
