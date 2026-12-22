import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";

// Row L-ALERT-SOLVED-STILL-TAKEN (Fable K 2026-12-22; ANSWERS-B 23:24): after a real answer the server marks the support
// alert solved, but its record stays "taken" by the support admin. The status line must say it is solved, never
// "… is working on it". The status line drawn for real: StatusLine bundled with esbuild, rendered with react-dom/server.
const here = fileURLToPath(new URL(".", import.meta.url));
type Lang = "en" | "sv" | "fr";
async function bundle(): Promise<{ render: (language: Lang, alert: Record<string, unknown>) => string; done: () => void }> {
  const dir = mkdtempSync(join(tmpdir(), "solved-taken-"));
  const out = join(dir, "status.mjs");
  const { build } = await import("esbuild");
  await build({
    stdin: {
      contents: `import { createElement } from "react"; import { renderToStaticMarkup } from "react-dom/server"; import { StatusLine } from "./AlertActions.tsx";
import { registerDictionary, setLanguage } from "../i18n/core.ts"; import { sv } from "../i18n/sv.ts"; import { fr } from "../i18n/fr.ts";
registerDictionary("sv", sv); registerDictionary("fr", fr);
export const render = (language, alert) => { setLanguage(language); try { return renderToStaticMarkup(createElement(StatusLine, { alert })); } finally { setLanguage("en"); } };`,
      resolveDir: here, loader: "tsx",
    },
    bundle: true, format: "esm", platform: "node", outfile: out, jsx: "automatic", logLevel: "silent", define: { "import.meta.env": "{}" },
    banner: { js: `import { createRequire } from "node:module"; const require = createRequire(import.meta.url);` },
    plugins: [{
      name: "solved-stubs",
      setup(b) {
        b.onResolve({ filter: /AlertsContext$|SessionContext$|CommandButton$|useOnDemand$|OpenRideCheck$/ }, (args) => (args.importer.endsWith("AlertActions.tsx") ? { path: args.path, namespace: "st" } : undefined));
        b.onLoad({ filter: /.*/, namespace: "st" }, (args) => {
          if (args.path.endsWith("AlertsContext")) return { contents: "export const useAlertsData = () => ({});", loader: "js" };
          if (args.path.endsWith("SessionContext")) return { contents: `export const useSession = () => ({ agent: { id: "A1" } });`, loader: "js" };
          if (args.path.endsWith("useOnDemand")) return { contents: "export const useAlertIncidents = () => ({});", loader: "js" };
          if (args.path.endsWith("OpenRideCheck")) return { contents: "export const OpenRideCheck = () => null;", loader: "js" };
          return { contents: "export const CommandButton = () => null;", loader: "js" };
        });
      },
    }],
  });
  const module = (await import(pathToFileURL(out).href)) as { render: (language: Lang, alert: Record<string, unknown>) => string };
  return { render: module.render, done: () => rmSync(dir, { recursive: true, force: true }) };
}
const base = { id: "al_1", kind: "ticket_open", level: "info", title: "Support ticket waiting", since: Date.parse("2026-12-22T22:00:00Z"), zoneId: "Z1", muted: false };
const text = (html: string) => html.replace(/<[^>]+>/g, "").trim();

test("a solved alert whose record is still taken reads solved, never taken (en, sv, fr)", async () => {
  const { render, done } = await bundle();
  try {
    const solvedTaken = { ...base, status: "taken", owner: "A2", record: { id: "al_1", status: "taken", owner: "A2", events: [] }, solved: { at: Date.parse("2026-12-22T22:10:00Z"), text: "The ticket was answered" } };
    const words = { en: ["is working on it", "Solved"], sv: ["jobbar med det", "Löst"], fr: ["s’en occupe", "Résolu"] } as const;
    for (const language of ["en", "sv", "fr"] as const) {
      const html = render(language, solvedTaken);
      assert.ok(!text(html).includes(words[language][0]), `${language}: looks taken: ${text(html)}`);
      assert.ok(!html.includes("al-status taken"), `${language}: taken look: ${html}`);
      assert.ok(html.includes("al-status solved"), `${language}: ${html}`);
      assert.ok(text(html).includes("The ticket was answered"), `${language}: ${text(html)}`);
    }
    // Not solved: a taken alert still says who works on it.
    const taken = { ...base, status: "taken", owner: "A2", record: { id: "al_1", status: "taken", owner: "A2", events: [] } };
    assert.ok(render("en", taken).includes("al-status taken"));
    assert.ok(text(render("en", taken)).includes("is working on it"));
  } finally {
    done();
  }
});
