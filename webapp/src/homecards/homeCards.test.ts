import assert from "node:assert/strict";
import test from "node:test";
import { HOME_CARDS_FIXTURE } from "./fixture.ts";
import { buildApi } from "./api.ts";
import { ACTIONS, canEdit, checkUpload, cropRect, inkFor, contrast, isLockedOn, moveRow, previewOf, rows, storyInfo, validateDraft, type CardDraft, type HomeCardsView } from "./model.ts";

/** Home cards admin (contract 0.18.211; Rules plan/HOMECARDS-JOB1-STEPS-S3.md A-3, J F4/F5, K-A). */
const L = (s: string) => ({ sv: s, en: s, fr: s });
const good: CardDraft = { on: true, title: L("Ride safely"), body: L("Share your trip."), button: L("Read more"), action: "open_safety", colour: "#30506E" };
const view = (over: Partial<HomeCardsView> = {}): HomeCardsView => structuredClone({ ...HOME_CARDS_FIXTURE, ...over });

test("last_on_switch_disabled: the only ON card is locked", () => {
  const v = view({ banners: [] });
  v.cards[1]!.on = false;
  assert.equal(isLockedOn(v, "card:hc_planaheadse"), true);
  v.cards[1]!.on = true;
  assert.equal(isLockedOn(v, "card:hc_planaheadse"), false);
});

test("last_card_counts_banners: an ON banner keeps the last card free", () => {
  const v = view();
  v.cards[1]!.on = false;
  assert.equal(isLockedOn(v, "card:hc_planaheadse"), false, "banner 1 is on");
  v.banners![0]!.on = false;
  assert.equal(isLockedOn(v, "card:hc_planaheadse"), true);
});

test("order_drag_saves: drag sends PUT /admin/home-cards/order with the new order", async () => {
  assert.deepEqual(moveRow(["a", "b", "c"], 2, 0), ["c", "a", "b"]);
  const calls: Array<{ path: string; init?: RequestInit }> = [];
  const api = buildApi(async (path, init) => { calls.push({ path, init }); return view(); });
  await api.order("SE", ["hc_safety01", "hc_planaheadse"]);
  assert.equal(calls[0]!.path, "/admin/home-cards/order?country=SE");
  assert.equal(calls[0]!.init!.method, "PUT");
  assert.deepEqual(JSON.parse(String(calls[0]!.init!.body)), { cards: ["hc_safety01", "hc_planaheadse"] });
});

test("banner_order_saved + banner_group_lists_content_banners", () => {
  const r = rows(view());
  assert.deepEqual(r.map((x) => x.key), ["card:hc_planaheadse", "card:hc_safety01", "banner:rider-banner-1", "banner:rider-banner-2"]);
  assert.equal(r.filter((x) => x.type === "banner").length, 2);
});

test("three_langs_required: title, body, button in sv, en and fr within limits", () => {
  assert.equal(validateDraft(good), null);
  assert.equal(validateDraft({ ...good, title: { sv: "A", en: "B", fr: "" } }), "texts_required");
  assert.equal(validateDraft({ ...good, body: undefined }), "texts_required");
  assert.equal(validateDraft({ ...good, title: L("x".repeat(41)) }), "texts_required");
  assert.equal(validateDraft({ ...good, button: L("x".repeat(21)) }), "texts_required");
  assert.equal(validateDraft({ on: true, action: "open_schedule", colour: "#30506E" }, "plan_ahead"), null);
});

test("alt_text_three_langs_required when a picture is set", () => {
  assert.equal(validateDraft({ ...good, hasImage: true }), "alt_required");
  assert.equal(validateDraft({ ...good, hasImage: true, alt: L("A car at night") }), null);
});

test("action_enum_only_no_url and bad colour", () => {
  assert.deepEqual([...ACTIONS], ["open_schedule", "open_plan_ride", "open_safety", "open_promotion_details"]);
  assert.equal(validateDraft({ ...good, action: "open_url" }), "unknown_action");
  assert.equal(validateDraft({ ...good, colour: "#30506e" }), "bad_colour");
});

test("ink_ge_4_5_for_card_colour: contract fixture pairs", () => {
  const pairs = [["#30506E", "#FFFFFF"], ["#FFFFFF", "#000000"], ["#FFD400", "#000000"], ["#777777", "#000000"], ["#1A7F37", "#FFFFFF"], ["#E5F2FF", "#000000"]];
  for (const [c, ink] of pairs) {
    assert.equal(inkFor(c!), ink, c);
    assert.ok(contrast(c!, ink!) >= 4.5, c);
  }
});

test("crop_frame_fixed_aspect: every crop is 3:4 and inside the picture", () => {
  for (const img of [{ width: 4000, height: 3000 }, { width: 1000, height: 3000 }, { width: 600, height: 800 }]) {
    for (const crop of [{ zoom: 1, dx: 0, dy: 0 }, { zoom: 2.5, dx: 1, dy: -1 }, { zoom: 9, dx: 5, dy: 5 }]) {
      const r = cropRect(img, crop);
      assert.ok(Math.abs(r.width / r.height - 0.75) < 1e-9);
      assert.ok(r.x >= -1e-9 && r.y >= -1e-9 && r.x + r.width <= img.width + 1e-6 && r.y + r.height <= img.height + 1e-6);
    }
  }
  assert.equal(checkUpload({ type: "image/gif", size: 10 }), "image_bad_type");
  assert.equal(checkUpload({ type: "image/png", size: 9_000_000 }), "image_too_big");
  assert.equal(checkUpload({ type: "image/webp", size: 100 }), null);
});

test("preview_matches_card: texts, colour and ink of the card; plan ahead keeps today's texts", () => {
  const p = previewOf(HOME_CARDS_FIXTURE.cards[1]!, "sv");
  assert.deepEqual([p.title, p.button, p.colour, p.ink], ["Res tryggt", "Läs mer", "#1A7F37", "#FFFFFF"]);
  assert.equal(previewOf(HOME_CARDS_FIXTURE.cards[0]!, "en").button, "Schedule a ride");
});

test("one_card_info_like_today: 1 on = no story; 3 on = story of 3, 4 s", () => {
  const v = view();
  assert.deepEqual(storyInfo(v), { n: 3, story: true, seconds: 4 });
  v.cards[1]!.on = false; v.banners![0]!.on = false;
  assert.deepEqual(storyInfo(v), { n: 1, story: false, seconds: 4 });
});

test("read_only_without_publish", () => {
  assert.equal(canEdit(["settings.read"]), false);
  assert.equal(canEdit(["settings.read", "settings.publish"]), true);
});

test("country on every call: list, create, settings, image", async () => {
  const paths: string[] = [];
  const api = buildApi(async (path) => { paths.push(path); return view(); });
  await api.list("FR");
  await api.create("FR", good);
  await api.setServe("FR", true);
  await api.update("hc_safety01", good);
  assert.deepEqual(paths, ["/admin/home-cards?country=FR", "/admin/home-cards?country=FR", "/admin/home-cards/settings?country=FR", "/admin/home-cards/hc_safety01"]);
});
