import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { en } from "../../i18n/en.ts";
import { fr } from "../../i18n/fr.ts";
import { sv } from "../../i18n/sv.ts";
import { FORM_STEPS, LOOK_DEFAULTS, newPromotionDraft, saveProblems, startProblems, type PromotionDraft } from "./model.ts";
import { sampleDiscountMinor, worstCaseCost } from "./WorstCaseCost.ts";
import { contrastRatio, textColourOn } from "./contrast.ts";
import { promoRoleOf, promoCan, auditEntry } from "./roles.ts";
import { promotionsEnabledIn, withPromotionsEnabled, PROMOTIONS_SETTING_ID } from "./countrySetting.ts";
import { codeProblems, voucherUsesProblems } from "./voucher.ts";
import { designProblems } from "./designs.ts";
import { FIXTURE_GROUPS, FIXTURE_RESULTS } from "./fixtures.ts";
import { resultsRows } from "./results.ts";

/**
 * Lane B job 2 (PROMOTIONS-STEPS-S2 a3 + a3v, contract 0.18.213 draft): the admin promotion form, on fixtures, NOT
 * mounted. Owner rules P5-P7, P11-P14. Rule 36: these fail on main (the modules do not exist there).
 */

const filled = (over: Partial<PromotionDraft> = {}): PromotionDraft => ({
  ...newPromotionDraft("SE"),
  name: { en: "Winter welcome", sv: "Vintervälkomst", fr: "Bienvenue d'hiver" },
  riderText: { en: "20% off your first 2 rides", sv: "20 % rabatt på dina 2 första resor", fr: "20 % sur vos 2 premières courses" },
  who: { kind: "group", groupId: "g-new" },
  discount: { percent: 20, maxPerRideMinor: 4_000, minFareMinor: 0, rideTypes: ["movera", "comfort"] },
  limits: { ridesPerRider: 2, totalBudgetMinor: 5_000_000, maxRiders: null, minDistanceKm: 1 },
  dates: { start: "2026-12-15", end: "2027-01-15" },
  cardId: "pcd_placeholder",
  ...over,
});

test("steps_order: Name, Who, Discount, Limits, Dates, Look, Home card (owner addition), Code, Home screen, then Review", () => {
  assert.deepEqual(FORM_STEPS.map((s) => s.id), ["name", "who", "discount", "limits", "dates", "look", "card", "code", "home", "review"]);
  assert.deepEqual(FORM_STEPS.map((s) => s.label), ["Name", "Who", "Discount", "Limits", "Dates", "Look", "Home card", "Code", "Home screen", "Review"]);
  assert.deepEqual(FORM_STEPS.slice(0, 9).map((s) => s.number), [1, 2, 3, 4, 5, 6, 7, 8, 9]);
});

test("review_worst_case_cost: riders x rides x cap, capped by the budget (mockup: 1 240 x 2 x 40 kr = 99 200 kr, budget 50 000 kr)", () => {
  const cost = worstCaseCost(filled(), FIXTURE_GROUPS);
  assert.equal(cost.reach, 1_240);
  assert.equal(cost.uncappedMinor, 9_920_000);
  assert.equal(cost.worstMinor, 5_000_000);
  assert.equal(cost.cappedByBudget, true);
  // Max riders and total voucher uses lower the reach / rides.
  const fewer = worstCaseCost(filled({ limits: { ridesPerRider: 2, totalBudgetMinor: 50_000_000, maxRiders: 100, minDistanceKm: 1 } }), FIXTURE_GROUPS);
  assert.deepEqual([fewer.reach, fewer.worstMinor, fewer.cappedByBudget], [100, 800_000, false]);
  const uses = worstCaseCost(filled({ code: { type: "shared", code: "WINTER20", perRider: 1, total: 50 }, limits: { ridesPerRider: 2, totalBudgetMinor: 50_000_000, maxRiders: null, minDistanceKm: 1 } }), FIXTURE_GROUPS);
  assert.equal(uses.worstMinor, 50 * 4_000);
  // Everyone: the reach is not known, the budget is the worst case.
  const everyone = worstCaseCost(filled({ who: { kind: "everyone" } }), FIXTURE_GROUPS);
  assert.deepEqual([everyone.reach, everyone.worstMinor, everyone.cappedByBudget], [null, 5_000_000, true]);
});

