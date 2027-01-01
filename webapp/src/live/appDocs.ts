/**
 * The rider and driver app documents as they are SERVED, and a change of a few of their keys (MONEY: Pickup pay, the
 * country's Dispatch rules). A draft and the live document are two things on the server: what drivers get is the live
 * one, so that is what is shown and what a change starts from.
 */
import { marketOfZone, zoneById } from "../markets/markets.ts";
import { ApiError } from "../api/httpClient.ts";
import { tr, trx } from "../i18n/index.ts";
import { publishedDocumentOf } from "./copyAllZones.ts";
import { countryOfStandard, readDraft, savePublishLive, standardKey, type ConfigHttp, type Doc, type Draft } from "./configDocs.ts";

export type AppDoc = "rider_app_config" | "driver_app_config";
/** `live`: the document the scope is served (its own, or its country's Standard's). */
export type Served = { current: Draft; live: Doc };
export type AppChange = { doc: AppDoc; id: string; current: Draft; live: Doc; document: Doc };

export const UNREAD = "Could not be read from the server. Nothing here is sent until it can be read. Reload the page." as const;
export const OTHER_DRAFT = "{0}: other app settings are saved but not published. Publish them first, then publish this again." as const;
const NOT_SAVED = "Not saved: {0}." as const;

export const scopeName = (id: string): string => zoneById(id)?.name ?? marketOfZone(id)?.name ?? id;

/** Equal whatever the order of the keys; the server's stamps, marks and the document's own zone do not count. */
export function sameDoc(a: Doc, b: Doc): boolean {
  const sorted = (value: unknown): unknown => (Array.isArray(value) ? value.map(sorted) : value && typeof value === "object" ? Object.fromEntries(Object.entries(value).filter(([, item]) => item !== undefined).sort(([x], [y]) => (x < y ? -1 : 1)).map(([key, item]) => [key, sorted(item)])) : value);
  const strip = (doc: Doc) => JSON.stringify(sorted({ ...doc, version: 0, publishedAt: "", usesStandard: undefined, zoneId: "" }));
  return strip(a) === strip(b);
}

/** Reads what scopes are served, always from the server; a Standard's live document is asked once per reader. */
export function appReader(http: ConfigHttp) {
  const published = new Map<string, Promise<Doc | null>>();
  /** Throws when it cannot be read, and when the scope has no document (nothing to show, nothing to change). */
  return async function served(doc: AppDoc, id: string): Promise<Served> {
    const current = await readDraft(http, doc, id);
    if (!current?.document) throw new Error(tr(UNREAD));
    const from = current.usesStandard && !countryOfStandard(id) ? standardKey(marketOfZone(id)?.id ?? "") : id;
    const key = `${doc}:${from}`;
    const asked = published.get(key) ?? publishedDocumentOf(http, doc, from);
    published.set(key, asked);
    const live = await asked;
    if (!live) throw new Error(tr(UNREAD));
    return { current, live };
  };
}

/**
 * The write that makes `patch` of the served document live, or null when it changes nothing. A draft that holds
 * anything else is refused: publishing it would make another admin's unpublished settings live.
 */
export function changeOf(doc: AppDoc, id: string, { current, live }: Served, patch: (live: Doc) => Doc): AppChange | null {
  const target = patch(live);
  if (sameDoc(target, live)) return null;
  if (sameDoc(current.document, live)) return { doc, id, current, live, document: patch(current.document) };
  // This same change, saved before but not published (the publish failed): it is published now.
  if (sameDoc(current.document, target)) return { doc, id, current, live, document: current.document };
  throw new Error(tr(OTHER_DRAFT, [scopeName(id)]));
}

export const writeChange = (http: ConfigHttp, change: AppChange, note?: string) => savePublishLive(http, change.doc, change.id, change.current, change.document, change.live, note);

/** `error` that also names what of the publish was not saved. Its own words and kind stay (a late refusal is read from them). */
export function notSaved(error: unknown, parts: readonly string[]): Error {
  // C9-B: the error's own words in the page's language too (a refusal made in English, such as SettingsChanged).
  const message = `${trx(error instanceof Error ? error.message : String(error))} ${tr(NOT_SAVED, [parts.join(", ")])}`;
  if (error instanceof ApiError) return new ApiError(error.status, message, { code: error.code, reason: error.reason ?? undefined, details: [...error.details], retryable: error.retryable, retryAfterSeconds: error.retryAfterSeconds, serverMessage: error.serverMessage });
  return new Error(message, { cause: error });
}
