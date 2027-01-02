import assert from "node:assert/strict";
import test from "node:test";
import { registerDictionary, setLanguage } from "../i18n/core.ts";
import { en } from "../i18n/en.ts";
import { fr } from "../i18n/fr.ts";
import { sv } from "../i18n/sv.ts";
import {
  CARD_RULES, cardForm, cardProblems, cardSrc, changePromotionBudget, createPromotion, editPromotion, imageSizeOf, isStaleVersion, listAllPromotions, listCards, listPath,
  promotionRefusalText, promotionStep, readPromotion, readPromotionResults, updateCard, uploadCard, type PromotionInput, type PromotionsHttp,
} from "./promotions.ts";

/** Movera promotions admin client (contract 0.18.213 additions, DRAFT): the paths, the bodies and the plain-word refusals. */
type Call = { method: string; path: string; body?: unknown };
function recorder(answers: Record<string, unknown> = {}): { http: PromotionsHttp; calls: Call[] } {
  const calls: Call[] = [];
  const answer = <T,>(method: string, path: string, body?: unknown) => { calls.push({ method, path, body }); return Promise.resolve((answers[`${method} ${path}`] ?? {}) as T); };
  return { calls, http: { json: (path) => answer("GET", path), put: (path, body) => answer("PUT", path, body), post: (path, body) => answer("POST", path, body), upload: (path, form) => answer("UPLOAD", path, form) } };
}
const INPUT: PromotionInput = { country: "SE", currency: "SEK", timeZone: "Europe/Stockholm", names: { en: "Winter" }, audience: "everyone", percentOff: 20, capMinor: 4_000, ridesPerRider: 2, budgetMinor: 5_000_000, startsLocal: "2026-12-24T18:00", endsLocal: "2027-01-15T23:59" };

/** The first bytes of a PNG of the given size (signature + IHDR), padded to `bytes`. */
function pngOf(width: number, height: number, bytes = 64): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(bytes);
  out.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
  new DataView(out.buffer).setUint32(16, width);
  new DataView(out.buffer).setUint32(20, height);
  return out;
}
function webpOf(width: number, height: number): Uint8Array {
  const out = new Uint8Array(40);
  out.set([..."RIFF"].map((c) => c.charCodeAt(0)), 0);
  out.set([..."WEBPVP8X"].map((c) => c.charCodeAt(0)), 8);
  const w = width - 1, h = height - 1;
  out.set([w & 255, (w >> 8) & 255, (w >> 16) & 255, h & 255, (h >> 8) & 255, (h >> 16) & 255], 24);
  return out;
}

test("list: country, status, cursor and limit in the path; listAll follows nextCursor", async () => {
  assert.equal(listPath({ country: "SE" }), "/admin/promotions?country=SE&limit=50");
  assert.equal(listPath({ country: "FR", status: "paused", cursor: "c2", limit: 10 }), "/admin/promotions?country=FR&status=paused&cursor=c2&limit=10");
  const { http, calls } = recorder({
    "GET /admin/promotions?country=SE&limit=50": { promotions: [{ promotionId: "P2" }], nextCursor: "n1" },
    "GET /admin/promotions?country=SE&cursor=n1&limit=50": { promotions: [{ promotionId: "P1" }], nextCursor: null },
  });
  assert.deepEqual((await listAllPromotions(http, "SE")).map((p) => p.promotionId), ["P2", "P1"]);
  assert.equal(calls.length, 2);
});

test("a broken cursor cannot loop for ever", async () => {
  let reads = 0;
  const http = { ...recorder().http, json: async <T,>() => { reads += 1; return { promotions: [], nextCursor: "same" } as T; } };
  await listAllPromotions(http, "SE", 3);
  assert.equal(reads, 3);
});

