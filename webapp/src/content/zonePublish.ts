import { tr } from "../i18n/index.ts";
import { notSaved, scopeName, UNREAD } from "../live/appDocs.ts";
import { emptyStudioText, publishBody, validateStudio, type StudioText } from "./studio.ts";

/** ContentItem of contract v0.10.0 §19 (as the server sends it). */
export type ContentItem = { slot: string; zoneId: string; version: number; publishedAt: string; publishedBy?: string; title: string; text: { sv: string; fr: string; en: string }; image?: string; expiresAt?: string; reaccept?: boolean; versions?: { rider: { min: string; recommended: string }; driver: { min: string; recommended: string } } };

/** What the page sends with Publish: `shown` is the whole text in the boxes, `changed` only what this admin changed. */
export type ContentPublish = { zoneIds: string[]; shown: StudioText; changed: Partial<StudioText> };
type Http = { json<T>(path: string): Promise<T>; post(path: string, body?: unknown): Promise<unknown> };

/** The item's values as the boxes hold them; the end date stays exactly as the server has it. */
export function storedText(item: ContentItem): StudioText {
  return { ...emptyStudioText(), title: item.title, sv: item.text.sv, fr: item.text.fr, en: item.text.en, image: item.image ?? "", expiresAt: item.expiresAt ?? "", reaccept: Boolean(item.reaccept), riderMin: item.versions?.rider.min ?? "", riderRecommended: item.versions?.rider.recommended ?? "", driverMin: item.versions?.driver.min ?? "", driverRecommended: item.versions?.driver.recommended ?? "" };
}

/** Only the values that differ from what the page showed when the typing began. */
export function changedText(before: StudioText, after: StudioText): Partial<StudioText> {
  return Object.fromEntries(Object.entries(after).filter(([key, value]) => before[key as keyof StudioText] !== value)) as Partial<StudioText>;
}

/**
 * The publish body of one zone: what is live there now, with only the changed values over it. A zone with nothing
 * published has no values of its own: it gets the text the page shows. Null: the zone has all of it already.
 */
export function zoneBody(slot: string, zoneId: string, item: ContentItem | null, { shown, changed }: Pick<ContentPublish, "shown" | "changed">) {
  const own = item ? storedText(item) : null;
  const text = own ? { ...own, ...changed } : shown;
  const problem = validateStudio(slot, text);
  if (problem) throw new Error(`${scopeName(zoneId)}: ${tr(problem as Parameters<typeof tr>[0])}`);
  const body = publishBody(slot, text);
  const same = own && !own.reaccept && Object.keys(changed).length > 0 && JSON.stringify(publishBody(slot, own)) === JSON.stringify(body);
  return same ? null : body;
}

/**
 * Publishes to every chosen zone. All of them are read first: when one cannot be read, or the change does not fit its
 * own values, nothing is sent. Zones that end up with the same content go in one call.
 */
export async function publishContent(http: Http, slot: string, publish: ContentPublish): Promise<void> {
  const path = `/admin/content/${encodeURIComponent(slot)}/publish`;
  const live = await Promise.all(publish.zoneIds.map((zoneId) => http.json<{ items: ContentItem[] }>(`/admin/content?zoneId=${encodeURIComponent(zoneId)}`))).catch((cause: unknown) => {
    throw new Error(tr(UNREAD), { cause });
  });
  const calls = new Map<string, { zoneIds: string[]; body: ReturnType<typeof publishBody> }>();
  publish.zoneIds.forEach((zoneId, at) => {
    const item = (live[at]?.items ?? []).filter((row) => row.slot === slot).sort((a, b) => b.version - a.version)[0] ?? null;
    const body = zoneBody(slot, zoneId, item, publish);
    if (!body) return;
    const key = JSON.stringify(body);
    calls.set(key, { body, zoneIds: [...(calls.get(key)?.zoneIds ?? []), zoneId] });
  });
  const waiting = [...calls.values()];
  for (const [at, { zoneIds, body }] of waiting.entries()) {
    try {
      await http.post(path, { zoneIds, ...body });
    } catch (error) {
      const left = waiting.slice(at).flatMap((call) => call.zoneIds);
      throw left.length === publish.zoneIds.length ? error : notSaved(error, left.map(scopeName));
    }
  }
}