test("home_card_required: a promotion cannot be saved without its Home card", () => {
  assert.deepEqual(saveProblems(filled({ cardId: null })).map((p) => p.field), ["card.cardId"]);
  assert.deepEqual(saveProblems(filled()), []);
});
test("never_from_own_pocket: max discount per ride is required; the discount is min(percent x fare, max per ride, commission)", () => {
  const d = (over: Partial<PromotionDraft["discount"]> = {}) => ({ percent: 20, maxPerRideMinor: 4_000, minFareMinor: 0, rideTypes: ["movera"], ...over });
  assert.equal(sampleDiscountMinor(d(), 18_900), 3_780, "20% of 189 kr is under the 40 kr max");
  assert.equal(sampleDiscountMinor(d({ percent: 50 }), 18_900), 4_000, "never above the max per ride");
  assert.equal(sampleDiscountMinor(d({ percent: 50 }), 18_900, 2_500), 2_500, "never above Movera's commission on the ride");
  assert.equal(sampleDiscountMinor(d({ maxPerRideMinor: null }), 18_900), 0, "no discount shown until the required max is typed");
  assert.equal(sampleDiscountMinor(d({ maxPerRideMinor: 0 }), 18_900), 0);
  assert.equal(sampleDiscountMinor(d({ minFareMinor: 20_000 }), 18_900), 0, "under the min fare");
  for (const cap of [null, 0, -5, 1.5]) {
    const problem = saveProblems(filled({ discount: d({ maxPerRideMinor: cap }) })).find((p) => p.field === "discount.maxPerRideMinor");
    assert.equal(problem?.message, "Max discount per ride is required: type an amount above 0.", String(cap));
  }
  for (const key of ["Max discount per ride (required)", "Max discount per ride is required: type an amount above 0.", "Never more than {0} per ride, and never more than Movera's commission on the ride.", "This is the most it can cost. Each ride is also limited to Movera's commission on that ride, so the real cost is the same or lower."]) {
    assert.ok(Object.hasOwn(en, key), key);
    assert.ok((sv as Record<string, string>)[key] !== key && (fr as Record<string, string>)[key] !== key, key);
  }
});
test("everyone_no_budget_blocked: Everyone without a total budget cannot be saved", () => {
  const draft = filled({ who: { kind: "everyone" }, limits: { ridesPerRider: 2, totalBudgetMinor: null, maxRiders: null, minDistanceKm: 1 } });
  assert.ok(saveProblems(draft).some((p) => p.field === "limits.totalBudgetMinor" && /Everyone/.test(p.message)));
});

test("fraud_limits_required: rides per rider, max per ride and total budget are required to save", () => {
  assert.deepEqual(saveProblems(filled()), []);
  const fields = (d: PromotionDraft) => saveProblems(d).map((p) => p.field);
  assert.ok(fields(filled({ limits: { ridesPerRider: null, totalBudgetMinor: 5_000_000, maxRiders: null, minDistanceKm: 1 } })).includes("limits.ridesPerRider"));
  assert.ok(fields(filled({ limits: { ridesPerRider: 2, totalBudgetMinor: null, maxRiders: null, minDistanceKm: 1 } })).includes("limits.totalBudgetMinor"));
  assert.ok(fields(filled({ discount: { percent: 20, maxPerRideMinor: null, minFareMinor: 0, rideTypes: ["movera"] } })).includes("discount.maxPerRideMinor"));
  assert.ok(fields(filled({ discount: { percent: 0, maxPerRideMinor: 4_000, minFareMinor: 0, rideTypes: ["movera"] } })).includes("discount.percent"));
  assert.ok(fields(filled({ discount: { percent: 101, maxPerRideMinor: 4_000, minFareMinor: 0, rideTypes: ["movera"] } })).includes("discount.percent"));
  assert.ok(fields(filled({ discount: { percent: 20, maxPerRideMinor: 4_000, minFareMinor: 0, rideTypes: [] } })).includes("discount.rideTypes"));
  assert.ok(fields(filled({ dates: { start: "2027-01-15", end: "2026-12-15" } })).includes("dates.end"));
});

