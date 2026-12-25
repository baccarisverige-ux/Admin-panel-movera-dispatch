import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { registerDictionary, setLanguage, tr } from "../i18n/core.ts";
import { en } from "../i18n/en.ts";
import { fr } from "../i18n/fr.ts";
import { sv } from "../i18n/sv.ts";

/**
 * Payouts (live): the payout the address names is the one on screen, or none. A named payout that is not in the loaded
 * list is read by its id (contract v0.18.312): it opens in the same card; the server has none = the panel's "not found";
 * an older server without that read: no card, no Mark as paid and no ledger, and a line says so. No payout named: the
 * first of the list.
 * LivePayouts is bundled with esbuild and drawn with react-dom/server; the payout list comes from a filled query cache.
 */
const here = fileURLToPath(new URL(".", import.meta.url));
const LINE = "This payout is not in the list shown here. Choose its country in the top bar, or open it from the driver's page.";
/** `asked`: the bank-change question that is open (LivePayouts' 8th useState), as after a refused Mark as paid. */
type Draw = (search: string, items: unknown[] | null, asked?: { payoutId: string; text: string }, byId?: unknown) => string;
/** What the read by id gave: an older server without it, or no such payout. */
const OLD_SERVER = { kind: "unsupported" };
const MISSING = { kind: "missing" };

async function bundle(): Promise<{ draw: Draw; done: () => void }> {
  const dir = mkdtempSync(join(tmpdir(), "payout-named-"));
  const out = join(dir, "payouts.mjs");
  const { build } = await import("esbuild");
  await build({
    stdin: {
      contents: `import { createElement } from "react"; import { renderToStaticMarkup } from "react-dom/server"; import { QueryClient, QueryClientProvider } from "@tanstack/react-query"; import { LivePayouts } from "./LivePayouts.tsx";
export const draw = (search, items, asked, byId) => {
  globalThis.__payoutSeeds = asked ? [, , , , , , , asked] : [];
  globalThis.window = { location: { search } };
  try {
    const cache = new QueryClient();
    if (items) cache.setQueryData(["live", "payouts", "zoneId=Z001"], { items, nextCursor: null });
    if (byId) cache.setQueryData(["live", "payouts", "one", new URLSearchParams(search).get("payout")], byId);
    cache.setQueryData(["live", "refund-payouts"], { items: [], nextCursor: null });
    cache.setQueryData(["live", "payout-drivers"], { items: [], cut: false });
    return renderToStaticMarkup(createElement(QueryClientProvider, { client: cache }, createElement(LivePayouts)));
  } finally { delete globalThis.window; }
};`,
      resolveDir: here, loader: "tsx",
    },
    bundle: true, format: "esm", platform: "node", outfile: out, jsx: "automatic", logLevel: "silent", define: { "import.meta.env": "{}" },
    banner: { js: `import { createRequire } from "node:module"; const require = createRequire(import.meta.url);` },
    plugins: [{
      name: "payout-stubs",
      setup(b) {
        // Only LivePayouts' own useState takes a start value; everything else gets the real React.
        b.onResolve({ filter: /^react-real$/ }, () => ({ path: fileURLToPath(import.meta.resolve("react")) }));
        b.onResolve({ filter: /^react$/ }, (args) => (args.importer.endsWith("LivePayouts.tsx") ? { path: "react-shim", namespace: "stub" } : undefined));
        const stubs: Record<string, string> = {
          "react-shim": `import * as R from "react-real"; export * from "react-real"; export function useState(init) { const seed = globalThis.__payoutSeeds.shift(); return R.useState(seed === undefined ? init : seed); }`,
          LiveSessionContext: "export const useLiveSession = () => ({ client: {}, can: () => true });",
          useMarketScope: `export const useMarketScope = () => ({ effective: "Z001", market: { id: "SE", name: "Sweden" } });`,
          LivePayoutSettings: "export const LivePayoutSettings = () => null;",
          LiveMoveraCredit: "export const LiveMoveraCredit = () => null;",
          LiveCreditLedger: `import { createElement } from "react"; export const LiveCreditLedger = ({ payout }) => createElement("i", { "data-ledger": payout.payoutId });`,
          NotFoundRecord: `import { createElement } from "react"; export const NotFoundRecord = ({ kind, id }) => createElement("i", { "data-not-found": kind + " " + id });`,
          LivePayoutParts: "export const LivePayoutParts = () => null;",
          LiveSecondApproval: "export const SelfApproveCode = () => null;",
          LiveCardMoney: `export const CARD_MONEY_KEY = ["live", "card-money"];`,
          CommandButton: "export const CommandButton = () => null;",
          DateInput: "export const DateInput = () => null;",
        };
        b.onResolve({ filter: new RegExp(`/(${Object.keys(stubs).join("|")})$`) }, (args) => (args.importer.endsWith("LivePayouts.tsx") ? { path: args.path.split("/").at(-1)!, namespace: "stub" } : undefined));
        // The bundler ignores letter case (cardDebts.ts / CardDebts.tsx): take the file with the exact name.
        b.onResolve({ filter: /^\.\.?\// }, (args) => { const path = [".ts", ".tsx"].map((ext) => join(args.resolveDir, args.path + ext)).find((file) => existsSync(file)); return path ? { path } : undefined; });
        b.onLoad({ filter: /.*/, namespace: "stub" }, (args) => ({ contents: stubs[args.path]!, loader: "js", resolveDir: here }));
      },
    }],
  });
  const { draw } = (await import(pathToFileURL(out).href)) as { draw: Draw };
  return { draw, done: () => rmSync(dir, { recursive: true, force: true }) };
}

const payout = (payoutId: string, driverName: string) => ({ payoutId, driverId: `D-${payoutId}`, driverName, amount: { amountMinor: 41600, currency: "SEK" }, status: "pending", periodStart: "2026-12-13T23:00:00Z", periodEnd: "2026-12-20T23:00:00Z", createdAt: "2026-12-21T01:00:00Z", source: "weekly", tripCount: 1, lines: [{ code: "trips", amount: { amountMinor: 41600, currency: "SEK" }, count: 1 }] });
const LIST = [payout("PYA", "Driver A"), payout("PYB", "Driver B")];
const card = (html: string) => /data-testid="live-payout-detail"><h3>([^·<]+?) ·/.exec(html)?.[1];
const ledger = (html: string) => /data-ledger="([^"]+)"/.exec(html)?.[1];
const plain = (html: string) => html.replaceAll("&#x27;", "'");

