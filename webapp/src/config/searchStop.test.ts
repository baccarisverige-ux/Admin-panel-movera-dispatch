import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { dispatchDocumentOf, rulesOfDispatch, type ConfigHttp, type Doc } from "../live/configDocs.ts";
import { emptyDispatchBook, liveRules, zoneDefault } from "../dispatch/rules.ts";
import { zoneIssues } from "../dispatch/rules/checks.ts";
import { SEARCH_STOP, nearbyNeverShown } from "../dispatch/rules/searchStop.ts";
import contract from "../../../contracts/contract.json" with { type: "json" };
import { sv } from "../i18n/sv.ts";
import { fr } from "../i18n/fr.ts";
import { createLiveSettings } from "../live/liveSettings.ts";

/**
 * The search limit (owner 2026-12-22: "We need to make a limit for the search so it close automatically"): a ride "now"
 * with no driver ends by itself. Admin › Dispatch, per zone: "Stop the search when no driver is found after (min)" =
 * DispatchDocument.searchStopAfterMin, whole minutes 5 to 120, default 15.
 */
const ZONES = ["Z001", "FR-PC", "TN-TC"];

test("default 15 minutes in every zone, and it goes to the server per zone", () => {
  for (const zoneId of ZONES) {
    assert.equal(zoneDefault(zoneId).searchStopAfterMin, 15, zoneId);
    assert.equal((dispatchDocumentOf(zoneDefault(zoneId), zoneId, null) as Doc).searchStopAfterMin, 15, zoneId);
  }
});

test("the saved number comes back from the server document; missing or bad = 15", () => {
  const zone = zoneDefault("Z001");
  const doc = dispatchDocumentOf({ ...zone, searchStopAfterMin: 40 }, "Z001", null) as Doc;
  assert.equal(doc.searchStopAfterMin, 40);
  assert.equal(rulesOfDispatch(doc, null, zone).searchStopAfterMin, 40);
  for (const bad of [undefined, null, "20", 4, 121, 7.5]) assert.equal(rulesOfDispatch({ ...doc, searchStopAfterMin: bad }, null, zone).searchStopAfterMin, 15, String(bad));
});

test("5 to 120 whole minutes; anything else is refused before it is sent", () => {
  const zone = zoneDefault("Z001");
  const issues = (searchStopAfterMin: number) => zoneIssues({ ...zone, searchStopAfterMin }).filter((i) => /Stop the search/.test(i)).length;
  assert.deepEqual([5, 15, 120].map(issues), [0, 0, 0]);
  assert.deepEqual([4, 121, 7.5, Number.NaN].map(issues), [1, 1, 1, 1]);
});

test("an untouched zone publishes the same document: the field is added only when it was changed, or was there", () => {
  const zone = zoneDefault("Z001");
  const old = dispatchDocumentOf(zone, "Z001", null) as Doc;
  delete old.searchStopAfterMin;
  assert.equal("searchStopAfterMin" in dispatchDocumentOf(zone, "Z001", old), false);
  assert.equal((dispatchDocumentOf({ ...zone, searchStopAfterMin: 30 }, "Z001", old) as Doc).searchStopAfterMin, 30);
  assert.equal((dispatchDocumentOf(zone, "Z001", { ...old, searchStopAfterMin: 30 }) as Doc).searchStopAfterMin, 15, "back to 15 is sent too");
});

test("Save draft sends the changed number to the server, also when the stored document has none", async () => {
  const stored = dispatchDocumentOf(liveRules(emptyDispatchBook(), "Z001"), "Z001", null) as Doc;
  delete stored.searchStopAfterMin;
  const puts: Doc[] = [];
  const http: ConfigHttp = {
    json: async <T,>(path: string) => {
      if (path.startsWith("/admin/config/dispatch/history")) return { items: [] } as T;
      if (path.startsWith("/admin/config/dispatch?zoneId=Z001")) return { version: 6, liveVersion: 5, usesStandard: false, document: structuredClone({ ...stored, version: 5 }) } as T;
      throw Object.assign(new Error("not found"), { status: 404, reason: "config_not_found" });
    },
    put: async <T,>(path: string, body: unknown) => {
      if (path === "/admin/config/dispatch") puts.push(structuredClone((body as { document: Doc }).document));
      return { version: 7 } as T;
    },
    post: async <T,>() => ({ version: 5 }) as T,
  };
  const settings = createLiveSettings(http, () => "2026-12-22T10:00:00Z");
  const book = (await settings.readSlice("dispatchRules", null)) as ReturnType<typeof emptyDispatchBook>;
  await settings.command("admin.dispatch.saveDraft", { targetId: "dispatch draft", value: { ...book, draft: { Z001: { ...liveRules(book, "Z001"), searchStopAfterMin: 25 } } } });
  assert.equal(puts.length, 1);
  assert.equal(puts[0]!.searchStopAfterMin, 25);
});

