/**
 * Home cards (contract 0.18.211, contract.json#homeCards; Rules plan/HOMECARDS-JOB1-STEPS-S3.md A-3, J, K-A).
 * Pure rules used by the admin page, editor, crop dialog and phone preview. Every value mirrors the contract.
 */
export type Lang = "sv" | "en" | "fr";
export type Localized = Record<Lang, string>;
export const LANGS: Lang[] = ["sv", "en", "fr"];
export const LIMITS = { title: 40, body: 80, button: 20, alt: 120 } as const;
export const ACTIONS = ["open_schedule", "open_plan_ride", "open_safety", "open_promotion_details"] as const;
export type Action = (typeof ACTIONS)[number];
export const COLOUR = /^#[0-9A-F]{6}$/;
export const STORY = { storySeconds: 4, switchMs: 900 } as const;
/** contract.json#homeCards.image.out: the fixed card picture box, 3:4. */
export const IMAGE_OUT = { width: 456, height: 608, aspect: 3 / 4 } as const;
export const IMAGE_IN = { mediaTypes: ["image/jpeg", "image/png", "image/webp"], maxBytes: 8_388_608 } as const;

export type HomeCard = {
  id: string; country: string; kind: "plan_ahead" | "default"; on: boolean; order: number;
  title?: Localized; body?: Localized; button?: Localized; alt?: Localized;
  action: string; colour: string; ink: string; imageUrl?: string; imageBytes?: number; imageVersion: number; updatedAt: string;
};
/** K-A: an existing Content banner shown as a card (edit stays in Content). */
export type BannerCard = { id: string; title: string; on: boolean; order: number };
export type HomeCardsView = { country: string; serve: boolean; storySeconds: number; switchMs: number; cards: HomeCard[]; banners?: BannerCard[] };
export type CardDraft = { on: boolean; title?: Localized; body?: Localized; button?: Localized; alt?: Localized; action: string; colour: string; hasImage?: boolean };

const okText = (v: Localized | undefined, limit: number) => !!v && LANGS.every((l) => typeof v[l] === "string" && v[l].trim().length >= 1 && v[l].length <= limit);

/** Same reasons the server answers (contract.json#homeCards.errors); null = accepted. */
export function validateDraft(d: CardDraft, kind: HomeCard["kind"] = "default"): string | null {
  if (!(ACTIONS as readonly string[]).includes(d.action)) return "unknown_action";
  if (!COLOUR.test(d.colour)) return "bad_colour";
  if (kind === "plan_ahead") return null;
  if (!okText(d.title, LIMITS.title) || !okText(d.body, LIMITS.body) || !okText(d.button, LIMITS.button)) return "texts_required";
  if ((d.hasImage || d.alt) && !okText(d.alt, LIMITS.alt)) return "alt_required";
  return null;
}

function luminance(hex: string): number {
  const ch = (i: number) => { const x = parseInt(hex.slice(i, i + 2), 16) / 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; };
  return 0.2126 * ch(1) + 0.7152 * ch(3) + 0.0722 * ch(5);
}
export function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}
/** contract.json#homeCards.ink: black or white, whichever contrasts more. */
export const inkFor = (colour: string) => (contrast(colour, "#000000") >= contrast(colour, "#FFFFFF") ? "#000000" : "#FFFFFF");

/** Everything in the story slot, in order: default cards and (K-A) Content banners. */
export type Row = { key: string; type: "card" | "banner"; id: string; on: boolean; order: number };
export function rows(view: HomeCardsView): Row[] {
  const all: Row[] = [
    ...view.cards.map((c) => ({ key: `card:${c.id}`, type: "card" as const, id: c.id, on: c.on, order: c.order })),
    ...(view.banners ?? []).map((b) => ({ key: `banner:${b.id}`, type: "banner" as const, id: b.id, on: b.on, order: b.order })),
  ];
  return all.sort((a, b) => a.order - b.order);
}
export const onCount = (view: HomeCardsView) => rows(view).filter((r) => r.on).length;
/** The last ON card (banners count, K-A) cannot be turned off; the server answers 409 last_card_on too. */
export const isLockedOn = (view: HomeCardsView, key: string) => { const r = rows(view).find((x) => x.key === key); return !!r && r.on && onCount(view) === 1; };

/** Info line under the list: one card on = like today; more = a story. */
export function storyInfo(view: HomeCardsView): { n: number; story: boolean; seconds: number } {
  const n = onCount(view);
  return { n, story: n > 1, seconds: view.storySeconds };
}

/** Drag from index `from` to `to`; returns the new key order (sent as PUT /admin/home-cards/order). */
export function moveRow(keys: string[], from: number, to: number): string[] {
  const next = keys.slice();
  const [m] = next.splice(from, 1);
  if (m === undefined) return keys;
  next.splice(Math.max(0, Math.min(to, next.length)), 0, m);
  return next;
}

/** Crop in the fixed 3:4 frame. zoom >= 1 (1 = the picture just covers the frame); offset in -1..1 of the free room. */
export type Crop = { zoom: number; dx: number; dy: number };
export function cropRect(img: { width: number; height: number }, crop: Crop): { x: number; y: number; width: number; height: number } {
  const zoom = Math.max(1, Math.min(crop.zoom, 5));
  const imgAspect = img.width / img.height;
  let w: number; let h: number;
  if (imgAspect > IMAGE_OUT.aspect) { h = img.height / zoom; w = h * IMAGE_OUT.aspect; } else { w = img.width / zoom; h = w / IMAGE_OUT.aspect; }
  const clamp = (v: number) => Math.max(-1, Math.min(1, v));
  const x = ((img.width - w) / 2) * (1 + clamp(crop.dx));
  const y = ((img.height - h) / 2) * (1 + clamp(crop.dy));
  return { x, y, width: w, height: h };
}
/** Upload checks before the server (it re-checks): type and size. */
export function checkUpload(file: { type: string; size: number }): string | null {
  if (!(IMAGE_IN.mediaTypes as readonly string[]).includes(file.type)) return "image_bad_type";
  if (file.size > IMAGE_IN.maxBytes) return "image_too_big";
  return null;
}

/** What the phone shows for a card: the plan_ahead card keeps today's built-in texts. */
export const PLAN_AHEAD_TEXT: Record<Lang, { title: string; button: string }> = {
  sv: { title: "Planera i förväg. Res i tid.", button: "Boka en resa" }, // i18n-ignore: rider app texts per language
  en: { title: "Plan ahead. Ride on time.", button: "Schedule a ride" }, // i18n-ignore: rider app texts per language
  fr: { title: "Planifiez. Partez à l'heure.", button: "Réserver" }, // i18n-ignore: rider app texts per language
};
export function previewOf(card: Pick<HomeCard, "kind" | "title" | "button" | "colour" | "imageUrl" | "alt">, lang: Lang) {
  const plan = card.kind === "plan_ahead";
  return {
    title: plan ? PLAN_AHEAD_TEXT[lang].title : card.title?.[lang] ?? "",
    button: plan ? PLAN_AHEAD_TEXT[lang].button : card.button?.[lang] ?? "",
    colour: card.colour, ink: inkFor(card.colour), imageUrl: card.imageUrl, alt: card.alt?.[lang],
  };
}

/** settings.publish is needed for every change; without it the page is read only. */
export const canEdit = (permissions: readonly string[]) => permissions.includes("settings.publish");
