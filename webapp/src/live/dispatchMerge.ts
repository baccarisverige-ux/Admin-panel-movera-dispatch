/**
 * Dispatch over documents that may have changed since the page read them. What a publish makes live is what is live NOW
 * with only the values the confirm list named. The server keeps one draft per document and a publish replaces it, so a
 * colleague's draft the page did not show is never published and never written over: the publish is refused
 * (SettingsChanged). The rider and driver documents follow the rules of live/appDocs.ts.
 */
import { zoneDefault, type DispatchBook } from "../dispatch/rules.ts";
import { tr } from "../i18n/index.ts";
import { changeOf, OTHER_DRAFT, scopeName, type AppDoc } from "./appDocs.ts";
import { changedByBoth, dispatchDocumentOf, equal, liveDocumentOf, patchChanged, publishedView, readDraft, rulesOfDispatch, sameDocument, saveDraftOnly, SettingsChanged, type ConfigDocName, type ConfigHttp, type Doc, type Draft, type Published } from "./configDocs.ts";

/** One read of the page: the book it showed and the documents it came from, by `doc:scope`. */
export type DispatchRead = { no: number; book: DispatchBook | null; documents: Map<string, Published | null> };

const READS_KEPT = 50;
export function createDispatchReads() {
  const reads = new Map<number, DispatchRead>();
  let last = 0;
  return {
    begin(): DispatchRead {
      const read: DispatchRead = { no: (last += 1), book: null, documents: new Map() };
      reads.set(read.no, read);
      reads.delete(read.no - READS_KEPT);
      return read;
    },
    /** The read an edit began from; null = nothing was read yet. One that is no longer kept cannot be compared: refused. */
    of(no: number | undefined): DispatchRead | null {
      const read = reads.get(no ?? last);
      if (!read && no !== undefined) throw new SettingsChanged();
      return read ?? null;
    },
    forget() { reads.clear(); },
  };
}

/** What is live, with the server's draft beside it (`leftover`). A scope where nothing is live yet: an empty document. */
export async function dispatchView(http: ConfigHttp, doc: ConfigDocName, id: string, row: Draft | null, standard: (id: string) => Promise<Draft | null>): Promise<Published | null> {
  // A server older than contract v0.18.348 says it in the zone's History only.
  const known = row && row.liveVersion > 0 && row.version > 1 && !row.liveDocument ? { ...row, liveDocument: (await liveDocumentOf(http, doc, id)) ?? undefined } : row;
  return (await publishedView(known, id, standard)) ?? (row ? { ...row, published: true, document: {}, leftover: row.document } : null);
}
/** The same, always asked of the server; null = the server has nothing for the scope. */
export async function dispatchNow(http: ConfigHttp, doc: ConfigDocName, id: string): Promise<Published | null> {
  const row = (scope: string) => readDraft(http, doc, scope).catch((error: unknown) => { if ((error as { status?: number } | null)?.status === 404) return null; throw error; });
  return dispatchView(http, doc, id, await row(id), row);
}

const isPlain = (value: unknown): value is Doc => typeof value === "object" && value !== null && !Array.isArray(value);
/** Whether `draft` holds a value that differs from the live one and is not the one the page reads there (`page`). */
function unnamedIn(draft: unknown, live: unknown, page: unknown): boolean {
  if (equal(draft ?? null, live ?? null) || equal(draft ?? null, page ?? null)) return false;
  if (isPlain(draft) && isPlain(page)) return Object.keys(draft).some((key) => unnamedIn(draft[key], isPlain(live) ? live[key] : undefined, page[key]));
  if (!Array.isArray(draft) || !Array.isArray(page) || draft.length !== page.length) return true;
  const was = Array.isArray(live) ? (live as unknown[]) : [];
  const same = (item: unknown, at: number) => (isPlain(item) && "id" in item ? was.find((other) => isPlain(other) && other["id"] === item["id"]) : was[at]);
  return draft.some((item, at) => unnamedIn(item, same(item, at), page[at]));
}
const STAMPS = ["version", "publishedAt", "usesStandard"];
/** A waiting Dispatch draft with a value the page has no field for: the page cannot name it, so it must not be lost. */
function holdsUnnamed(id: string, now: Published): boolean {
  const draft = Object.fromEntries(Object.entries(now.leftover ?? {}).filter(([key]) => !STAMPS.includes(key)));
  return unnamedIn(draft, now.document, dispatchDocumentOf(rulesOfDispatch(draft, null, zoneDefault(id)), id, draft));
}
/** A waiting Dispatch draft this page did not show, or did not show in full. */
const unseenDraft = (id: string, start: Published | null | undefined, now: Published | null): boolean => Boolean(now?.leftover) && (now!.version !== start?.version || holdsUnnamed(id, now!));

