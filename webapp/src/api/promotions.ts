import { tr } from "../i18n/index.ts";

/**
 * Movera promotions, admin side (contract 0.18.213 additions, DRAFT): the calls of /admin/promotions and their shapes.
 * Money is { amountMinor, currency }. Every write carries the version the screen last read (expectedVersion), so two
 * admins cannot overwrite each other. The same functions run on the live server and on the demo store
 * (api/promotionsDemo.ts), which follows the same rules.
 */
export type PromoMoney = { amountMinor: number; currency: string };
export type PromoNames = { sv?: string; en?: string; fr?: string };
export type PromotionAudience = "everyone" | "group" | "picked";
export type PromotionStatus = "draft" | "running" | "paused" | "ended";
export type PausedReason = "admin" | "budget" | null;

export type PromotionInput = {
  country: string;
  zoneIds?: string[];
  currency: string;
  timeZone: string;
  names: PromoNames;
  texts?: PromoNames;
  audience: PromotionAudience;
  groupId?: string | null;
  pickedRiderIds?: string[];
  percentOff: number;
  capMinor: number;
  minFareMinor?: number;
  categoryIds?: string[];
  ridesPerRider: number;
  budgetMinor: number;
  maxRiders?: number | null;
  minDistanceMeters?: number;
  startsLocal: string;
  endsLocal: string;
  bandColour?: string;
  tagColour?: string;
  showOnHome?: boolean;
  designs?: { mediaId: string; enabled?: boolean; descriptions?: PromoNames }[];
  /** The Home card (the picture inside the tab on the rider's Home). Start needs one. */
  cardId?: string | null;
};

/** A Home card picture of the library: PNG or WebP, exactly 360 x 300 px (120 x 100 pt at 3x), at most 400 KB. Never deleted, only archived. */
export type PromotionCard = {
  cardId: string;
  name: string;
  alt: { sv: string; en: string; fr: string };
  /** urls are paths from the API origin (or a data: address in the demo). */
  image: { urls: { "3x": string }; width: number; height: number; mediaType: string; byteSize: number };
  builtIn: boolean;
  archived: boolean;
  createdAt: string;
};

export type PromotionDesign = { designId: string; mediaId: string; enabled: boolean; descriptions: PromoNames };

export type Promotion = {
  promotionId: string;
  country: string;
  zoneIds: string[];
  currency: string;
  timeZone: string;
  names: PromoNames;
  texts: PromoNames;
  audience: PromotionAudience;
  groupId: string | null;
  pickedRiderIds: string[];
  percentOff: number;
  cap: PromoMoney;
  minFare: PromoMoney;
  categoryIds: string[];
  ridesPerRider: number;
  budget: PromoMoney;
  /** paid + held. */
  budgetUsed: PromoMoney;
  paid: PromoMoney;
  held: PromoMoney;
  maxRiders: number | null;
  minDistanceMeters: number;
  startsLocal: string;
  endsLocal: string;
  startsAt: string;
  endsAt: string;
  look: { bandColour: string; tagColour: string };
  showOnHome: boolean;
  designs: PromotionDesign[];
  cardId: string | null;
  card: PromotionCard | null;
  status: PromotionStatus;
  pausedReason: PausedReason;
  version: number;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
};

export type PromotionResults = {
  promotionId: string;
  status: PromotionStatus;
  pausedReason: PausedReason;
  rides: number;
  riders: number;
  ridersReached: number;
  ridersWaiting: number;
  discountGiven: PromoMoney;
  creditPaid: PromoMoney;
  held: PromoMoney;
  budget: PromoMoney;
  budgetLeft: PromoMoney;
  designs: { designId: string; mediaId: string; enabled: boolean; views: number; taps: number }[];
};

/** The three calls a screen needs; the live client and the demo store both have them (writes add the Idempotency-Key). */
export type PromotionsHttp = {
  json: <T>(path: string) => Promise<T>;
  put: <T>(path: string, body: unknown) => Promise<T>;
  post: <T>(path: string, body?: unknown) => Promise<T>;
  /** POST multipart/form-data (the card picture). */
  upload: <T>(path: string, form: FormData) => Promise<T>;
};

export type PromotionStep = "start" | "pause" | "end";
export const PROMOTIONS_PATH = "/admin/promotions";
const one = (promotionId: string) => `${PROMOTIONS_PATH}/${encodeURIComponent(promotionId)}`;

