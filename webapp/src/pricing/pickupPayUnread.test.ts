import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { noPickupPay, withDriverSide } from "./pickupPay.ts";
import { copyInto, defaultZoneBook, emptyPricingStore, type ZoneBook } from "./zonePricing.ts";

/** MONEY: what Pricing › Pickup pay shows and copies when a zone's pickup pay could not be read from the server. */
const { categories } = emptyPricingStore();
const read = (id: string): ZoneBook => { const book = defaultZoneBook(id, categories); return { ...book, pickupRead: structuredClone(book.pickupPay) }; };
const unread = (id: string): ZoneBook => { const book = defaultZoneBook(id, categories); return { ...book, pickupPay: withDriverSide(book.pickupPay, noPickupPay(categories.map((item) => item.id))), pickupRead: null }; };

test("the panel shows the reason and no amount, switch or example of the driver side when it was not read", async () => {
  const dir = mkdtempSync(join(tmpdir(), "pickup-unread-"));
  const out = join(dir, "panel.mjs");
  try {
    const { build } = await import("esbuild");
    await build({
      stdin: { contents: `import { createElement } from "react"; import { renderToStaticMarkup } from "react-dom/server"; import { MemoryRouter } from "react-router"; import { PickupPayPanel } from "./PickupPayPanel.tsx"; export const render = (props) => renderToStaticMarkup(createElement(MemoryRouter, null, createElement(PickupPayPanel, props)));`, resolveDir: fileURLToPath(new URL(".", import.meta.url)), loader: "tsx" },
      bundle: true, format: "esm", platform: "node", outfile: out, jsx: "automatic", logLevel: "silent", define: { "import.meta.env": "{}" }, banner: { js: `import { createRequire } from "node:module"; const require = createRequire(import.meta.url);` },
      plugins: [{ name: "exact", setup(b) { b.onResolve({ filter: /^\.\.?\// }, (args) => { const exact = join(args.resolveDir, `${args.path}.ts`); return existsSync(exact) ? { path: exact } : undefined; }); } }],
    });
    const { render } = (await import(pathToFileURL(out).href)) as { render: (props: Record<string, unknown>) => string };
    const html = (book: ZoneBook) => render({ zoneName: "Stockholm", currency: "SE", categories, book, published: book, problems: [], canEdit: true, onChange() {}, onUseInAllZones() {}, onCopy() {} });
    const off = html(unread("Z001"));
    assert.match(off, /Could not be read from the server\. Nothing here is sent until it can be read\. Reload the page\./);
    assert.doesNotMatch(off, /Comfort pickup pay|pickup ranges"|Which offers get pickup pay|pickup-example/);
    assert.match(off, /Comfort rider pickup fee/, "the rider's fee is the pricing document's, which was read");
    assert.equal((off.match(/<button[^>]*disabled=""[^>]*>/g) ?? []).length, 2, "Use in all zones and Copy to are off");
    const on = html(read("Z001"));
    assert.doesNotMatch(on, /Could not be read from the server/);
    assert.match(on, /Comfort pickup pay/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a zone that was not read is neither a source nor a target of a copy of the driver side", () => {
  const from = read("Z001");
  from.pickupPay.rates.comfort!.maxPerRide = 77;
  from.pickupPay.rates.comfort!.riderFee.live = { on: true, amount: 9 };
  const target = copyInto(from, unread("Z002"), ["pickup"]);
  assert.equal(target.pickupPay.rates.comfort!.enabled, false);
  assert.equal(target.pickupPay.rates.comfort!.maxPerRide, null);
  assert.deepEqual(target.pickupPay.rates.comfort!.riderFee.live, { on: true, amount: 9 });
  assert.equal(target.pickupRead, null);
  assert.deepEqual(copyInto(unread("Z001"), read("Z002"), ["pickup"]).pickupPay.rates.comfort!.ranges, read("Z002").pickupPay.rates.comfort!.ranges);
  assert.equal(copyInto(from, read("Z002"), ["pickup"]).pickupPay.rates.comfort!.maxPerRide, 77);
});
