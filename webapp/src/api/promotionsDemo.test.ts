import assert from "node:assert/strict";
import test from "node:test";
import { ApiError } from "./httpClient.ts";
import {
  changePromotionBudget, createPromotion, editPromotion, listAllPromotions, listCards, listPromotions, promotionStep, readPromotion, readPromotionResults, updateCard, uploadCard,
  type PromotionInput,
} from "./promotions.ts";
import { createPromotionsDemo, promotionsDemo } from "./promotionsDemo.ts";

/** The first bytes of a PNG of the given size (signature + IHDR), padded to `bytes`. */
function pngOf(width: number, height: number, bytes = 64): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(bytes);
  out.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
  new DataView(out.buffer).setUint32(16, width);
  new DataView(out.buffer).setUint32(20, height);
  return out;
}

/** The demo store follows the server's rules (contract 0.18.213 additions, DRAFT), so the demo screens behave as live. */
const INPUT: PromotionInput = {
  country: "SE", currency: "SEK", timeZone: "Europe/Stockholm", names: { sv: "Vinter", en: "Winter", fr: "Hiver" }, texts: { sv: "20 %", en: "20% off", fr: "20 %" },
  audience: "picked", pickedRiderIds: ["R1"], percentOff: 20, capMinor: 4_000, ridesPerRider: 2, budgetMinor: 5_000_000, startsLocal: "2026-12-24T18:00", endsLocal: "2027-01-15T23:59", cardId: "pcd_placeholder",
};
const ON = { SE: { promotions: { enabled: true }, moveraCredit: { enabled: true } } };
const refusal = async (work: Promise<unknown>): Promise<ApiError> => {
  try { await work; } catch (error) { assert.ok(error instanceof ApiError); return error; }
  throw new Error("expected a refusal");
};

test("default OFF: promotions.enabled is off in every country; ON is refused without Movera credit", async () => {
  const demo = createPromotionsDemo({ seed: false });
  assert.deepEqual(demo.rulesOf("SE"), { promotions: { enabled: false }, moveraCredit: { enabled: false } });
  assert.throws(() => demo.setPromotionsEnabled("SE", true), (error: ApiError) => error.reason === "promotions_need_movera_credit");
  assert.equal(demo.rulesOf("SE").promotions.enabled, false);
  const shared = promotionsDemo();
  for (const country of ["SE", "FR", "TN"]) assert.equal(shared.rulesOf(country).promotions.enabled, false, country);
  const withCredit = createPromotionsDemo({ seed: false, rules: { SE: { promotions: { enabled: false }, moveraCredit: { enabled: true } } } });
  assert.equal(withCredit.setPromotionsEnabled("SE", true).promotions.enabled, true);
  assert.equal(withCredit.setPromotionsEnabled("SE", false).promotions.enabled, false, "turning off is always allowed");
});

test("create is a draft at version 1; list is per country and newest first; status filter and pages work", async () => {
  const { http } = createPromotionsDemo({ seed: false });
  const a = await createPromotion(http, INPUT);
  const b = await createPromotion(http, { ...INPUT, names: { en: "Second" } });
  await createPromotion(http, { ...INPUT, country: "FR", currency: "EUR" });
  assert.deepEqual([a.status, a.version, a.budgetUsed.amountMinor, a.cap, a.look.tagColour], ["draft", 1, 0, { amountMinor: 4_000, currency: "SEK" }, "#2563EB"]);
  assert.deepEqual((await listAllPromotions(http, "SE")).map((p) => p.promotionId), [b.promotionId, a.promotionId]);
  const page = await listPromotions(http, { country: "SE", limit: 1 });
  assert.equal(page.promotions.length, 1);
  assert.ok(page.nextCursor);
  assert.equal((await listPromotions(http, { country: "SE", status: "running" })).promotions.length, 0);
});

