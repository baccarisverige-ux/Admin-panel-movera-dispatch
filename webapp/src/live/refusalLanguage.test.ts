import { test } from "node:test";
import assert from "node:assert/strict";
import { ApiError } from "../api/httpClient.ts";
import { fr } from "../i18n/fr.ts";
import { sv } from "../i18n/sv.ts";
import { SettingsChanged } from "./configDocs.ts";
import { notSaved } from "./appDocs.ts";

/**
 * C9 (settings really saved), part B: a refused publish reads in ONE language. Before, "The settings changed since you
 * opened them" stayed English in front of the French or Swedish "not saved" words.
 */
const CHANGED = "The settings changed since you opened them. Reload the page and make your change again.";

async function inEach(check: (language: "en" | "sv" | "fr") => void) {
  const { registerDictionary, setLanguage } = await import("../i18n/core.ts");
  registerDictionary("sv", sv);
  registerDictionary("fr", fr);
  try {
    for (const language of ["en", "sv", "fr"] as const) {
      setLanguage(language);
      check(language);
    }
  } finally {
    setLanguage("en");
  }
}

test("C9-B: the refusal and what was not saved are both in the page's language", async () => {
  await inEach((language) => {
    const message = notSaved(new SettingsChanged(), ["Orly"]).message;
    const own = { en: CHANGED, sv: sv[CHANGED], fr: fr[CHANGED] }[language];
    assert.ok(message.startsWith(own), `${language}: ${message}`);
    if (language !== "en") assert.ok(!message.includes("The settings changed"), `${language}: no English left: ${message}`);
    assert.ok(message.includes("Orly"), language);
  });
});

test("C9-B: a refused server answer keeps its kind, code and details when its words are put in the page's language", async () => {
  await inEach((language) => {
    const error = notSaved(new ApiError(409, CHANGED, { code: "version_mismatch", reason: "stale", details: ["x"], retryable: false, serverMessage: true }), ["Orly"]);
    assert.ok(error instanceof ApiError, language);
    assert.equal(error.status, 409);
    assert.equal(error.code, "version_mismatch");
    assert.equal(error.reason, "stale");
    assert.deepEqual(error.details, ["x"]);
    assert.equal(error.retryable, false);
    assert.equal(error.serverMessage, true);
    if (language !== "en") assert.ok(!error.message.includes("The settings changed"), `${language}: ${error.message}`);
  });
});
