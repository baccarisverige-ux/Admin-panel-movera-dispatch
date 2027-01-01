/**
 * Undo last Tips & limits save (live 2026-11-16, Rules audits/impact/country-undo.md).
 *
 * One "Save tips & limits" publishes several server documents: country_rules (tips, raise steps, limits) and
 * rider_app_config (the tip rules) of the country's Standard and of each chosen zone that has its own. The server keeps
 * no group for them, so the save writes its id into the note of every publish (ConfigPublishCommand.note, kept in
 * History and in the audit). The newest save of a country is then read back from History: every document whose
 * newest entries carry that id. Undo publishes the version before again in each (POST …/restore with `country` or
 * `zoneId`); a zone that used the Standard before the save goes back to the Standard (POST …/use-standard).
 * A document that was published again after the save is named and never touched.
 * Pure over a ConfigHttp, so node --test covers it.
 */
import { tr, trx } from "../i18n/core.ts";
import { COUNTRY_LABEL } from "../i18n/countries.ts";
import { zoneById, type MarketId } from "../markets/markets.ts";
import { countryOfStandard, goBackToStandard, readDraft, scopeOf, SettingsChanged, type ConfigHttp, type HistoryEntry } from "./configDocs.ts";

/** The documents one Tips & limits save publishes. The rider document first: restoring country_rules rewrites it. */
export const TIPS_DOCS = ["rider_app_config", "country_rules"] as const;
export type TipsDoc = (typeof TIPS_DOCS)[number];

/** The slice the panel reads the newest save from: `${TIPS_LAST_SAVE_KEY}:<country>`. */
export const TIPS_LAST_SAVE_KEY = "tipsLimitsLastSave";

const NOTE = /^Tips & limits save (\S+)( \(used the Standard before\))?$/;
/** The server's own re-stamp of a Standard when a zone goes back to it: the same document as the next version. */
const RESTAMP = /^re-stamped: /;
const FIRST_PAGE = 3;
const NEXT_PAGE = 20;
/**
 * Supervisor SF-A3: the most pages one scope is read for (3 + 7 × 20 = 143 entries). A scope that still holds no save
 * entry and nothing older than the newest save is "too long": named, and the Undo waits (it may hold the save).
 */
export const MAX_PAGES = 8;
/** Server and admin clocks, and one save's publishes one after the other: History older than this before the save's earliest entry cannot hold it. */
const SAVE_SPAN_MS = 60 * 60 * 1000;

export const newSaveId = (at: string): string => `${at}/${Math.random().toString(36).slice(2, 8).padEnd(6, "0")}`;

/** The note of every publish of one save; `wasOnStandard`: the scope had no document of its own before. */
export function saveNote(saveId: string, wasOnStandard: boolean): string {
  return `Tips & limits save ${saveId}${wasOnStandard ? " (used the Standard before)" : ""}`;
}

export function parseSaveNote(note: string | null | undefined): { saveId: string; wasOnStandard: boolean } | null {
  const match = NOTE.exec(note ?? "");
  return match ? { saveId: match[1]!, wasOnStandard: Boolean(match[2]) } : null;
}

export const undoNote = (saveId: string): string => `Undo Tips & limits save ${saveId}`;

/** What Undo does with one document of the save. */
export type Back =
  | { to: "version"; version: number; expectedVersion: number }
  | { to: "standard" }
  /** changed: published again after the save. first: there is no earlier version to go back to. */
  | { to: "nothing"; why: "changed" | "first" };

export type SavedDocument = { doc: TipsDoc; id: string; version: number; back: Back };
/**
 * `unreadable`: documents of the country whose History the server did not give. `tooLong`: documents whose History
 * holds no save entry within MAX_PAGES and nothing older than the save (SF-A3). Both block the Undo: one of them may
 * belong to the save.
 */
export type TipsSave = { saveId: string; at: string; by: string; documents: SavedDocument[]; unreadable: Array<{ doc: TipsDoc; id: string }>; tooLong: Array<{ doc: TipsDoc; id: string }> };

type Read = { doc: TipsDoc; id: string; items: HistoryEntry[]; cursor: string | null; pages: number; unreadable: boolean; tooLong: boolean };
type Newest = { saveId: string; at: string; by: string; floor: number };

/**
 * One more page of a scope's History, newest first, with the server's cursor (supervisor MF-A1: one page of 10 lost a
 * save under 11 re-stamps). The first page is small (most scopes have no save near the top). A scope the server does
 * not know (404) has no history; any other failure makes the scope unreadable, and that is said: it is never read as
 * "no save here".
 */
async function readPage(http: ConfigHttp, read: Read): Promise<void> {
  const scope = scopeOf(read.id);
  const query = "country" in scope ? `country=${encodeURIComponent(scope.country)}` : `zoneId=${encodeURIComponent(scope.zoneId)}`;
  let answer: { items?: HistoryEntry[]; nextCursor?: string | null };
  try {
    answer = await http.json<{ items?: HistoryEntry[]; nextCursor?: string | null }>(`/admin/config/${read.doc}/history?${query}&limit=${read.pages === 0 ? FIRST_PAGE : NEXT_PAGE}${read.cursor ? `&cursor=${encodeURIComponent(read.cursor)}` : ""}`);
  } catch (error) {
    read.cursor = null;
    if ((error as { status?: number } | null)?.status !== 404) read.unreadable = true;
    return;
  }
  read.pages += 1;
  read.items.push(...[...(answer.items ?? [])].sort((a, b) => b.version - a.version));
  read.cursor = answer.nextCursor ?? null;
}

