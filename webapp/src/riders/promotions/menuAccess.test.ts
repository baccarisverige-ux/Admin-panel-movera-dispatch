import { test } from "node:test";
import assert from "node:assert/strict";
import * as nav from "../../nav.ts";
import { setLiveData } from "../../live/realData.ts";

/** On live, Riders › Promotions is in the menu only for a person who may open one of the tabs drawn there. */
test("live menu: Rider promotions needs a right that opens one of its tabs; the other pages keep their own right", () => {
  const item = nav.menuItem("rider-promotions")!;
  const may = (id: string, ...rights: string[]) => nav.liveMenuAllows(nav.menuItem(id)!, (permission) => rights.includes(permission));
  setLiveData(true);
  try {
    assert.equal(may(item.id, "settings.read"), false);
    for (const right of ["riders.read", "riders.promotions", "riders.promotions.start", "riders.promotions.look"]) {
      assert.equal(may(item.id, "settings.read", right), true, right);
      assert.equal(may(item.id, right), false, `${right} alone: the page itself still needs settings.read`);
    }
    for (const other of nav.MENU.filter((entry) => entry.id !== item.id)) {
      assert.equal(may(other.id, other.permission), true, other.id);
      assert.equal(may(other.id), false, other.id);
    }
  } finally {
    setLiveData(false);
  }
});