test("read, create, edit, start / pause / end, budget, results: the contract's paths and bodies, with expectedVersion", async () => {
  const { http, calls } = recorder();
  await readPromotion(http, "P 1");
  await createPromotion(http, INPUT);
  await editPromotion(http, "P1", 4, INPUT);
  await promotionStep(http, "P1", "start", 5);
  await promotionStep(http, "P1", "pause", 6);
  await promotionStep(http, "P1", "end", 7);
  await changePromotionBudget(http, "P1", 8, 6_000_000);
  await readPromotionResults(http, "P1");
  assert.deepEqual(calls, [
    { method: "GET", path: "/admin/promotions/P%201", body: undefined },
    { method: "POST", path: "/admin/promotions", body: INPUT },
    { method: "PUT", path: "/admin/promotions/P1", body: { expectedVersion: 4, promotion: INPUT } },
    { method: "POST", path: "/admin/promotions/P1/start", body: { expectedVersion: 5 } },
    { method: "POST", path: "/admin/promotions/P1/pause", body: { expectedVersion: 6 } },
    { method: "POST", path: "/admin/promotions/P1/end", body: { expectedVersion: 7 } },
    { method: "PUT", path: "/admin/promotions/P1/budget", body: { expectedVersion: 8, budgetMinor: 6_000_000 } },
    { method: "GET", path: "/admin/promotions/P1/results", body: undefined },
  ]);
});

test("refusals in plain words: every reason of the contract has its own text, in sv / en / fr", () => {
  registerDictionary("fr", fr);
  registerDictionary("sv", sv);
  const reasons = ["promotions_need_movera_credit", "promotions_off", "three_languages_required", "budget_used", "promotion_locked_field", "promotion_ended", "card_required", "card_not_found", "card_image_bad_type", "card_image_wrong_size", "card_image_too_big", "card_alt_required", "card_name_required"];
  setLanguage("en");
  const fallback = promotionRefusalText({ status: 500 });
  const texts = reasons.map((reason) => promotionRefusalText({ status: 409, reason }));
  assert.equal(new Set(texts).size, reasons.length, "one text per reason");
  for (const text of texts) {
    assert.notEqual(text, fallback);
    assert.ok(Object.hasOwn(en, text), text);
    for (const dictionary of [sv, fr] as Record<string, string>[]) assert.ok(dictionary[text] && dictionary[text] !== text, text);
    assert.doesNotMatch(text, /_/, "never the raw reason");
  }
  assert.match(promotionRefusalText({ status: 409, reason: "promotions_need_movera_credit" }), /Movera discount credit/);
  assert.match(promotionRefusalText({ status: 409, code: "version_mismatch", reason: "promotion_changed" }), /Someone else changed/);
  assert.equal(isStaleVersion({ status: 409, reason: "promotion_changed" }), true);
  assert.equal(isStaleVersion({ status: 409, reason: "promotion_ended" }), false);
  assert.equal(promotionRefusalText({ status: 403 }), "Your role cannot do that.");
  assert.equal(promotionRefusalText(new Error("boom")), "That did not work. Try again.");
  setLanguage("sv");
  assert.equal(promotionRefusalText({ status: 409, reason: "budget_used" }), "Budgeten är slut. Höj budgeten först.");
  setLanguage("en");
});

test("cards: list, upload (multipart fields file, name, altSv, altEn, altFr) and archive", async () => {
  const { http, calls } = recorder({ "GET /admin/promotions/cards?includeArchived=true": { cards: [{ cardId: "c1" }] } });
  assert.deepEqual(await listCards(http, true), [{ cardId: "c1" }]);
  await listCards(http);
  assert.equal(calls[1]!.path, "/admin/promotions/cards?includeArchived=false");
  const fields = { name: " Snow ", alt: { sv: "Snö", en: "Snow", fr: "Neige" } };
  await uploadCard(http, new Blob([pngOf(360, 300)], { type: "image/png" }), fields, "snow.png");
  const form = calls[2]!.body as FormData;
  assert.equal(calls[2]!.method, "UPLOAD");
  assert.equal(calls[2]!.path, "/admin/promotions/cards");
  assert.deepEqual([...form.keys()], ["file", "name", "altSv", "altEn", "altFr"]);
  assert.deepEqual([form.get("name"), form.get("altSv"), form.get("altEn"), form.get("altFr")], ["Snow", "Snö", "Snow", "Neige"]);
  assert.ok(cardForm(new Blob([]), fields).get("file") instanceof Blob);
  await updateCard(http, { cardId: "pcd 1", name: "Snow", alt: fields.alt }, true);
  assert.deepEqual(calls[3], { method: "PUT", path: "/admin/promotions/cards/pcd%201", body: { name: "Snow", alt: fields.alt, archived: true } });
});

