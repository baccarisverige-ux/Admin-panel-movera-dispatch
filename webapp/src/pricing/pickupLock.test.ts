import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { PICKUP_LOCK, pickupLockOf, pickupLockOutgoing, pickupLockProblem, withPickupLock, type PickupLockState } from "./pickupLock.ts";
import { emptyPricingStore, validateZoneBook, zoneBook } from "./zonePricing.ts";
import { bookOfPricing, pricingDocumentOf, savePublish, type ConfigHttp } from "../live/configDocs.ts";

/**
 * v0.18.222 (contract.json#pickupLock; PICKUP-LOCK-A, mockup docs/mockups/pickup-lock-0.18.222.png): Pricing › Fees
 * "Set pickup circle: price kept, no new lookup within X m" (owner order 2026-12-14; was "Pin move before booking: price never higher within X m"). Fails before this change (the module did not exist).
 */
const here = fileURLToPath(new URL(".", import.meta.url));
const lock = (o: Partial<PickupLockState> = {}): PickupLockState => ({ meters: 300, source: "default", served: 300, ...o });

test("served states: own / standard / default with their meters; an older server serves none (null)", () => {
  assert.deepEqual(pickupLockOf({ pickupLock: { meters: 150, source: "own" } }), { meters: 150, source: "own", served: 150 });
  assert.deepEqual(pickupLockOf({ pickupLock: { meters: 500, source: "standard" } }), { meters: 500, source: "standard", served: 500 });
  assert.deepEqual(pickupLockOf({ pickupLock: { meters: 300, source: "default" } }), { meters: 300, source: "default", served: 300 });
  assert.equal(pickupLockOf({ fees: {} }), null, "older server: no pickupLock served");
  assert.equal(pickupLockOf(null), null);
  // A bad served value falls back to the contract default (never shown as NaN).
  assert.equal(pickupLockOf({ pickupLock: { meters: 5000, source: "own" } })?.meters, PICKUP_LOCK.default);
  // The page book: what the server serves; null when it serves none (the normaliser cannot bring the demo default back).
  const base = zoneBook(emptyPricingStore(), "Z001");
  assert.deepEqual(bookOfPricing({ pickupLock: { meters: 120, source: "own" } }, base).fees.pickupLock, { meters: 120, source: "own", served: 120 });
  assert.equal(bookOfPricing({}, base).fees.pickupLock, null);
});

test("validation: whole metres 0-1000; 0 = off is valid", () => {
  for (const m of [0, 10, 300, 1000]) assert.equal(pickupLockProblem(lock({ meters: m })), null, String(m));
  for (const m of [-1, 1001, 12.5, Number.NaN]) assert.ok(pickupLockProblem(lock({ meters: m })), String(m));
  assert.equal(pickupLockProblem(null), null, "an older server: nothing to check");
  const book = zoneBook(emptyPricingStore(), "Z001");
  book.fees.pickupLock = lock({ meters: 1001 });
  assert.ok(validateZoneBook(book, emptyPricingStore().categories).some((p) => p.path === "fees.pickupLock"));
});

test("PUT payloads: edit → { meters }; a zone's own value → { meters }; untouched standard / default → no key; Use country standard → no key + removeKeys; older server → no key; never source", () => {
  const served = { fees: {}, pickupLock: { meters: 500, source: "standard" }, minTripMeters: 0 };
  // Edited (default 300 → 150): written.
  assert.deepEqual(withPickupLock({ ...served }, lock({ meters: 150 })), { document: { fees: {}, minTripMeters: 0, pickupLock: { meters: 150 } }, removeKeys: [] });
  // The zone's own value, untouched: written as stored (so a whole save never drops it).
  assert.deepEqual(withPickupLock({ ...served }, lock({ meters: 120, source: "own", served: 120 })).document["pickupLock"], { meters: 120 });
  // Untouched, following the standard or the default: the served key (with its source) is NOT sent back.
  for (const source of ["standard", "default"] as const) {
    const out = withPickupLock({ ...served }, lock({ meters: 500, source, served: 500 }));
    assert.equal("pickupLock" in out.document, false, source);
    assert.deepEqual(out.removeKeys, []);
  }
  // Use country standard on a zone.
  assert.deepEqual(withPickupLock({ ...served }, lock({ meters: 120, source: "own", served: 120, useStandard: true })), { document: { fees: {}, minTripMeters: 0 }, removeKeys: ["pickupLock"] });
  // Older server.
  assert.deepEqual(withPickupLock({ ...served }, null), { document: { fees: {}, minTripMeters: 0 }, removeKeys: [] });
  for (const state of [lock({ meters: 150 }), lock({ source: "own" })]) assert.ok(!("source" in (pickupLockOutgoing(state).write ?? {})), "never source");
  // The Pricing page's own document builder follows the same rule.
  const book = zoneBook(emptyPricingStore(), "Z001");
  book.fees.pickupLock = lock({ meters: 250 });
  assert.deepEqual(pricingDocumentOf(book, "Z001", null)["pickupLock"], { meters: 250 });
  book.fees.pickupLock = lock();
  assert.equal("pickupLock" in pricingDocumentOf(book, "Z001", null), false, "untouched default: not written");
});

