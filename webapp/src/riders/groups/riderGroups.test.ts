import { registerDictionary, setLanguage } from "../../i18n/core.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { ApiError } from "../../api/httpClient.ts";
import { FILTERS, MENU_GROUPS, addRuleMenu, canEditGroup, matchesLine, maxText, newRule, ruleProblem, ruleSummary, usesQuality } from "./groupRules.ts";
import { groupErrorText, heldLines, parseGroup, parseGroupList, type RiderGroup } from "./api/riderGroups.ts";

/**
 * v0.18.210 (contract.json#riderGroups; Lane C job 1 step A-3; Fable round 3 fix 1). Red tests of the step:
 * groups_list_builtins_read_only, add_rule_menu_has_no_private_filters, live_matches_updates, max_and_waiting_shown,
 * quality_warning_shown, read_only_without_permission, and "the admin holds no segment rule for groups". The list and
 * the form are drawn with react-dom/server from an esbuild bundle (as alerts/q131OpenViewRender.test.ts does).
 * Rule 36: fails on main (the files do not exist there).
 */

const here = fileURLToPath(new URL(".", import.meta.url));
const at = "2026-12-09T03:10:00Z";
const group = (over: Partial<RiderGroup>): RiderGroup => ({
  groupId: "rgp_x", name: "Gold riders", country: "SE", builtIn: false, rules: [{ key: "rides", op: "gte", value: 20, periodDays: 30 }], maxRiders: null,
  whenFull: "wait_list", members: 0, waiting: 0, lastCountedAt: at, recount: { state: "idle" }, status: "active", usedBy: [], version: 1, createdAt: at, updatedAt: at, ...over,
});
/** What GET /admin/rider-groups answers (the server's order: built-ins first). */
const SERVER_LIST = {
  items: [
    group({ groupId: "rgp_new", name: "New riders", country: null, builtIn: true, builtInKey: "new", hint: "Joined in the last 7 days", rules: [{ key: "joined_days_ago", op: "lte", value: 6 }], members: 41 }),
    group({ groupId: "rgp_loyal", name: "Loyal riders", country: null, builtIn: true, builtInKey: "loyal", rules: [{ key: "joined_days_ago", op: "gte", value: 90 }, { key: "rides", op: "gte", value: 4, periodDays: 30 }], members: 120 }),
    group({ groupId: "rgp_inactive", name: "Inactive", country: null, builtIn: true, builtInKey: "inactive", rules: [{ key: "joined_days_ago", op: "gte", value: 7 }, { key: "last_ride_days_ago", op: "gte", value: 30 }], members: 300 }),
    group({ groupId: "rgp_gold", name: "Gold riders", maxRiders: 500, members: 500, waiting: 12 }),
  ],
};
const all = () => true;

type Renders = { list: (props: Record<string, unknown>) => string; form: (props: Record<string, unknown>) => string; done: () => void };
async function bundle(): Promise<Renders> {
  const dir = mkdtempSync(join(tmpdir(), "rider-groups-"));
  const out = join(dir, "groups.mjs");
  const { build } = await import("esbuild");
  await build({
    stdin: {
      contents: `import { createElement } from "react"; import { renderToStaticMarkup } from "react-dom/server";
import { GroupsListView } from "./GroupsListView.tsx"; import { GroupFormView } from "./GroupFormView.tsx";
export const list = (p) => renderToStaticMarkup(createElement(GroupsListView, p));
export const form = (p) => renderToStaticMarkup(createElement(GroupFormView, p));`,
      resolveDir: here, loader: "tsx",
    },
    bundle: true, format: "esm", platform: "node", outfile: out, jsx: "automatic", logLevel: "silent", define: { "import.meta.env": "{}" },
    banner: { js: `import { createRequire } from "node:module"; const require = createRequire(import.meta.url);` },
  });
  const mod = (await import(pathToFileURL(out).href)) as { list: Renders["list"]; form: Renders["form"] };
  return { list: mod.list, form: mod.form, done: () => rmSync(dir, { recursive: true, force: true }) };
}

const formProps = (over: Record<string, unknown> = {}) => ({
  form: { name: "Gold riders", cityZoneId: "Z001", rules: [newRule("rides")], maxRiders: "500" },
  zones: [{ zoneId: "Z001", label: "Stockholm" }], currency: "SEK", preview: null, previewNote: "", menuOpen: false, error: "", isNew: true, ...over,
});

