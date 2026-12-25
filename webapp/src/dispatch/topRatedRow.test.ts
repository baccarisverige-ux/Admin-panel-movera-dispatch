import assert from "node:assert/strict";
import test from "node:test";
import { topRatedRowOf } from "./topRatedRow.ts";

test("top-rated drivers row: the saved value; absent (an older server) or a bad value = on, as the rider app reads it", () => {
  assert.deepEqual(topRatedRowOf({ on: false }), { on: false });
  assert.deepEqual(topRatedRowOf({ on: true }), { on: true });
  for (const raw of [undefined, null, {}, "off", { on: "no" }, { on: 0 }]) assert.deepEqual(topRatedRowOf(raw), { on: true }, JSON.stringify(raw));
});
