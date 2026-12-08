import { MARKETS, marketZoneIds, standardZoneId } from "../markets/markets.ts";
import { readDraft, savePublish, unpublishedKeys, type ConfigHttp, type Doc } from "./configDocs.ts";

/**
 * v0.18.207 APPLEBAR off-switch, owner 2026-12-07 "On all zone" (Rules decisions/session-2026-12-05-answers.md): Dispatch ›
 * Safety "Turn off in all zones" / "Turn on in all zones". Writes RiderAppConfig.tabBar.nativeIos in every country
 * standard and every zone that has its own rider document, through the normal save + publish path (one publish per
 * scope; the publish note carries the admin's reason, so each version in History is the audit line). No new endpoint.
 * A zone that follows its country standard is not given its own document: it gets the value through the standard.
 * A zone or country standard whose rider document has other unpublished changes is NOT published (someone else's draft must not go live
 * with it); it is named as a failure. A scope with nothing published yet is a failure too ("never published: publish it first").
 */
export type AllZonesResult = { changed: string[]; unchanged: string[]; followsStandard: string[]; failed: { id: string; why: string }[] };

/** Every scope the action writes: each country's standard first, then its zones. */
export function allTabBarScopes(): string[] {
  return MARKETS.flatMap((m) => [standardZoneId(m.id), ...marketZoneIds(m.id)]);
}

const DOC = "rider_app_config" as const;

/**
 * The newest PUBLISHED rider document of a zone (zoneId=) or a country standard (country=), contract.json#tabBarSwitch.allZones:
 * GET /admin/config/rider_app_config/history?limit=1 (read-only). null = nothing published; undefined = could not read.
 */
export async function publishedRiderDoc(http: ConfigHttp, id: string): Promise<Doc | null | undefined> {
  const q = id.startsWith("standard-") ? `country=${encodeURIComponent(id.slice("standard-".length))}` : `zoneId=${encodeURIComponent(id)}`;
  const page = await http.json<{ items?: { document: Doc }[] }>(`/admin/config/${DOC}/history?${q}&limit=1`).catch(() => undefined);
  if (!page) return undefined;
  return page.items?.[0]?.document ?? null;
}
const valueOf = (d: Doc | null | undefined): boolean | undefined => {
  const t = d?.["tabBar"] as { nativeIos?: unknown } | undefined;
  return typeof t?.nativeIos === "boolean" ? t.nativeIos : undefined;
};

export async function setTabBarAllZones(http: ConfigHttp, nativeIos: boolean, reason: string, scopes: readonly string[] = allTabBarScopes()): Promise<AllZonesResult> {
  const result: AllZonesResult = { changed: [], unchanged: [], followsStandard: [], failed: [] };
  const note = `All zones: Native iOS tab bar (iOS 26) ${nativeIos ? "on" : "off"}. Reason: ${reason.trim()}`;
  for (const id of scopes) {
    const standard = id.startsWith("standard-");
    try {
      const draft = await readDraft(http, DOC, id);
      if (!draft) {
        if (standard) result.failed.push({ id, why: "no country standard rider document" });
        else result.followsStandard.push(id);
        continue;
      }
      if (!standard && draft.usesStandard) {
        result.followsStandard.push(id);
        continue;
      }
      const live = await publishedRiderDoc(http, id);
      if (live === undefined) {
        result.failed.push({ id, why: "could not read the live rider document" });
        continue;
      }
      if (live === null) {
        // Fable review: nothing ever published for this scope, so the whole draft would go live with the switch.
        result.failed.push({ id, why: "never published: publish it first" });
        continue;
      }
      const pending = unpublishedKeys(draft.document, live).filter((key) => key !== "tabBar");
      if (pending.length) {
        result.failed.push({ id, why: `has unpublished changes (${pending.join(", ")}); publish or discard them first` });
        continue;
      }
      if (valueOf(live) === nativeIos && valueOf(draft.document) === nativeIos) {
        result.unchanged.push(id);
        continue;
      }
      const own = (draft.document["tabBar"] as Doc | undefined) ?? {};
      const sent = await savePublish(http, DOC, id, draft, { ...draft.document, tabBar: { ...own, nativeIos } }, note);
      (sent ? result.changed : result.unchanged).push(id);
    } catch (error) {
      result.failed.push({ id, why: (error as Error).message || "could not save" });
    }
  }
  return result;
}
