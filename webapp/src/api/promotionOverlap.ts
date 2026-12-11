import type { Promotion, PromotionAudience } from "./promotions.ts";

/**
 * Owner hard rule: a rider can never be in two promotions at the same time. The server refuses a save or a start that
 * would do it (409, reason promotion_overlap, with `details` naming the other promotions and the riders). This file is
 * the same rule for the panel's fast preview and for the demo store, and the reader of the server's `details`.
 * Plain data, no React.
 */
export type OverlapSide = { promotionId?: string | null; country: string; audience: PromotionAudience; groupId?: string | null; pickedRiderIds?: readonly string[]; startsLocal: string; endsLocal: string };
/** One other promotion that shares riders and dates. `riders`: how many riders are in both ("all" = every rider of it). */
export type PromotionOverlap = { promotionId: string; name: string; starts: string; ends: string; riders: number | "all"; riderIds: string[] };

export const OVERLAP_REASON = "promotion_overlap";
/** At most this many rider ids are listed for one promotion (the server's limit too). */
export const OVERLAP_RIDER_LIMIT = 20;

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

/** Zone-local times compare as text ("2026-12-24T18:00"); both ends count. A side without both dates overlaps nothing yet. */
export function datesIntersect(a: OverlapSide, b: OverlapSide): boolean {
  if (!a.startsLocal || !a.endsLocal || !b.startsLocal || !b.endsLocal) return false;
  return a.startsLocal <= b.endsLocal && b.startsLocal <= a.endsLocal;
}

const nameIn = (p: Promotion, language: string) => p.names[language as "sv" | "en" | "fr"] || p.names.en || p.names.sv || p.names.fr || p.promotionId;

/**
 * The other promotions of the same country that are running or paused (a started promotion whose first day is still
 * ahead is "running" too), whose dates intersect and whose audience shares riders with `candidate`.
 */
export function overlapsOf(candidate: OverlapSide, others: readonly Promotion[], language = "en"): PromotionOverlap[] {
  const out: PromotionOverlap[] = [];
  for (const other of others) {
    if (other.promotionId === candidate.promotionId || other.country !== candidate.country) continue;
    if (other.status !== "running" && other.status !== "paused") continue;
    if (!datesIntersect(candidate, other)) continue;
    const shared = sharedRiders(candidate, other);
    if (shared === null || (shared !== "all" && shared.length === 0)) continue;
    out.push({
      promotionId: other.promotionId, name: nameIn(other, language), starts: other.startsLocal.slice(0, 10), ends: other.endsLocal.slice(0, 10),
      riders: shared === "all" ? "all" : shared.length, riderIds: shared === "all" ? [] : shared.slice(0, OVERLAP_RIDER_LIMIT),
    });
  }
  return out;
}

/** The server's `details` for a 409 promotion_overlap: one block per other promotion. */
export function overlapDetails(overlaps: readonly PromotionOverlap[]): string[] {
  return overlaps.flatMap((o) => [`promotion:${o.promotionId}`, `name:${o.promotionId}:${o.name}`, `riders:${o.promotionId}:${o.riders}`, ...o.riderIds.map((id) => `rider:${o.promotionId}:${id}`)]);
}

/**
 * Reads the server's `details` back ("promotion:<id>", "name:<id>:<name>", "riders:<id>:<count | all>", then up to 20
 * "rider:<id>:<riderId>"). `known`: the list the panel has, for the other promotion's dates (and its name if the
 * server sent none). Lines it does not know are left out.
 */
export function parseOverlapDetails(details: readonly string[] | undefined, known: readonly Promotion[] = [], language = "en"): PromotionOverlap[] {
  const byId = new Map<string, PromotionOverlap>();
  const ids = (details ?? []).filter((line) => line.startsWith("promotion:")).map((line) => line.slice("promotion:".length)).sort((a, b) => b.length - a.length);
  const entry = (id: string) => {
    let found = byId.get(id);
    if (!found) {
      const p = known.find((x) => x.promotionId === id);
      found = { promotionId: id, name: p ? nameIn(p, language) : id, starts: p?.startsLocal.slice(0, 10) ?? "", ends: p?.endsLocal.slice(0, 10) ?? "", riders: "all", riderIds: [] };
      byId.set(id, found);
    }
    return found;
  };
  for (const line of details ?? []) {
    const kind = line.slice(0, line.indexOf(":"));
    const rest = line.slice(kind.length + 1);
    if (kind === "promotion") { entry(rest); continue; }
    // The id is the longest known id the rest starts with (ids and names may hold ":").
    const id = ids.find((known_) => rest.startsWith(`${known_}:`));
    if (!id) continue;
    const value = rest.slice(id.length + 1);
    const found = entry(id);
    if (kind === "name" && value) found.name = value;
    else if (kind === "riders") found.riders = value === "all" ? "all" : Number.isFinite(Number(value)) ? Number(value) : "all";
    else if (kind === "rider" && value) found.riderIds.push(value);
  }
  return (details ?? []).filter((line) => line.startsWith("promotion:")).map((line) => byId.get(line.slice("promotion:".length))!).filter((o, at, all) => all.indexOf(o) === at);
}

/** The overlaps of a refused write (409 promotion_overlap), or null when the refusal is something else. */
export function overlapsOfRefusal(error: unknown, known: readonly Promotion[] = [], language = "en"): PromotionOverlap[] | null {
  const e = error as { reason?: string | null; details?: readonly string[] } | null;
  return e?.reason === OVERLAP_REASON ? parseOverlapDetails(e.details, known, language) : null;
}
