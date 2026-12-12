import contract from "../../../../../contracts/contract.json" with { type: "json" };
import { ApiError } from "../../../api/httpClient.ts";
import type { GroupRule } from "../groupRules.ts";
import { RIDER_GROUPS_PATH, type GroupSettings, type RiderGroup } from "./riderGroups.ts";

/**
 * v0.18.210 (contract.json#riderGroups): what the Groups tab reads and writes. Live: the session's client (the server
 * answers). Demo build (no server): riderGroupsDemo() below, in memory, so the tab can be seen and tried. The demo
 * shows the contract's 3 built-ins and 1 custom group; its preview gives a number that is only a demo number (the
 * server alone works out who is in a group).
 */
export type GroupsHttp = {
  json: <T>(path: string) => Promise<T>;
  post: <T>(path: string, body?: unknown) => Promise<T>;
  put: <T>(path: string, body: unknown) => Promise<T>;
  del: (path: string) => Promise<unknown>;
};

export type DemoZone = { zoneId: string; label: string; currency: string };
/** The demo's operating zones per country (the live form reads GET /admin/zones). City names are names, not texts. */
const zone = (zoneId: string, city: string, currency: string): DemoZone => ({ zoneId, label: city, currency });
export const DEMO_ZONES: Record<string, DemoZone[]> = {
  SE: [zone("zon_sthlm", "Stockholm", "SEK"), zone("zon_upps", "Uppsala", "SEK")],
  FR: [zone("zon_paris", "Paris", "EUR")],
  TN: [zone("zon_tunis", "Tunis", "TND")],
};

type BuiltInKey = "new" | "loyal" | "inactive";
const BUILT_IN_KEYS: readonly BuiltInKey[] = ["new", "loyal", "inactive"];
const BUILT_INS = contract.riderGroups.builtIns as unknown as Record<BuiltInKey, { name: string; hint: string; rules: GroupRule[] }>;
const DEMO_NOW = "2026-12-11T03:00:00Z";
const DEMO_MEMBERS: Record<BuiltInKey, number> = { new: 214, loyal: 1_380, inactive: 2_905 };

const conflict = (reason: string, message: string, details: string[] = []) => new ApiError(409, message, { code: "conflict", reason, details });
const bad = (reason: string, message: string) => new ApiError(400, message, { code: "invalid_request", reason });

function group(over: Partial<RiderGroup> & Pick<RiderGroup, "groupId" | "name" | "rules">): RiderGroup {
  return {
    country: null, builtIn: false, maxRiders: null, whenFull: "wait_list", members: 0, waiting: 0, lastCountedAt: DEMO_NOW,
    recount: { state: "idle" }, status: "active", usedBy: [], version: 1, createdAt: DEMO_NOW, updatedAt: DEMO_NOW, ...over,
  };
}

/** A made-up but steady count: fewer riders for every rule, never 0 for a complete form. */
export function demoMatches(rules: readonly GroupRule[]): number {
  const seed = JSON.stringify(rules).split("").reduce((n, ch) => (n * 31 + ch.charCodeAt(0)) % 97, 7);
  return Math.max(3, Math.round(4_800 / (1 + rules.length * 1.6)) - seed);
}

