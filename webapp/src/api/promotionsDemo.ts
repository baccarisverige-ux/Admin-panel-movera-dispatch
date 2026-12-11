import { ApiError } from "./httpClient.ts";
import { OVERLAP_REASON, overlapDetails, overlapsOf } from "./promotionOverlap.ts";
import { cardProblems, type Promotion, type PromotionCard, type PromotionInput, type PromotionResults, type PromotionsHttp, type PromotionStatus } from "./promotions.ts";

/**
 * The demo build's stand-in for /admin/promotions (contract 0.18.213 additions, DRAFT) and for the two country
 * switches it depends on, kept in memory. It follows the server's rules (version check, locked fields once started,
 * the refusal reasons), so the screens behave in the demo as on the live server. No live call ever comes here.
 */
export type DemoCountryRules = { promotions: { enabled: boolean }; moveraCredit: { enabled: boolean } };
export type PromotionsDemoStore = {
  http: PromotionsHttp;
  /** The demo country document: promotions.enabled (default OFF) and moveraCredit.enabled. */
  rulesOf: (country: string) => DemoCountryRules;
  /** Sets promotions.enabled; refused like the server while moveraCredit.enabled is off. */
  setPromotionsEnabled: (country: string, on: boolean) => DemoCountryRules;
};

/** What may change once a promotion has started (running or paused). Everything else is locked. */
export const FREE_AFTER_START: readonly (keyof PromotionInput)[] = ["names", "texts", "endsLocal", "bandColour", "tagColour", "showOnHome", "designs"];

const refuse = (status: number, reason: string, code?: string, details?: string[]): never => {
  throw new ApiError(status, reason, { reason, ...(code ? { code: code as never } : {}), ...(details ? { details } : {}) });
};
const money = (amountMinor: number, currency: string) => ({ amountMinor, currency });
const LANGS = ["sv", "en", "fr"] as const;
/** A zone-local "2026-12-24T18:00" as an instant; the demo reads it as UTC (the server uses the time zone). */
const instant = (local: string) => `${local.length === 16 ? `${local}:00` : local}.000Z`;

function comparable(p: Promotion): Record<keyof PromotionInput, unknown> {
  return {
    country: p.country, zoneIds: p.zoneIds, currency: p.currency, timeZone: p.timeZone, names: p.names, texts: p.texts, audience: p.audience,
    groupId: p.groupId, pickedRiderIds: p.pickedRiderIds, percentOff: p.percentOff, capMinor: p.cap.amountMinor, minFareMinor: p.minFare.amountMinor,
    categoryIds: p.categoryIds, ridesPerRider: p.ridesPerRider, budgetMinor: p.budget.amountMinor, maxRiders: p.maxRiders, minDistanceMeters: p.minDistanceMeters,
    startsLocal: p.startsLocal, endsLocal: p.endsLocal, bandColour: p.look.bandColour, tagColour: p.look.tagColour, showOnHome: p.showOnHome,
    designs: p.designs.map((d) => ({ mediaId: d.mediaId, enabled: d.enabled, descriptions: d.descriptions })),
    cardId: p.cardId,
  };
}

/** The ready-made card: a plain neutral placeholder drawn here (the owner sends the final artwork later). */
const PLACEHOLDER_SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="360" height="300" viewBox="0 0 360 300"><rect width="360" height="300" fill="#E5E7EB"/><circle cx="180" cy="128" r="54" fill="#CBD5E1"/><path d="M180 96v64M148 128h64" stroke="#F8FAFC" stroke-width="14" stroke-linecap="round"/><rect x="96" y="214" width="168" height="18" rx="9" fill="#CBD5E1"/></svg>';
export const PLACEHOLDER_CARD: PromotionCard = {
  cardId: "pcd_placeholder",
  name: "Placeholder",
  alt: { sv: "Platshållare för kampanjkort", en: "Promotion card placeholder", fr: "Carte de promotion provisoire" },
  image: { urls: { "3x": `data:image/svg+xml;utf8,${encodeURIComponent(PLACEHOLDER_SVG)}` }, width: 360, height: 300, mediaType: "image/png", byteSize: PLACEHOLDER_SVG.length },
  builtIn: true,
  archived: false,
  createdAt: "2026-12-01T09:00:00.000Z",
};