test("start: refused while the country is off, without three languages, without a card; then runs", async () => {
  const off = createPromotionsDemo({ seed: false });
  const p0 = await createPromotion(off.http, INPUT);
  assert.equal((await refusal(promotionStep(off.http, p0.promotionId, "start", p0.version))).reason, "promotions_off");
  const { http } = createPromotionsDemo({ seed: false, rules: ON });
  const noText = await createPromotion(http, { ...INPUT, texts: { en: "20% off" } });
  assert.equal((await refusal(promotionStep(http, noText.promotionId, "start", 1))).reason, "three_languages_required");
  const noCard = await createPromotion(http, { ...INPUT, cardId: null });
  assert.equal((await refusal(promotionStep(http, noCard.promotionId, "start", 1))).reason, "card_required");
  const p = await createPromotion(http, INPUT);
  const running = await promotionStep(http, p.promotionId, "start", p.version);
  assert.deepEqual([running.status, running.pausedReason, running.version], ["running", null, 2]);
});

test("every write needs the version last read: a stale one is 409 version_mismatch (reason promotion_changed)", async () => {
  const { http } = createPromotionsDemo({ seed: false, rules: ON });
  const p = await createPromotion(http, INPUT);
  await editPromotion(http, p.promotionId, 1, { ...INPUT, percentOff: 25 });
  for (const work of [editPromotion(http, p.promotionId, 1, INPUT), promotionStep(http, p.promotionId, "start", 1), changePromotionBudget(http, p.promotionId, 1, 9_000_000)]) {
    const error = await refusal(work);
    assert.deepEqual([error.status, error.code, error.reason], [409, "version_mismatch", "promotion_changed"]);
  }
  assert.equal((await readPromotion(http, p.promotionId)).percentOff, 25);
});

test("locked fields: a draft may change everything; once started only names, texts, end, colours and Home; ended nothing", async () => {
  const { http } = createPromotionsDemo({ seed: false, rules: ON });
  let p = await createPromotion(http, INPUT);
  p = await editPromotion(http, p.promotionId, p.version, { ...INPUT, percentOff: 30, audience: "everyone", pickedRiderIds: [] });
  const base: PromotionInput = { ...INPUT, percentOff: 30, audience: "everyone", pickedRiderIds: [] };
  p = await promotionStep(http, p.promotionId, "start", p.version);
  for (const change of [{ percentOff: 31 }, { budgetMinor: 6_000_000 }, { startsLocal: "2026-12-25T18:00" }, { audience: "picked" as const, pickedRiderIds: ["R9"] }, { capMinor: 1 }, { ridesPerRider: 9 }, { cardId: null }]) {
    assert.equal((await refusal(editPromotion(http, p.promotionId, p.version, { ...base, ...change }))).reason, "promotion_locked_field", JSON.stringify(change));
  }
  p = await editPromotion(http, p.promotionId, p.version, { ...base, names: { sv: "Ny", en: "New", fr: "Neuf" }, endsLocal: "2027-02-01T23:59", bandColour: "#222222", tagColour: "#FF0000", showOnHome: true });
  assert.deepEqual([p.names.en, p.endsLocal, p.look, p.showOnHome, p.status], ["New", "2027-02-01T23:59", { bandColour: "#222222", tagColour: "#FF0000" }, true, "running"]);
  p = await promotionStep(http, p.promotionId, "pause", p.version);
  assert.deepEqual([p.status, p.pausedReason], ["paused", "admin"]);
  assert.equal((await refusal(editPromotion(http, p.promotionId, p.version, { ...base, percentOff: 50 }))).reason, "promotion_locked_field");
  p = await promotionStep(http, p.promotionId, "end", p.version);
  assert.equal(p.status, "ended");
  for (const work of [editPromotion(http, p.promotionId, p.version, base), promotionStep(http, p.promotionId, "start", p.version), changePromotionBudget(http, p.promotionId, p.version, 9_000_000)]) {
    assert.equal((await refusal(work)).reason, "promotion_ended");
  }
});

