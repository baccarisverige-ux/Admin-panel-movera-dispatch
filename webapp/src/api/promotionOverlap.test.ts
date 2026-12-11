import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { ApiError } from "./httpClient.ts";
import { en } from "../i18n/en.ts";
import { fr } from "../i18n/fr.ts";
import { sv } from "../i18n/sv.ts";
import { createPromotion, editPromotion, listAllPromotions, promotionRefusalText, promotionStep, type Promotion, type PromotionInput } from "./promotions.ts";
import { createPromotionsDemo } from "./promotionsDemo.ts";
import { overlapDetails, overlapsOf, overlapsOfRefusal, parseOverlapDetails, sharedRiders, type OverlapSide } from "./promotionOverlap.ts";

/**
 * Owner hard rule (the stricter one): a rider can join a new promotion only after their current one has ended; dates
 * do not matter. The panel's fast preview, the demo store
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

test("overlap preview: every running or paused promotion of the same country (not itself) that shares riders; dates do not matter", () => {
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
    { promotionId: "F", name: "Namn F", starts: "2027-02-01", ends: "2027-02-28", riders: 3, riderIds: ["r3", "r1", "q"] },
  ]);
  const everyone = overlapsOf(side({ promotionId: "ME" }), others);
  assert.deepEqual(everyone.map((o) => [o.promotionId, o.riders, o.riderIds.length]), [["A", "all", 0], ["B", 3, 3], ["F", "all", 0], ["G", 1, 1]]);
  assert.equal(overlapsOf(side({ startsLocal: "2027-06-01T00:00", endsLocal: "2027-06-30T23:59" }), others).length, 5, "months apart: still blocked (a new promotion has no id, so ME counts too)");
  assert.deepEqual(overlapsOf(side({ startsLocal: "", endsLocal: "" }), others).map((o) => o.promotionId), ["A", "B", "F", "ME", "G"], "no dates typed yet: still blocked");
  assert.deepEqual(overlapsOf(side(), others.map((o) => ({ ...o, status: "ended" as const }))), [], "ended promotions free their riders");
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

test("drafts may be saved: create and edit are never refused for overlap; only Start is, and it goes through once the other has ended", async () => {
  const { http } = createPromotionsDemo({ seed: false, rules: ON });
  const first = await createPromotion(http, INPUT);
  const running = await promotionStep(http, first.promotionId, "start", first.version);
  // A draft with shared riders is saved (it enrols nobody), also as "everyone", also edited into the overlap.
  const second = await createPromotion(http, { ...INPUT, names: { sv: "Två", en: "Second", fr: "Deux" }, pickedRiderIds: ["rdr_7", "rdr_9"] });
  assert.equal(second.status, "draft");
  assert.equal((await createPromotion(http, { ...INPUT, audience: "everyone", pickedRiderIds: [] })).status, "draft");
  const edited = await editPromotion(http, second.promotionId, second.version, { ...INPUT, names: { sv: "Två", en: "Second", fr: "Deux" }, pickedRiderIds: ["rdr_7", "rdr_1"], startsLocal: "2027-06-01T00:00", endsLocal: "2027-06-30T23:59" });
  assert.deepEqual(edited.pickedRiderIds, ["rdr_7", "rdr_1"]);
  assert.equal((await listAllPromotions(http, "SE")).length, 3);
  // Its Start is refused (dates months apart do not matter), with the other promotion and the riders named; the draft stays.
  const error = await refusal(promotionStep(http, edited.promotionId, "start", edited.version));
  assert.deepEqual([error.status, error.reason], [409, "promotion_overlap"]);
  assert.deepEqual([...error.details], [`promotion:${first.promotionId}`, `name:${first.promotionId}:Winter`, `riders:${first.promotionId}:2`, `rider:${first.promotionId}:rdr_7`, `rider:${first.promotionId}:rdr_1`]);
  assert.deepEqual((await listAllPromotions(http, "SE")).find((p) => p.promotionId === edited.promotionId)?.status, "draft");
  // After the other promotion has ended, the same Start goes through.
  await promotionStep(http, running.promotionId, "end", running.version);
  assert.equal((await promotionStep(http, edited.promotionId, "start", edited.version)).status, "running");
  // And now the "everyone" draft cannot start while that one runs.
  const everyone = (await listAllPromotions(http, "SE")).find((p) => p.audience === "everyone")!;
  assert.equal((await refusal(promotionStep(http, everyone.promotionId, "start", everyone.version))).reason, "promotion_overlap");
});

test("Start refused: a draft whose riders are still in a promotion that has not ended cannot start, whatever the dates; ending it frees them", async () => {
  const { http } = createPromotionsDemo({ rules: ON });
  const list = await listAllPromotions(http, "SE");
  const draft = list.find((p) => p.promotionId === "P-NEWYEAR")!;
  assert.deepEqual(overlapsOf(draft, list), [{ promotionId: "P-AIRPORT", name: "Airport weeks", starts: "2026-10-20", ends: "2026-11-30", riders: 2, riderIds: ["R0002", "R0003"] }], "the Start dialog's fast preview: paused blocks, and its dates are a month earlier");
  const error = await refusal(promotionStep(http, draft.promotionId, "start", draft.version));
  assert.equal(error.reason, "promotion_overlap");
  assert.deepEqual(overlapsOfRefusal(error, list), overlapsOf(draft, list), "the server's answer shows the same panel");
  assert.equal((await listAllPromotions(http, "SE")).find((p) => p.promotionId === "P-NEWYEAR")?.status, "draft");
  // Ended: the riders are free, and the same Start goes through.
  const airport = list.find((p) => p.promotionId === "P-AIRPORT")!;
  await promotionStep(http, airport.promotionId, "end", airport.version);
  assert.equal((await promotionStep(http, draft.promotionId, "start", draft.version)).status, "running");
});

test("the seed itself keeps the rule: no two running or paused demo promotions share riders", async () => {
  const list = await listAllPromotions(createPromotionsDemo().http, "SE");
  for (const p of list.filter((x) => x.status === "running" || x.status === "paused")) assert.deepEqual(overlapsOf(p, list), [], p.promotionId);
});

test("the form warns and still saves; Start (form and list dialog) is blocked; plain words in sv / en / fr", () => {
  const key = "A rider can be in one promotion at a time. Change the riders, or end that promotion first. The draft stays saved.";
  const warning = "These riders are in another promotion. You can save this as a draft. It can start only after that promotion has ended.";
  for (const gone of ["A rider can be in one promotion at a time. Change the riders or the dates.", "While this runs, no other promotion can be saved or started in this country."]) assert.equal(Object.hasOwn(en, gone), false, gone);
  assert.equal(promotionRefusalText({ status: 409, reason: "promotion_overlap" }), key);
  assert.equal((sv as Record<string, string>)[key], "En resenär kan bara vara med i en kampanj åt gången. Ändra resenärerna, eller avsluta den kampanjen först. Utkastet är sparat.");
  assert.equal((fr as Record<string, string>)[key], "Un passager ne peut être que dans une promotion à la fois. Changez les passagers, ou terminez d'abord cette promotion. Le brouillon reste enregistré.");
  for (const k of [key, warning, "While this runs, no other promotion can be started in this country.", "all riders are in both", "1 rider is in both", "{0} riders are in both"]) assert.ok(Object.hasOwn(en, k) && (sv as Record<string, string>)[k] !== k && (fr as Record<string, string>)[k] !== k, k);
  const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
  const form = read("../riders/promotionForm/PromotionForm.tsx");
  assert.match(form, /const canSave = !ended && !busy && \(promoCan/, "Save stays enabled: the overlap is a warning in the form");
  assert.match(form, /const canStart = status === "draft" && !busy && clash\.length === 0 &&/, "Start stays blocked while the overlap shows");
  assert.match(form, /<OverlapPanel overlaps=\{overlaps\} riders=\{riders\} onOpen=\{onOpenPromotion\} mode="warning" \/>/);
  assert.match(form, /step === "who" \|\| step === "review" \|\|/, "shown on Who and Review");
  assert.doesNotMatch(form, /step === "dates" \|\| step === "review"/, "not on Dates: changing dates does not fix it");
  assert.match(read("../riders/promotionForm/Steps.tsx"), /who\.kind === "everyone" \? <p className="pf-note" data-testid="promotion-everyone-blocks">/);
  const dialog = read("../riders/promotions/PromotionActionDialog.tsx");
  assert.match(dialog, /const blocked = action === "start" && overlaps\.length > 0;/);
  assert.match(dialog, /disabled=\{busy \|\| blocked\}/);
  assert.match(dialog, /mode="refused"/);
  assert.match(dialog, /action === "start" && promotion\.audience === "everyone" \? <p className="pf-note" data-testid="promotion-everyone-blocks">/);
  const tab = read("../riders/promotions/PromotionsTab.tsx");
  assert.match(tab, /setServerOverlaps\(overlapsOfRefusal\(error, promotions \?\? \[\], currentLanguage\(\)\) \?\? \[\]\)/, "a 409 from save, Start in the form or Start on the list is parsed and shown");
  assert.match(read("../riders/promotionForm/OverlapPanel.tsx"), /onClick=\{\(\) => onOpen\(o\.promotionId\)\}/, "the other promotion's name opens it");
});
