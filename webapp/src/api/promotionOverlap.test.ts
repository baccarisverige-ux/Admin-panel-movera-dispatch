import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { en } from "../i18n/en.ts";
import { fr } from "../i18n/fr.ts";
import { sv } from "../i18n/sv.ts";
import { createPromotion, editPromotion, listAllPromotions, promotionRefusalText, promotionStep, readPromotionResults, type Promotion, type PromotionInput } from "./promotions.ts";
import * as promotions from "./promotions.ts";
import { createPromotionsDemo } from "./promotionsDemo.ts";
import { heldOfAnswer, heldRidersPath, overlapsOf, readHeldRiders, sameAudience, sharedRiders, type OverlapSide } from "./promotionOverlap.ts";

/**
 * Owner rule: a rider is never in two promotions at once. A second promotion that shares riders can be saved AND
 * started; the riders held by the first stay on it and move to the second when the first ends (if the second is
 * running and they are in its audience). The admin sees a warning, never a block.
 */
const side = (over: Partial<OverlapSide> = {}): OverlapSide => ({ country: "SE", audience: "everyone", ...over });
const other = (id: string, over: Partial<Promotion> = {}): Promotion => ({
  promotionId: id, country: "SE", names: { en: `Name ${id}`, sv: `Namn ${id}` }, audience: "everyone", groupId: null, pickedRiderIds: [], startsLocal: "2026-12-01T00:00", endsLocal: "2026-12-31T23:59", status: "running", ...over,
} as Promotion);
const INPUT: PromotionInput = {
  country: "SE", currency: "SEK", timeZone: "Europe/Stockholm", names: { sv: "Vinter", en: "Winter", fr: "Hiver" }, texts: { sv: "20 %", en: "20% off", fr: "20 %" },
  audience: "picked", pickedRiderIds: ["rdr_1", "rdr_7"], percentOff: 20, capMinor: 4_000, ridesPerRider: 2, budgetMinor: 5_000_000, startsLocal: "2026-12-10T00:00", endsLocal: "2026-12-20T23:59", cardId: "pcd_placeholder",
};
const SECOND = { sv: "Två", en: "Second", fr: "Deux" };
const ON = { SE: { promotions: { enabled: true }, moveraCredit: { enabled: true } } };

test("held-riders path and answer: GET /admin/promotions/{id}/held-riders, read into one line per other promotion (count or all, at most 20 ids)", async () => {
  assert.equal(heldRidersPath("prm A/1"), "/admin/promotions/prm%20A%2F1/held-riders");
  assert.equal(promotions.heldRidersPath, heldRidersPath, "the call is on the promotions API too");
  const asked: string[] = [];
  const answer = { promotionId: "prm_B", heldBy: [{ promotionId: "prm_A", name: "Alpha", riders: 2, riderIds: ["r1", "r2"] }] };
  assert.deepEqual(await readHeldRiders({ json: async <T,>(path: string) => { asked.push(path); return answer as T; } }, "prm_B"), answer);
  assert.deepEqual(asked, ["/admin/promotions/prm_B/held-riders"]);
  assert.deepEqual(heldOfAnswer(answer), [{ promotionId: "prm_A", name: "Alpha", riders: 2, riderIds: ["r1", "r2"] }]);
  const many = Array.from({ length: 30 }, (_, i) => `r${i}`);
  assert.deepEqual(heldOfAnswer({ promotionId: "x", heldBy: [
    { promotionId: "A", name: "", riders: "all", riderIds: [] },
    { promotionId: "B", name: "Beta", riders: 30, riderIds: many },
    { promotionId: "C", name: "Gamma", riders: 0, riderIds: [] },
  ] }), [
    { promotionId: "A", name: "A", riders: "all", riderIds: [] },
    { promotionId: "B", name: "Beta", riders: 30, riderIds: many.slice(0, 20) },
  ], "no name: the id; nobody held: left out");
  assert.deepEqual(heldOfAnswer(null), []);
  assert.deepEqual(heldOfAnswer({ promotionId: "x", heldBy: [] }), []);
});

