import assert from "node:assert/strict";
import test from "node:test";
import { numberInputError, parseNumberInput } from "./numberInput.ts";
import { putBackState } from "./putBack.ts";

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
      box.take();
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
