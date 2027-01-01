import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { en } from "../../i18n/en.ts";
import { fr } from "../../i18n/fr.ts";
import { sv } from "../../i18n/sv.ts";
import { createPromotion, editPromotion, promotionStep, readPromotionResults, type Promotion } from "../../api/promotions.ts";
import { createPromotionsDemo } from "../../api/promotionsDemo.ts";
import { FORM_STEPS, newPromotionDraft, saveProblems, type PromotionDraft } from "../promotionForm/model.ts";
import { moveraCreditOnIn, promotionsEnabledIn, withPromotionsEnabled } from "../promotionForm/countrySetting.ts";
import { actionsOf, budgetProblem, draftOfPromotion, hiddenSteps, inputOfDraft, isLocked, listRowOf, promoRoleOfPermissions, resultTiles, statusLabelOf } from "./promotionWire.ts";

/**
 * Riders › Promotions wiring (b4, contract 0.18.213 additions, DRAFT): the form's draft to and from the server's
 * shapes, the list's rows and actions per role, the results, the country switch and the mounted screens.
 */
const SE = { id: "SE" as const, currency: "SEK", timeZone: "Europe/Stockholm" };
const TYPES = ["movera", "comfort", "xl"];
const draft = (over: Partial<PromotionDraft> = {}): PromotionDraft => ({
  ...newPromotionDraft("SE"),
  name: { en: "Winter welcome", sv: "Vintervälkomst", fr: "Bienvenue d'hiver" },
  riderText: { en: "20% off", sv: "20 % rabatt", fr: "20 % de remise" },
  who: { kind: "picked", riderIds: ["R1", "R2"] },
  discount: { percent: 20, maxPerRideMinor: 4_000, minFareMinor: 500, rideTypes: ["movera", "comfort"] },
  limits: { ridesPerRider: 2, totalBudgetMinor: 5_000_000, maxRiders: 100, minDistanceKm: 1.5 },
  dates: { start: "2026-12-15", end: "2027-01-15" },
  cardId: "pcd_placeholder",
  ...over,
});
const ON = { SE: { promotions: { enabled: true }, moveraCredit: { enabled: true } } };
const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");

test("a new draft becomes the contract's PromotionInput: country facts, audience, money in minor units, local times", () => {
  assert.deepEqual(inputOfDraft(draft(), SE, { rideTypeIds: TYPES }), {
    country: "SE", zoneIds: [], currency: "SEK", timeZone: "Europe/Stockholm",
    audience: "picked", groupId: null, pickedRiderIds: ["R1", "R2"],
    percentOff: 20, capMinor: 4_000, minFareMinor: 500, categoryIds: ["movera", "comfort"],
    ridesPerRider: 2, budgetMinor: 5_000_000, maxRiders: 100, minDistanceMeters: 1_500,
    startsLocal: "2026-12-15T00:00", cardId: "pcd_placeholder",
    names: { sv: "Vintervälkomst", en: "Winter welcome", fr: "Bienvenue d'hiver" }, texts: { sv: "20 % rabatt", en: "20% off", fr: "20 % de remise" },
    endsLocal: "2027-01-15T23:59", bandColour: "#111111", tagColour: "#347F54", showOnHome: false, designs: [],
  });
  const everyone = inputOfDraft(draft({ who: { kind: "everyone" }, name: { en: "Only English", sv: "", fr: " " } }), SE);
  assert.deepEqual([everyone.audience, everyone.groupId, everyone.pickedRiderIds, everyone.names], ["everyone", null, [], { en: "Only English" }]);
  const group = inputOfDraft(draft({ who: { kind: "group", groupId: "g-new" } }), SE);
  assert.deepEqual([group.audience, group.groupId, group.pickedRiderIds], ["group", "g-new", []]);
});

test("audience everyone and picked riders go through the demo server and come back the same (round trip)", async () => {
  const { http } = createPromotionsDemo({ seed: false });
  for (const who of [{ kind: "everyone" as const }, { kind: "picked" as const, riderIds: ["R1", "R7"] }]) {
    const saved = await createPromotion(http, inputOfDraft(draft({ who }), SE, { rideTypeIds: TYPES }));
    const back = draftOfPromotion(saved, TYPES);
    assert.deepEqual(back, { ...draft({ who }), id: saved.promotionId });
    assert.deepEqual(saveProblems(back), []);
  }
});

