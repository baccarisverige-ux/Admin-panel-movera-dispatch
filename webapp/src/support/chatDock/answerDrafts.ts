import { useSyncExternalStore } from "react";
import { forgetSends } from "./sendOnce.ts";

/**
 * What an admin has typed on one ticket. It belongs to that ticket: it is never shown on, or sent to, another one.
 * The Support page and the chat pop-up share it, so half-typed words stay when a chat is put down or opened in full.
 * Only in this tab's memory; every sign-out empties it.
 */
export type AnswerDraft = { text: string; after: "pending" | "resolved" | "closed"; reason: string; note: string; assignee: string };
export const EMPTY_DRAFT: AnswerDraft = { text: "", after: "pending", reason: "", note: "", assignee: "" };

let drafts: Readonly<Record<string, AnswerDraft>> = {};
const listeners = new Set<() => void>();
const set = (next: Readonly<Record<string, AnswerDraft>>) => { drafts = next; for (const tell of listeners) tell(); };

export const draftOf = (ticketId: string): AnswerDraft => drafts[ticketId] ?? EMPTY_DRAFT;
export const editAnswerDraft = (ticketId: string, part: Partial<AnswerDraft>): void => set({ ...drafts, [ticketId]: { ...draftOf(ticketId), ...part } });
/** After an answer went out: empties the box, but keeps words typed while it was being sent. */
export const answerSent = (ticketId: string, sent: string): void => { if (draftOf(ticketId).text === sent) editAnswerDraft(ticketId, { text: "" }); };
export const clearAnswerDrafts = (): void => { set({}); forgetSends(); };
const subscribe = (tell: () => void) => { listeners.add(tell); return () => { listeners.delete(tell); }; };
export const useAnswerDraft = (ticketId: string): AnswerDraft => useSyncExternalStore(subscribe, () => draftOf(ticketId));