test("shared riders: everyone meets anything; picked meets picked by shared ids; a group's members are the server's to know", () => {
  const picked = (...ids: string[]) => side({ audience: "picked", pickedRiderIds: ids });
  assert.equal(sharedRiders(side(), side()), "all");
  assert.deepEqual(sharedRiders(side(), picked("a", "b")), ["a", "b"]);
  assert.deepEqual(sharedRiders(picked("a", "b", "c"), picked("c", "x", "a")), ["a", "c"]);
  assert.deepEqual(sharedRiders(picked("a"), picked("b")), []);
  assert.equal(sharedRiders(side({ audience: "group", groupId: "g1" }), side({ audience: "group", groupId: "g1" })), "all");
  assert.equal(sharedRiders(side({ audience: "group", groupId: "g1" }), picked("a")), null, "left to the server");
  assert.equal(sameAudience(picked("a", "b"), picked("b", "a")), true);
  assert.equal(sameAudience(picked("a", "b"), picked("a")), false);
  assert.equal(sameAudience(side({ audience: "group", groupId: "g1" }), side({ audience: "group", groupId: "g2" })), false);
});

test("preview for an unsaved form: running or paused promotions of the same country that share riders; dates ignored", () => {
  const others = [
    other("A"),
    other("B", { audience: "picked", pickedRiderIds: ["r1", "r2", "r3"], status: "paused" }),
    other("C", { status: "draft" }),
    other("D", { status: "ended" }),
    other("E", { country: "FR" }),
    other("F", { startsLocal: "2027-02-01T00:00", endsLocal: "2027-02-28T23:59" }),
    other("G", { audience: "picked", pickedRiderIds: ["zz"] }),
  ];
  assert.deepEqual(overlapsOf(side({ audience: "picked", pickedRiderIds: ["r3", "r1", "q"] }), others, "sv"), [
    { promotionId: "A", name: "Namn A", riders: 3, riderIds: ["r3", "r1", "q"] },
    { promotionId: "B", name: "Namn B", riders: 2, riderIds: ["r3", "r1"] },
    { promotionId: "F", name: "Namn F", riders: 3, riderIds: ["r3", "r1", "q"] },
  ]);
  assert.deepEqual(overlapsOf(side({ promotionId: "A" }), others).map((o) => [o.promotionId, o.riders]), [["B", 3], ["F", "all"], ["G", 1]], "not itself");
  assert.deepEqual(overlapsOf(side(), others.map((o) => ({ ...o, status: "ended" as const }))), [], "ended promotions hold nobody");
});

test("only OLDER promotions are listed (Fable finding 1): the preview and the demo's held-riders never say it the wrong way round", async () => {
  const at = (id: string, createdAt: string) => other(id, { audience: "picked", pickedRiderIds: ["r1"], createdAt });
  const others = [at("A", "2026-12-01T00:00:00.000Z"), at("B", "2026-12-05T00:00:00.000Z"), at("C", "2026-12-09T00:00:00.000Z"), at("B0", "2026-12-05T00:00:00.000Z")];
  const me = side({ promotionId: "B1", audience: "picked", pickedRiderIds: ["r1"], createdAt: "2026-12-05T00:00:00.000Z" });
  assert.deepEqual(overlapsOf(me, others).map((o) => o.promotionId), ["A", "B", "B0"], "created before it (the same time: the smaller id); C is newer");
  assert.deepEqual(overlapsOf({ ...me, promotionId: null, createdAt: null }, others).map((o) => o.promotionId), ["A", "B", "C", "B0"], "not saved yet: newer than all");
  // Demo: Newer starts first and holds r1; Older (created first) starts after. Older is never told Newer holds its rider.
  const demo = createPromotionsDemo({ seed: false, rules: ON });
  const older = await createPromotion(demo.http, { ...INPUT, names: { sv: "Äldre", en: "Older", fr: "Ancienne" }, pickedRiderIds: ["r1"] });
  const newer = await createPromotion(demo.http, { ...INPUT, names: SECOND, pickedRiderIds: ["r1"] });
  await promotionStep(demo.http, newer.promotionId, "start", newer.version);
  await promotionStep(demo.http, older.promotionId, "start", older.version);
  assert.equal(demo.enrolledIn("r1"), newer.promotionId);
  assert.deepEqual(heldOfAnswer(await readHeldRiders(demo.http, older.promotionId)), [], "the older one: no line");
  assert.deepEqual(heldOfAnswer(await readHeldRiders(demo.http, newer.promotionId)), [], "the newer one holds its own rider");
  // Newer ends: the oldest running promotion with r1 takes him.
  const running = (await listAllPromotions(demo.http, "SE")).find((p) => p.promotionId === newer.promotionId)!;
  await promotionStep(demo.http, newer.promotionId, "end", running.version);
  assert.equal(demo.enrolledIn("r1"), older.promotionId);
});

