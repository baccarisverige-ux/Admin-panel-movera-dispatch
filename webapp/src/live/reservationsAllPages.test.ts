import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import * as reservations from "./reservations.ts";
import type { LiveClient } from "./session.ts";

/**
 * Admin › Reservations reads EVERY booked ride: the server gives at most 200 a call and then nextCursor, which the read
 * follows to its end. A list longer than the read's upper bound says so, never silently.
 */
type Trip = reservations.ServerReservation;
type Read = (client: LiveClient, path: string | null) => Promise<{ items: Trip[]; cut: boolean }>;
const read = (client: LiveClient, path: string | null) => {
  const fn = (reservations as unknown as { readReservations?: Read }).readReservations;
  assert.ok(fn, "reservations.ts has the page's one read (readReservations)");
  return fn(client, path);
};
const booked = (n: number, over: Partial<Trip> = {}): Trip => ({ tripId: `trp_${String(n).padStart(5, "0")}`, status: "requested", version: 1, kind: "scheduled", zoneId: "Z001", categoryId: "economy", scheduledAt: new Date(Date.parse("2026-12-26T08:00:00Z") + n * 60_000).toISOString(), ...over });

/** GET /admin/trips as the server pages it: `limit` (at most 200), then nextCursor. */
function server(rows: Trip[], shift = 0) {
  const calls: URLSearchParams[] = [];
  const client = { json: async (path: string) => {
    const params = new URLSearchParams(path.split("?")[1]);
    calls.push(params);
    const from = Number(params.get("cursor") ?? 0);
    const end = from + Math.min(200, Number(params.get("limit") ?? 50));
    // `shift`: rows that moved down a page between two calls come twice.
    return { items: rows.slice(Math.max(0, from - (from ? shift : 0)), end), nextCursor: end < rows.length ? String(end) : null };
  } } as unknown as LiveClient;
  return { client, calls };
}

test("250 booked rides in two server pages: the page has all 250, with the same filters on every call", async () => {
  const { client, calls } = server(Array.from({ length: 250 }, (_, n) => booked(n)));
  const found = await read(client, reservations.reservationsPath({ params: [["country", "SE"]], denied: false }));
  assert.equal(found.items.length, 250);
  assert.equal(found.cut, false);
  assert.equal(calls.length, 2);
  for (const call of calls) assert.deepEqual([call.get("kind"), call.get("limit"), call.get("country")], ["scheduled", "200", "SE"]);
  // Soonest pickup first, as before.
  assert.deepEqual(reservations.sortReservations(found.items).map((trip) => trip.tripId), Array.from({ length: 250 }, (_, n) => booked(n).tripId));
});

test("one page is one call; a denied scope sends none; a ride that comes on two pages is one row", async () => {
  const small = server([booked(1)]);
  assert.equal((await read(small.client, reservations.RESERVATIONS_PATH)).items.length, 1);
  assert.equal(small.calls.length, 1);
  const none = server([booked(1)]);
  assert.deepEqual(await read(none.client, null), { items: [], cut: false });
  assert.equal(none.calls.length, 0);
  const moved = await read(server(Array.from({ length: 250 }, (_, n) => booked(n)), 3).client, reservations.RESERVATIONS_PATH);
  assert.equal(moved.items.length, 250);
});

test("more rides than the upper bound: the read stops and says it is cut", async () => {
  const { client, calls } = server(Array.from({ length: 4_100 }, (_, n) => booked(n)));
  const found = await read(client, reservations.RESERVATIONS_PATH);
  assert.equal(found.items.length, 4_000);
  assert.equal(found.cut, true);
  assert.equal(calls.length, 20);
});

test("the page draws every ride, and a line when the list is cut (never without a word)", async () => {
  const here = fileURLToPath(new URL(".", import.meta.url));
  const dir = mkdtempSync(join(tmpdir(), "resv-pages-"));
  try {
    const out = join(dir, "page.mjs");
    const { build } = await import("esbuild");
    const stubs: Record<string, string> = {
      hooks: "export const useLiveRefetch = () => false; export const zonedLabel = (iso) => iso;",
      LiveSessionContext: "export const useLiveSession = () => ({ client: globalThis.__resvClient, can: () => false });",
      useMarketScope: `export const useMarketScope = () => ({ effective: "Z001" });`,
      ConfirmInfo: "export const ConfirmInfo = () => null;",
    };
    await build({
      stdin: { contents: `import { createElement } from "react"; import { renderToStaticMarkup } from "react-dom/server"; import { MemoryRouter } from "react-router"; import { QueryClient, QueryClientProvider } from "@tanstack/react-query"; import { LiveReservations } from "./LiveReservations.tsx";
export const draw = async (client) => {
  globalThis.__resvClient = client;
  const cache = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const html = () => renderToStaticMarkup(createElement(MemoryRouter, null, createElement(QueryClientProvider, { client: cache }, createElement(LiveReservations))));
  html(); // makes the page's own queries; then they are read and the page is drawn with them
  await Promise.all(cache.getQueryCache().getAll().map((query) => query.fetch()));
  return html();
};`, resolveDir: here, loader: "tsx" },
      bundle: true, format: "esm", platform: "node", outfile: out, jsx: "automatic", logLevel: "silent", define: { "import.meta.env": "{}" },
      banner: { js: `import { createRequire } from "node:module"; const require = createRequire(import.meta.url);` },
      plugins: [{ name: "resv-stubs", setup(b) {
        b.onResolve({ filter: new RegExp(`/(${Object.keys(stubs).join("|")})$`) }, (args) => (args.importer.endsWith("LiveReservations.tsx") ? { path: args.path.split("/").at(-1)!, namespace: "stub" } : undefined));
        // The bundler ignores letter case (confirmInfo.ts / ConfirmInfo.tsx): take the file with the exact name.
        b.onResolve({ filter: /^\.\.?\// }, (args) => { const path = [".ts", ".tsx"].map((ext) => join(args.resolveDir, args.path + ext)).find((file) => existsSync(file)); return path ? { path } : undefined; });
        b.onLoad({ filter: /.*/, namespace: "stub" }, (args) => ({ contents: stubs[args.path]!, loader: "js", resolveDir: here }));
      } }],
    });
    const { draw } = (await import(pathToFileURL(out).href)) as { draw: (client: LiveClient) => Promise<string> };
    const rows = (html: string) => (html.match(/data-testid="resv-trp_/g) ?? []).length;
    const whole = await draw(server(Array.from({ length: 250 }, (_, n) => booked(n))).client);
    assert.equal(rows(whole), 250);
    assert.doesNotMatch(whole, /There are more on the server/);
    const cut = await draw(server(Array.from({ length: 4_100 }, (_, n) => booked(n))).client);
    assert.match(cut, /Only the first 4,?000 are shown\. There are more on the server\./);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