test("an older server, a named payout that is not in the list: no card, no Mark as paid, no ledger, and a line says so", async () => {
  const { draw, done } = await bundle();
  try {
    const html = plain(draw("?payout=PYX", LIST, undefined, OLD_SERVER));
    assert.equal(card(html), undefined, "no other driver's payout is opened");
    assert.doesNotMatch(html, /Mark as paid/);
    assert.equal(ledger(html), undefined);
    assert.doesNotMatch(html, /class="selected"/);
    assert.ok(html.includes(LINE), "the line is shown");
    assert.match(html, /data-payout="PYA"[\s\S]*data-payout="PYB"/, "the list itself stays");
    // An empty list with a named payout says it too.
    const empty = plain(draw("?payout=PYX", [], undefined, OLD_SERVER));
    assert.equal(card(empty), undefined);
    assert.ok(empty.includes(LINE));
  } finally {
    done();
  }
});

test("a named payout that is not in the list, read by its id: its own card and ledger; none on the server: not found", async () => {
  const { draw, done } = await bundle();
  try {
    const html = plain(draw("?payout=PYX", LIST, undefined, { kind: "found", payout: payout("PYX", "Driver X") }));
    assert.equal(card(html), "Driver X");
    assert.equal(ledger(html), "PYX");
    assert.ok(!html.includes(LINE));
    const none = plain(draw("?payout=PYX", LIST, undefined, MISSING));
    assert.match(none, /data-not-found="Payout PYX"/);
    assert.equal(card(none), undefined);
    assert.doesNotMatch(none, /Mark as paid/);
    assert.ok(!none.includes(LINE), "the panel's not-found words, not the older line");
  } finally {
    done();
  }
});

test("while the list is still being read nothing is said about the named payout", async () => {
  const { draw, done } = await bundle();
  try {
    assert.ok(!plain(draw("?payout=PYX", null)).includes(LINE));
  } finally {
    done();
  }
});

test("no payout named: the first of the list, as before; a named one in the list: that one", async () => {
  const { draw, done } = await bundle();
  try {
    for (const search of ["", "?payout="]) {
      const html = plain(draw(search, LIST));
      assert.equal(card(html), "Driver A", search);
      assert.equal(ledger(html), "PYA");
      assert.match(html, /<button type="button" class="primary-btn" data-command="admin\.payment\.markPaid">Mark as paid<\/button>/, "enabled, as before");
      assert.ok(!html.includes(LINE));
    }
    const named = plain(draw("?payout=PYB", LIST));
    assert.equal(card(named), "Driver B");
    assert.equal(ledger(named), "PYB");
    assert.ok(!named.includes(LINE));
  } finally {
    done();
  }
});

test("the bank-change question belongs to one payout: it is open only on that payout's card", async () => {
  const { draw, done } = await bundle();
  try {
    const asked = { payoutId: "PYA", text: "Bank changed for A. Mark paid anyway?" };
    const own = plain(draw("?payout=PYA", LIST, asked));
    assert.equal(card(own), "Driver A");
    assert.match(own, /data-testid="payout-bank-hold-ask"/, "on its own payout the question stands, as before");
    const cases: [string, string, unknown[] | null][] = [["another payout is shown", "?payout=PYB", LIST], ["the named payout is not in the list", "?payout=PYX", LIST], ["its payout left the list", "", [LIST[1]]], ["another list is being read", "?payout=PYA", null]];
    for (const [when, search, items] of cases) {
      const html = plain(draw(search, items, asked));
      assert.doesNotMatch(html, /payout-bank-hold-ask|Mark paid anyway/, when);
    }
  } finally {
    done();
  }
});

test("the line is written in English, Swedish and French", () => {
  assert.ok(LINE in en, "the English dictionary has the line");
  registerDictionary("sv", sv);
  registerDictionary("fr", fr);
  try {
    setLanguage("sv");
    assert.equal(tr(LINE as never), "Den här utbetalningen finns inte i listan som visas här. Välj dess land i toppmenyn eller öppna den från förarens sida.");
    setLanguage("fr");
    assert.equal(tr(LINE as never), "Ce versement n'est pas dans la liste affichée ici. Choisissez son pays dans la barre du haut ou ouvrez-le depuis la page du chauffeur.");
  } finally {
    setLanguage("en");
  }
});