test("demo: a second promotion sharing a rider saves AND starts; the shared rider stays held; after End it is in the second", async () => {
  const demo = createPromotionsDemo({ seed: false, rules: ON });
  const { http } = demo;
  const first = await createPromotion(http, INPUT);
  const running = await promotionStep(http, first.promotionId, "start", first.version);
  assert.equal(demo.enrolledIn("rdr_7"), first.promotionId);
  // Saved and edited (never refused), then started: rdr_9 is free and joins; rdr_7 stays in the first.
  const second = await createPromotion(http, { ...INPUT, names: SECOND, pickedRiderIds: ["rdr_7", "rdr_9"] });
  const edited = await editPromotion(http, second.promotionId, second.version, { ...INPUT, names: SECOND, pickedRiderIds: ["rdr_7", "rdr_9"], startsLocal: "2027-06-01T00:00", endsLocal: "2027-06-30T23:59" });
  assert.deepEqual(await readHeldRiders(http, edited.promotionId), { promotionId: edited.promotionId, heldBy: [{ promotionId: first.promotionId, name: "Winter", riders: 1, riderIds: ["rdr_7"] }] }, "a draft: who holds its riders now");
  const started = await promotionStep(http, edited.promotionId, "start", edited.version);
  assert.equal(started.status, "running");
  assert.deepEqual([demo.enrolledIn("rdr_7"), demo.enrolledIn("rdr_9"), demo.enrolledIn("rdr_1")], [first.promotionId, second.promotionId, first.promotionId], "never in two at once");
  assert.deepEqual(heldOfAnswer(await readHeldRiders(http, second.promotionId)), [{ promotionId: first.promotionId, name: "Winter", riders: 1, riderIds: ["rdr_7"] }]);
  assert.deepEqual(heldOfAnswer(await readHeldRiders(http, first.promotionId)), [], "the first holds its own riders");
  assert.equal((await readPromotionResults(http, second.promotionId)).ridersWaiting, 1);
  // The first ends: rdr_7 moves to the second (running, in its audience); rdr_1 is in no other audience and is free.
  await promotionStep(http, running.promotionId, "end", running.version);
  assert.deepEqual([demo.enrolledIn("rdr_7"), demo.enrolledIn("rdr_9"), demo.enrolledIn("rdr_1")], [second.promotionId, second.promotionId, null]);
  assert.deepEqual(heldOfAnswer(await readHeldRiders(http, second.promotionId)), []);
  const results = await readPromotionResults(http, second.promotionId);
  assert.deepEqual([results.ridersReached, results.ridersWaiting], [2, 0]);
});

test("demo: on End a rider moves only to a RUNNING promotion (not a paused one, not a draft); everyone holds the rest", async () => {
  const demo = createPromotionsDemo({ seed: false, rules: ON });
  const { http } = demo;
  const start = async (input: PromotionInput) => { const p = await createPromotion(http, input); return promotionStep(http, p.promotionId, "start", p.version); };
  const a = await start({ ...INPUT, pickedRiderIds: ["r1"] });
  const paused = await start({ ...INPUT, names: SECOND, pickedRiderIds: ["r1"] });
  await promotionStep(http, paused.promotionId, "pause", paused.version);
  const everyone = await start({ ...INPUT, names: { sv: "Alla", en: "All", fr: "Tous" }, audience: "everyone", pickedRiderIds: [] });
  await createPromotion(http, { ...INPUT, pickedRiderIds: ["r1"] });
  assert.equal(demo.enrolledIn("r1"), a.promotionId);
  assert.equal(demo.enrolledIn("someone-else"), everyone.promotionId, "everyone holds every rider nobody else holds");
  assert.deepEqual(heldOfAnswer(await readHeldRiders(http, everyone.promotionId)), [{ promotionId: a.promotionId, name: "Winter", riders: 1, riderIds: ["r1"] }]);
  await promotionStep(http, a.promotionId, "end", a.version);
  assert.equal(demo.enrolledIn("r1"), everyone.promotionId, "the paused one is skipped; the running everyone takes the rider");
});

