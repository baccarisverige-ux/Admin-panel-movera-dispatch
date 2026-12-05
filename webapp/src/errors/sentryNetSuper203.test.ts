import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { en } from "../i18n/en.ts";
import { sv } from "../i18n/sv.ts";
import { fr } from "../i18n/fr.ts";

/**
 * Contract v0.18.203 (contract.json#sentryTest.netErrors.permission + texts.adminSentryNetErrorsHelp; owner 2026-12-05, Fable
 * post-merge review of v0.18.201): "Send network errors" is changed by the owner (super) only, and a help text under it warns
 * about the Sentry quota. Rule 36: fails before — the switch was usable with settings.publish and had no help text.
 */
const HELP = {
  en: "Each open app may send up to 10 events an hour. During an outage this can use a lot of your Sentry quota. Turn it on to investigate a problem, then turn it off.",
  sv: "Varje öppen app kan skicka upp till 10 händelser i timmen. Vid ett avbrott kan det använda mycket av er Sentry-kvot. Slå på det för att undersöka ett problem och stäng sedan av det.",
  fr: "Chaque application ouverte peut envoyer jusqu'à 10 événements par heure. Pendant une panne, cela peut consommer une grande partie de votre quota Sentry. Activez-le pour examiner un problème, puis désactivez-le.",
};

test("help text sv / fr / en (contract.json#sentryTest.texts.adminSentryNetErrorsHelp)", () => {
  assert.equal((en as Record<string, string>)[HELP.en], HELP.en);
  assert.equal((sv as Record<string, string>)[HELP.en], HELP.sv);
  assert.equal((fr as Record<string, string>)[HELP.en], HELP.fr);
});

test("the Send network errors switch is usable by super only and shows the help under it", () => {
  const ui = readFileSync(new URL("./SentryIssues.tsx", import.meta.url), "utf8");
  const sw = ui.slice(ui.indexOf("checked={netOn}") - 200, ui.indexOf('tr("Send network errors")') + 400);
  assert.match(sw, /disabled=\{!live \|\| !isSuper \|\| save\.isPending\}/, "disabled for every role but super");
  assert.ok(sw.includes(`tr(${JSON.stringify(HELP.en)})`), "the help text sits under the switch");
  // The app switch keeps settings.publish.
  assert.match(ui, /checked=\{on\} disabled=\{!live \|\| !canEdit \|\| save\.isPending\}/);
});
