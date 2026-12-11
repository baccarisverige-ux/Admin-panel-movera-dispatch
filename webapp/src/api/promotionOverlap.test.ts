import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { ApiError } from "./httpClient.ts";
import { en } from "../i18n/en.ts";
import { fr } from "../i18n/fr.ts";
import { sv } from "../i18n/sv.ts";
import { createPromotion, editPromotion, listAllPromotions, promotionRefusalText, promotionStep, type Promotion, type PromotionInput } from "./promotions.ts";
import { createPromotionsDemo } from "./promotionsDemo.ts";
import { datesIntersect, overlapDetails, overlapsOf, overlapsOfRefusal, parseOverlapDetails, sharedRiders, type OverlapSide } from "./promotionOverlap.ts";

/**
 * Owner hard rule: a rider can never be in two promotions at the same time. The panel's fast preview, the demo store
 * (same rule as the server: 409 promotion_overlap with details) and the reader of the server's details.
 */
const side = (over: Partial<OverlapSide> = {}): OverlapSide => ({ country: "SE", audience: "everyone", startsLocal: "2026-12-10T00:00", endsLocal: "2026-12-20T23:59", ...over });
const other = (id: string, over: Partial<Promotion> = {}): Promotion => ({
  promotionId: id, country: "SE", names: { en: `Name ${id}`, sv: `Namn ${id}` }, audience: "everyone", groupId: null, pickedRiderIds: [], startsLocal: "2026-12-01T00:00", endsLocal: "2026-12-31T23:59", status: "running", ...over,
} as Promotion);
const INPUT: PromotionInput = {
  country: "SE", currency: "SEK", timeZone: "Europe/Stockholm", names: { sv: "Vinter", en: "Winter", fr: "Hiver" }, texts: { sv: "20 %", en: "20% off", fr: "20 %" },
  audience: "picked", pickedRiderIds: ["rdr_1", "rdr_7"], percentOff: 20, capMinor: 4_000, ridesPerRider: 2, budgetMinor: 5_000_000, startsLocal: "2026-12-10T00:00", endsLocal: "2026-12-20T23:59", cardId: "pcd_placeholder",
};
const ON = { SE: { promotions: { enabled: true }, moveraCredit: { enabled: true } } };
const refusal = async (work: Promise<unknown>): Promise<ApiError> => {
  try { await work; } catch (error) { assert.ok(error instanceof ApiError); return error; }
  throw new Error("expected a refusal");
};

test("shared riders: everyone meets anything; picked meets picked by shared ids; a group's members are the server's to know", () => {
  const picked = (...ids: string[]) => side({ audience: "picked", pickedRiderIds: ids });
  assert.equal(sharedRiders(side(), side()), "all");
  assert.deepEqual(sharedRiders(side(), picked("a", "b")), ["a", "b"]);
  assert.deepEqual(sharedRiders(picked("a", "b"), side()), ["a", "b"]);
  assert.deepEqual(sharedRiders(picked("a", "b", "c"), picked("c", "x", "a")), ["a", "c"]);
  assert.deepEqual(sharedRiders(picked("a"), picked("b")), []);
  assert.equal(sharedRiders(side({ audience: "group", groupId: "g1" }), side()), "all");
  assert.equal(sharedRiders(side({ audience: "group", groupId: "g1" }), side({ audience: "group", groupId: "g1" })), "all");
  assert.equal(sharedRiders(side({ audience: "group", groupId: "g1" }), side({ audience: "group", groupId: "g2" })), null, "left to the server");
  assert.equal(sharedRiders(side({ audience: "group", groupId: "g1" }), picked("a")), null, "left to the server");
});

test("dates: both ends count; no dates yet = no overlap yet", () => {
  assert.equal(datesIntersect(side(), side({ startsLocal: "2026-12-20T23:59", endsLocal: "2026-12-25T00:00" })), true);
  assert.equal(datesIntersect(side(), side({ startsLocal: "2026-12-21T00:00", endsLocal: "2026-12-25T00:00" })), false);
  assert.equal(datesIntersect(side(), side({ startsLocal: "2026-11-01T00:00", endsLocal: "2026-12-09T23:59" })), false);
  assert.equal(datesIntersect(side({ endsLocal: "" }), side()), false);
});

