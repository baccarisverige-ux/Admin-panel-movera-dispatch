import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { roleLabelOf, ROLE_LABELS } from "./permissions.ts";

// Small find 2026-12-23 23:01 UTC (L on 747f44e5): on the account page a role the panel does not know showed as an
// empty word (src/pages/AdminPage.tsx:42, trx(ROLE_LABELS[role]) is undefined). It shows the role's own code there.
test("small find 23:01: a known role keeps its label, an unknown role shows its own code, never nothing", () => {
  assert.equal(roleLabelOf("finance"), ROLE_LABELS.finance);
  assert.equal(roleLabelOf("night_auditor"), "night_auditor");
  assert.equal(roleLabelOf(""), "");
});

test("small find 23:01: the account page reads the role through roleLabelOf (heading, the None choice, the saved line, the demo note)", () => {
  const page = readFileSync(new URL("../pages/AdminPage.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(page, /ROLE_LABELS\[agent\.role\]/);
  assert.equal(page.match(/roleLabelOf\(agent\.role\)/g)?.length, 4);
});