test("savePublish sends removeKeys only when asked, and never skips a removal as 'same document'", async () => {
  const sent: { path: string; body: Record<string, unknown> }[] = [];
  const http: ConfigHttp = {
    json: async <T,>() => ({}) as T,
    put: async <T,>(path: string, body: unknown) => { sent.push({ path, body: body as Record<string, unknown> }); return { version: 4 } as T; },
    post: async <T,>(path: string, body: unknown) => { sent.push({ path, body: body as Record<string, unknown> }); return { version: 3 } as T; },
  } as ConfigHttp;
  const draft = { version: 3, liveVersion: 2, usesStandard: false, document: { a: 1 } } as never;
  await savePublish(http, "pricing", "Z002", draft, { a: 1 }, undefined, ["pickupLock"]);
  assert.deepEqual(sent[0], { path: "/admin/config/pricing", body: { expectedVersion: 3, zoneId: "Z002", document: { a: 1 }, removeKeys: ["pickupLock"] } });
  sent.length = 0;
  await savePublish(http, "pricing", "Z002", draft, { a: 2 });
  assert.ok(!("removeKeys" in sent[0]!.body), "no removeKeys when nothing is removed");
});

test("the Fees card: the three source states, Use country standard on a zone only, read-only on an older server, linked to the after-booking rule", async () => {
  const dir = mkdtempSync(join(tmpdir(), "pickup-lock-"));
  try {
    const out = join(dir, "card.mjs");
    const { build } = await import("esbuild");
    await build({
      stdin: { contents: `import { createElement } from "react"; import { renderToStaticMarkup } from "react-dom/server"; import { MemoryRouter } from "react-router"; import { PickupLockCard } from "./PickupLockCard.tsx";
export const draw = (p) => renderToStaticMarkup(createElement(MemoryRouter, null, createElement(PickupLockCard, p)));`, resolveDir: here, loader: "tsx" },
      bundle: true, format: "esm", platform: "node", outfile: out, jsx: "automatic", logLevel: "silent", define: { "import.meta.env": "{}" },
      banner: { js: `import { createRequire } from "node:module"; const require = createRequire(import.meta.url);` },
    });
    const { draw } = (await import(pathToFileURL(out).href)) as { draw: (p: Record<string, unknown>) => string };
    const base = { isStandard: false, canEdit: true, changed: false, invalid: false, dispatchHref: "/dispatch/rules?tab=rides&zone=Z002", onChange: () => undefined };
    const own = draw({ ...base, lock: lock({ meters: 150, source: "own", served: 150 }) });
    assert.match(own, /data-source="own"/);
    assert.match(own, /Own value/);
    assert.match(own, /data-testid="pickup-lock-use-standard"/);
    assert.match(own, /Set pickup circle: price kept, no new lookup within/);
    // Owner order 2026-12-14: a circle on Set pickup, no new price and no Google call inside it.
    assert.match(own, /no new address lookup \(no Google call\)/);
    assert.doesNotMatch(own, /price never higher/);
    assert.match(own, /0 = off\./);
    assert.match(own, /href="\/dispatch\/rules\?tab=rides&amp;zone=Z002"/);
    const std = draw({ ...base, lock: lock({ meters: 500, source: "standard", served: 500 }) });
    assert.match(std, /data-source="standard"/);
    assert.match(std, /Country standard/);
    assert.doesNotMatch(std, /pickup-lock-use-standard/);
    assert.match(draw({ ...base, lock: lock() }), /data-source="default"/);
    // The country standard itself: no "Own value", no "Use country standard".
    const standardOwn = draw({ ...base, isStandard: true, lock: lock({ meters: 400, source: "own", served: 400 }) });
    assert.doesNotMatch(standardOwn, /Own value|pickup-lock-use-standard/);
    // Older server: read-only, the note, the field disabled.
    const old = draw({ ...base, lock: null });
    assert.match(old, /data-source="not-served"/);
    assert.match(old, /Needs the server update \(0\.18\.222\)/);
    assert.match(old, /disabled=""/);
    // Use country standard pressed: the field is disabled until Publish.
    assert.match(draw({ ...base, lock: lock({ source: "own", useStandard: true }) }), /Follows the country standard after Publish/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
