// L-PRICING-WORDS (owner 2026-12-23 18:55, answer to 3A's question under PRICING-ZERO-ON): every sentence that stops a
// publish on the Pricing page (validateZoneBook) is shown to the admin as it is (PricingPage.tsx, the line beside
// Publish). They were English template text, so a Swedish or French admin read English. Each one now goes through the
// dictionary and has Swedish and French words.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { en } from "../i18n/en.ts";
import { sv } from "../i18n/sv.ts";
import { fr } from "../i18n/fr.ts";

const source = readFileSync(new URL("./zonePricing.ts", import.meta.url), "utf8");
const body = source.slice(source.indexOf("export function validateZoneBook("), source.indexOf("export const LARGE_PRICE_CHANGE"));

test("every sentence of validateZoneBook goes through the dictionary (no English template text)", () => {
  const plain = [...body.matchAll(/add\([^;]*?,\s*(`[^`]*`|"[^"]*")\)/g)].map((match) => match[1]);
  assert.deepEqual(plain, []);
});

test("every sentence of validateZoneBook has Swedish and French words", () => {
  const keys = [...body.matchAll(/\btr\("((?:[^"\\]|\\.)*)"/g)].map((match) => JSON.parse(`"${match[1]}"`) as string);
  assert.ok(keys.length >= 20, `found ${keys.length}`);
  for (const key of keys) {
    assert.ok(key in en, `en: ${key}`);
    for (const [name, words] of [["sv", sv], ["fr", fr]] as const) {
      const said = (words as Record<string, string>)[key];
      const hasWords = /[a-z]/i.test(key.replace(/\{\d\}/g, ""));
      assert.ok(said && (said !== key || !hasWords), `${name}: ${key}`);
      for (const slot of key.match(/\{\d\}/g) ?? []) assert.ok(said.includes(slot), `${name} keeps ${slot}: ${key}`);
    }
  }
});