test("edit keeps what the form does not show: the server's own times, zones, and 'every ride type'", async () => {
  const { http } = createPromotionsDemo({ seed: false });
  const saved = await createPromotion(http, { ...inputOfDraft(draft(), SE), zoneIds: ["Z001"], categoryIds: [], startsLocal: "2026-12-15T18:00", endsLocal: "2027-01-15T12:00" });
  const d = draftOfPromotion(saved, TYPES);
  assert.deepEqual(d.discount.rideTypes, TYPES, "no ride type on the server = every ride type ticked");
  const same = inputOfDraft(d, SE, { base: saved, rideTypeIds: TYPES });
  assert.deepEqual([same.zoneIds, same.categoryIds, same.startsLocal, same.endsLocal], [["Z001"], [], "2026-12-15T18:00", "2027-01-15T12:00"]);
  const moved = inputOfDraft({ ...d, dates: { start: "2026-12-16", end: "2027-01-20" }, discount: { ...d.discount, rideTypes: ["xl"] } }, SE, { base: saved, rideTypeIds: TYPES });
  assert.deepEqual([moved.categoryIds, moved.startsLocal, moved.endsLocal], [["xl"], "2026-12-16T00:00", "2027-01-20T23:59"]);
});

test("a stored colour stays: opening and saving an old promotion never changes its price tag to the new default", async () => {
  const { http } = createPromotionsDemo({ seed: false, rules: ON });
  // The old default blue, and a colour someone chose: as a draft and once running.
  for (const tagColour of ["#2563EB", "#FF0000"]) {
    const created = await createPromotion(http, { ...inputOfDraft(draft(), SE, { rideTypeIds: TYPES }), tagColour });
    const opened = draftOfPromotion(created, TYPES);
    assert.equal(opened.look.priceTag, tagColour);
    const saved = await editPromotion(http, created.promotionId, created.version, inputOfDraft(opened, SE, { base: created, rideTypeIds: TYPES }));
    assert.equal(saved.look.tagColour, tagColour, "draft");
    const running = await promotionStep(http, saved.promotionId, "start", saved.version);
    const again = await editPromotion(http, running.promotionId, running.version, inputOfDraft(draftOfPromotion(running, TYPES), SE, { base: running, rideTypeIds: TYPES }));
    assert.equal(again.look.tagColour, tagColour, "running");
  }
});

test("locked fields rule: once running, the form's save can only change name, text, end date, colours and Home", async () => {
  const { http } = createPromotionsDemo({ seed: false, rules: ON });
  const created = await createPromotion(http, inputOfDraft(draft(), SE, { rideTypeIds: TYPES }));
  const running = await promotionStep(http, created.promotionId, "start", created.version);
  assert.equal(isLocked(running.status), true);
  assert.equal(isLocked("draft"), false);
  assert.equal(isLocked("ended"), false);
  // Even if a locked value were changed in the draft, the body carries the server's value, so the save is accepted.
  const d = draftOfPromotion(running, TYPES);
  const changed: PromotionDraft = { ...d, name: { ...d.name, en: "Winter welcome 2" }, dates: { start: "2026-12-20", end: "2027-02-01" }, look: { band: "#222222", priceTag: "#FF0000" }, discount: { ...d.discount, percent: 99 }, limits: { ...d.limits, totalBudgetMinor: 1 }, who: { kind: "everyone" }, cardId: null };
  const body = inputOfDraft(changed, SE, { base: running, rideTypeIds: TYPES });
  assert.deepEqual([body.percentOff, body.budgetMinor, body.audience, body.startsLocal, body.cardId], [20, 5_000_000, "picked", "2026-12-15T00:00", "pcd_placeholder"]);
  const saved = await editPromotion(http, running.promotionId, running.version, body);
  assert.deepEqual([saved.names.en, saved.endsLocal, saved.look.bandColour, saved.percentOff, saved.status], ["Winter welcome 2", "2027-02-01T23:59", "#222222", 20, "running"]);
});

