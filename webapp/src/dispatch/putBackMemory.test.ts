import assert from "node:assert/strict";
import { test } from "node:test";
import { putBackState } from "../pricing/putBack.ts";
import { makePatch, putBackScope, updateWorkingDraft } from "./workingDraft.ts";

/** One box of a zone whose book says `book`; typing changes the waiting edits as the page does. */
function box(zone: string, book: number, now: number) {
  const { kept, scope } = putBackScope(zone);
  const state = putBackState(now, kept, `${scope}|fee`);
  const hold = (value: number) => updateWorkingDraft((current) => {
    const patch = makePatch({ fee: book }, { fee: value }, 1);
    const zones = { ...current.zones };
    if (patch) zones[zone] = patch; else delete zones[zone];
    return { zones };
  });
  return { state, hold };
}

test("a zone's memory lives as long as its edits wait, and no longer", () => {
  const first = box("Z1", 45, 45);
  first.state.take(45, 1.5);
  first.hold(1.5);
  first.state.isPutBack(1.5);
  // Another visit, after the page was left: the published fee still counts.
  const second = box("Z1", 45, 1.5);
  assert.deepEqual(second.state.refuse(1.5), { value: 45 });
  second.hold(45);
  // Changed and published as 60: from now on 60 counts.
  const third = box("Z1", 45, 45);
  third.state.take(45, 60);
  third.hold(60);
  updateWorkingDraft(() => ({ zones: {} }));
  const fourth = box("Z1", 60, 60);
  fourth.state.take(60, 1.5);
  fourth.hold(1.5);
  fourth.state.isPutBack(1.5);
  assert.deepEqual(fourth.state.refuse(1.5), { value: 60 });
  updateWorkingDraft(() => ({ zones: {} }));
});

test("publishing one zone leaves the memory of another zone's waiting edit", () => {
  const north = box("N", 45, 45);
  north.state.take(45, 1.5);
  north.hold(1.5);
  north.state.isPutBack(1.5);
  const south = box("S", 30, 30);
  south.state.take(30, 31);
  south.hold(31);
  south.state.isPutBack(31);
  updateWorkingDraft((current) => ({ zones: { N: current.zones.N } }));
  assert.deepEqual(box("N", 45, 1.5).state.refuse(1.5), { value: 45 });
  updateWorkingDraft(() => ({ zones: {} }));
});
