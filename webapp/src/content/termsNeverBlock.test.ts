import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { SETTING_INFO } from "../ui/settingInfoTexts.ts";
import { compare } from "./extra.ts";
import { emptyStudioText, publishBody } from "./studio.ts";

// The owner, 26 December 2026: terms never stop a rider or a driver, so the admin does not offer to ask everyone again.
test("a zone text is published without asking again, also when the stored one asked; the other places never had the key", () => {
  const text = { ...emptyStudioText(), title: "Terms", sv: "a", fr: "b", en: "c" };
  assert.equal(publishBody("legal", text).reaccept, false);
  assert.equal(publishBody("legal", { ...text, reaccept: true }).reaccept, false);
  assert.ok(!("reaccept" in publishBody("help", { ...text, reaccept: true })));
  assert.deepEqual(compare(text, { ...text, reaccept: true }), []);
});

test("no page and no explanation offers to ask everyone to accept again, or says that people cannot book or go online until then", () => {
  for (const file of ["LegalEditor.tsx", "../pages/ContentPage.tsx"]) {
    const page = readFileSync(new URL(file, import.meta.url), "utf8");
    for (const words of ["Ask everyone to accept again", "Users must accept again", "Everyone is asked to accept it again", "will still be asked to accept", "cannot book"]) assert.ok(!page.includes(words), `${file}: ${words}`);
  }
  for (const id of ["content.legal.reaccept", "content.studio.usersMustAcceptAgain"]) assert.ok(!(id in SETTING_INFO), id);
});
