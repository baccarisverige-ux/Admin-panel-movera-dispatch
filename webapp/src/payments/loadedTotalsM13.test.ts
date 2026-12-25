import assert from "node:assert/strict";
import test from "node:test";
import { en } from "../i18n/en.ts";
import { fr } from "../i18n/fr.ts";
import { sv } from "../i18n/sv.ts";

/** M13: the sentence under the totals of the Payments page (e2e/live-money-page.spec.ts proves where it shows). */
test("M13: the words under the totals say that they are of the loaded payments", () => {
  const key = "Totals of the {0} payments loaded, not of all payments.";
  assert.equal((en as Record<string, string>)[key], key);
  assert.equal((sv as Record<string, string>)[key], "Summor för de {0} betalningar som är inlästa, inte för alla betalningar.");
  assert.equal((fr as Record<string, string>)[key], "Totaux des {0} paiements chargés, pas de tous les paiements.");
});
