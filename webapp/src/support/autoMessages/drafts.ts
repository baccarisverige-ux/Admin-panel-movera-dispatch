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
