import assert from "node:assert/strict";
import { test } from "node:test";
import { emptyStudioText, publishBody } from "./studio.ts";

// Contract v0.18.296: people accept terms per country; a zone text no longer asks for it.
test("a published zone text never asks people to accept again, also when the stored text did", () => {
  const text = { ...emptyStudioText(), title: "Villkor", sv: "Villkor", fr: "Conditions", en: "Terms", reaccept: true };
  assert.deepEqual(publishBody("legal", text), { title: "Villkor", text: { sv: "Villkor", fr: "Conditions", en: "Terms" } });
});