test("add_rule_menu_has_no_private_filters: 26 filters in RIDES / MONEY / ACTIVITY / QUALITY / PLACE / APP, the contract's list", () => {
  assert.equal(FILTERS.length, 26);
  assert.deepEqual(MENU_GROUPS.map((g) => g.title), ["RIDES", "MONEY", "ACTIVITY", "QUALITY", "PLACE", "APP"]);
  assert.deepEqual(addRuleMenu().map((g) => g.filters.length), [6, 5, 4, 4, 3, 4]);
  const banned = /^(age|birth\w*|gender|sex|nation\w*|ethnic\w*|relig\w*|health|address|home|work|saved|coordinates?|lat|lng)$/i;
  for (const spec of FILTERS) assert.ok(!spec.key.split("_").some((w) => banned.test(w)), spec.key);
  for (const key of ["age", "gender", "birthDate", "home", "work", "address", "nationality"]) assert.equal(ruleProblem({ key, op: "gte", value: 1 }), "filter_not_allowed", key);
  // Once the contract copy is 0.18.210 or later: the menu is contract.json#riderGroups.ruleKeys, key for key.
  const copy = new URL("../../../../contracts/contract.json", import.meta.url);
  const c = existsSync(copy) ? (JSON.parse(readFileSync(copy, "utf8")) as { riderGroups?: { ruleKeys: Record<string, { group: string; valueType: string; ops: string[]; period: boolean }> } }) : {};
  const keys = c.riderGroups?.ruleKeys;
  if (keys) {
    assert.deepEqual(FILTERS.map((f) => f.key), Object.keys(keys));
    for (const f of FILTERS) {
      const k: { group: string; valueType: string; ops: string[]; period: boolean } = keys[f.key]!;
      assert.deepEqual([f.group, f.valueType, [...f.ops], f.period], [k.group, k.valueType, k.ops, k.period], f.key);
    }
  }
});

test("rule checks as the server's: periods, values, categories", () => {
  assert.equal(ruleProblem({ key: "rides", op: "gte", value: 20, periodDays: 30 }), null);
  assert.equal(ruleProblem({ key: "rating", op: "gte", value: 4.5, periodDays: 30 }), "invalid_group_rule");
  assert.equal(ruleProblem({ key: "rides", op: "in", value: [1] }), "invalid_group_rule");
  assert.equal(ruleProblem({ key: "rides_category", op: "gte", value: 2, periodDays: 30 }), "invalid_group_rule");
  assert.equal(ruleProblem({ key: "rides_category", op: "gte", value: 2, periodDays: 90, categoryIds: ["comfort"] }), null);
  assert.equal(ruleProblem({ key: "rating", op: "gte", value: 6 }), "invalid_group_rule");
  assert.equal(ruleProblem({ key: "app_version", op: "gte", value: "2.10.0" }), null);
  assert.equal(ruleSummary({ key: "rides", op: "gte", value: 20, periodDays: 30 }), "Number of rides ≥ 20 in last 30 days");
});

