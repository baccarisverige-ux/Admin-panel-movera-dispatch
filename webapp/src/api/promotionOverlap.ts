import type { Promotion, PromotionAudience, PromotionsHttp } from "./promotions.ts";

/**
 * Owner rule: a rider is never in two promotions at once. A second promotion that shares riders can still be saved AND
 * started: the riders held by the first stay on it, and move by themselves to the second when the first ends (if the
 * second is running and they are in its audience). Nothing is refused; the admin sees a warning ("X riders are already
 * in promotion A. They'll join this one when A ends or their rides on A are used.").
 *
 * The server answers GET /admin/promotions/{id}/held-riders for a saved promotion (who holds its riders right now). For
 * a form that is not saved yet, or whose audience changed, `overlapsOf` is the fast preview from the list.
 * Plain data, no React.
 */
export type OverlapSide = { promotionId?: string | null; country: string; audience: PromotionAudience; groupId?: string | null; pickedRiderIds?: readonly string[]; createdAt?: string | null };
/** One other promotion that holds some of this promotion's riders. `riders`: how many ("all" = every rider both share). */
export type HeldBy = { promotionId: string; name: string; riders: number | "all"; riderIds: string[] };
/** The answer of GET /admin/promotions/{id}/held-riders. */
export type HeldRidersAnswer = { promotionId: string; heldBy: HeldBy[] };
/** One line of the warning panel. */
export type PromotionOverlap = HeldBy;

/** At most this many rider ids are listed for one promotion (the server's limit too). */
export const OVERLAP_RIDER_LIMIT = 20;

export const heldRidersPath = (promotionId: string) => `/admin/promotions/${encodeURIComponent(promotionId)}/held-riders`;
export const readHeldRiders = (client: Pick<PromotionsHttp, "json">, promotionId: string) => client.json<HeldRidersAnswer>(heldRidersPath(promotionId));

/** The server's answer as the panel's lines: a count or "all", at most 20 ids, lines that hold nobody left out. */
export function heldOfAnswer(answer: HeldRidersAnswer | null | undefined): PromotionOverlap[] {
  return (answer?.heldBy ?? [])
    .map((h) => {
      const riderIds = Array.isArray(h.riderIds) ? h.riderIds.filter((id) => typeof id === "string" && id !== "").slice(0, OVERLAP_RIDER_LIMIT) : [];
      const riders: number | "all" = h.riders === "all" ? "all" : typeof h.riders === "number" && Number.isFinite(h.riders) ? Math.max(h.riders, riderIds.length) : riderIds.length;
      return { promotionId: h.promotionId, name: h.name || h.promotionId, riders, riderIds };
    })
    .filter((h) => h.promotionId && (h.riders === "all" || h.riders > 0));
}

/** The riders in both audiences: "all", the shared rider ids, or null when it cannot be known here (a group's members). */
export function sharedRiders(a: OverlapSide, b: OverlapSide): "all" | string[] | null {
  if (a.audience === "everyone" && b.audience === "everyone") return "all";
  if (a.audience === "everyone") return b.audience === "picked" ? [...(b.pickedRiderIds ?? [])] : "all";
  if (b.audience === "everyone") return a.audience === "picked" ? [...(a.pickedRiderIds ?? [])] : "all";
  if (a.audience === "picked" && b.audience === "picked") {
    const other = new Set(b.pickedRiderIds ?? []);
    return (a.pickedRiderIds ?? []).filter((id) => other.has(id));
  }
  if (a.audience === "group" && b.audience === "group") return a.groupId && a.groupId === b.groupId ? "all" : null;
  // A group against picked riders: the members are the server's to know.
  return null;
}

export const nameIn = (p: Pick<Promotion, "names" | "promotionId">, language: string) => p.names[language as "sv" | "en" | "fr"] || p.names.en || p.names.sv || p.names.fr || p.promotionId;

/** True when `other` was created before `candidate` (created first, then the id), like the server's order. Not saved yet: newer than all. */
export function isOlder(other: Pick<Promotion, "promotionId" | "createdAt">, candidate: OverlapSide): boolean {
  if (!candidate.createdAt) return true;
  if (other.createdAt !== candidate.createdAt) return other.createdAt < candidate.createdAt;
  return other.promotionId < (candidate.promotionId ?? "");
}

/**
 * The preview for a form that is not saved (or whose audience changed): the OLDER promotions of the same country that
 * are running or paused and share riders with `candidate` (the oldest holds a shared rider, so an older promotion is
 * never told a newer one holds its riders). Dates are not looked at.
 */
export function overlapsOf(candidate: OverlapSide, others: readonly Promotion[], language = "en"): PromotionOverlap[] {
  const out: PromotionOverlap[] = [];
  for (const other of others) {
    if (other.promotionId === candidate.promotionId || other.country !== candidate.country) continue;
    if (other.status !== "running" && other.status !== "paused") continue;
    if (!isOlder(other, candidate)) continue;
    const shared = sharedRiders(candidate, other);
    if (shared === null || (shared !== "all" && shared.length === 0)) continue;
    out.push({ promotionId: other.promotionId, name: nameIn(other, language), riders: shared === "all" ? "all" : shared.length, riderIds: shared === "all" ? [] : shared.slice(0, OVERLAP_RIDER_LIMIT) });
  }
  return out;
}

/** True when the form's audience is the one saved (then the server's held-riders answer is the one to show). */
export function sameAudience(a: OverlapSide, b: OverlapSide): boolean {
  if (a.country !== b.country || a.audience !== b.audience) return false;
  if (a.audience === "group") return (a.groupId ?? null) === (b.groupId ?? null);
  if (a.audience === "picked") {
    const left = [...(a.pickedRiderIds ?? [])].sort();
    const right = [...(b.pickedRiderIds ?? [])].sort();
    return left.length === right.length && left.every((id, at) => id === right[at]);
  }
  return true;
}
