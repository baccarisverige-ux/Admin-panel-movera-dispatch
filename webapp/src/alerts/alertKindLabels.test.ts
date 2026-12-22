import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import contract from "../../../contracts/contract.json" with { type: "json" };
import { kindDef, type KindId } from "./engine.ts";

// Order M20 (L's finding): the open alerts list showed a kind it did not know by its raw name (OpenView.tsx:78,
// `?? kind`). Every kind the server can send (contract.json#alertDesk.kindGroups: one group per kind) has a label.
// Order M21: the one kind with no entry in the list, "rule" (the admin's own rules), is "Your rule" on the muted line,
// as on the detail line (:129), the history and the export.
const groups = (contract as { alertDesk: { kindGroups: Record<string, string> } }).alertDesk.kindGroups;
const serverKinds = Object.keys(groups);

test("every alert kind the server can send has a label in the list, except the admin's own rule", () => {
  assert.ok(serverKinds.length > 0, "the contract names the alert kinds");
  const missing = serverKinds.filter((kind) => !kindDef(kind as KindId)?.label);
  assert.deepEqual(missing, ["rule"], `kinds without a label: ${missing.join(", ")}`);
});

test("each kind sits in the same group as the contract says", () => {
  const wrong = serverKinds.filter((kind) => kindDef(kind as KindId) && kindDef(kind as KindId)!.group !== groups[kind]).map((kind) => `${kind}: ${kindDef(kind as KindId)!.group} ≠ ${groups[kind]}`);
  assert.deepEqual(wrong, []);
});

// The muted line drawn for real: OpenView bundled with esbuild and rendered with react-dom/server (as
// q131OpenViewRender.test.ts does), every server kind muted at once, in en, sv and fr.
const here = fileURLToPath(new URL(".", import.meta.url));
type Lang = "en" | "sv" | "fr";
async function bundle(): Promise<{ render: (language: Lang) => string; done: () => void }> {
  const dir = mkdtempSync(join(tmpdir(), "m21-openview-"));
  const out = join(dir, "openview.mjs");
  const { build } = await import("esbuild");
  await build({
    stdin: {
      contents: `import { createElement } from "react"; import { renderToStaticMarkup } from "react-dom/server"; import { OpenView } from "./OpenView.tsx";
import { registerDictionary, setLanguage } from "../i18n/core.ts"; import { sv } from "../i18n/sv.ts"; import { fr } from "../i18n/fr.ts";
registerDictionary("sv", sv); registerDictionary("fr", fr);
const now = ${Date.parse("2026-11-16T12:00:00Z")};
export const render = (language, kinds) => { setLanguage(language); const mutes = Object.fromEntries(kinds.map((kind) => [kind, { until: new Date(now + 3_600_000).toISOString(), by: "A1" }]));
  globalThis.__m21Data = { open: [], old: [], counts: { critical: 0, important: 0, info: 0, mine: 0, notTaken: 0 }, book: { mutes, records: {}, draftRev: 0 }, zones: [], now };
  try { return renderToStaticMarkup(createElement(OpenView)); } finally { setLanguage("en"); } };`,
      resolveDir: here, loader: "tsx",
    },
    bundle: true, format: "esm", platform: "node", outfile: out, jsx: "automatic", logLevel: "silent", define: { "import.meta.env": "{}" },
    banner: { js: `import { createRequire } from "node:module"; const require = createRequire(import.meta.url);` },
    plugins: [{
      name: "m21-stubs",
      setup(b) {
        b.onResolve({ filter: /AlertsContext$|SessionContext$|AlertActions$|CommandButton$/ }, (args) => (args.importer.endsWith("OpenView.tsx") ? { path: args.path, namespace: "m21" } : undefined));
        b.onLoad({ filter: /.*/, namespace: "m21" }, (args) => {
          if (args.path.endsWith("AlertsContext")) return { contents: "export const useAlertsData = () => globalThis.__m21Data;", loader: "js" };
          if (args.path.endsWith("SessionContext")) return { contents: `export const useSession = () => ({ agent: { id: "A1" } });`, loader: "js" };
          if (args.path.endsWith("AlertActions")) return { contents: "export const AlertActions = () => null; export const StatusLine = () => null; export const agentName = (id) => id;", loader: "js" };
          return { contents: "export const CommandButton = () => null;", loader: "js" };
        });
      },
    }],
  });
  const mod = (await import(pathToFileURL(out).href)) as { render: (language: Lang, kinds: string[]) => string };
  return { render: (language) => mod.render(language, serverKinds), done: () => rmSync(dir, { recursive: true, force: true }) };
}

test("the muted line names every server kind by its words, never the raw kind; rule is 'Your rule' (en, sv 'Din regel', fr)", async () => {
  const { render, done } = await bundle();
  try {
    const muted = (html: string) => /<p class="al-muted-line">(.*?)<\/p>/.exec(html)?.[1] ?? "";
    const names = (line: string) => [...line.matchAll(/<span>(.*?) (?:until|till|jusqu)/g)].map((m) => m[1]);
    const sv = muted(render("sv"));
    assert.ok(names(sv).includes("Din regel"), `sv muted line: ${sv}`);
    for (const language of ["en", "sv", "fr"] as const) {
      const shown = names(muted(render(language)));
      assert.equal(shown.length, serverKinds.length, `${language}: one name per muted kind`);
      const raw = shown.filter((name) => serverKinds.includes(name!));
      assert.deepEqual(raw, [], `${language}: raw kind names on the muted line`);
    }
  } finally {
    done();
  }
});