test("the Home step hidden (live: no media uploader on this branch): Show on Home and the designs stay as stored", () => {
  assert.deepEqual(hiddenSteps(true), ["code", "home"]);
  assert.deepEqual(hiddenSteps(false), ["code"], "the contract has no code field yet");
  assert.ok(FORM_STEPS.some((s) => s.id === "card") && !hiddenSteps(true).includes("card"), "the Home card step is always shown");
  const base = { showOnHome: true, designs: [{ designId: "d1", mediaId: "m-1", enabled: true, descriptions: { en: "Snow" } }], status: "draft", zoneIds: [], categoryIds: ["movera"], startsLocal: "2026-12-15T00:00", endsLocal: "2027-01-15T23:59" } as unknown as Promotion;
  const kept = inputOfDraft(draft(), SE, { base, keepHome: true });
  assert.deepEqual([kept.showOnHome, kept.designs], [true, [{ mediaId: "m-1", enabled: true, descriptions: { en: "Snow" } }]]);
});

test("list rows: name in the admin's language, status in words (a pause says why), budget used of budget, dates", async () => {
  const { http } = createPromotionsDemo();
  const [spring, , winter, airport, autumn] = (await http.json<{ promotions: Promotion[] }>("/admin/promotions?country=SE")).promotions as [Promotion, Promotion, Promotion, Promotion, Promotion];
  assert.deepEqual(listRowOf(winter, "sv"), { id: "P-WINTER", name: "Vintervälkomst", status: "Running", usedMinor: 1_934_000, budgetMinor: 5_000_000, usedPct: 39, currency: "SEK", starts: "2026-12-01", ends: "2027-01-15", version: 1 });
  assert.equal(listRowOf(spring, "sv").name, "Spring comeback", "falls back to the language written");
  assert.deepEqual([statusLabelOf(spring), statusLabelOf(airport), statusLabelOf(autumn), statusLabelOf({ status: "paused", pausedReason: "admin" })], ["Draft", "Paused: the budget is used up", "Ended", "Paused"]);
  assert.equal(listRowOf(airport, "en").usedPct, 100);
});

test("actions respect the roles: senior starts / pauses / ends / changes the budget; marketing edits drafts; viewers see results", () => {
  const on = (status: Promotion["status"], role: Parameters<typeof actionsOf>[1]) => Object.entries(actionsOf({ status }, role)).filter(([, ok]) => ok).map(([name]) => name);
  assert.deepEqual(on("draft", "senior"), ["edit", "start", "end", "budget", "results"]);
  assert.deepEqual(on("running", "senior"), ["edit", "pause", "end", "budget", "results"]);
  assert.deepEqual(on("paused", "senior"), ["edit", "start", "end", "budget", "results"]);
  assert.deepEqual(on("ended", "senior"), ["results"]);
  for (const status of ["draft", "running", "paused"] as const) assert.deepEqual(on(status, "marketing"), ["edit", "results"], status);
  assert.deepEqual(on("running", "categoryEditor"), ["edit", "results"], "colours only (the form keeps the rest read-only)");
  assert.deepEqual(on("running", "none"), ["results"]);
  const can = (...granted: string[]) => (permission: string) => granted.includes(permission);
  assert.equal(promoRoleOfPermissions(can("riders.read", "riders.promotions", "riders.promotions.start")), "senior");
  assert.equal(promoRoleOfPermissions(can("riders.read", "riders.promotions")), "marketing");
  assert.equal(promoRoleOfPermissions(can("riders.promotions.look")), "categoryEditor");
  assert.equal(promoRoleOfPermissions(can("riders.read")), "none");
});

test("change budget: a whole amount above 0 and not below what is already used", () => {
  assert.equal(budgetProblem(null, 0), "Type the new budget.");
  assert.equal(budgetProblem(0, 0), "Type the new budget.");
  assert.equal(budgetProblem(100, 200), "The budget cannot be lower than what is already used.");
  assert.equal(budgetProblem(200, 200), null);
});

test("results screen: rides, riders, discount given, credit paid, budget left, from the server's numbers", async () => {
  const { http } = createPromotionsDemo();
  const tiles = resultTiles(await readPromotionResults(http, "P-WINTER"));
  assert.deepEqual(tiles.map((t) => [t.label, t.value, t.money]), [
    ["Rides with a discount", 688, false], ["Riders", 412, false], ["Discount given to riders", 1_894_000, true], ["Credit paid to drivers", 1_894_000, true], ["Budget left", 3_066_000, true],
  ]);
});

