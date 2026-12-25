import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { emptyStudioText, publishBody } from "./studio.ts";
import { en } from "../i18n/en.ts";
import { fr } from "../i18n/fr.ts";
import { sv } from "../i18n/sv.ts";

/**
 * W1-20: "Users must accept again" is asked per country in Content › Legal. The zone's legal text cannot ask it, so the
 * live page has no switch for it and sends what it sent with the switch off. e2e/live-content.spec.ts draws the page.
 */
test("the zone legal text is sent as with the switch off, whatever the loaded text says; the other places never had the key", () => {
  const text = { ...emptyStudioText(), title: "Terms", sv: "a", fr: "b", en: "c" };
  const off = '{"title":"Terms","text":{"sv":"a","fr":"b","en":"c"},"reaccept":false}';
  assert.equal(JSON.stringify(publishBody("legal", text)), off);
  assert.equal(JSON.stringify(publishBody("legal", { ...text, reaccept: true })), off);
  assert.ok(!("reaccept" in publishBody("help", text)));
});

test("the cancel reasons help says what a rider really sees, in en, sv and fr", () => {
  const key = "For riders you choose which reasons are shown and their order; the words are the app's own.";
  const words = { en: key, sv: "För resenärer väljer du vilka skäl som visas och i vilken ordning; orden är appens egna.", fr: "Pour les passagers, vous choisissez les motifs affichés et leur ordre ; les mots sont ceux de l'application." };
  for (const [lang, dictionary] of Object.entries({ en, sv, fr })) assert.equal((dictionary as Record<string, string>)[key], words[lang as keyof typeof words], lang);
  const page = readFileSync(new URL("../dispatch/CancelReasonsView.tsx", import.meta.url), "utf8");
  assert.ok(page.includes(`tr("${key}")`));
  assert.ok(!page.includes("What drivers and riders choose from when they cancel."));
  const info = readFileSync(new URL("../ui/settingInfo/dispatchOffers.ts", import.meta.url), "utf8");
  assert.ok(!info.includes("The cancel reasons drivers and riders choose from, per language."));
  assert.ok(info.includes("the words are the app's own"));
});