function toBase64(bytes: Uint8Array): string {
  let text = "";
  for (let at = 0; at < bytes.length; at += 0x8000) text += String.fromCharCode(...bytes.subarray(at, at + 0x8000));
  return btoa(text);
}

function build(input: PromotionInput, base: Promotion | null, id: string, now: string, cards: readonly PromotionCard[] = []): Promotion {
  const cardId = input.cardId === undefined ? base?.cardId ?? null : input.cardId;
  const card = cardId ? cards.find((c) => c.cardId === cardId) ?? null : null;
  // An unknown card, or one archived after it was chosen for another promotion, cannot be saved (a card it already has stays).
  if (cardId && (!card || (card.archived && cardId !== base?.cardId))) refuse(400, "card_not_found");
  if (!(input.percentOff >= 1 && input.percentOff <= 100) || !(input.capMinor > 0) || !(input.ridesPerRider > 0) || !(input.budgetMinor > 0)) refuse(400, "validation_failed");
  const currency = input.currency;
  return {
    promotionId: id,
    country: input.country,
    zoneIds: input.zoneIds ?? [],
    currency,
    timeZone: input.timeZone,
    names: { ...input.names },
    texts: { ...(input.texts ?? {}) },
    audience: input.audience,
    groupId: input.audience === "group" ? input.groupId ?? null : null,
    pickedRiderIds: input.audience === "picked" ? [...(input.pickedRiderIds ?? [])] : [],
    percentOff: input.percentOff,
    cap: money(input.capMinor, currency),
    minFare: money(input.minFareMinor ?? 0, currency),
    categoryIds: [...(input.categoryIds ?? [])],
    ridesPerRider: input.ridesPerRider,
    budget: money(input.budgetMinor, currency),
    budgetUsed: base?.budgetUsed ?? money(0, currency),
    paid: base?.paid ?? money(0, currency),
    held: base?.held ?? money(0, currency),
    maxRiders: input.maxRiders ?? null,
    minDistanceMeters: input.minDistanceMeters ?? 0,
    startsLocal: input.startsLocal,
    endsLocal: input.endsLocal,
    startsAt: instant(input.startsLocal),
    endsAt: instant(input.endsLocal),
    look: { bandColour: input.bandColour ?? "#111111", tagColour: input.tagColour ?? "#2563EB" },
    showOnHome: input.showOnHome ?? false,
    cardId,
    card: card ? structuredClone(card) : null,
    designs: (input.designs ?? []).map((d, index) => ({ designId: base?.designs[index]?.designId ?? `d${index + 1}`, mediaId: d.mediaId, enabled: d.enabled ?? true, descriptions: { ...(d.descriptions ?? {}) } })),
    status: base?.status ?? "draft",
    pausedReason: base?.pausedReason ?? null,
    version: (base?.version ?? 0) + 1,
    createdBy: base?.createdBy ?? "demo-admin",
    createdAt: base?.createdAt ?? now,
    updatedAt: now,
  };
}

