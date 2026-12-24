import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
// @ts-expect-error plain .mjs script without types
import { LOOKS_LIKE_TEST, TEST_FILE } from "../../scripts/unit_test_files.mjs";

// Small find 2026-12-24 08:30 UTC (L): check_test_list let a file named x.spec.ts under src/ pass, and npm test never
// runs it. A .spec file under src/ now looks like a test, so the check names it (e2e specs live in webapp/e2e/).
test("08:30: a .spec file under src/ looks like a test, so check_test_list names it when npm test does not run it", () => {
  for (const name of ["x.spec.ts", "x.spec.tsx", "x.spec.mjs", "x.test.ts", "x.test.js"]) assert.ok((LOOKS_LIKE_TEST as RegExp).test(name), name);
  for (const name of ["spec.ts", "inspector.ts", "x.specs.ts", "test.ts"]) assert.ok(!(LOOKS_LIKE_TEST as RegExp).test(name), name);
  assert.ok(!(TEST_FILE as RegExp).test("x.spec.ts"), "npm test still runs only *.test.ts(x)");
});

test("08:30: check_test_list uses that one pattern", () => {
  const check = readFileSync(new URL("../../scripts/check_test_list.mjs", import.meta.url), "utf8");
  assert.match(check, /import \{[^}]*LOOKS_LIKE_TEST[^}]*\} from '\.\/unit_test_files\.mjs'/);
  assert.doesNotMatch(check, /const LOOKS_LIKE_TEST =/);
});