/** Undo and "Go back to Standard" throw the waiting drafts of `docs` away: refused for one the page did not show. */
export async function draftsSeen(http: ConfigHttp, read: DispatchRead | null, id: string, docs: readonly ConfigDocName[]): Promise<Map<ConfigDocName, Published | null>> {
  const found = new Map<ConfigDocName, Published | null>();
  for (const doc of docs) {
    const [start, now] = [read?.documents.get(`${doc}:${id}`), await dispatchNow(http, doc, id)];
    if (doc === "dispatch" ? unseenDraft(id, start, now) : now?.leftover && now.version !== start?.version) throw new SettingsChanged();
    // The page has a line for a waiting driver app draft, none for the rider app's.
    if (doc === "rider_app_config" && now?.leftover) throw new Error(tr(OTHER_DRAFT, [scopeName(id)]));
    found.set(doc, now);
  }
  return found;
}

type Build = (from: "before" | "after", base: Doc | null) => Doc;
/** `build`: the page's rules as a document (dispatchDocumentOf) over the one that is live now. */
export function rulesToPublish(id: string, start: Published | null | undefined, now: Published | null, build: Build): Doc {
  const nothing = !now || !Object.keys(now.document).length;
  const after = build("after", nothing ? null : now.document);
  let next = after;
  if (!nothing) {
    const before = build("before", now.document);
    next = patchChanged(now.document, before, after);
    // Published already: a second press after an answer that was lost.
    if (!now.usesStandard && !now.leftover && sameDocument(now.document, next)) return next;
    if (start && (start.usesStandard === true) !== (now.usesStandard === true)) throw new SettingsChanged();
    if (changedByBoth(start?.document ?? before, now.document, before, after)) throw new SettingsChanged();
  }
  // A draft this page did not show in full. The same change, saved by this page before its answer was lost, is no one else's.
  if (unseenDraft(id, start, now) && !sameDocument(now!.leftover!, next)) throw new SettingsChanged();
  return next;
}

/** The draft a "Save draft" keeps: the server's draft as it is now with only this admin's changes. */
function rulesToDraft(start: Published | null | undefined, now: Draft | null, build: Build): Doc {
  const after = build("after", now?.document ?? null);
  if (!now) return after;
  const before = build("before", now.document);
  if (changedByBoth(start?.leftover ?? start?.document ?? before, now.document, before, after)) throw new SettingsChanged();
  const next = patchChanged(now.document, before, after);
  // A block the stored document lacks is written whole (not only the edited leaf).
  for (const part of Object.keys(next)) if (!(part in now.document) && part in after) next[part] = after[part];
  return next;
}

/** "Save draft" of several zones: every one is read and compared before the first is written (`check` may stop it too). */
export async function saveDrafts(http: ConfigHttp, read: DispatchRead | null, ids: readonly string[], build: (id: string, ...args: Parameters<Build>) => Doc, check: (stored: (id: string) => Doc | undefined) => Promise<void>): Promise<void> {
  const plan = new Map<string, { current: Draft | null; document: Doc }>();
  for (const id of ids) {
    const current = await readDraft(http, "dispatch", id);
    plan.set(id, { current, document: rulesToDraft(read?.documents.get(`dispatch:${id}`), current, (from, base) => build(id, from, base)) });
  }
  await check((id) => plan.get(id)?.current?.document);
  for (const [id, { current, document }] of plan) {
    const saved = await saveDraftOnly(http, "dispatch", id, current, document);
    const copy = read?.documents.get(`dispatch:${id}`);
    // This page's own draft: its next publish knows it. One that kept a colleague's newer values is not on the page yet.
    if (copy && copy.version === current?.version) read!.documents.set(`dispatch:${id}`, { ...copy, version: saved?.version ?? current.version, leftover: document });
  }
}

/**
 * The write that makes this page's parts (`keys`) of an app document live, or null when they are live. `target`: the live
 * document with them. `compare` is off for a zone on the Standard once this publish wrote the Standard itself.
 */
export function appToPublish(doc: AppDoc, id: string, { start, now, was, built, keys, target, compare }: { start: Published | null | undefined; now: Published; was: Doc; built: Doc; keys: readonly string[]; target: Doc; compare: boolean }): { current: Published; document: Doc } | null {
  const part = (from: Doc): Doc => Object.fromEntries(keys.filter((key) => key in from).map((key) => [key, from[key]]));
  if (compare && changedByBoth(part(start?.document ?? was), part(now.document), part(was), part(built))) throw new SettingsChanged();
  const change = changeOf(doc, id, { current: { ...now, document: now.leftover ?? now.document }, live: now.document }, () => target);
  // A chosen zone on the Standard gets its own document with its own rules (owner 2026-10-27).
  // And what an older server does not say to be live is published, never skipped.
  const unknown = now.liveVersion > 0 && now.version > 1 && !now.liveDocument;
  return change || unknown || (now.usesStandard && !now.leftover) ? { current: now, document: target } : null;
}