test("look_defaults_black_and_347F54: band black, price tag green (owner 2026-12-22), per promotion", () => {
  assert.deepEqual(LOOK_DEFAULTS, { band: "#111111", priceTag: "#347F54" });
  assert.deepEqual(newPromotionDraft("FR").look, LOOK_DEFAULTS);
  assert.notEqual(newPromotionDraft("FR").look, newPromotionDraft("SE").look, "each promotion has its own copy");
});

test("text_colour_contrast_4_5: text on the band / tag is white or black, whichever reaches 4.5:1", () => {
  assert.equal(textColourOn("#111111"), "#FFFFFF");
  assert.equal(textColourOn("#2563EB"), "#FFFFFF");
  assert.equal(textColourOn("#347F54"), "#FFFFFF", "white on the default green: 4.87:1");
  assert.equal(textColourOn("#FACC15"), "#000000");
  for (const bg of ["#111111", "#347F54", "#2563EB", "#FACC15", "#777777", "#00FF00", "#FF0000", "#FFFFFF"]) {
    assert.ok(contrastRatio(textColourOn(bg), bg) >= 4.5, bg);
  }
});

test("three_languages_before_start: name and rider text in sv, en and fr before Start (a draft may miss them)", () => {
  const draft = filled({ riderText: { en: "20% off", sv: "", fr: "20 %" } });
  assert.deepEqual(saveProblems(draft), []);
  assert.ok(startProblems(draft, { countryOn: true }).some((p) => p.field === "riderText.sv"));
  assert.deepEqual(startProblems(filled(), { countryOn: true }), []);
  // The country setting off blocks Start, as the mockup's "Start promotion (country is off)".
  assert.ok(startProblems(filled(), { countryOn: false }).some((p) => p.field === "country"));
});

test("upload_description_3_languages: each Home design needs its media id and a description in sv, en, fr", () => {
  const ok = { id: "d1", mediaId: "m-1", on: true, description: { en: "Snow", sv: "Snö", fr: "Neige" } };
  assert.deepEqual(designProblems([ok]), []);
  assert.deepEqual(designProblems([{ ...ok, description: { en: "Snow", sv: "Snö", fr: "" } }]).map((p) => p.field), ["home.designs.0.description.fr"]);
  assert.deepEqual(designProblems([{ ...ok, mediaId: "" }]).map((p) => p.field), ["home.designs.0.mediaId"]);
  // Start checks them; Home on with no design turned on is refused.
  const draft = filled({ home: { show: true, designs: [{ ...ok, description: { en: "Snow", sv: "", fr: "Neige" } }] } });
  assert.ok(startProblems(draft, { countryOn: true }).some((p) => p.field === "home.designs.0.description.sv"));
  assert.ok(startProblems(filled({ home: { show: true, designs: [{ ...ok, on: false }] } }), { countryOn: true }).some((p) => p.field === "home.designs"));
});

test("marketing_cannot_start: marketing = groups + drafts; senior = start/pause/budget/everyone; category editor = colours", () => {
  assert.equal(promoRoleOf("content"), "marketing");
  assert.equal(promoRoleOf("super"), "senior");
  assert.equal(promoRoleOf("ops"), "senior");
  assert.equal(promoRoleOf("config"), "categoryEditor");
  assert.equal(promoRoleOf("viewer"), "none");
  assert.equal(promoCan("marketing", "saveDraft"), true);
  assert.equal(promoCan("marketing", "editGroups"), true);
  for (const action of ["start", "pause", "changeBudget", "chooseEveryone"] as const) {
    assert.equal(promoCan("marketing", action), false, action);
    assert.equal(promoCan("senior", action), true, action);
  }
  assert.equal(promoCan("categoryEditor", "editColours"), true);
  assert.equal(promoCan("categoryEditor", "saveDraft"), false);
  assert.equal(promoCan("none", "saveDraft"), false);
});

test("audit_on_start_pause_budget: every save / start / pause / budget change is one audit line", () => {
  const entry = auditEntry({ agentId: "A1", agentName: "Nora Lind", at: "2026-12-09T10:00:00Z" }, "changeBudget", "P1", { totalBudgetMinor: 5_000_000 }, { totalBudgetMinor: 6_000_000 });
  assert.deepEqual(entry, { action: "admin.promotion.changeBudget", targetId: "P1", agentId: "A1", agentName: "Nora Lind", at: "2026-12-09T10:00:00Z", before: { totalBudgetMinor: 5_000_000 }, after: { totalBudgetMinor: 6_000_000 } });
  for (const action of ["save", "start", "pause"] as const) assert.equal(auditEntry({ agentId: "A1", agentName: "N", at: "t" }, action, "P1", null, {}).action, `admin.promotion.${action}`);
});

