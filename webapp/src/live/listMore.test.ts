import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { moreNote } from "./listMore.ts";

/**
 * Page job (owner 2026-12-23 19:28, Rules ANSWERS:553): no half table that looks whole. The waiting list and Crashes &
 * errors read one page (limit 200) and dropped nextCursor: with more on the server, the first 200 looked like all.
 */
test("moreNote: a page with nextCursor says only the first ones are shown; a last page says nothing", () => {
  assert.deepEqual(moreNote({ items: new Array(200).fill(0), nextCursor: "c2" }), { text: "Only the first {0} are shown. There are more on the server.", args: ["200"] });
  assert.equal(moreNote({ items: [1, 2], nextCursor: null }), null);
  assert.equal(moreNote({ items: [] }), null);
  assert.equal(moreNote(undefined), null);
});

test("the waiting list and Crashes & errors show the note", () => {
  for (const file of ["../pages/WaitlistPage.tsx", "../pages/ErrorsPage.tsx"]) {
    const ui = readFileSync(new URL(file, import.meta.url), "utf8");
    assert.match(ui, /moreNote\(/, file);
    assert.match(ui, /data-testid="list-more-note"/, file);
  }
});