test("card picture checks before sending: PNG or WebP, exactly 360 x 300 px, at most 400 KB, name and alt in three languages", () => {
  const ok = { name: "Snow", alt: { sv: "Snö", en: "Snow", fr: "Neige" } };
  assert.deepEqual(CARD_RULES, { width: 360, height: 300, maxBytes: 409_600, types: ["image/png", "image/webp"] });
  assert.deepEqual(imageSizeOf(pngOf(360, 300)), { type: "image/png", width: 360, height: 300 });
  assert.deepEqual(imageSizeOf(webpOf(360, 300)), { type: "image/webp", width: 360, height: 300 });
  assert.equal(imageSizeOf(new Uint8Array([0xff, 0xd8, 0xff, 0xe0, ...new Array(40).fill(0)])), null, "a JPEG is not accepted");
  assert.deepEqual(cardProblems({ bytes: pngOf(360, 300), type: "image/png" }, ok), []);
  assert.deepEqual(cardProblems({ bytes: webpOf(360, 300), type: "image/webp" }, ok), []);
  assert.deepEqual(cardProblems({ bytes: pngOf(720, 600) }, ok), ["card_image_wrong_size"]);
  assert.deepEqual(cardProblems({ bytes: pngOf(360, 301) }, ok), ["card_image_wrong_size"]);
  assert.deepEqual(cardProblems({ bytes: pngOf(360, 300, CARD_RULES.maxBytes + 1) }, ok), ["card_image_too_big"]);
  assert.deepEqual(cardProblems({ bytes: pngOf(360, 300, CARD_RULES.maxBytes) }, ok), []);
  assert.deepEqual(cardProblems({ bytes: new Uint8Array(50) }, ok), ["card_image_bad_type"]);
  assert.deepEqual(cardProblems({ bytes: pngOf(360, 300), type: "image/jpeg" }, ok), ["card_image_bad_type"]);
  assert.deepEqual(cardProblems(null, ok), ["card_image_bad_type"]);
  assert.deepEqual(cardProblems({ bytes: pngOf(360, 300) }, { name: " ", alt: { sv: "Snö", en: "", fr: "Neige" } }), ["card_name_required", "card_alt_required"]);
});

test("card picture address: the server's path after the API origin; data and full addresses stay", () => {
  const card = (url: string) => ({ image: { urls: { "3x": url }, width: 360, height: 300, mediaType: "image/png", byteSize: 1 } });
  assert.equal(cardSrc(card("/api/v1/promotions/cards/pcd_x/ab12.png"), "https://api.example.test/"), "https://api.example.test/api/v1/promotions/cards/pcd_x/ab12.png");
  assert.equal(cardSrc(card("data:image/png;base64,AA"), "https://api.example.test"), "data:image/png;base64,AA");
});

test("a promotion of a country outside the admin's zones: the zones sentence; a missing right: the role sentence", () => {
  for (const [language, zones, role] of [["en", en["This is outside your zones."], en["Your role cannot do that."]], ["sv", sv["This is outside your zones."], sv["Your role cannot do that."]], ["fr", fr["This is outside your zones."], fr["Your role cannot do that."]]] as const) {
    setLanguage(language);
    assert.equal(promotionRefusalText({ status: 403, code: "forbidden", reason: "zone_out_of_scope" }), zones, language);
    assert.equal(promotionRefusalText({ status: 403, code: "forbidden", reason: "missing_permission" }), role, language);
  }
  setLanguage("en");
});