test("overlap preview: only running or paused promotions of the same country, not itself, with shared riders and dates", () => {
  const others = [
    other("A"),
    other("B", { audience: "picked", pickedRiderIds: ["r1", "r2", "r3"], status: "paused" }),
    other("C", { status: "draft" }),
    other("D", { status: "ended" }),
    other("E", { country: "FR" }),
    other("F", { startsLocal: "2027-02-01T00:00", endsLocal: "2027-02-28T23:59" }),
    other("ME"),
    other("G", { audience: "picked", pickedRiderIds: ["zz"] }),
  ];
  assert.deepEqual(overlapsOf(side({ promotionId: "ME", audience: "picked", pickedRiderIds: ["r3", "r1", "q"] }), others, "sv"), [
    { promotionId: "A", name: "Namn A", starts: "2026-12-01", ends: "2026-12-31", riders: 2 + 1, riderIds: ["r3", "r1", "q"] },
    { promotionId: "B", name: "Namn B", starts: "2026-12-01", ends: "2026-12-31", riders: 2, riderIds: ["r3", "r1"] },
  ]);
  const everyone = overlapsOf(side({ promotionId: "ME" }), others);
  assert.deepEqual(everyone.map((o) => [o.promotionId, o.riders, o.riderIds.length]), [["A", "all", 0], ["B", 3, 3], ["G", 1, 1]]);
  assert.deepEqual(overlapsOf(side({ startsLocal: "2027-03-01T00:00", endsLocal: "2027-03-31T23:59" }), others), []);
  const many = overlapsOf(side(), [other("H", { audience: "picked", pickedRiderIds: Array.from({ length: 30 }, (_, i) => `r${i}`) })]);
  assert.deepEqual([many[0]!.riders, many[0]!.riderIds.length], [30, 20], "at most 20 ids are listed");
});

test("409 parsing: the server's details become the same rows (name with a colon, count or all, up to 20 riders)", () => {
  assert.deepEqual(parseOverlapDetails(["promotion:prm_A", "name:prm_A:Alpha", "riders:prm_A:1", "rider:prm_A:rdr_7"]), [
    { promotionId: "prm_A", name: "Alpha", starts: "", ends: "", riders: 1, riderIds: ["rdr_7"] },
  ]);
  const known = [other("prm_B", { names: { en: "Beta" }, startsLocal: "2026-12-05T08:00", endsLocal: "2026-12-06T08:00" })];
  assert.deepEqual(parseOverlapDetails(["promotion:prm_A", "name:prm_A:Winter: part 2", "riders:prm_A:all", "promotion:prm_B", "riders:prm_B:2", "rider:prm_B:r1", "rider:prm_B:r2", "rider:prm_X:lost", "junk"], known), [
    { promotionId: "prm_A", name: "Winter: part 2", starts: "", ends: "", riders: "all", riderIds: [] },
    { promotionId: "prm_B", name: "Beta", starts: "2026-12-05", ends: "2026-12-06", riders: 2, riderIds: ["r1", "r2"] },
  ]);
  assert.deepEqual(parseOverlapDetails(undefined), []);
  const built = overlapsOf(side({ audience: "picked", pickedRiderIds: ["r1"] }), [other("A")]);
  assert.deepEqual(parseOverlapDetails(overlapDetails(built), [other("A")]), built, "details written by the demo store read back the same");
  assert.equal(overlapsOfRefusal({ status: 409, reason: "budget_used" }), null);
  assert.deepEqual(overlapsOfRefusal(new ApiError(409, "x", { reason: "promotion_overlap", details: ["promotion:p1", "riders:p1:all"] }))?.map((o) => [o.promotionId, o.riders]), [["p1", "all"]]);
});

test("blocked save: the demo store refuses create and edit that would put a rider in two promotions, and saves nothing", async () => {
  const { http } = createPromotionsDemo({ seed: false, rules: ON });
  const first = await createPromotion(http, INPUT);
  await promotionStep(http, first.promotionId, "start", first.version);
  const error = await refusal(createPromotion(http, { ...INPUT, names: { en: "Second" }, pickedRiderIds: ["rdr_7", "rdr_9"] }));
  assert.deepEqual([error.status, error.reason], [409, "promotion_overlap"]);
  assert.deepEqual([...error.details], [`promotion:${first.promotionId}`, `name:${first.promotionId}:Winter`, `riders:${first.promotionId}:1`, `rider:${first.promotionId}:rdr_7`]);
  assert.equal((await listAllPromotions(http, "SE")).length, 1, "nothing was saved");
  assert.equal((await refusal(createPromotion(http, { ...INPUT, audience: "everyone", pickedRiderIds: [] }))).details.includes(`riders:${first.promotionId}:2`), true, "everyone meets the picked riders");
  // Other riders, or other dates, are fine; then an edit into the overlap is refused and the draft stays as it was.
  const ok = await createPromotion(http, { ...INPUT, pickedRiderIds: ["rdr_9"] });
  const later = await createPromotion(http, { ...INPUT, startsLocal: "2026-12-21T00:00", endsLocal: "2026-12-31T23:59" });
  assert.equal((await refusal(editPromotion(http, ok.promotionId, ok.version, { ...INPUT, pickedRiderIds: ["rdr_9", "rdr_1"] }))).reason, "promotion_overlap");
  assert.equal((await refusal(editPromotion(http, later.promotionId, later.version, { ...INPUT, startsLocal: "2026-12-20T00:00", endsLocal: "2026-12-31T23:59" }))).reason, "promotion_overlap");
  assert.deepEqual((await listAllPromotions(http, "SE")).find((p) => p.promotionId === ok.promotionId)?.pickedRiderIds, ["rdr_9"]);
  // Two drafts may share riders and dates: only a running or paused promotion blocks.
  const fresh = createPromotionsDemo({ seed: false, rules: ON }).http;
  await createPromotion(fresh, INPUT);
  await createPromotion(fresh, INPUT);
});