type SeedExtra = { status: PromotionStatus; pausedReason?: "admin" | "budget"; paidMinor?: number; heldMinor?: number; results?: Partial<PromotionResults> };
const SE = { country: "SE", currency: "SEK", timeZone: "Europe/Stockholm" } as const;
const three = (sv: string, en: string, fr: string) => ({ sv, en, fr });
/** Demo rows only (no real rider, code or person): one promotion of each status, newest first. */
const SEED: readonly [id: string, input: PromotionInput, extra: SeedExtra][] = [
  ["P-SPRING", { ...SE, names: { en: "Spring comeback" }, texts: {}, audience: "picked", pickedRiderIds: ["R0006", "R0007", "R0008"], percentOff: 15, capMinor: 3_000, categoryIds: ["movera"], ridesPerRider: 1, budgetMinor: 1_000_000, minDistanceMeters: 1_000, startsLocal: "2027-03-01T00:00", endsLocal: "2027-03-31T23:59" },
    { status: "draft" }],
  // The example of the refusal: two of its riders are still in Airport weeks (paused, not ended), so it cannot be saved or started. Its dates are later; dates do not matter.
  ["P-NEWYEAR", { ...SE, names: three("Nyårsresor", "New Year rides", "Courses du Nouvel An"), texts: three("25 % rabatt runt nyår", "25% off around New Year", "25 % autour du Nouvel An"), audience: "picked", pickedRiderIds: ["R0002", "R0003"], percentOff: 25, capMinor: 5_000, categoryIds: ["movera"], ridesPerRider: 1, budgetMinor: 600_000, minDistanceMeters: 1_000, startsLocal: "2026-12-27T00:00", endsLocal: "2027-01-05T23:59", cardId: "pcd_placeholder" },
    { status: "draft" }],
  // Not "everyone": an everyone promotion that has not ended blocks every other promotion of the country.
  ["P-WINTER", { ...SE, names: three("Vintervälkomst", "Winter welcome", "Bienvenue d'hiver"), texts: three("20 % rabatt på dina 2 första resor", "20% off your first 2 rides", "20 % sur vos 2 premières courses"), audience: "group", groupId: "g-new", percentOff: 20, capMinor: 4_000, categoryIds: ["movera", "comfort"], ridesPerRider: 2, budgetMinor: 5_000_000, minDistanceMeters: 1_000, startsLocal: "2026-12-01T00:00", endsLocal: "2027-01-15T23:59", cardId: "pcd_placeholder", showOnHome: true, designs: [{ mediaId: "m-snow", enabled: true, descriptions: three("Snö i staden", "Snow in the city", "Neige en ville") }] },
    { status: "running", paidMinor: 1_894_000, heldMinor: 40_000, results: { rides: 688, riders: 412, ridersReached: 1_240, ridersWaiting: 0 } }],
  ["P-AIRPORT", { ...SE, names: three("Flygplatsveckor", "Airport weeks", "Semaines aéroport"), texts: three("10 % rabatt till flygplatsen", "10% off to the airport", "10 % vers l'aéroport"), audience: "picked", pickedRiderIds: ["R0002", "R0003", "R0009"], percentOff: 10, capMinor: 5_000, categoryIds: [], ridesPerRider: 3, budgetMinor: 45_000, minDistanceMeters: 5_000, startsLocal: "2026-10-20T00:00", endsLocal: "2026-11-30T23:59", cardId: "pcd_placeholder" },
    { status: "paused", pausedReason: "budget", paidMinor: 45_000, results: { rides: 9, riders: 3, ridersReached: 3, ridersWaiting: 0 } }],
  ["P-AUTUMN", { ...SE, names: three("Höstresor", "Autumn rides", "Courses d'automne"), texts: three("15 % rabatt i oktober", "15% off in October", "15 % en octobre"), audience: "picked", pickedRiderIds: ["R0004", "R0005"], percentOff: 15, capMinor: 3_000, categoryIds: ["movera"], ridesPerRider: 2, budgetMinor: 800_000, minDistanceMeters: 1_000, startsLocal: "2026-10-01T00:00", endsLocal: "2026-10-31T23:59", cardId: "pcd_placeholder" },
    { status: "ended", paidMinor: 612_000, results: { rides: 204, riders: 2, ridersReached: 2, ridersWaiting: 0 } }],
];

