import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { registerDictionary, setLanguage } from "../i18n/core.ts";
import { fr } from "../i18n/fr.ts";
import { sv } from "../i18n/sv.ts";
import { emptyPricingStore, validateZoneBook, zoneBook } from "./zonePricing.ts";

/**
 * L-FEE-MAX-SMALL (Rules plan/second-account/ANSWERS-B.md 15:05): the fee maximum error in the bottom bar names the field
 * and is in the panel's language; the Swedish hint says "Sparas bara än så länge"; and a test draws the cleaning fee note.
 * Today's behaviour stays: a fee saved above the maximum may stay, a new one is refused.
 */
const store = emptyPricingStore();
const tooHigh = () => {
  const paris = structuredClone(zoneBook(store, "FR-PC"));
  paris.fees.cleaningFee = 190;
  return validateZoneBook(paris, store.categories).find((problem) => problem.path === "fees.cleaningFee")?.message;
};

test("L-FEE-MAX-SMALL: the fee maximum error names the field, in en / fr / sv", () => {
  registerDictionary("fr", fr);
  registerDictionary("sv", sv);
  try {
    setLanguage("en");
    assert.equal(tooHigh(), "Cleaning or damage fee can be at most 150 €.");
    setLanguage("fr");
    assert.equal(tooHigh(), "Frais de nettoyage ou de dégâts\u00a0: au plus 150 €.");
    setLanguage("sv");
    assert.equal(tooHigh(), "Avgift för städning eller skada får vara högst 150 €.");
  } finally {
    setLanguage("en");
  }
});

test("L-FEE-MAX-SMALL: the Swedish hint says Sparas bara än så länge", () => {
  assert.equal((sv as Record<string, string>)["Only saved for now: no ride is charged this fee yet"], "Sparas bara än så länge: ingen resa debiteras den här avgiften ännu");
});

const here = fileURLToPath(new URL(".", import.meta.url));

test("L-FEE-MAX-SMALL: the cleaning fee note is drawn for a saved fee above the maximum, and only then", async () => {
  const dir = mkdtempSync(join(tmpdir(), "fee-note-"));
  try {
    const out = join(dir, "fees.mjs");
    const { build } = await import("esbuild");
    await build({
      stdin: {
        contents: `import { createElement } from "react"; import { renderToStaticMarkup } from "react-dom/server"; import { FeesPanel } from "./FeesPanel.tsx";
export const render = (book, published) => renderToStaticMarkup(createElement(FeesPanel, { zoneName: "Paris", zoneId: book.zoneId, airport: false, currency: "FR", book, published, problems: [], canEdit: true, onChange: () => {} }));`,
        resolveDir: here, loader: "tsx",
      },
      bundle: true, format: "esm", platform: "node", outfile: out, jsx: "automatic", logLevel: "silent", define: { "import.meta.env": "{}" },
      banner: { js: `import { createRequire } from "node:module"; const require = createRequire(import.meta.url);` },
      plugins: [{
        name: "fee-stubs",
        setup(b) {
          b.onResolve({ filter: /^react-router$|useCountrySettings$|PickupLockCard$|SettingInfo$/ }, (args) => (args.importer.endsWith("FeesPanel.tsx") ? { path: args.path, namespace: "fee" } : undefined));
          b.onLoad({ filter: /.*/, namespace: "fee" }, (args) => {
            if (args.path === "react-router") return { contents: "export const Link = () => null;", loader: "js" };
            if (args.path.endsWith("useCountrySettings")) return { contents: `import { emptyCountrySettingsBook } from "../config/countrySettings.ts"; export const useCountrySettings = () => ({ book: emptyCountrySettingsBook() });`, loader: "js", resolveDir: here };
            if (args.path.endsWith("PickupLockCard")) return { contents: "export const PickupLockCard = () => null;", loader: "js" };
            return { contents: "export const SettingInfo = () => null;", loader: "js" };
          });
        },
      }],
    });
    const { render } = (await import(pathToFileURL(out).href)) as { render: (book: unknown, published: unknown) => string };
    const high = structuredClone(zoneBook(store, "FR-PC"));
    high.fees.cleaningFee = 190;
    const note = /data-testid="cleaning-fee-high"[^>]*>([^<]*)</.exec(render(high, high))?.[1];
    assert.match(note ?? "", /^Above the maximum of 150(,00)?\s?€\. The saved fee can stay; a new fee can be at most 150(,00)?\s?€\.$/);
    const normal = structuredClone(zoneBook(store, "FR-PC"));
    normal.fees.cleaningFee = 100;
    assert.doesNotMatch(render(normal, normal), /cleaning-fee-high/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