const page = readFileSync(new URL("../dispatch/ZoneSettings.tsx", import.meta.url), "utf8");
const cardOf = (title: string) => {
  const start = page.indexOf(`<Card title={tr("${title}")}`);
  assert.ok(start >= 0, `card ${title}`);
  return page.slice(start, page.indexOf("</Card>", start));
};

test("the field is always usable: it is not inside the 'No driver nearby' card, which can be switched off", () => {
  assert.doesNotMatch(cardOf("No driver nearby"), /searchStopAfterMin/);
  const card = cardOf("Search distance");
  assert.match(card, /<Num [^\n]*value=\{zone\.searchStopAfterMin\} unit="min" min=\{SEARCH_STOP\.min\} max=\{SEARCH_STOP\.max\} disabled=\{disabled\}/);
});

test("no text says any more that a live ride's search goes on until the rider cancels", () => {
  const files = ["../dispatch/ZoneSettings.tsx", "../ui/settingInfo/dispatchZone.ts", "../i18n/en/c8-no-driver-nearby.ts", "../i18n/sv/c8-no-driver-nearby.ts", "../i18n/fr/c8-no-driver-nearby.ts"];
  for (const file of files) assert.doesNotMatch(readFileSync(new URL(file, import.meta.url), "utf8"), /until the rider cancels\.|tills resenären avbokar\.|jusqu’à ce que le passager annule\.|however long the search takes/, file);
});

test("the range and the default are the contract's (contract.json#dispatch.searchStop)", () => {
  const { min, max, default: standard } = contract.dispatch.searchStop;
  assert.deepEqual(SEARCH_STOP, { min, max, default: standard });
  assert.deepEqual(SEARCH_STOP, { min: 5, max: 120, default: 15 });
  assert.ok(contract.configDocs.keptKeys.dispatch.includes("searchStopAfterMin"));
});

test("a hint, never a refusal: 'No driver nearby' that is not before the limit is never shown to the rider", () => {
  const zone = zoneDefault("Z001");
  const set = (on: boolean, minutes: number, searchStopAfterMin: number) => ({ ...zone, searchStopAfterMin, noDriverNearby: { ...zone.noDriverNearby, on, afterSec: minutes * 60 } });
  assert.equal(nearbyNeverShown(zone), false, "the defaults (5 and 15 min) are fine");
  assert.equal(nearbyNeverShown(set(true, 9, 10)), false);
  assert.equal(nearbyNeverShown(set(true, 10, 10)), true, "the same minute: the end wins");
  assert.equal(nearbyNeverShown(set(true, 20, 10)), true);
  assert.equal(nearbyNeverShown(set(false, 20, 10)), false, "switched off: nothing to warn about");
  assert.deepEqual(zoneIssues(set(true, 20, 10)), zoneIssues(zone), "it can still be published");
});

test("the hint is beside both numbers, in three languages", () => {
  const text = "'No driver nearby' is set to {0} min, but the search stops after {1} min: riders never see that message.";
  const onCard = "This message comes after the search has stopped, so riders never see it.";
  assert.match(cardOf("Search distance"), /nearbyHint/);
  assert.ok(page.includes(text));
  assert.ok(cardOf("No driver nearby").includes(`nearbyNeverShown(zone) ? <p className="dx-note warn" role="status">{tr("${onCard}")}`));
  for (const dictionary of [sv, fr] as Record<string, string>[]) {
    assert.ok(dictionary[text] && dictionary[text] !== text);
    assert.ok(dictionary[onCard] && dictionary[onCard] !== onCard);
    assert.match(dictionary[text]!, /\{0\}.*\{1\}/);
  }
});