test("the admin holds no segment rule for groups (one definition, on the server); the list is the server's, in its order", () => {
  const files = readdirSync(here, { recursive: true }).map(String).filter((f) => /\.(ts|tsx)$/.test(f) && !f.endsWith(".test.ts"));
  for (const f of files) {
    const text = readFileSync(join(here, f), "utf8");
    assert.ok(!/segments(\.ts)?["']/.test(text), `${f} imports riders/segments.ts`);
    assert.ok(!/ridesLast30|joinedAt|lastRideAt|90 \* DAY|7 \* DAY|30 \* DAY/.test(text), `${f} works a segment out itself`);
    assert.ok(!/key: "(joined_days_ago|last_ride_days_ago)"/.test(text), `${f} holds a built-in's rules`);
  }
  const parsed = parseGroupList(SERVER_LIST);
  assert.deepEqual(parsed.map((g) => g.groupId), ["rgp_new", "rgp_loyal", "rgp_inactive", "rgp_gold"]);
  assert.deepEqual(parsed[0]!.rules, SERVER_LIST.items[0]!.rules);
});

test("groups_list_builtins_read_only, max_and_waiting_shown, read_only_without_permission, quality_warning_shown, live_matches_updates", async () => {
  const r = await bundle();
  try {
    const html = r.list({ groups: parseGroupList(SERVER_LIST), can: all, settings: { nightlyRecountOn: false, recountHourLocal: 3, runSeconds: 60, version: 1 } });
    const rows = [...html.matchAll(/<tr data-group="([^"]+)" data-built-in="(true|false)">([\s\S]*?)<\/tr>/g)];
    assert.deepEqual(rows.map((m) => [m[1], m[2]]), [["rgp_new", "true"], ["rgp_loyal", "true"], ["rgp_inactive", "true"], ["rgp_gold", "false"]]);
    for (const row of rows.slice(0, 3)) {
      assert.ok(!row[3]!.includes("admin.server.riderGroupEdit") && !row[3]!.includes("admin.server.riderGroupArchive"), `${row[1]} is read-only`);
      assert.ok(row[3]!.includes("Built-in"));
    }
    assert.ok(rows[3]![3]!.includes("admin.server.riderGroupEdit") && rows[3]![3]!.includes("admin.server.riderGroupArchive"));
    // max_and_waiting_shown
    assert.match(rows[3]![3]!, /data-cell="members">500</);
    assert.match(rows[3]![3]!, /data-cell="max">500</);
    assert.match(rows[3]![3]!, /data-cell="waiting">12</);
    assert.match(rows[0]![3]!, /data-cell="max">No limit</);
    assert.equal(maxText(null), "No limit");
    assert.ok(html.includes("Off. Counts change only with Recount now."), "the nightly recount ships OFF");
    // read_only_without_permission: riders.read only.
    const viewer = r.list({ groups: parseGroupList(SERVER_LIST), can: (p: string) => p === "riders.read", settings: null });
    assert.ok(viewer.includes('data-testid="groups-read-only"'));
    assert.ok(!/admin\.server\.riderGroup(Create|Edit|Archive|Recount|Settings)/.test(viewer), "no write button without riders.promotions");
    assert.equal(canEditGroup(SERVER_LIST.items[3]!, (p) => p === "riders.read"), false);
    assert.equal(canEditGroup({ builtIn: false, status: "archived" }, all), false);
    // quality_warning_shown: a QUALITY rule, or the menu open; not for a plain rides rule.
    assert.ok(!r.form(formProps()).includes('data-testid="quality-warning"'));
    assert.ok(r.form(formProps({ form: { name: "x", cityZoneId: "", rules: [newRule("rating")], maxRiders: "" } })).includes('data-testid="quality-warning"'));
    const menu = r.form(formProps({ menuOpen: true }));
    assert.ok(menu.includes('data-testid="quality-warning"') && menu.includes('data-testid="add-rule-menu"'));
    assert.equal([...menu.matchAll(/data-filter="/g)].length, 26);
    assert.ok(!/data-filter="(age|gender|home|work|address)/.test(menu));
    assert.ok(menu.includes("No age, gender or other private data."));
    assert.equal(usesQuality([{ key: "no_shows" }]), true);
    // live_matches_updates: the server's numbers, drawn as they come.
    const a = r.form(formProps({ preview: { matches: 312, placesLeft: 188, waiting: 0, avgRidesPerMonth: 26, avgSpentPerMonth: { amountMinor: 214000, currency: "SEK" }, avgRating: 4.8, countedAt: at } }));
    assert.match(a, /data-testid="preview-matches">312 riders match · 188 places left</);
    const b = r.form(formProps({ preview: { matches: 640, placesLeft: 0, waiting: 140, avgRidesPerMonth: 22, avgSpentPerMonth: null, avgRating: 4.7, countedAt: at } }));
    assert.match(b, /data-testid="preview-matches">640 riders match · full: 140 would wait</);
    assert.equal(matchesLine({ matches: 3, placesLeft: null, waiting: 0 }), "3 riders match");
    // A group has no promotion and no dates in its form.
    assert.ok(!/type="date"|Start date|End date|Discount/.test(r.form(formProps())));
    assert.ok(r.form(formProps()).includes("Wait list (first in, first served)"));
  } finally {
    r.done();
  }
});

test("the server's reasons as the admin reads them", () => {
  const err = (status: number, reason: string, details: string[] = []) => new ApiError(status, "x", { code: status === 409 ? "conflict" : "invalid_request", reason, details } as never);
  assert.equal(groupErrorText(err(400, "group_too_broad")), "Too broad: add a rule.");
  assert.equal(groupErrorText(err(400, "filter_not_allowed")), "This filter is not allowed for rider groups.");
  assert.equal(groupErrorText(err(409, "group_in_use", ["Winter 20%"])), "Used by an active promotion: Winter 20%");
  assert.equal(groupErrorText(err(409, "built_in_group")), "A built-in group cannot be changed.");
  assert.equal(groupErrorText(err(429, "preview_rate_limited")), "Too many previews. The count updates again in a moment.");
});

test("demo build: riderGroupsDemo has the contract's 3 built-ins + 1 custom group, preview gives a number, writes behave like the server", async () => {
  const { riderGroupsDemo, DEMO_ZONES } = await import("./api/riderGroupsDemo.ts");
  const contract = JSON.parse(readFileSync(join(here, "../../../../contracts/contract.json"), "utf8")) as { riderGroups: { builtIns: Record<string, { name: string; rules: unknown[] }> } };
  const http = riderGroupsDemo();
  const list = parseGroupList(await http.json("/admin/rider-groups?country=SE"));
  assert.deepEqual(list.map((g) => g.builtInKey ?? "custom"), ["new", "loyal", "inactive", "custom", "custom"]);
  for (const g of list.slice(0, 3)) assert.deepEqual(g.rules, contract.riderGroups.builtIns[g.builtInKey!]!.rules, "one definition: the contract's rules");
  assert.equal(list[3]!.name, "Gold riders");
  assert.equal(parseGroupList(await http.json("/admin/rider-groups?country=FR")).length, 3, "a Swedish group is not listed for France");
  const preview = await http.post<{ matches: number; placesLeft: number | null }>("/admin/rider-groups/preview", { country: "SE", rules: [{ key: "rides", op: "gte", value: 3, periodDays: 30 }], maxRiders: 10 });
  assert.ok(Number.isInteger(preview.matches) && preview.matches > 0);
  assert.equal(preview.placesLeft, Math.max(0, 10 - preview.matches));
  await assert.rejects(http.post("/admin/rider-groups/preview", { country: "SE", rules: [] }), (e: unknown) => groupErrorText(e) === groupErrorText(new ApiError(400, "x", { reason: "group_too_broad" })));
  await assert.rejects(http.put("/admin/rider-groups/rgp_new", { expectedVersion: 1, name: "Mine" }), (e: unknown) => (e as ApiError).reason === "built_in_group");
  const made = await http.post<RiderGroup>("/admin/rider-groups", { name: "Uppsala", country: "SE", rules: [{ key: "zone", op: "in", value: ["zon_upps"], periodDays: 30 }], maxRiders: null });
  assert.equal(parseGroupList(await http.json("/admin/rider-groups?country=SE")).length, 6);
  await http.del(`/admin/rider-groups/${made.groupId}?expectedVersion=1`);
  assert.equal(parseGroupList(await http.json("/admin/rider-groups?country=SE")).length, 5, "archived groups leave the list");
  const settings = await http.json<{ nightlyRecountOn: boolean; version: number }>("/admin/rider-groups/settings");
  assert.equal(settings.nightlyRecountOn, false, "the nightly recount ships OFF");
  assert.ok(DEMO_ZONES.SE!.length > 0);
});

test("v0.18.213 heldByPromotions: parsed from the group's own read (counts only), one warning line each with the Promotions words; none when empty", async () => {
  const at0 = group({ groupId: "rgp_n" });
  const parsed = parseGroup({ ...at0, heldByPromotions: [{ promotionId: "prm_w", name: "Winter 20%", riders: 12 }, { promotionId: "prm_a", name: "Alpha", riders: 1 }, { promotionId: "prm_z", name: "Zero", riders: 0 }] });
  assert.deepEqual(parsed?.heldByPromotions, [{ promotionId: "prm_w", name: "Winter 20%", riders: 12 }, { promotionId: "prm_a", name: "Alpha", riders: 1 }]);
  assert.deepEqual(heldLines(parsed?.heldByPromotions), [
    "12 riders are already in promotion Winter 20%. They'll join this one when Winter 20% ends or their rides on Winter 20% are used.",
    "1 rider is already in promotion Alpha. They'll join this one when Alpha ends or their rides on Alpha are used.",
  ]);
  assert.deepEqual(heldLines(undefined), []);
  assert.equal(parseGroup(at0)?.heldByPromotions, undefined, "the list rows carry none");
  const { riderGroupsDemo } = await import("./api/riderGroupsDemo.ts");
  const http = riderGroupsDemo();
  const night = parseGroup(await http.json("/admin/rider-groups/rgp_demo_night"));
  assert.equal(heldLines(night?.heldByPromotions).length, 1);
  await assert.rejects(http.put("/admin/rider-groups/rgp_demo_night", { expectedVersion: 1, maxRiders: 5 }), (e: unknown) => (e as ApiError).reason === "group_in_use");
});

test("group_in_use without names (only another country's promotion uses it) is a closed sentence, in the three languages; with names as before", async () => {
  const load = { sv: "../../i18n/sv/c87-rider-groups.ts", fr: "../../i18n/fr/c87-rider-groups.ts" } as const;
  const words = { en: ["Used by an active promotion.", "Used by an active promotion: Winter 20%, Night 15%"], sv: ["Används av en aktiv kampanj.", "Används av en aktiv kampanj: Winter 20%, Night 15%"], fr: ["Utilisé par une promotion active.", "Utilisé par une promotion active : Winter 20%, Night 15%"] } as const;
  const err = (details: string[]) => new ApiError(409, "x", { code: "conflict", reason: "group_in_use", details } as never);
  try {
    for (const language of ["en", "sv", "fr"] as const) {
      if (language !== "en") registerDictionary(language, Object.values(await import(load[language])).find((value) => typeof value === "object") as Parameters<typeof registerDictionary>[1]);
      setLanguage(language);
      assert.deepEqual([groupErrorText(err([])), groupErrorText(err(["Winter 20%", "Night 15%"])).replace(/\u00a0/g, " ")], [...words[language]]);
    }
  } finally {
    setLanguage("en");
  }
});
