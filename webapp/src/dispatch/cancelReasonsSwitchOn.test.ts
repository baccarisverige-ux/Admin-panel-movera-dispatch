import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { market } from "../markets/markets.ts";
import { countryDefault, type CountryDispatch } from "./rules.ts";

/**
 * C9 (settings really saved), part A: Dispatch › Cancel reasons offers every standard DRIVER reason that the country's
 * list does not hold, with the existing "Switch on" button; a full list offers none, and the rider list is not touched.
 */
test("C9-A: the missing standard driver reasons are offered with Switch on; a full list offers none", async () => {
  const dir = mkdtempSync(join(tmpdir(), "reasons-switch-on-"));
  const out = join(dir, "view.mjs");
  try {
    const { build } = await import("esbuild");
    await build({
      stdin: { contents: `import { createElement } from "react"; import { renderToStaticMarkup } from "react-dom/server"; import { MemoryRouter } from "react-router"; import { AdminProviders } from "../api/AdminApiContext.tsx"; import { SessionContext } from "../auth/SessionContext.tsx"; import { CancelReasonsView } from "./CancelReasonsView.tsx"; export const render = (props) => renderToStaticMarkup(createElement(AdminProviders, null, createElement(SessionContext.Provider, { value: { agent: null, agents: [], error: null } }, createElement(MemoryRouter, null, createElement(CancelReasonsView, props)))));`, resolveDir: fileURLToPath(new URL(".", import.meta.url)), loader: "tsx" },
      bundle: true, format: "esm", platform: "node", outfile: out, jsx: "automatic", logLevel: "silent", define: { "import.meta.env": "{}" }, loader: { ".css": "empty" }, banner: { js: `import { createRequire } from "node:module"; const require = createRequire(import.meta.url); globalThis.self ??= globalThis;` },
      plugins: [{ name: "exact", setup(b) { b.onResolve({ filter: /^\.\.?\// }, (args) => { const exact = join(args.resolveDir, `${args.path}.ts`); return existsSync(exact) ? { path: exact } : undefined; }); } }],
    });
    const { render } = (await import(pathToFileURL(out).href)) as { render: (props: Record<string, unknown>) => string };
    const full = countryDefault("FR");
    const short: CountryDispatch = structuredClone(full);
    short.cancelReasons.groups.driverBeforeTrip = short.cancelReasons.groups.driverBeforeTrip.filter((item) => ["rider_not_at_pickup", "other_before_start"].includes(item.code));
    short.cancelReasons.groups.scheduled = short.cancelReasons.groups.scheduled.filter((item) => item.code !== "scheduled_other");
    short.cancelReasons.groups.rider = short.cancelReasons.groups.rider.slice(0, 2);
    const offered = (html: string) => [...html.matchAll(/aria-label="Switch on: ([^"]+)"/g)].map((found) => found[1]);
    const html = render({ market: market("FR"), country: short, onCountry() {}, canEdit: true });
    assert.deepEqual(offered(html), ["Rider asked to cancel", "Pickup unsafe", "Vehicle problem", "Personal emergency", "Other reason"]);
    assert.match(html, /<code>rider_requested_cancel<\/code>/);
    assert.doesNotMatch(html, /Switch on: Pickup point is incorrect|Switch on: Plans changed/, "the rider list gets no Switch on");
    assert.deepEqual(offered(render({ market: market("FR"), country: full, onCountry() {}, canEdit: true })), []);
    const locked = render({ market: market("FR"), country: short, onCountry() {}, canEdit: false });
    assert.equal([...locked.matchAll(/aria-label="Switch on: [^"]+"[^>]*disabled=""/g)].length, 5, "read-only roles cannot switch on");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
