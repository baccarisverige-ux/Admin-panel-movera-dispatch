import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { LIVE_COMMANDS, SCREEN_ONLY_COMMANDS } from "../live/liveCommands.ts";

/**
 * Content › Driver app texts has no place on the server yet. On the live page it carries the "Not connected yet" notice,
 * its fields are off, and nothing on it says that a text is saved or offers to save it. The demo keeps the editor.
 */
const source = readFileSync(new URL("./DriverTexts.tsx", import.meta.url), "utf8");

test("the server has no command for the driver app texts", () => {
  assert.equal(LIVE_COMMANDS.has("admin.content.driverTexts"), false);
  assert.equal(SCREEN_ONLY_COMMANDS.has("admin.content.driverTexts"), false);
});

test("the live page shows the notice, and the fields are off", () => {
  assert.match(source, /const live = isLiveData\(\);/);
  assert.match(source, /\{live \? <NotConnected block \/> : null\}/);
  assert.match(source, /const canEdit = editable && !live;/);
  assert.equal(/disabled=\{!editable/.test(source), false, "every field and button asks canEdit");
});

test("what says 'saved' and the Save button are only on the demo page", () => {
  const bar = source.indexOf('{live ? null : <div className={changes.length ? "dx-publish has-changes" : "dx-publish"}>');
  assert.ok(bar > 0, "the save bar is not on the live page");
  for (const words of ["Everything is saved", "The driver app gets the new texts the next time it opens.", 'command="admin.content.driverTexts"'])
    assert.ok(source.indexOf(words) > bar, words);
});

test("the box 'What the driver app gets' is only on the demo page", () => {
  assert.match(source, /\{live \? null : <details className="dt-file">\s*<summary>\{tr\("What the driver app gets"\)\}/);
});
