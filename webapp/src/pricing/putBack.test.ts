import assert from "node:assert/strict";
import test from "node:test";
import { numberInputError, parseNumberInput } from "./numberInput.ts";
import { putBackState, type Kept } from "./putBack.ts";

/** Types `text` letter by letter into a kronor box, the way NumberField does, and gives the amount the draft holds then. */
function typeInto(box: ReturnType<typeof putBackState<number>>, draft: number, text: string): number {
  box.start(draft);
  for (let length = 1; length <= text.length; length += 1) {
    const shown = text.slice(0, length);
    if (numberInputError(shown, 0, undefined, "kr", 2)) {
      const back = box.refuse(draft);
      if (back) {
        draft = back.value;
        assert.equal(box.isPutBack(draft), true, "the refused text stays in the box");
      }
    } else {
      box.take(draft, parseNumberInput(shown));
      draft = parseNumberInput(shown);
      assert.equal(box.isPutBack(draft), false);
    }
  }
  return draft;
}

test("a refused amount leaves the draft as it was before the typing", () => {
  for (const text of ["1,500", "1.500", "12.345,50", "1 500"]) assert.equal(typeInto(putBackState(15), 15, text), 15, text);
});

test("a good amount is taken, also half typed and after a refusal", () => {
  const box = putBackState(15);
  assert.equal(typeInto(box, 15, "12,"), 12);
  assert.equal(typeInto(box, 12, "1,500"), 12);
  assert.equal(typeInto(box, 12, "1500"), 1500);
  assert.equal(typeInto(box, 1500, "37,50"), 37.5);
});

test("a value that comes from elsewhere is never taken for the one put back", () => {
  const box = putBackState(15);
  typeInto(box, 15, "1,500");
  assert.equal(box.isPutBack(15), false);
  box.start(15);
  assert.equal(box.refuse(15), null, "nothing was taken, so nothing goes back");
});

test("the published amount is the one that comes back, whatever was typed in between", () => {
  const box = putBackState(1.5);
  assert.deepEqual(box.refuse(1.5, 15), { value: 15 });
  assert.equal(box.isPutBack(15), true);
  assert.equal(box.refuse(15, 15), null);
});

test("a box without a published amount remembers the one from before the changes, also while it is out of sight", () => {
  const kept: Kept = new Map();
  let box = putBackState(12, kept, "Z002|step 1");
  box.take(12, 1.5);
  assert.equal(box.isPutBack(1.5), false);
  box = putBackState(1.5, kept, "Z002|step 1");
  assert.deepEqual(box.refuse(1.5), { value: 12 });
  // Published: nothing waits any more, so the memory is emptied and the live amount counts.
  kept.clear();
  box.take(20, 2);
  box.isPutBack(2);
  assert.deepEqual(box.refuse(2), { value: 20 });
});

test("when a row above is removed, the amount of the row that moved up counts, not the one that stood there", () => {
  const box = putBackState(15, new Map(), "Z002|step 1");
  box.take(15, 16);
  box.isPutBack(16);
  box.isPutBack(9);
  box.take(9, 1);
  box.isPutBack(1);
  assert.deepEqual(box.refuse(1), { value: 9 });
});
