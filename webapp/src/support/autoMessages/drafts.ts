import type { AutoMessagesValue } from "./model.ts";

/**
 * Changes that are not saved yet, per admin and country. They live outside the page, so opening Tickets, another
 * country, another page or another panel language does not throw them away: they are there when the admin comes back.
 * Closing or reloading the browser tab would lose them, so the browser asks first for as long as there are any.
 */
export type Draft = AutoMessagesValue & { /** The saved version the changes were made on. */ rev: number };

const drafts = new Map<string, Draft>();
const listeners = new Set<() => void>();
const ask = (event: BeforeUnloadEvent) => {
  event.preventDefault();
  event.returnValue = "";
};

export const draftKey = (adminId: string, country: string) => `${adminId}/${country}`;
export const draftOf = (key: string): Draft | undefined => drafts.get(key);

export function setDraft(key: string, draft: Draft | undefined): void {
  if (draft) drafts.set(key, draft);
  else drafts.delete(key);
  if (typeof window !== "undefined") {
    if (drafts.size) window.addEventListener("beforeunload", ask);
    else window.removeEventListener("beforeunload", ask);
  }
  for (const listener of listeners) listener();
}

/** After a save: what was sent is done. Something typed meanwhile stays, now on top of the new version. */
export function draftSaved(key: string, sent: Draft, rev: number): void {
  const now = drafts.get(key);
  if (now) setDraft(key, now === sent ? undefined : { ...now, rev });
}

export function subscribeDrafts(listener: () => void): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

/**
 * B11 (row L-AUTO-MESSAGES-OWN-SAVE): the versions this page's own Support settings saves made, per country (the rev it
 * was saved on → the rev the server answered). That PUT has no autoMessages, so the stored list stays as it was.
 */
const ownSaves = new Map<string, number>();
export function noteOwnSettingsSave(country: string, fromRev: number, toRev: number | undefined): void {
  if (typeof toRev === "number" && toRev > fromRev) ownSaves.set(`${country}/${fromRev}`, toRev);
}
/** Every version from `fromRev` up to `toRev` was made by this page's own Support settings saves (none by anybody else). */
export function onlyOwnSavesBetween(country: string, fromRev: number, toRev: number): boolean {
  let rev = fromRev;
  while (rev < toRev) {
    const next = ownSaves.get(`${country}/${rev}`);
    if (next === undefined) return false;
    rev = next;
  }
  return rev === toRev;
}