test("country switch: promotions.enabled in the country document, default OFF, other keys kept; needs moveraCredit.enabled", () => {
  const doc = { tips: { on: true }, moveraCredit: { enabled: true } };
  assert.equal(promotionsEnabledIn(doc), false);
  assert.equal(moveraCreditOnIn(doc), true);
  assert.equal(moveraCreditOnIn({}), false);
  assert.equal(moveraCreditOnIn({ moveraCredit: { enabled: "yes" } }), false);
  assert.deepEqual(withPromotionsEnabled(doc, true), { tips: { on: true }, moveraCredit: { enabled: true }, promotions: { enabled: true } });
  const panel = read("../../config/PromotionsCountryPanel.tsx");
  assert.match(panel, /readPublished\(live\.client, "country_rules", standardKey\(country\)\)/);
  assert.match(panel, /savePublish\(live\.client, "country_rules", standardKey\(country\), draft, withPromotionsEnabled\(draft\.document, next\)\)/);
  assert.match(panel, /canEdit = editable && ready && !busy && \(on \|\| creditOn\)/, "ON is not offered while Movera credit is off; OFF always is");
  assert.match(panel, /promotions-need-credit/);
  assert.match(panel, /<ConfirmInfo/);
  assert.match(read("../../pages/ConfigPage.tsx"), /<PromotionsCountryPanel editable=/, "the switch sits in Settings, with the other country panels");
});

test("mounted: Riders › Promotions has the Promotions and Cards tabs; the page still opens on Badges & look", () => {
  const page = read("./RidersPromotionsPage.tsx");
  assert.match(page, /TABS\.includes\(asked as TabId\) \? \(asked as TabId\) : "badges"/);
  assert.match(page, /<PromotionsTab http=\{promoHttp\}/);
  assert.match(page, /<CardsLibraryTab http=\{promoHttp\}/);
  assert.match(page, /promotionsDemo\(\)\.http/, "the demo build has its own store");
  assert.match(page, /method: "POST", body: form/, "the card upload is multipart through the live client");
  const tab = read("./PromotionsTab.tsx");
  assert.match(tab, /editPromotion\(http, base\.promotionId, base\.version, input\)/, "an edit sends the version last read");
  assert.match(tab, /promotionStep\(http, promotion\.promotionId, action, promotion\.version\)/);
  assert.match(tab, /changePromotionBudget\(http, promotion\.promotionId, promotion\.version, budgetMinor!\)/);
  assert.match(tab, /const groups = live \? null : FIXTURE_GROUPS/, "groups: fixtures in the demo, off on live until the groups API is on this branch");
  assert.match(read("./PromotionActionDialog.tsx"), /<ConfirmInfo/);
});

test("Home card preview: left edge, tilted 7 degrees when tucked, radius for 26 pt, spring out 450 ms / hold 2 s / tuck 350 ms, no motion when asked", () => {
  const css = read("./promotions.css");
  assert.match(css, /\.pc-tab\.tucked \{ transform: translateX\(-59px\) rotate\(7deg\); \}/, "80 px card, 21 px (32 pt) peeking out");
  assert.match(css, /\.pc-tab \{[^}]*left: 0; top: 50%; width: 80px; height: 67px;[^}]*border-radius: 17px;/);
  assert.match(css, /animation: pc-tab-play 4s infinite/);
  assert.match(css, /11\.25% \{ transform: translateX\(8px\) rotate\(0deg\)/, "450 ms of 4 s");
  assert.match(css, /61\.25% \{[^}]*ease-in-out; \}\s*70%, 100%/, "holds 2 s, then 350 ms back");
  assert.match(css, /@media \(prefers-reduced-motion: reduce\) \{ \.pc-tab\.play \{ animation: none;/);
  assert.match(read("../promotionForm/StepCard.tsx"), /Who sees it: the riders chosen in step 2/);
});

test("sv / fr for every text of this area, plain and translated", () => {
  const area = Object.keys(en).filter((k) => /Home card|Promotions in this country|Change budget|Budget used|Credit paid to drivers|Paused: the budget is used up|The picture must be/.test(k));
  assert.ok(area.length >= 10, String(area.length));
  for (const k of area) {
    assert.ok((sv as Record<string, string>)[k] && (sv as Record<string, string>)[k] !== k, "sv " + k);
    assert.ok((fr as Record<string, string>)[k] && (fr as Record<string, string>)[k] !== k, "fr " + k);
  }
  for (const label of ["Draft", "Running", "Paused", "Paused: the budget is used up", "Ended", "Rides with a discount", "Riders", "Discount given to riders", "Credit paid to drivers", "Budget left", "Type the new budget.", "The budget cannot be lower than what is already used.", "Home card", "Choose a Home card."]) {
    assert.ok(Object.hasOwn(en, label), label);
  }
});
