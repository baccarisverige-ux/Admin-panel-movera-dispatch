import assert from "node:assert/strict";
import test from "node:test";
import { registerDictionary, setLanguage } from "../i18n/core.ts";
import { fr } from "../i18n/fr.ts";
import { sv } from "../i18n/sv.ts";
import { auditActionText } from "./format.ts";

test("R11: the server's audit row dispatch.control is said in words in en, sv and fr", () => {
  registerDictionary("sv", sv);
  registerDictionary("fr", fr);
  try {
    const said = (["en", "sv", "fr"] as const).map((lang) => { setLanguage(lang); return auditActionText("dispatch.control"); });
    assert.equal(said[0], "Pause a zone or switch its mode");
    assert.equal(said[1], "Pausa en zon eller byt dess läge");
    assert.equal(new Set(said).size, 3, said.join(" | "));
  } finally {
    setLanguage("en");
  }
});
