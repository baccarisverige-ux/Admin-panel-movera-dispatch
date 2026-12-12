import assert from "node:assert/strict";
import test from "node:test";
import fixture from "./categoryBadge.fixture.json" with { type: "json" };
import {
  BADGE_MAX_CHARS,
  BADGE_READY_LIST,
  isHexColour,
  pushRecentColour,
  readBadgeRows,
  readRecentColours,
  saveBadge,
  type BadgeHttp,
} from "../../api/categoryBadge.ts";
import { badgeErrors, badgeTabAccess, choosePreset, previewOf, setOn, setAlways, setColour, startOwnWords, setWord } from "./badgeLook.ts";

/** Job 1 A-3 red tests (plan/JOB1-STEPS-S1.md A-3): Riders › Promotions › Badges & look. Built on the C-1 fixture. */

type Call = { method: string; path: string; body?: unknown };
function fakeHttp(): BadgeHttp & { calls: Call[] } {
  const calls: Call[] = [];
  return {
    calls,
    json: async <T,>(path: string) => { calls.push({ method: "GET", path }); return fixture.adminCategories as T; },
    put: async <T,>(path: string, body: unknown) => { calls.push({ method: "PUT", path, body }); return { ...(body as object) } as T; },
  };
}

test("rows_come_from_categories_api: GET /admin/categories, archived rows left out, never a fixed list", async () => {
  const http = fakeHttp();
  const rows = await readBadgeRows(http);
  assert.equal(http.calls[0]?.path, "/admin/categories");
  const live = fixture.adminCategories.categories.filter((c) => !c.archivedAt).map((c) => c.id);
  assert.deepEqual(rows.map((r) => r.categoryId), live);
  assert.ok(!rows.some((r) => r.categoryId === "archived_van"));
});

test("switch_off_saves_on_false_keeps_text: off keeps words and colour", async () => {
  const http = fakeHttp();
  const [economy] = await readBadgeRows(http);
  const off = setOn(economy!.badge, false);
  assert.equal(off.on, false);
  assert.deepEqual(off.text, economy!.badge.text);
  assert.equal(off.colour, economy!.badge.colour);
  await saveBadge(http, economy!.categoryId, off);
  const put = http.calls.at(-1)!;
  assert.equal(put.path, `/admin/categories/${economy!.categoryId}/badge`);
  assert.equal((put.body as { on: boolean }).on, false);
  assert.deepEqual((put.body as { text: unknown }).text, economy!.badge.text);
});

test("ready_word_fills_three_languages", () => {
  const next = choosePreset(undefined, "faster");
  const word = BADGE_READY_LIST.find((w) => w.key === "faster")!;
  assert.equal(next.preset, "faster");
  assert.deepEqual(next.text, { sv: word.sv, en: word.en, fr: word.fr });
  assert.deepEqual(badgeErrors(next), []);
});

test("free_text_needs_all_three_and_shows_warning", () => {
  let own = startOwnWords(choosePreset(undefined, "recommended"));
  assert.equal(own.preset, undefined, "own words drop the preset");
  own = setWord(own, "fr", "");
  assert.ok(badgeErrors(own).includes("invalid_badge_text"));
  own = setWord(own, "fr", "Top");
  assert.deepEqual(badgeErrors(own), []);
  assert.equal(previewOf(own, "en").freeTextWarning, true);
  assert.equal(previewOf(choosePreset(undefined, "eco"), "en").freeTextWarning, false);
});

test("limit_24_chars", () => {
  assert.equal(BADGE_MAX_CHARS, 24);
  const own = startOwnWords(choosePreset(undefined, "new"));
  assert.equal(setWord(own, "sv", "x".repeat(30)).text.sv.length, 24, "input cut at 24");
  assert.ok(badgeErrors({ ...own, text: { ...own.text, en: "y".repeat(25) } }).includes("invalid_badge_text"));
});

test("bad_hex_blocks_save", () => {
  for (const bad of ["pink", "#FFF", "#GGGGGG", "2563EB", "#12345G"]) {
    assert.equal(isHexColour(bad), false, bad);
    assert.ok(badgeErrors(setColour(choosePreset(undefined, "new"), bad)).includes("invalid_colour"), bad);
  }
  assert.equal(isHexColour("#1a2B3c"), true);
  assert.equal(setColour(choosePreset(undefined, "new"), "#1a2b3c").colour, "#1A2B3C", "stored upper-case");
});

test("quick_pick_sets_hex", () => {
  const b = setColour(choosePreset(undefined, "new"), fixture.quickPicks[3]!);
  assert.equal(b.colour, fixture.quickPicks[3]);
});

test("recent_colours_last_8 (browser storage, try/catch)", () => {
  const box = new Map<string, string>();
  const store = { getItem: (k: string) => box.get(k) ?? null, setItem: (k: string, v: string) => void box.set(k, v) };
  for (let i = 0; i < 10; i++) pushRecentColour(`#00000${i}`.slice(0, 7).padEnd(7, "0"), store);
  pushRecentColour("#2563EB", store);
  pushRecentColour("#2563eb", store);
  const recent = readRecentColours(store);
  assert.equal(recent.length, 8);
  assert.equal(recent[0], "#2563EB");
  assert.equal(recent.filter((c) => c === "#2563EB").length, 1);
  const broken = { getItem: () => { throw new Error("blocked"); }, setItem: () => { throw new Error("blocked"); } };
  assert.deepEqual(readRecentColours(broken), []);
  assert.doesNotThrow(() => pushRecentColour("#000000", broken));
});

test("always_shown_saved", async () => {
  const http = fakeHttp();
  const rows = await readBadgeRows(http);
  const priority = rows.find((r) => r.categoryId === "priority")!;
  assert.equal(priority.badge.always, false);
  await saveBadge(http, "priority", setAlways(priority.badge, true));
  assert.equal((http.calls.at(-1)!.body as { always: boolean }).always, true);
});

test("preview_matches_selected_style: always -> frame edge, else before description; off -> nothing; ink + outline", () => {
  const blue = choosePreset(undefined, "recommended");
  assert.deepEqual(
    { ...previewOf(setAlways(blue, true), "sv") },
    { shown: true, place: "edge", word: blue.text.sv.toUpperCase(), colour: "#2563EB", ink: "#FFFFFF", outline: false, freeTextWarning: false },
  );
  assert.equal(previewOf(setAlways(blue, false), "en").place, "description");
  assert.equal(previewOf(setOn(blue, false), "en").shown, false);
  const grey = previewOf(setColour(blue, "#F2F2F2"), "fr");
  assert.equal(grey.ink, "#000000");
  assert.equal(grey.outline, true);
});

test("read_only_without_publish: settings.publish edits, settings.read reads, none hides the tab", () => {
  assert.deepEqual(badgeTabAccess("super"), { visible: true, canEdit: true });
  assert.deepEqual(badgeTabAccess("config"), { visible: true, canEdit: true });
  assert.deepEqual(badgeTabAccess("content"), { visible: true, canEdit: false });
  assert.deepEqual(badgeTabAccess("support"), { visible: false, canEdit: false });
  assert.deepEqual(badgeTabAccess("viewer"), { visible: false, canEdit: false });
});