/** The newest save entry among everything read so far, and the time below which no entry of it can be. */
function newestOf(reads: readonly Read[]): Newest | null {
  let newest: Newest | null = null;
  for (const { items } of reads) {
    for (const entry of items) {
      const tag = parseSaveNote(entry.note);
      if (tag && (!newest || Date.parse(entry.publishedAt) > Date.parse(newest.at))) newest = { saveId: tag.saveId, at: entry.publishedAt, by: entry.publishedBy ?? "", floor: 0 };
    }
  }
  if (!newest) return null;
  const { saveId } = newest;
  const earliest = Math.min(...reads.flatMap(({ items }) => items.filter((entry) => parseSaveNote(entry.note)?.saveId === saveId).map((entry) => Date.parse(entry.publishedAt))));
  return { ...newest, floor: earliest - SAVE_SPAN_MS };
}

/**
 * Whether one scope must be read further (SF-A3: stop when the reading is done). Done: the end of its History; its
 * newest save entry is the country's newest save and the version below it is in hand; its newest save entry is an
 * older save (the newest save, had it written here, would be above it); or it is read down below the newest save's
 * time. A version is published after the one below it, so nothing deeper can change the answer.
 */
function needsMore(read: Read, newest: Newest | null): boolean {
  if (read.unreadable || !read.cursor) return false;
  const found = read.items.findIndex((entry) => parseSaveNote(entry.note));
  if (found >= 0) return parseSaveNote(read.items[found]!.note)!.saveId === newest?.saveId && found === read.items.length - 1;
  const last = read.items[read.items.length - 1];
  return !(newest && last && Date.parse(last.publishedAt) < newest.floor);
}

/** Every scope read page by page, together, until each is done or at MAX_PAGES (then it is too long). */
async function historiesOf(http: ConfigHttp, scopes: readonly string[]): Promise<Read[]> {
  const reads: Read[] = scopes.flatMap((id) => TIPS_DOCS.map((doc) => ({ doc, id, items: [], cursor: null, pages: 0, unreadable: false, tooLong: false })));
  await Promise.all(reads.map((read) => readPage(http, read)));
  for (;;) {
    const newest = newestOf(reads);
    const more = reads.filter((read) => !read.tooLong && needsMore(read, newest));
    for (const read of more) if (read.pages >= MAX_PAGES) read.tooLong = true;
    const next = more.filter((read) => !read.tooLong);
    if (!next.length) return reads;
    await Promise.all(next.map((read) => readPage(http, read)));
  }
}

/** The Standard first, then the zones; the rider documents before the Tips & limits ones. */
const inUndoOrder = <T extends { doc: TipsDoc; id: string }>(documents: T[]): T[] =>
  [...documents].sort((a, b) => TIPS_DOCS.indexOf(a.doc) - TIPS_DOCS.indexOf(b.doc) || Number(Boolean(countryOfStandard(b.id))) - Number(Boolean(countryOfStandard(a.id))) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));

/**
 * The newest Tips & limits save among `scopes` (a country's Standard and zones), with what Undo would do to each
 * document it published, and the documents that could not be read (they block the Undo: one of them may belong to the
 * save). null when every scope was read and no publish carries a save id. With unreadable scopes and no save found,
 * the answer has no documents and an empty saveId.
 */
export async function lastTipsSave(http: ConfigHttp, scopes: readonly string[]): Promise<TipsSave | null> {
  const read = await historiesOf(http, scopes);
  const unreadable = inUndoOrder(read.filter((item) => item.unreadable).map(({ doc, id }) => ({ doc, id })));
  const tooLong = inUndoOrder(read.filter((item) => item.tooLong).map(({ doc, id }) => ({ doc, id })));
  const newest = newestOf(read);
  if (!newest) return unreadable.length || tooLong.length ? { saveId: "", at: "", by: "", documents: [], unreadable, tooLong } : null;
  const { saveId, by } = newest;
  const documents: SavedDocument[] = [];
  let at = newest.at;
  for (const { doc, id, items, unreadable: cut, tooLong: long } of read) {
    const partly = cut || long;
    const index = items.findIndex((entry) => parseSaveNote(entry.note)?.saveId === saveId);
    if (index < 0) continue;
    const entry = items[index]!;
    if (Date.parse(entry.publishedAt) < Date.parse(at)) at = entry.publishedAt;
    const tag = parseSaveNote(entry.note)!;
    const above = items.slice(0, index);
    const previous = items[index + 1];
    let back: Back;
    if (above.some((item) => !RESTAMP.test(item.note ?? ""))) back = { to: "nothing", why: "changed" };
    else if (tag.wasOnStandard) back = { to: "standard" };
    else if (previous) back = { to: "version", version: previous.version, expectedVersion: items[0]!.version };
    // A history that stopped in the middle may hold an earlier version: nothing is claimed (it is in `unreadable`).
    else back = { to: "nothing", why: partly ? "changed" : "first" };
    if (back.to !== "nothing") {
      // History keeps a zone's versions after it went back to the Standard: the draft says what is live now.
      const now = await readDraft(http, doc, id).catch(() => null);
      const live = back.to === "version" ? back.expectedVersion : entry.version;
      if (!now || now.usesStandard === true || now.liveVersion !== live) back = { to: "nothing", why: "changed" };
    }
    documents.push({ doc, id, version: entry.version, back });
  }
  return { saveId, at, by, documents: inUndoOrder(documents), unreadable, tooLong };
}

