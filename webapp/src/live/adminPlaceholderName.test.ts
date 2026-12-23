// Small job (owner 2026-12-23 18:55, "everything that DECIDES something from a shown, translated name"): an admin
// without a first name is stored in the team list as the placeholder "Admin", in the language of the moment (sign-in,
// agentFromAdmin → adminLabel). Who-did-what (auditActorName) told the placeholder from a real name by comparing it with
// tr("Admin") in the language shown NOW. In French that is "Administration", so after the language changed the
// placeholder "Admin" was shown as if it were the admin's name, without the short id.
import assert from "node:assert/strict";
import { test } from "node:test";
import { registerDictionary, setLanguage, tr } from "../i18n/core.ts";
import { sv } from "../i18n/sv.ts";
import { fr } from "../i18n/fr.ts";
import { adminLabel, auditActorName, shortId } from "./format.ts";

registerDictionary("sv", sv);
registerDictionary("fr", fr);

const id = "adm_01HZX4K2Q9";

for (const [made, shown] of [["en", "fr"], ["fr", "sv"], ["fr", "en"], ["sv", "fr"]] as const) {
  test(`the placeholder made in ${made} and read in ${shown} is no name: "Admin" and the short id`, () => {
    setLanguage(made);
    const team = [{ id, name: adminLabel(undefined) }];
    setLanguage(shown);
    assert.equal(auditActorName(id, team), tr("Admin {0}", [shortId(id)]));
    setLanguage("en");
  });
}

test("a real first name stays, in every language", () => {
  for (const language of ["en", "sv", "fr"] as const) {
    setLanguage(language);
    assert.equal(auditActorName(id, [{ id, name: "Nora" }]), "Nora");
  }
  setLanguage("en");
});
