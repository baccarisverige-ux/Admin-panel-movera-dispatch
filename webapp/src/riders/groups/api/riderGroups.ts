import { ApiError } from "../../../api/httpClient.ts";
import { tr } from "../../../i18n/core.ts";
import { errorText } from "../../../live/format.ts";
import type { GroupRule } from "../groupRules.ts";

/**
 * v0.18.210 (contract.json#riderGroups, openapi part 2240): the server's rider groups (/admin/rider-groups). Reads need
 * riders.read, writes riders.promotions. The panel sends what the admin chose and shows the server's numbers: it never
 * works out who is in a group (built-ins included: one definition, on the server).
 */

export type RecountState = "idle" | "requested" | "running" | "partial";
export type RiderGroup = {
  groupId: string;
  name: string;
  country: string | null;
  builtIn: boolean;
  builtInKey?: "new" | "loyal" | "inactive";
  hint?: string;
  rules: GroupRule[];
  maxRiders: number | null;
  whenFull: "wait_list";
  members: number;
  waiting: number;
  lastCountedAt: string | null;
  recount: { state: RecountState; startedAt?: string; ridersRead?: number };
  status: "active" | "archived";
  usedBy: { promotionId: string; name: string; active: boolean }[];
  /** v0.18.213 (GET /admin/rider-groups/{groupId} only): other promotions that hold members of this group. Counts only. */
  heldByPromotions?: HeldBy[];
  version: number;
  createdAt: string;
  updatedAt: string;
};
export type HeldBy = { promotionId: string; name: string; riders: number };
export type Money = { amountMinor: number; currency: string };
export type GroupPreview = {
  matches: number;
  placesLeft: number | null;
  waiting: number;
  avgRidesPerMonth: number | null;
  avgSpentPerMonth: Money | null;
  avgRating: number | null;
  examples?: { riderId: string; name: string; rides30: number; rating: number | null }[];
  countedAt: string;
};
export type GroupMember = { riderId: string; state: "member" | "waiting"; position: number; firstMatchedAt: string; name?: string };
export type GroupSettings = { nightlyRecountOn: boolean; recountHourLocal: number; runSeconds: number; version: number };
export type GroupBody = { name: string; country: string; rules: GroupRule[]; maxRiders: number | null };

export const RIDER_GROUPS_PATH = "/admin/rider-groups";
export const groupsListPath = (country: string, includeArchived = false) =>
  `${RIDER_GROUPS_PATH}?country=${encodeURIComponent(country)}${includeArchived ? "&includeArchived=true" : ""}`;
export const groupPath = (groupId: string) => `${RIDER_GROUPS_PATH}/${encodeURIComponent(groupId)}`;
export const archivePath = (groupId: string, expectedVersion: number) => `${groupPath(groupId)}?expectedVersion=${expectedVersion}`;
export const recountPath = (groupId: string) => `${groupPath(groupId)}/recount`;
export const previewPath = `${RIDER_GROUPS_PATH}/preview`;
export const settingsPath = `${RIDER_GROUPS_PATH}/settings`;
export const membersPath = (groupId: string, state: "member" | "waiting", cursor: string | null) =>
  `${groupPath(groupId)}/riders?state=${state}&limit=50${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`;

/** The live screen's buttons (commands/registry.ts). `admin.server.*`: the screen sends its own request, the server audits. */
export const GROUP_COMMANDS = {
  create: "admin.server.riderGroupCreate",
  edit: "admin.server.riderGroupEdit",
  archive: "admin.server.riderGroupArchive",
  recount: "admin.server.riderGroupRecount",
  settings: "admin.server.riderGroupSettings",
} as const;

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);