export type ListQuery = { country: string; status?: PromotionStatus; cursor?: string | null; limit?: number };
export function listPath({ country, status, cursor, limit = 50 }: ListQuery): string {
  const query = new URLSearchParams({ country });
  if (status) query.set("status", status);
  if (cursor) query.set("cursor", cursor);
  query.set("limit", String(limit));
  return `${PROMOTIONS_PATH}?${query.toString()}`;
}

/** One page, newest first. */
export const listPromotions = (http: PromotionsHttp, query: ListQuery) => http.json<{ promotions: Promotion[]; nextCursor: string | null }>(listPath(query));

/** Every promotion of a country (follows nextCursor; stops after `maxPages` pages so a broken cursor cannot loop). */
export async function listAllPromotions(http: PromotionsHttp, country: string, maxPages = 20): Promise<Promotion[]> {
  const out: Promotion[] = [];
  let cursor: string | null = null;
  for (let page = 0; page < maxPages; page += 1) {
    const answer = await listPromotions(http, { country, cursor });
    out.push(...answer.promotions);
    cursor = answer.nextCursor;
    if (!cursor) break;
  }
  return out;
}

export const readPromotion = (http: PromotionsHttp, promotionId: string) => http.json<Promotion>(one(promotionId));
export const createPromotion = (http: PromotionsHttp, promotion: PromotionInput) => http.post<Promotion>(PROMOTIONS_PATH, promotion);
export const editPromotion = (http: PromotionsHttp, promotionId: string, expectedVersion: number, promotion: PromotionInput) =>
  http.put<Promotion>(one(promotionId), { expectedVersion, promotion });
export const promotionStep = (http: PromotionsHttp, promotionId: string, step: PromotionStep, expectedVersion: number) =>
  http.post<Promotion>(`${one(promotionId)}/${step}`, { expectedVersion });
export const changePromotionBudget = (http: PromotionsHttp, promotionId: string, expectedVersion: number, budgetMinor: number) =>
  http.put<Promotion>(`${one(promotionId)}/budget`, { expectedVersion, budgetMinor });
export const readPromotionResults = (http: PromotionsHttp, promotionId: string) => http.json<PromotionResults>(`${one(promotionId)}/results`);
/** Who holds this promotion's riders now (a rider is in one promotion at a time; they join this one when the other ends). Never a refusal. */
export { heldRidersPath, readHeldRiders, type HeldRidersAnswer } from "./promotionOverlap.ts";

/* ---------------------------------------------------------------- Home cards */

export const CARDS_PATH = `${PROMOTIONS_PATH}/cards`;
export const CARD_RULES = { width: 360, height: 300, maxBytes: 400 * 1024, types: ["image/png", "image/webp"] } as const;
export type CardFields = { name: string; alt: { sv: string; en: string; fr: string } };

export const listCards = (http: PromotionsHttp, includeArchived = false) =>
  http.json<{ cards: PromotionCard[] }>(`${CARDS_PATH}?includeArchived=${includeArchived ? "true" : "false"}`).then((answer) => answer.cards);
export function cardForm(file: Blob, fields: CardFields, fileName = "card"): FormData {
  const form = new FormData();
  form.append("file", file, fileName);
  form.append("name", fields.name.trim());
  form.append("altSv", fields.alt.sv.trim());
  form.append("altEn", fields.alt.en.trim());
  form.append("altFr", fields.alt.fr.trim());
  return form;
}
export const uploadCard = (http: PromotionsHttp, file: Blob, fields: CardFields, fileName?: string) => http.upload<PromotionCard>(CARDS_PATH, cardForm(file, fields, fileName));
export const updateCard = (http: PromotionsHttp, card: Pick<PromotionCard, "cardId" | "name" | "alt">, archived: boolean) =>
  http.put<PromotionCard>(`${CARDS_PATH}/${encodeURIComponent(card.cardId)}`, { name: card.name, alt: card.alt, archived });

/** The picture's address for an <img>: the server's path after the API origin; a full or data: address stays as it is. */
export const cardSrc = (card: Pick<PromotionCard, "image">, origin: string) => {
  const url = card.image.urls["3x"];
  return /^(data:|blob:|https?:)/.test(url) ? url : `${origin.replace(/\/$/, "")}${url}`;
};

