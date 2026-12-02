import contract from "../../../contracts/contract.json" with { type: "json" };

/**
 * v0.18.192 (contract.json#searchingSheet; owner 2026-11-30 "Ok so now build"): the rider searching sheet cards per zone
 * (RiderAppConfig.searchingSheet). Dispatch › Safety, card "Searching sheet cards". The same reading rules as the server:
 * a missing or bad value = the default, the four cards always present (stored order first).
 */
export const SEARCHING_CARD_IDS = ["safety", "payment", "places", "game"] as const;
export type SearchingCardId = (typeof SEARCHING_CARD_IDS)[number];
export type CardLang = { sv: string; fr: string; en: string };
export type SearchingCard = { id: SearchingCardId; on: boolean; image: string | null; title: CardLang; text: CardLang; button: CardLang };
export type SearchingSheet = { autoAdvanceSeconds: number; gameOn: boolean; popupImage: string | null; cards: SearchingCard[] };

const D = (contract.configDefaults as unknown as { searchingSheet: SearchingSheet }).searchingSheet;
export const CARD_TEXT_MAX = { title: 80, text: 160, button: 30 } as const;
/** The largest uploaded picture kept in the document (characters of its data URL). */
/** 150,000 characters each: five pictures plus texts must fit in the server's 1 MB save body. */
export const IMAGE_MAX_CHARS = 150_000;

export function searchingSheetDefault(): SearchingSheet {
  return structuredClone(D);
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
export const validSeconds = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v) && (v === 0 || (v >= 3 && v <= 60));
export function validImage(v: unknown): v is string {
  if (typeof v !== "string") return false;
  if (v.startsWith("https://")) return v.length <= 2048 && !/\s/.test(v);
  return /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(v) && v.length <= IMAGE_MAX_CHARS;
}
const okText = (v: unknown, max: number): v is string => typeof v === "string" && v.trim().length >= 1 && v.length <= max;
const langOf = (raw: unknown, base: CardLang, max: number): CardLang => {
  const o = isObj(raw) ? raw : {};
  return { sv: okText(o["sv"], max) ? o["sv"] : base.sv, fr: okText(o["fr"], max) ? o["fr"] : base.fr, en: okText(o["en"], max) ? o["en"] : base.en };
};

/** The setting read from a stored value (rider document or the zone rules). */
export function searchingSheetOf(raw: unknown): SearchingSheet {
  const own = isObj(raw) ? raw : {};
  const d = searchingSheetDefault();
  const seen = new Set<string>();
  const cards: SearchingCard[] = [];
  for (const c of Array.isArray(own["cards"]) ? own["cards"] : []) {
    if (!isObj(c)) continue;
    const base = d.cards.find((x) => x.id === c["id"]);
    if (!base || seen.has(base.id)) continue;
    seen.add(base.id);
    cards.push({ id: base.id, on: typeof c["on"] === "boolean" ? c["on"] : base.on, image: validImage(c["image"]) ? c["image"] : null, title: langOf(c["title"], base.title, CARD_TEXT_MAX.title), text: langOf(c["text"], base.text, CARD_TEXT_MAX.text), button: langOf(c["button"], base.button, CARD_TEXT_MAX.button) });
  }
  for (const base of d.cards) if (!seen.has(base.id)) cards.push(base);
  return {
    autoAdvanceSeconds: validSeconds(own["autoAdvanceSeconds"]) ? own["autoAdvanceSeconds"] : d.autoAdvanceSeconds,
    gameOn: typeof own["gameOn"] === "boolean" ? own["gameOn"] : d.gameOn,
    popupImage: validImage(own["popupImage"]) ? own["popupImage"] : null,
    cards,
  };
}

/** Moves card [index] one place up (-1) or down (+1); the order is the order the rider sees. */
export function moveCard(sheet: SearchingSheet, index: number, by: -1 | 1): SearchingSheet {
  const to = index + by;
  if (to < 0 || to >= sheet.cards.length) return sheet;
  const cards = [...sheet.cards];
  [cards[index], cards[to]] = [cards[to]!, cards[index]!];
  return { ...sheet, cards };
}

/** The image a typed link gives: an https link, else null (refused). */
export function imageFromLink(link: string): string | null {
  const v = link.trim();
  return v.startsWith("https://") && validImage(v) ? v : null;
}

/**
 * Compresses an uploaded picture in the browser to a JPEG data URL under IMAGE_MAX_CHARS (longest side 720 px, then
 * lower quality / size until it fits). Null when it cannot be made small enough.
 */
/** Longest side (px) and JPEG quality tried in order until the picture is at most IMAGE_MAX_CHARS. */
export const COMPRESS_STEPS = [[720, 0.8], [720, 0.68], [600, 0.62], [480, 0.55], [400, 0.5], [320, 0.45]] as const;

export async function compressUpload(file: Blob): Promise<string | null> {
  const bitmap = await createImageBitmap(file);
  for (const [side, quality] of COMPRESS_STEPS) {
    const scale = Math.min(1, side / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    canvas.getContext("2d")?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const url = canvas.toDataURL("image/jpeg", quality);
    if (validImage(url)) return url;
  }
  return null;
}