export function riderGroupsDemo(): GroupsHttp {
  const groups: RiderGroup[] = [
    ...BUILT_IN_KEYS.map((key) => group({ groupId: `rgp_${key}`, builtIn: true, builtInKey: key, name: BUILT_INS[key].name, hint: BUILT_INS[key].hint, rules: BUILT_INS[key].rules, members: DEMO_MEMBERS[key] })),
    group({
      groupId: "rgp_demo_gold", name: "Gold riders", country: "SE", maxRiders: 500, members: 500, waiting: 37,
      rules: [{ key: "rides", op: "gte", value: 20, periodDays: 30 }, { key: "money_spent", op: "gte", value: 150_000, periodDays: 30 }, { key: "rating", op: "gte", value: 4.5 }] as GroupRule[],
    }),
    group({
      groupId: "rgp_demo_night", name: "Night riders", country: "SE", members: 640,
      rules: [{ key: "night_rides", op: "gte", value: 4, periodDays: 30 }] as GroupRule[],
      usedBy: [{ promotionId: "prm_demo_night", name: "Night 15%", active: true }],
    }),
  ];
  let settings: GroupSettings = { nightlyRecountOn: false, recountHourLocal: 3, runSeconds: 60, version: 1 };
  let next = 1;
  const find = (path: string) => {
    const id = decodeURIComponent(/^\/admin\/rider-groups\/([^/?]+)/.exec(path)?.[1] ?? "");
    const found = groups.find((g) => g.groupId === id);
    if (!found) throw new ApiError(404, "Group not found.", { code: "not_found", reason: "group_not_found" });
    return found;
  };
  const writable = (g: RiderGroup) => {
    if (g.builtIn) throw conflict("built_in_group", "A built-in group cannot be changed.");
    if (g.status === "archived") throw conflict("group_archived", "This group is archived.");
  };
  const copy = <T,>(v: unknown) => structuredClone(v) as T;
  return {
    json: async <T,>(path: string) => {
      if (path.startsWith(`${RIDER_GROUPS_PATH}/settings`)) return copy<T>(settings);
      if (path.startsWith(`${RIDER_GROUPS_PATH}?`)) {
        const q = new URLSearchParams(path.split("?")[1]);
        const country = q.get("country");
        const all = q.get("includeArchived") === "true";
        return copy<T>({ items: groups.filter((g) => (g.country === null || g.country === country) && (all || g.status === "active")) });
      }
      if (/\/riders\?/.test(path)) return copy<T>({ items: [], nextCursor: null });
      const one = find(path);
      // v0.18.213: the single read carries heldByPromotions (the demo's night group: 12 members held by another promotion).
      return copy<T>({ ...one, heldByPromotions: one.groupId === "rgp_demo_night" ? [{ promotionId: "prm_demo_winter", name: "Winter 20%", riders: 12 }] : [] });
    },
    post: async <T,>(path: string, body?: unknown) => {
      const b = (body ?? {}) as { name?: string; country?: string; rules?: GroupRule[]; maxRiders?: number | null };
      if (path === `${RIDER_GROUPS_PATH}/preview`) {
        if (!b.rules?.length) throw bad("group_too_broad", "Too broad: add a rule.");
        const matches = demoMatches(b.rules);
        const max = b.maxRiders ?? null;
        const currency = DEMO_ZONES[b.country ?? "SE"]?.[0]?.currency ?? "SEK";
        return copy<T>({ matches, placesLeft: max === null ? null : Math.max(0, max - matches), waiting: max === null ? 0 : Math.max(0, matches - max),
          avgRidesPerMonth: 6.4, avgSpentPerMonth: { amountMinor: 61_900, currency }, avgRating: 4.82, countedAt: new Date().toISOString() });
      }
      if (path === RIDER_GROUPS_PATH) {
        const made = group({ groupId: `rgp_demo_${next++}`, name: b.name ?? "", country: b.country ?? null, rules: b.rules ?? [], maxRiders: b.maxRiders ?? null, lastCountedAt: null, recount: { state: "requested" } });
        groups.push(made);
        return copy<T>(made);
      }
      if (path.endsWith("/recount")) {
        const g = find(path);
        if (g.status !== "active") throw conflict("group_archived", "This group is archived.");
        g.lastCountedAt = new Date().toISOString();
        if (!g.builtIn) { g.members = g.maxRiders === null ? demoMatches(g.rules) : Math.min(g.maxRiders, demoMatches(g.rules)); g.waiting = g.maxRiders === null ? 0 : Math.max(0, demoMatches(g.rules) - g.maxRiders); }
        return copy<T>(g);
      }
      throw new ApiError(404, "Not found.", { code: "not_found" });
    },
    put: async <T,>(path: string, body: unknown) => {
      if (path === `${RIDER_GROUPS_PATH}/settings`) {
        const b = body as Partial<GroupSettings> & { expectedVersion: number };
        if (b.expectedVersion !== settings.version) throw new ApiError(409, "Changed.", { code: "version_mismatch" });
        settings = { ...settings, ...("nightlyRecountOn" in b ? { nightlyRecountOn: Boolean(b.nightlyRecountOn) } : {}), version: settings.version + 1 };
        return copy<T>(settings);
      }
      const g = find(path);
      writable(g);
      const b = body as { expectedVersion: number; name?: string; rules?: GroupRule[]; maxRiders?: number | null };
      const using = g.usedBy.filter((u) => u.active).map((u) => u.name);
      if (using.length && (b.rules || b.maxRiders !== undefined)) throw conflict("group_in_use", "Used by an active promotion.", using);
      if (b.expectedVersion !== g.version) throw new ApiError(409, "Changed.", { code: "version_mismatch" });
      Object.assign(g, { ...(b.name !== undefined ? { name: b.name } : {}), ...(b.rules ? { rules: b.rules, recount: { state: "requested" } } : {}), ...(b.maxRiders !== undefined ? { maxRiders: b.maxRiders } : {}), version: g.version + 1, updatedAt: new Date().toISOString() });
      return copy<T>(g);
    },
    del: async (path: string) => {
      const g = find(path);
      writable(g);
      const active = g.usedBy.filter((u) => u.active).map((u) => u.name);
      if (active.length) throw conflict("group_in_use", "Used by an active promotion.", active);
      Object.assign(g, { status: "archived", members: 0, waiting: 0, version: g.version + 1 });
      return copy(g);
    },
  };
}