test("seed: New Year rides shares two riders with Airport weeks (paused); it starts, they stay, and join when Airport weeks ends", async () => {
  const demo = createPromotionsDemo({ rules: ON });
  const list = await listAllPromotions(demo.http, "SE");
  const draft = list.find((p) => p.promotionId === "P-NEWYEAR")!;
  const answer = heldOfAnswer(await readHeldRiders(demo.http, draft.promotionId));
  assert.deepEqual(answer, [{ promotionId: "P-AIRPORT", name: "Airport weeks", riders: 2, riderIds: ["R0002", "R0003"] }]);
  assert.deepEqual(overlapsOf(draft, list), answer, "the preview agrees with the server");
  const started = await promotionStep(demo.http, draft.promotionId, "start", draft.version);
  assert.equal(started.status, "running");
  assert.equal(demo.enrolledIn("R0002"), "P-AIRPORT");
  const airport = list.find((p) => p.promotionId === "P-AIRPORT")!;
  await promotionStep(demo.http, airport.promotionId, "end", airport.version);
  assert.deepEqual([demo.enrolledIn("R0002"), demo.enrolledIn("R0003"), demo.enrolledIn("R0009")], ["P-NEWYEAR", "P-NEWYEAR", null]);
});

test("the form and the Start dialog warn and never block; no refusal text; plain words in sv / en / fr", () => {
  const keys = [
    "A rider is in one promotion at a time. You can still save and start this one.",
    "All riders shared with promotion {0} are already in it. They'll join this one when {0} ends or their rides on {0} are used.",
    "1 rider is already in promotion {0}. They'll join this one when {0} ends or their rides on {0} are used.",
    "{0} riders are already in promotion {1}. They'll join this one when {1} ends or their rides on {1} are used.",
  ];
  for (const k of keys) assert.ok(Object.hasOwn(en, k) && (sv as Record<string, string>)[k] !== k && (fr as Record<string, string>)[k] !== k, k);
  for (const gone of [
    "A rider can be in one promotion at a time. Change the riders, or end that promotion first. The draft stays saved.",
    "While this runs, no other promotion can be started in this country.",
    "These riders are in another promotion. You can save this as a draft. It can start only after that promotion has ended.",
  ]) assert.equal(Object.hasOwn(en, gone), false, gone);
  assert.equal(promotionRefusalText({ status: 409, reason: "promotion_overlap" }), en["That did not work. Try again."], "no refusal of its own any more");
  const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
  const form = read("../riders/promotionForm/PromotionForm.tsx");
  assert.match(form, /const canSave = !ended && !busy && \(promoCan/, "Save is not gated on held riders");
  assert.match(form, /const canStart = status === "draft" && !busy && promoCan\(role, "start"\) && start\.length === 0;/, "Start is not gated on held riders");
  assert.match(form, /step === "who" \|\| step === "review" \? heldPanel : null/, "the warning shows on Who and Review");
  for (const file of ["../riders/promotionForm/Steps.tsx", "../riders/promotionForm/ReviewStep.tsx", "../riders/promotions/PromotionActionDialog.tsx"]) assert.doesNotMatch(read(file), /no other promotion can be started|promotion-everyone-blocks/, file);
  const dialog = read("../riders/promotions/PromotionActionDialog.tsx");
  assert.match(dialog, /action === "start" \? <OverlapPanel overlaps=\{held\}/);
  assert.doesNotMatch(dialog, /blocked/, "Start stays enabled");
  const panel = read("../riders/promotionForm/OverlapPanel.tsx");
  assert.match(panel, /data-testid="promotion-held-riders"/);
  assert.match(panel, /role="note"/, "a warning, not an alert");
  assert.match(panel, /tr\("Open \{0\}", \[o\.name\]\)/);
  const tab = read("../riders/promotions/PromotionsTab.tsx");
  assert.match(tab, /readHeldRiders\(http, id\)/, "a saved promotion asks the server");
  assert.match(tab, /sameAudience\(side, promotion\) \? held\.lines : overlapsOf\(/, "a new promotion or a changed audience uses the preview");
  assert.doesNotMatch(tab, /overlapsOfRefusal|serverOverlaps/);
});