test("Start refused: a draft made earlier that now shares riders and dates with a running promotion cannot start", async () => {
  const { http } = createPromotionsDemo({ rules: ON });
  const list = await listAllPromotions(http, "SE");
  const draft = list.find((p) => p.promotionId === "P-NEWYEAR")!;
  assert.deepEqual(overlapsOf(draft, list), [{ promotionId: "P-WINTER", name: "Winter welcome", starts: "2026-12-01", ends: "2027-01-15", riders: 2, riderIds: ["R0002", "R0003"] }], "the Start dialog's fast preview");
  const error = await refusal(promotionStep(http, draft.promotionId, "start", draft.version));
  assert.equal(error.reason, "promotion_overlap");
  assert.deepEqual(overlapsOfRefusal(error, list), overlapsOf(draft, list), "the server's answer shows the same panel");
  assert.equal((await listAllPromotions(http, "SE")).find((p) => p.promotionId === "P-NEWYEAR")?.status, "draft");
  // A paused promotion blocks too; an ended one does not.
  const winter = list.find((p) => p.promotionId === "P-WINTER")!;
  const paused = await promotionStep(http, winter.promotionId, "pause", winter.version);
  assert.equal((await refusal(promotionStep(http, draft.promotionId, "start", draft.version))).reason, "promotion_overlap");
  await promotionStep(http, paused.promotionId, "end", paused.version);
  assert.equal((await promotionStep(http, draft.promotionId, "start", draft.version)).status, "running");
});

test("the seed itself keeps the rule: no two running or paused demo promotions share riders and dates", async () => {
  const list = await listAllPromotions(createPromotionsDemo().http, "SE");
  for (const p of list.filter((x) => x.status === "running" || x.status === "paused")) assert.deepEqual(overlapsOf(p, list), [], p.promotionId);
});

test("the form and the Start dialog block on the overlap and say it in plain words (sv / en / fr)", () => {
  const key = "A rider can be in one promotion at a time. Change the riders or the dates.";
  assert.equal(promotionRefusalText({ status: 409, reason: "promotion_overlap" }), key);
  assert.equal((sv as Record<string, string>)[key], "En resenär kan bara vara med i en kampanj åt gången. Ändra resenärerna eller datumen.");
  assert.equal((fr as Record<string, string>)[key], "Un passager ne peut être que dans une promotion à la fois. Changez les passagers ou les dates.");
  for (const k of [key, "all riders are in both", "1 rider is in both", "{0} riders are in both"]) assert.ok(Object.hasOwn(en, k) && (sv as Record<string, string>)[k] !== k && (fr as Record<string, string>)[k] !== k, k);
  const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
  const form = read("../riders/promotionForm/PromotionForm.tsx");
  assert.match(form, /const canSave = !ended && !busy && clash\.length === 0 &&/, "Save is disabled while the overlap shows");
  assert.match(form, /const canStart = status === "draft" && !busy && clash\.length === 0 &&/, "Start too");
  assert.match(form, /step === "who" \|\| step === "dates" \|\| step === "review"/, "shown on Who, Dates and Review");
  const dialog = read("../riders/promotions/PromotionActionDialog.tsx");
  assert.match(dialog, /const blocked = action === "start" && overlaps\.length > 0;/);
  assert.match(dialog, /disabled=\{busy \|\| blocked\}/);
  const tab = read("../riders/promotions/PromotionsTab.tsx");
  assert.match(tab, /setServerOverlaps\(overlapsOfRefusal\(error, promotions \?\? \[\], currentLanguage\(\)\) \?\? \[\]\)/, "a 409 from save, Start in the form or Start on the list is parsed and shown");
  assert.match(read("../riders/promotionForm/OverlapPanel.tsx"), /onClick=\{\(\) => onOpen\(o\.promotionId\)\}/, "the other promotion's name opens it");
});