export function createPromotionsDemo(options: { seed?: boolean; now?: () => string; rules?: Record<string, DemoCountryRules> } = {}): PromotionsDemoStore {
  const now = options.now ?? (() => new Date().toISOString());
  const rows: Promotion[] = [];
  const cards: PromotionCard[] = [structuredClone(PLACEHOLDER_CARD)];
  let nextCard = 1;
  const stats = new Map<string, Partial<PromotionResults>>();
  const rules: Record<string, DemoCountryRules> = structuredClone(options.rules ?? {});
  let next = 1;
  const rulesOf = (country: string) => (rules[country] ??= { promotions: { enabled: false }, moveraCredit: { enabled: false } });
  if (options.seed !== false) {
    for (const [id, input, extra] of SEED) {
      const p = build(input, null, id, "2026-12-01T09:00:00.000Z", cards);
      const paid = extra.paidMinor ?? 0;
      const held = extra.heldMinor ?? 0;
      rows.push({ ...p, status: extra.status, pausedReason: extra.pausedReason ?? null, paid: money(paid, p.currency), held: money(held, p.currency), budgetUsed: money(paid + held, p.currency) });
      stats.set(id, extra.results ?? {});
    }
  }
  const find = (id: string): Promotion => rows.find((p) => p.promotionId === id) ?? refuse(404, "promotion_not_found");
  const put = (p: Promotion): Promotion => {
    rows[rows.findIndex((x) => x.promotionId === p.promotionId)] = p;
    return structuredClone(p);
  };
  /** Owner hard rule: a rider joins a new promotion only after the current one has ended (dates do not matter). Only Start is refused, like the server, naming the others and the riders; drafts may always be saved. */
  const checkOverlap = (p: Promotion) => {
    const found = overlapsOf(p, rows);
    if (found.length) refuse(409, OVERLAP_REASON, undefined, overlapDetails(found));
  };
  const checkVersion = (p: Promotion, expected: unknown) => {
    if (expected !== p.version) refuse(409, "promotion_changed", "version_mismatch");
  };
  const results = (p: Promotion): PromotionResults => {
    const s = stats.get(p.promotionId) ?? {};
    return {
      promotionId: p.promotionId, status: p.status, pausedReason: p.pausedReason,
      rides: s.rides ?? 0, riders: s.riders ?? 0, ridersReached: s.ridersReached ?? 0, ridersWaiting: s.ridersWaiting ?? 0,
      discountGiven: p.paid, creditPaid: p.paid, held: p.held, budget: p.budget,
      budgetLeft: money(Math.max(0, p.budget.amountMinor - p.budgetUsed.amountMinor), p.currency),
      designs: p.designs.map((d, index) => ({ designId: d.designId, mediaId: d.mediaId, enabled: d.enabled, views: p.status === "draft" ? 0 : 6_100 - index * 2_990, taps: p.status === "draft" ? 0 : 702 - index * 370 })),
    };
  };

  const http: PromotionsHttp = {
    json: async <T,>(path: string) => {
      const [route, search = ""] = path.split("?");
      if (route === "/admin/promotions/cards") {
        const withArchived = new URLSearchParams(search).get("includeArchived") === "true";
        return structuredClone({ cards: cards.filter((c) => withArchived || !c.archived) }) as T;
      }
      if (route === "/admin/promotions") {
        const query = new URLSearchParams(search);
        const limit = Math.max(1, Number(query.get("limit") ?? 50));
        const from = Number(query.get("cursor") ?? 0);
        const list = rows.filter((p) => p.country === query.get("country") && (!query.get("status") || p.status === query.get("status")));
        return structuredClone({ promotions: list.slice(from, from + limit), nextCursor: from + limit < list.length ? String(from + limit) : null }) as T;
      }
      const m = /^\/admin\/promotions\/([^/]+)(\/results)?$/.exec(route!);
      if (!m) return refuse(404, "not_found");
      const p = find(decodeURIComponent(m[1]!));
      return structuredClone(m[2] ? results(p) : p) as T;
    },
    post: async <T,>(path: string, body?: unknown) => {
      if (path === "/admin/promotions") {
        const p = build(body as PromotionInput, null, `P-${String(next).padStart(3, "0")}`, now(), cards);
        // A draft enrols nobody and takes no slot: saving is never refused for overlap; only Start is.
        next += 1;
        rows.unshift(p);
        return structuredClone(p) as T;
      }
      const m = /^\/admin\/promotions\/([^/]+)\/(start|pause|end)$/.exec(path);
      if (!m) return refuse(404, "not_found");
      const p = find(decodeURIComponent(m[1]!));
      checkVersion(p, (body as { expectedVersion?: unknown } | undefined)?.expectedVersion);
      const step = m[2]!;
      if (p.status === "ended") refuse(409, "promotion_ended");
      if (step === "start") {
        if (p.status === "running") refuse(409, "invalid_transition");
        if (!rulesOf(p.country).promotions.enabled) refuse(409, "promotions_off");
        if (!p.cardId) refuse(400, "card_required");
        if (LANGS.some((l) => !p.names[l]?.trim() || !p.texts[l]?.trim())) refuse(400, "three_languages_required");
        if (p.budgetUsed.amountMinor >= p.budget.amountMinor) refuse(409, "budget_used");
        checkOverlap(p);
        return put({ ...p, status: "running", pausedReason: null, version: p.version + 1, updatedAt: now() }) as T;
      }
      if (step === "pause") {
        if (p.status !== "running") refuse(409, "invalid_transition");
        return put({ ...p, status: "paused", pausedReason: "admin", version: p.version + 1, updatedAt: now() }) as T;
      }
      return put({ ...p, status: "ended", pausedReason: null, version: p.version + 1, updatedAt: now() }) as T;
    },
    upload: async <T,>(path: string, form: FormData) => {
      if (path !== "/admin/promotions/cards") return refuse(404, "not_found");
      const file = form.get("file");
      const text = (key: string) => String(form.get(key) ?? "");
      const fields = { name: text("name"), alt: { sv: text("altSv"), en: text("altEn"), fr: text("altFr") } };
      const blob = file instanceof Blob ? file : null;
      const bytes = blob ? new Uint8Array(await blob.arrayBuffer()) : null;
      const problem = cardProblems(bytes ? { bytes, type: blob!.type || undefined } : null, fields)[0];
      if (problem) refuse(400, problem);
      const card: PromotionCard = {
        cardId: `pcd_${String(nextCard++).padStart(3, "0")}`, name: fields.name.trim(), alt: { sv: fields.alt.sv.trim(), en: fields.alt.en.trim(), fr: fields.alt.fr.trim() },
        image: { urls: { "3x": `data:${blob!.type || "image/png"};base64,${toBase64(bytes!)}` }, width: 360, height: 300, mediaType: blob!.type || "image/png", byteSize: bytes!.byteLength },
        builtIn: false, archived: false, createdAt: now(),
      };
      cards.push(card);
      return structuredClone(card) as T;
    },
    put: async <T,>(path: string, body: unknown) => {
      const cardRoute = /^\/admin\/promotions\/cards\/([^/]+)$/.exec(path);
      if (cardRoute) {
        const at = cards.findIndex((c) => c.cardId === decodeURIComponent(cardRoute[1]!));
        if (at < 0) return refuse(404, "card_not_found");
        const sent = body as { name?: string; alt?: PromotionCard["alt"]; archived?: boolean };
        if (!sent.name?.trim()) refuse(400, "card_name_required");
        if (!sent.alt?.sv?.trim() || !sent.alt.en?.trim() || !sent.alt.fr?.trim()) refuse(400, "card_alt_required");
        cards[at] = { ...cards[at]!, name: sent.name!.trim(), alt: { ...sent.alt! }, archived: sent.archived === true };
        return structuredClone(cards[at]) as T;
      }
      const m = /^\/admin\/promotions\/([^/]+)(\/budget)?$/.exec(path);
      if (!m) return refuse(404, "not_found");
      const p = find(decodeURIComponent(m[1]!));
      const sent = body as { expectedVersion?: unknown; promotion?: PromotionInput; budgetMinor?: number };
      checkVersion(p, sent.expectedVersion);
      if (p.status === "ended") refuse(409, "promotion_ended");
      if (m[2]) {
        const budgetMinor = sent.budgetMinor;
        if (typeof budgetMinor !== "number" || !Number.isInteger(budgetMinor) || budgetMinor <= 0) return refuse(400, "validation_failed");
        return put({ ...p, budget: money(budgetMinor, p.currency), version: p.version + 1, updatedAt: now() }) as T;
      }
      const built = build(sent.promotion!, p, p.promotionId, now(), cards);
      if (p.status !== "draft") {
        const before = comparable(p);
        const after = comparable(built);
        for (const key of Object.keys(before) as (keyof PromotionInput)[]) {
          if (!FREE_AFTER_START.includes(key) && JSON.stringify(before[key]) !== JSON.stringify(after[key])) refuse(409, "promotion_locked_field");
        }
      }
      return put(built) as T;
    },
  };

  return {
    http,
    rulesOf: (country) => structuredClone(rulesOf(country)),
    setPromotionsEnabled: (country, on) => {
      const doc = rulesOf(country);
      if (on && !doc.moveraCredit.enabled) refuse(409, "promotions_need_movera_credit");
      doc.promotions.enabled = on;
      return structuredClone(doc);
    },
  };
}

let shared: PromotionsDemoStore | null = null;
/**
 * The one demo store of the browser tab, so Settings (the country switch) and Riders › Promotions see the same data.
 * Promotions are OFF in every country. Movera discount credit is on in demo Sweden only, so the demo can show both
 * answers: Sweden can be turned on, the other countries say why not.
 */
export function promotionsDemo(): PromotionsDemoStore {
  shared ??= createPromotionsDemo({ rules: { SE: { promotions: { enabled: false }, moveraCredit: { enabled: true } } } });
  return shared;
}