test("budget: its own call; a promotion paused because the budget is used starts again only after a raise", async () => {
  const demo = createPromotionsDemo({ rules: ON });
  const paused = (await listAllPromotions(demo.http, "SE")).find((p) => p.pausedReason === "budget")!;
  assert.equal(paused.budgetUsed.amountMinor, paused.budget.amountMinor);
  assert.equal((await refusal(promotionStep(demo.http, paused.promotionId, "start", paused.version))).reason, "budget_used");
  const raised = await changePromotionBudget(demo.http, paused.promotionId, paused.version, paused.budget.amountMinor + 500_000);
  assert.equal(raised.budget.amountMinor, 2_500_000);
  assert.equal((await promotionStep(demo.http, raised.promotionId, "start", raised.version)).status, "running");
  assert.equal((await refusal(changePromotionBudget(demo.http, raised.promotionId, raised.version + 1, 0))).status, 400);
});

test("results: rides, riders, discount given, credit paid and budget left (budget − paid − held)", async () => {
  const { http } = createPromotionsDemo();
  const results = await readPromotionResults(http, "P-WINTER");
  assert.deepEqual([results.rides, results.riders, results.discountGiven.amountMinor, results.creditPaid.amountMinor, results.held.amountMinor, results.budgetLeft.amountMinor], [688, 412, 1_894_000, 1_894_000, 40_000, 3_066_000]);
  assert.equal((await refusal(readPromotionResults(http, "nope"))).status, 404);
});

test("the seed has one promotion of each status, for the list and the screenshots; no other country has any", async () => {
  const { http } = createPromotionsDemo();
  const list = await listAllPromotions(http, "SE");
  assert.deepEqual(list.map((p) => [p.status, p.pausedReason]), [["draft", null], ["draft", null], ["running", null], ["paused", "budget"], ["ended", null]]);
  assert.deepEqual(await listAllPromotions(http, "FR"), []);
});

test("cards: one ready-made placeholder; upload is checked like the server; archive hides, never deletes", async () => {
  const { http } = createPromotionsDemo({ seed: false });
  const first = await listCards(http);
  assert.deepEqual(first.map((c) => [c.cardId, c.builtIn, c.image.width, c.image.height]), [["pcd_placeholder", true, 360, 300]]);
  const fields = { name: "Snow", alt: { sv: "Snö", en: "Snow", fr: "Neige" } };
  const png = (w: number, h: number, bytes?: number) => new Blob([pngOf(w, h, bytes)], { type: "image/png" });
  assert.equal((await refusal(uploadCard(http, png(100, 100), fields))).reason, "card_image_wrong_size");
  assert.equal((await refusal(uploadCard(http, png(360, 300, 500 * 1024), fields))).reason, "card_image_too_big");
  assert.equal((await refusal(uploadCard(http, new Blob([new Uint8Array(64)], { type: "image/jpeg" }), fields))).reason, "card_image_bad_type");
  assert.equal((await refusal(uploadCard(http, png(360, 300), { ...fields, alt: { ...fields.alt, fr: "" } }))).reason, "card_alt_required");
  assert.equal((await refusal(uploadCard(http, png(360, 300), { ...fields, name: "" }))).reason, "card_name_required");
  const card = await uploadCard(http, png(360, 300), fields);
  assert.deepEqual([card.name, card.builtIn, card.archived, card.image.byteSize], ["Snow", false, false, 64]);
  assert.match(card.image.urls["3x"], /^data:image\/png;base64,/);
  // A promotion can use it; an archived card cannot be picked for a new promotion, an unknown one neither.
  const p = await createPromotion(http, { ...INPUT, cardId: card.cardId });
  assert.equal(p.card?.cardId, card.cardId);
  const archived = await updateCard(http, card, true);
  assert.equal(archived.archived, true);
  assert.deepEqual((await listCards(http)).map((c) => c.cardId), ["pcd_placeholder"]);
  assert.equal((await listCards(http, true)).length, 2, "archived, never deleted");
  assert.equal((await refusal(createPromotion(http, { ...INPUT, cardId: card.cardId }))).reason, "card_not_found");
  assert.equal((await refusal(createPromotion(http, { ...INPUT, cardId: "nope" }))).reason, "card_not_found");
  assert.equal((await editPromotion(http, p.promotionId, p.version, { ...INPUT, cardId: card.cardId, percentOff: 21 })).percentOff, 21, "a promotion keeps the card it already has");
  assert.equal((await updateCard(http, card, false)).archived, false);
});