/** Width and height read from the first bytes of a PNG or WebP file (no decoding); null when it is neither. */
export function imageSizeOf(bytes: Uint8Array): { type: "image/png" | "image/webp"; width: number; height: number } | null {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const ascii = (at: number, length: number) => String.fromCharCode(...bytes.subarray(at, at + length));
  if (bytes.length >= 24 && view.getUint32(0) === 0x89504e47 && view.getUint32(4) === 0x0d0a1a0a && ascii(12, 4) === "IHDR") {
    return { type: "image/png", width: view.getUint32(16), height: view.getUint32(20) };
  }
  if (bytes.length >= 30 && ascii(0, 4) === "RIFF" && ascii(8, 4) === "WEBP") {
    const kind = ascii(12, 4);
    const u24 = (at: number) => bytes[at]! | (bytes[at + 1]! << 8) | (bytes[at + 2]! << 16);
    if (kind === "VP8X") return { type: "image/webp", width: u24(24) + 1, height: u24(27) + 1 };
    if (kind === "VP8 ") return { type: "image/webp", width: view.getUint16(26, true) & 0x3fff, height: view.getUint16(28, true) & 0x3fff };
    if (kind === "VP8L") {
      const bits = view.getUint32(21, true);
      return { type: "image/webp", width: (bits & 0x3fff) + 1, height: ((bits >> 14) & 0x3fff) + 1 };
    }
  }
  return null;
}

export type CardProblem = "card_image_bad_type" | "card_image_wrong_size" | "card_image_too_big" | "card_name_required" | "card_alt_required";
/** The checks made in the browser before sending, with the server's own reason names. */
export function cardProblems(file: { bytes: Uint8Array; type?: string } | null, fields: CardFields): CardProblem[] {
  const out: CardProblem[] = [];
  if (file) {
    const size = imageSizeOf(file.bytes);
    if (!size || (file.type && !CARD_RULES.types.includes(file.type as "image/png"))) out.push("card_image_bad_type");
    else if (size.width !== CARD_RULES.width || size.height !== CARD_RULES.height) out.push("card_image_wrong_size");
    if (file.bytes.byteLength > CARD_RULES.maxBytes) out.push("card_image_too_big");
  } else out.push("card_image_bad_type");
  if (!fields.name.trim()) out.push("card_name_required");
  if (!fields.alt.sv.trim() || !fields.alt.en.trim() || !fields.alt.fr.trim()) out.push("card_alt_required");
  return out;
}

type Refusal = { status?: number; code?: string; reason?: string | null; message?: string };

/** True when the server said the record changed under the screen: reload it, then try again. */
export function isStaleVersion(error: unknown): boolean {
  const e = error as Refusal | null;
  return e?.status === 409 && (e.code === "version_mismatch" || e.reason === "promotion_changed" || e.reason === "version_mismatch");
}

/** The server's refusal in plain words, in the admin's language. */
export function promotionRefusalText(error: unknown): string {
  const e = (error ?? {}) as Refusal;
  if (e.reason === "card_image_bad_type") return tr("The picture must be a PNG or WebP file.");
  if (e.reason === "card_image_wrong_size") return tr("The picture must be exactly 360 × 300 pixels.");
  if (e.reason === "card_image_too_big") return tr("The picture is too big. At most 400 KB.");
  if (e.reason === "card_name_required") return tr("Give the card a name.");
  if (e.reason === "card_alt_required") return tr("Describe the picture in Swedish, English and French.");
  if (e.reason === "card_required") return tr("Choose a Home card first (step Home card).");
  if (e.reason === "card_not_found") return tr("This Home card is gone or archived. Choose another card.");
  if (e.reason === "promotions_need_movera_credit") return tr("Turn on Movera discount credit in this country first. Promotions pay the discount to the driver as Movera credit.");
  if (e.reason === "promotions_off") return tr("Promotions are off in this country. Turn them on in Settings first.");
  if (e.reason === "three_languages_required") return tr("Write the name and the rider text in Swedish, English and French first.");
  if (e.reason === "budget_used") return tr("The budget is used up. Raise the budget first.");
  if (e.reason === "promotion_locked_field") return tr("This promotion has started. Only the name, the text, the end date, the colours and the Home screen can change. The budget has its own button.");
  if (e.reason === "promotion_ended") return tr("This promotion has ended. It cannot be changed.");
  if (isStaleVersion(error)) return tr("Someone else changed this promotion. It was loaded again; check it and try again.");
  if (e.status === 403 && e.reason === "zone_out_of_scope") return tr("This is outside your zones.");
  if (e.status === 403) return tr("Your role cannot do that.");
  if (e.status === 401) return tr("Sign in again.");
  if (e.status === 404) return tr("This promotion was not found.");
  if (e.status === 400 || e.status === 422) return tr("The server did not accept these values. Check the form and try again.");
  return tr("That did not work. Try again.");
}