/** A server RiderGroup, or null when the shape is not one (an unknown field is kept out, a missing one drops the row). */
export function parseGroup(v: unknown): RiderGroup | null {
  if (!isObj(v) || typeof v.groupId !== "string" || typeof v.name !== "string" || !Array.isArray(v.rules) || typeof v.builtIn !== "boolean") return null;
  const recount = isObj(v.recount) ? v.recount : { state: "idle" };
  return {
    groupId: v.groupId,
    name: v.name,
    country: typeof v.country === "string" ? v.country : null,
    builtIn: v.builtIn,
    ...(v.builtInKey === "new" || v.builtInKey === "loyal" || v.builtInKey === "inactive" ? { builtInKey: v.builtInKey } : {}),
    ...(typeof v.hint === "string" ? { hint: v.hint } : {}),
    rules: v.rules as GroupRule[],
    maxRiders: num(v.maxRiders),
    whenFull: "wait_list",
    members: num(v.members) ?? 0,
    waiting: num(v.waiting) ?? 0,
    lastCountedAt: typeof v.lastCountedAt === "string" ? v.lastCountedAt : null,
    recount: { state: (["idle", "requested", "running", "partial"].includes(String(recount.state)) ? recount.state : "idle") as RecountState, ...(typeof recount.startedAt === "string" ? { startedAt: recount.startedAt } : {}), ...(num(recount.ridersRead) !== null ? { ridersRead: num(recount.ridersRead)! } : {}) },
    status: v.status === "archived" ? "archived" : "active",
    usedBy: Array.isArray(v.usedBy) ? (v.usedBy as RiderGroup["usedBy"]) : [],
    ...(Array.isArray(v.heldByPromotions) ? { heldByPromotions: (v.heldByPromotions as unknown[]).filter((h): h is HeldBy => isObj(h) && typeof h.promotionId === "string" && typeof h.name === "string" && num(h.riders) !== null && (h.riders as number) > 0) } : {}),
    version: num(v.version) ?? 1,
    createdAt: String(v.createdAt ?? ""),
    updatedAt: String(v.updatedAt ?? ""),
  };
}
/** GET /admin/rider-groups: built-ins first (the server's order), kept as the server sent it. */
export function parseGroupList(v: unknown): RiderGroup[] {
  if (!isObj(v) || !Array.isArray(v.items)) return [];
  return v.items.map(parseGroup).filter((g): g is RiderGroup => g !== null);
}
export function parsePreview(v: unknown): GroupPreview | null {
  if (!isObj(v) || num(v.matches) === null) return null;
  return v as unknown as GroupPreview;
}

/** The server's 400 / 409 / 429 reasons as the admin reads them. */
export function groupErrorText(error: unknown): string {
  const reason = error instanceof ApiError ? error.reason : null;
  switch (reason) {
    case "filter_not_allowed": return tr("This filter is not allowed for rider groups.");
    case "invalid_group_rule": return tr("A rule is not complete. Check its value.");
    case "group_too_broad": return tr("Too broad: add a rule.");
    case "preview_rate_limited": return tr("Too many previews. The count updates again in a moment.");
    case "built_in_group": return tr("A built-in group cannot be changed.");
    case "group_archived": return tr("This group is archived.");
    case "group_in_use": {
      // No names: only a promotion this admin may not see uses it. The same sentence, closed (French has a space before the colon).
      const names = (error as ApiError).details.join(", ");
      const sentence = tr("Used by an active promotion:");
      return names ? `${sentence} ${names}` : sentence.replace(/\s*:$/, ".");
    }
    case "version_mismatch": return tr("Someone changed this group. It was loaded again.");
    default: return errorText(error);
  }
}

/**
 * v0.18.213 (contract.json#promotions.onePerRider.warningText; the same words as Promotions › held riders, admin #445):
 * one line per other promotion that holds members of this group. Nothing is refused: they join when it ends.
 */
export function heldLines(held: readonly HeldBy[] | undefined): string[] {
  return (held ?? []).map((h) => h.riders === 1
    ? tr("1 rider is already in promotion {0}. They'll join this one when {0} ends or their rides on {0} are used.", [h.name])
    : tr("{0} riders are already in promotion {1}. They'll join this one when {1} ends or their rides on {1} are used.", [h.riders, h.name]));
}
