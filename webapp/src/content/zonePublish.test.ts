import assert from "node:assert/strict";
import { test } from "node:test";
import { emptyStudioText } from "./studio.ts";
import { changedText, publishContent, storedText, zoneBody, type ContentItem, type ContentPublish } from "./zonePublish.ts";

/** A publish to several zones: each zone keeps what is live there, with only the changed values over it. */
const pair = (v: string) => ({ min: v, recommended: v });
const item = (slot: string, zoneId: string, more: Partial<ContentItem> = {}): ContentItem => ({ slot, zoneId, version: 1, publishedAt: "2026-12-28T08:00:00.000Z", title: `T ${zoneId}`, text: { sv: `sv ${zoneId}`, fr: `fr ${zoneId}`, en: `en ${zoneId}` }, ...more });

function server(rows: ContentItem[], unread: string[] = [], refused: string[] = []) {
  const posts: { path: string; body: { zoneIds: string[] } & Record<string, unknown> }[] = [];
  const http = {
    json: async <T,>(path: string): Promise<T> => {
      const zoneId = new URL(path, "http://x").searchParams.get("zoneId")!;
      if (unread.includes(zoneId)) throw new Error("down");
      return { items: rows.filter((row) => row.zoneId === zoneId) } as T;
    },
    post: async (path: string, body?: unknown) => {
      const sent = body as { zoneIds: string[] } & Record<string, unknown>;
      if (sent.zoneIds.some((id) => refused.includes(id))) throw new Error("refused");
      posts.push({ path, body: sent });
    },
  };
  return { http, posts };
}
const change = (before: ContentItem, patch: Partial<ContentPublish["shown"]>, zoneIds = ["Z001", "Z002"]): ContentPublish => {
  const shown = { ...storedText(before), ...patch };
  return { zoneIds, shown, changed: changedText(storedText(before), shown) };
};

test("only the changed values are laid over each zone's own, one call per result", async () => {
  const one = item("app-versions", "Z001", { versions: { rider: pair("1.0.0"), driver: pair("1.1.0") } });
  const two = item("app-versions", "Z002", { version: 7, versions: { rider: pair("2.0.0"), driver: pair("2.1.0") } });
  const { http, posts } = server([one, item("app-versions", "Z002", { version: 6, title: "older" }), two]);
  await publishContent(http, "app-versions", change(one, { sv: "ny" }));
  assert.deepEqual(posts.map((post) => post.body), [
    { zoneIds: ["Z001"], title: "T Z001", text: { sv: "ny", fr: "fr Z001", en: "en Z001" }, versions: one.versions },
    { zoneIds: ["Z002"], title: "T Z002", text: { sv: "ny", fr: "fr Z002", en: "en Z002" }, versions: two.versions },
  ]);
});

test("zones that end up the same go in one call; a zone with nothing published gets the shown text", async () => {
  const one = item("help", "Z001");
  const { http, posts } = server([one, { ...one, zoneId: "Z002" }]);
  await publishContent(http, "help", change(one, { fr: "nouveau" }, ["Z001", "Z002", "Z003"]));
  assert.deepEqual(posts.map((post) => post.body), [{ zoneIds: ["Z001", "Z002", "Z003"], title: "T Z001", text: { sv: "sv Z001", fr: "nouveau", en: "en Z001" } }]);
});

test("every field: a changed one goes to the other zone, all the others stay the zone's own", () => {
  const other = item("app-versions", "Z002", { image: "https://example.com/2.png", expiresAt: "2999-01-01T10:00:30.000Z", versions: { rider: { min: "2.0.0", recommended: "2.5.0" }, driver: { min: "2.1.0", recommended: "2.6.0" } } });
  const values = { title: "new", sv: "new", fr: "new", en: "new", image: "https://example.com/new.png", expiresAt: "2999-02-02T10:00:00.000Z", riderMin: "2.0.1", riderRecommended: "2.9.0", driverMin: "2.1.1", driverRecommended: "2.9.1" };
  const own = zoneBody("app-versions", "Z002", other, { shown: emptyStudioText(), changed: {} })!;
  const flat = (body: object) => JSON.stringify(body).split(/(?<=[,}])/);
  for (const [key, value] of Object.entries(values)) {
    const body = zoneBody("app-versions", "Z002", other, { shown: emptyStudioText(), changed: { [key]: value } })!;
    const different = flat(body).filter((part, at) => part !== flat(own)[at]);
    assert.equal(different.length, 1, key);
    assert.ok(different[0]!.includes(value), key);
  }
});

test("one zone that cannot be read, or whose own values do not fit: nothing is sent at all", async () => {
  const one = item("app-versions", "Z001", { versions: { rider: { min: "1.0.0", recommended: "5.0.0" }, driver: pair("1.0.0") } });
  const two = item("app-versions", "Z002", { versions: { rider: pair("2.0.0"), driver: pair("2.0.0") } });
  const down = server([one, two], ["Z002"]);
  await assert.rejects(publishContent(down.http, "app-versions", change(one, { sv: "ny" })), /Could not be read from the server\. Nothing here is sent/);
  const unfit = server([one, two]);
  await assert.rejects(publishContent(unfit.http, "app-versions", change(one, { riderMin: "3.0.0" })), /Södermalm: Recommended version cannot be below minimum\./);
  assert.deepEqual([down.posts, unfit.posts], [[], []]);
});

test("stopped in the middle: the zones left are named, and the next press writes only those", async () => {
  const one = item("help", "Z001");
  const rows = [one, item("help", "Z002")];
  const first = server(rows, [], ["Z002"]);
  const publish = change(one, { en: "new" });
  await assert.rejects(publishContent(first.http, "help", publish), /Not saved: Södermalm\./);
  assert.deepEqual(first.posts.map((post) => post.body.zoneIds), [["Z001"]]);
  const again = server([{ ...one, version: 2, text: { ...one.text, en: "new" } }, rows[1]!]);
  await publishContent(again.http, "help", publish);
  assert.deepEqual(again.posts.map((post) => post.body.zoneIds), [["Z002"]]);
});

test("the older zone legal text is sent with reaccept false, and nothing changed is sent again as today", async () => {
  const legal = item("legal", "Z001", { reaccept: true });
  const { http, posts } = server([legal]);
  await publishContent(http, "legal", change(legal, {}, ["Z001"]));
  await publishContent(http, "legal", change(legal, { sv: "sv Z001" }, ["Z001"]));
  assert.deepEqual(posts.map((post) => [post.path, post.body["reaccept"]]), [["/admin/content/legal/publish", false], ["/admin/content/legal/publish", false]]);
});
