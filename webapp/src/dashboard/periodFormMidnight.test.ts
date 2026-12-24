import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { formAfterNewDay } from "./periodForm.ts";

// Small find 2026-12-24 04:16 UTC (#529, L) = L-PERIOD-FORM-MIDNIGHT: dates typed in From/To but not yet applied were
// put back at midnight, because the picker's effect also followed "today". At a new day only a box still showing the
// old today follows; a typed date stays.
test("04:16: at midnight a typed From/To stays; a box still on the old today moves to the new today", () => {
  assert.deepEqual(formAfterNewDay({ from: "2026-12-01", to: "2026-12-10" }, "2026-12-23", "2026-12-24"), { from: "2026-12-01", to: "2026-12-10" });
  assert.deepEqual(formAfterNewDay({ from: "2026-12-01", to: "2026-12-23" }, "2026-12-23", "2026-12-24"), { from: "2026-12-01", to: "2026-12-24" });
  assert.deepEqual(formAfterNewDay({ from: "2026-12-23", to: "2026-12-23" }, "2026-12-23", "2026-12-24"), { from: "2026-12-24", to: "2026-12-24" });
});

test("04:16: the effect that follows a new period does not follow today", () => {
  const src = readFileSync(new URL("./PeriodPicker.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(src, /\[period\.kind, period\.from, period\.to, today\]/);
  assert.match(src, /formAfterNewDay\(/);
});
