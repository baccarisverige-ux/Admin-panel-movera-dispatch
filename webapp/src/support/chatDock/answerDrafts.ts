import { useSyncExternalStore } from "react";
import { forgetSends } from "./sendOnce.ts";

/**
 * What an admin has typed on one ticket. It belongs to that ticket: it is never shown on, or sent to, another one.
 * The Support page and the chat pop-up share it, so half-typed words stay when a chat is put down or opened in full.
 * Only in this tab's memory; every sign-out empties it.
 */
export type AnswerDraft = { text: string; reason: string; assignee: string; note: string };
export const EMPTY_DRAFT: AnswerDraft = { text: "", reason: "", assignee: "", note: "" };

let drafts: Readonly<Record<string, AnswerDraft>> = {};
const listeners = new Set<() => void>();
const set = (next: Readonly<Record<string, AnswerDraft>>) => { drafts = next; for (const tell of listeners) tell(); };

export const draftOf = (ticketId: string): AnswerDraft => drafts[ticketId] ?? EMPTY_DRAFT;
export const editAnswerDraft = (ticketId: string, part: Partial<AnswerDraft>): void => set({ ...drafts, [ticketId]: { ...draftOf(ticketId), ...part } });
/** After an answer went out: empties the box, but keeps words typed while it was being sent. */
export const answerSent = (ticketId: string, sent: string): void => { if (draftOf(ticketId).text === sent) editAnswerDraft(ticketId, { text: "" }); };
/** The same for a private note that was saved. */
export const noteSaved = (ticketId: string, sent: string): void => { if (draftOf(ticketId).note === sent) editAnswerDraft(ticketId, { note: "" }); };
export const clearAnswerDrafts = (): void => { set({}); forgetSends(); openChat(""); setReading([]); };
const subscribe = (tell: () => void) => { listeners.add(tell); return () => { listeners.delete(tell); }; };
export const useAnswerDraft = (ticketId: string): AnswerDraft => useSyncExternalStore(subscribe, () => draftOf(ticketId));

/** The chat on screen ("" = none): the Support list, a link to one ticket and the tabs all open the same window. */
let open = "";
export const openChat = (ticketId: string): void => { open = ticketId; for (const tell of listeners) tell(); };
export const openNow = (): string => open;
/** Chats of a colleague that a Super admin opened to read: tabs on this device only, nothing is written on the ticket. */
let reading: readonly string[] = [];
export const setReading = (next: readonly string[]): void => { reading = next; for (const tell of listeners) tell(); };
export const readingNow = (): readonly string[] => reading;
export const useReading = (): readonly string[] => useSyncExternalStore(subscribe, () => reading);
/** One short line in the tabs' place, instead of a window: who has the chat that was touched. */
let line = "";
export const sayLine = (next: string): void => { line = next; for (const tell of listeners) tell(); };
export const useLine = (): string => useSyncExternalStore(subscribe, () => line);
export const useOpenChat = (): string => useSyncExternalStore(subscribe, () => open);