test("setting_follows_top_country_selector_default_off: ONE setting per country document, no country list inside", () => {
  assert.equal(PROMOTIONS_SETTING_ID, "promotions.enabled");
  assert.equal(promotionsEnabledIn(undefined), false);
  assert.equal(promotionsEnabledIn({}), false);
  assert.equal(promotionsEnabledIn({ promotions: { enabled: "yes" } }), false);
  const fr = withPromotionsEnabled({ tips: { on: true } }, true);
  assert.deepEqual(fr, { tips: { on: true }, promotions: { enabled: true } });
  assert.equal(promotionsEnabledIn(fr), true);
  assert.equal(promotionsEnabledIn({ promotions: { enabled: true } }), true);
});

test("voucher_code: 4-16 capitals or digits, unique among other promotions; uses per rider and in total", () => {
  assert.deepEqual(codeProblems("WINTER20", ["SUMMER10"]), []);
  assert.equal(codeProblems("ab", []).length, 1);
  assert.equal(codeProblems("winter20", []).length, 1);
  assert.equal(codeProblems("WINTER-20", []).length, 1);
  assert.equal(codeProblems("ABCDEFGHIJKLMNOPQ", []).length, 1);
  assert.match(codeProblems("WINTER20", ["WINTER20"])[0]!.message, /used by another promotion/);
  assert.deepEqual(voucherUsesProblems({ type: "shared", code: "WINTER20", perRider: 1, total: 2_500 }), []);
  assert.deepEqual(voucherUsesProblems({ type: "shared", code: "WINTER20", perRider: 0, total: 2_500 }).map((p) => p.field), ["code.perRider"]);
  assert.deepEqual(voucherUsesProblems({ type: "shared", code: "WINTER20", perRider: 3, total: 2 }).map((p) => p.field), ["code.total"]);
  assert.deepEqual(voucherUsesProblems({ type: "none" }), []);
  assert.ok(saveProblems(filled({ code: { type: "shared", code: "x", perRider: 1, total: 10 } })).some((p) => p.field === "code.code"));
});

test("results: reached, rides, discount paid, budget left, card views / taps per design", () => {
  const rows = resultsRows(FIXTURE_RESULTS);
  assert.deepEqual(rows[0], { id: "P-WINTER", name: "Winter welcome", reached: 412, rides: 688, discountPaidMinor: 1_894_000, budgetLeftMinor: 3_106_000, views: 9_210, taps: 1_034 });
  assert.equal(rows.every((r) => r.budgetLeftMinor >= 0), true);
});

test("sv / fr for every new admin text of this area", () => {
  const keys = Object.keys(en).filter((k) => /Promotions on in this country|Worst-case cost|Show on Home|Price tag colour|Band colour|One shared code|Off until the accountant answers/.test(k));
  assert.ok(keys.length >= 7, String(keys.length));
  for (const k of keys) {
    assert.ok((sv as Record<string, string>)[k] && (sv as Record<string, string>)[k] !== k, "sv " + k);
    assert.ok((fr as Record<string, string>)[k] && (fr as Record<string, string>)[k] !== k, "fr " + k);
  }
});

test("the step 'Look' is about looks (Utseende, Apparence), not the word of the team page's view permissions (Titta)", async () => {
  const [{ sv }, { fr }] = [await import("../../i18n/sv.ts"), await import("../../i18n/fr.ts")];
  assert.equal(sv["{0} Look"], "{0} Utseende");
  assert.equal(fr["{0} Look"], "{0} Apparence");
  assert.equal(sv["Look"], "Titta");
  const form = readFileSync(new URL("./PromotionForm.tsx", import.meta.url), "utf8");
  assert.match(form, /step\.id === "look" \? tr\("\{0\} Look"/);
  assert.doesNotMatch(form, /trx\((s|steps\[index \+ 1\]!)\.label\)/);
});