/** Why Undo may not run for this save (said in the dialog, Confirm stays off), or null. */
export function undoBlocked(save: TipsSave | null): string | null {
  if (!save || (!save.unreadable.length && !save.tooLong?.length)) return null;
  const lines: string[] = [];
  if (save.unreadable.length) lines.push(tr("Undo is blocked: these documents could not be read, and one of them may belong to this save. {0}", [save.unreadable.map(unreadLine).join(" ")]));
  if (save.tooLong?.length) lines.push(tr("Undo is blocked: the History of these documents is too long to read here, and one of them may belong to this save. {0}", [save.tooLong.map(tooLongLine).join(" ")]));
  return lines.join(" ");
}

export type UndoOutcome = { undone: SavedDocument[]; skipped: SavedDocument[] };

/**
 * Puts back every document of the save that can go back, in the order read (rider documents, then Tips & limits;
 * the Standard before the zones). A document the server says changed meanwhile (409) is skipped, the rest go on.
 */
export async function undoTipsSave(http: ConfigHttp, save: TipsSave): Promise<UndoOutcome> {
  const blocked = undoBlocked(save);
  if (blocked) throw new Error(blocked);
  const undone: SavedDocument[] = [];
  const skipped: SavedDocument[] = [];
  for (const item of save.documents) {
    if (item.back.to === "nothing") {
      skipped.push(item);
      continue;
    }
    try {
      if (item.back.to === "version") {
        await http.post(`/admin/config/${item.doc}/restore`, { ...scopeOf(item.id), version: item.back.version, expectedVersion: item.back.expectedVersion, note: undoNote(save.saveId) });
      } else {
        const now = await readDraft(http, item.doc, item.id);
        if (!now || now.usesStandard === true || now.liveVersion !== item.version) throw new SettingsChanged();
        await goBackToStandard(http, item.doc, item.id, now);
      }
      undone.push(item);
    } catch (error) {
      if (!(error instanceof SettingsChanged) && (error as { status?: number } | null)?.status !== 409) throw error;
      skipped.push({ ...item, back: { to: "nothing", why: "changed" } });
    }
  }
  return { undone, skipped };
}

/** "Standard Sweden" or "Stockholm City (Z001)". */
export function scopeName(id: string): string {
  const country = countryOfStandard(id);
  if (country) return tr("Standard {0}", [trx(COUNTRY_LABEL[country as MarketId] ?? country)]);
  const name = zoneById(id)?.name;
  return name ? `${name} (${id})` : id;
}

export const tipsDocTitle = (doc: TipsDoc): string => (doc === "country_rules" ? tr("Tips & limits") : tr("Rider app tip rules"));

/** One line of the Undo dialog: the document, the version the save published and what Undo does with it. */
/**
 * Supervisor MF-R3-2: what the Undo dialog listed, one key per document (the document, the version the save published
 * and where it goes back to). The Undo command reads the save again and acts only when it finds the same keys.
 */
export function shownDocuments(save: Pick<TipsSave, "documents">): string[] {
  return save.documents.map((item) => `${item.doc}:${item.id}:${item.version}:${item.back.to === "version" ? `version ${item.back.version}` : item.back.to === "standard" ? "standard" : `nothing ${item.back.why}`}`);
}

export function savedLine(item: SavedDocument): string {
  const head = [scopeName(item.id), tipsDocTitle(item.doc)];
  if (item.back.to === "version") return tr("{0} · {1}: version {2} → back to version {3}", [...head, item.version, item.back.version]);
  if (item.back.to === "standard") return tr("{0} · {1}: its own version {2} → back to the Standard", [...head, item.version]);
  if (item.back.why === "first") return tr("{0} · {1}: version {2} is its first version. Not touched.", [...head, item.version]);
  return tr("{0} · {1}: version {2} was changed after this save. Not touched.", [...head, item.version]);
}

/** One line of the Undo dialog for a document whose History could not be read. */
export function unreadLine(item: { doc: TipsDoc; id: string }): string {
  return tr("{0} · {1}: could not be read.", [scopeName(item.id), tipsDocTitle(item.doc)]);
}

/** One line of the Undo dialog for a document whose History is too long to read here (SF-A3). */
export function tooLongLine(item: { doc: TipsDoc; id: string }): string {
  return tr("{0} · {1}: Undo not available (history too long).", [scopeName(item.id), tipsDocTitle(item.doc)]);
}
