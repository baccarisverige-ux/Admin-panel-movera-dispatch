import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { LIVE_HIDDEN_PAGES, MENU, pageForPath } from "../../nav.ts";

/** nav_riders_promotions_visible_live (job 1 A-3): Riders › Promotions is in the menu, live too, at /riders/promotions. */
test("nav_riders_promotions_visible_live", () => {
  const item = MENU.find((m) => m.id === "rider-promotions");
  assert.ok(item);
  assert.equal(item.path, "/riders/promotions");
  assert.equal(item.permission, "settings.read");
  assert.equal(item.group, "Operations", "sits with Riders");
  assert.equal(MENU[MENU.findIndex((m) => m.id === "riders") + 1]?.id, "rider-promotions", "right after Riders");
  assert.ok(!LIVE_HIDDEN_PAGES.has("rider-promotions"), "shown live (only Badges & look renders)");
  assert.ok(LIVE_HIDDEN_PAGES.has("promotions"), "Growth Promotions stays hidden");
  assert.equal(pageForPath("/riders/promotions")?.id, "rider-promotions", "not the rider detail page");
  assert.equal(pageForPath("/riders/R123")?.id, "riders");
  assert.match(readFileSync(new URL("../../App.tsx", import.meta.url), "utf8"), /<Route path="riders\/promotions"/);
});
