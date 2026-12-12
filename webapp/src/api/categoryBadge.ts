import fixture from "../riders/promotions/categoryBadge.fixture.json" with { type: "json" };

/**
 * Category badge (job 1, contract 0.18.208 CategoryDef.badge + PUT /admin/categories/{categoryId}/badge; plan/JOB1-STEPS-S1.md C-1).
 * Until the contract copy lands, the ready list, quick picks and limits come from the local copy of the C-1 fixture.
 */
export type BadgeLanguage = "sv" | "en" | "fr";
export type BadgeText = Record<BadgeLanguage, string>;
export type CategoryBadge = { on: boolean; always: boolean; preset?: string; text: BadgeText; colour: string };
export type BadgeRow = { categoryId: string; label: string; line: string; seats: number; badge: CategoryBadge; hasBadge: boolean };
export type ReadyWord = { key: string } & BadgeText;

type ServerCategory = { id: string; label: string; line: { en?: string; sv?: string; fr?: string }; seats: number; archivedAt?: string; badge?: CategoryBadge | null };
export type BadgeHttp = {
  json: <T>(path: string) => Promise<T>;
  put: <T>(path: string, body: unknown) => Promise<T>;
};

export const BADGE_LANGUAGES: readonly BadgeLanguage[] = ["en", "sv", "fr"];
export const BADGE_MAX_CHARS: number = fixture.maxChars;
export const BADGE_DEFAULT_COLOUR: string = fixture.default;
export const BADGE_QUICK_PICKS: readonly string[] = fixture.quickPicks;
export const BADGE_READY_LIST: readonly ReadyWord[] = fixture.readyList;
export const BADGE_SERVE_SWITCH: string = fixture.serveSwitch.id;
export const BADGE_SERVE_DEFAULT: boolean = fixture.serveSwitch.default;
/** Waits contract 0.18.208: the settings path of the serve switch is confirmed when C-1 merges. */
export const BADGE_SERVE_PATH = `/admin/settings/${fixture.serveSwitch.id}`;

const HEX = /^#[0-9A-Fa-f]{6}$/;
export const isHexColour = (value: string): boolean => HEX.test(value);

export function emptyBadge(): CategoryBadge {
  return { on: false, always: false, text: { sv: "", en: "", fr: "" }, colour: BADGE_DEFAULT_COLOUR };
}

export async function readBadgeRows(http: BadgeHttp): Promise<BadgeRow[]> {
  const { categories } = await http.json<{ categories: ServerCategory[] }>("/admin/categories");
  return categories
    .filter((c) => !c.archivedAt)
    .map((c) => ({
      categoryId: c.id,
      label: c.label,
      line: c.line.en || c.line.sv || c.line.fr || "",
      seats: c.seats,
      badge: c.badge ? { ...c.badge, text: { ...c.badge.text } } : emptyBadge(),
      hasBadge: Boolean(c.badge),
    }));
}

export function saveBadge(http: BadgeHttp, categoryId: string, badge: CategoryBadge): Promise<unknown> {
  const body: CategoryBadge = { on: badge.on, always: badge.always, text: badge.text, colour: badge.colour.toUpperCase() };
  if (badge.preset) body.preset = badge.preset;
  return http.put(`/admin/categories/${encodeURIComponent(categoryId)}/badge`, body);
}

export const readBadgeServe = (http: BadgeHttp) => http.json<{ value: boolean }>(BADGE_SERVE_PATH).then((r) => r.value === true).catch(() => BADGE_SERVE_DEFAULT);
export const saveBadgeServe = (http: BadgeHttp, value: boolean) => http.put(BADGE_SERVE_PATH, { value });

type Store = { getItem: (key: string) => string | null; setItem: (key: string, value: string) => void };
const RECENT_KEY = "movera.admin.badge.recentColours";

function defaultStore(): Store | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
}

export function readRecentColours(store: Store | null = defaultStore()): string[] {
  try {
    const list = JSON.parse(store?.getItem(RECENT_KEY) ?? "[]") as unknown;
    return Array.isArray(list) ? list.filter((c): c is string => typeof c === "string" && isHexColour(c)).slice(0, 8) : [];
  } catch {
    return [];
  }
}

export function pushRecentColour(hex: string, store: Store | null = defaultStore()): string[] {
  if (!isHexColour(hex)) return readRecentColours(store);
  const colour = hex.toUpperCase();
  const next = [colour, ...readRecentColours(store).filter((c) => c !== colour)].slice(0, 8);
  try {
    store?.setItem(RECENT_KEY, JSON.stringify(next));
  } catch {
    /* storage blocked: the list is only a convenience */
  }
  return next;
}
