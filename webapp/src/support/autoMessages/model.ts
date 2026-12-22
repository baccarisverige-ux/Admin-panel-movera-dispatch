/**
 * Automatic messages of the support chat (owner 2026-12-22, FOLLOWING-A-PLAN.md section 19): what the page edits, its
 * limits and its checks. The contract is being written; until it is there the page talks to AutoMessagesAdapter only,
 * so the real server calls come in as one new adapter and nothing on the page changes.
 */
export const MESSAGE_LANGS = ["en", "sv", "fr"] as const;
export type MessageLang = (typeof MESSAGE_LANGS)[number];
export type When = "person_wrote" | "support_took" | "support_silent" | "person_silent" | "finished";
export type Country = "SE" | "FR" | "TN";

export type AutoMessage = {
  id: string;
  when: When;
  on: boolean;
  /** Only for support_silent and person_silent: minutes without an answer. null = the box is empty or not a number. */
  afterMinutes?: number | null;
  texts: Record<MessageLang, string>;
};
export type AutoMessagesValue = { messages: AutoMessage[]; /** Free a chat when support has not answered for this long. */ freeAfterMinutes: number | null };
export type AutoMessagesSaved = AutoMessagesValue & { country: Country; rev: number };
/** freeAfterMinutes is sent by a Super admin only; it is left out for everybody else. */
export type AutoMessagesSave = { country: Country; expectedRev: number; messages: AutoMessage[]; freeAfterMinutes?: number };

export type AutoMessagesAdapter = {
  load: (country: Country) => Promise<AutoMessagesSaved>;
  /** Rejects with AutoMessagesConflict when somebody else saved after expectedRev. */
  save: (body: AutoMessagesSave) => Promise<AutoMessagesSaved>;
};
export class AutoMessagesConflict extends Error {}

export const SECTIONS = [
  { id: "beginning", whens: ["person_wrote", "support_took"] },
  { id: "during", whens: ["support_silent", "person_silent"] },
  { id: "end", whens: ["finished"] },
] as const satisfies readonly { id: string; whens: readonly When[] }[];
export type SectionId = (typeof SECTIONS)[number]["id"];

export const FREE_AFTER_DEFAULT = 60;
export const FREE_AFTER_PRESETS: readonly number[] = [30, 60, 120];
/** 1 minute to 7 days, the same top as the first-answer limit of a topic. */
export const MINUTES_MAX = 10_080;
/** The same as a ready reply. */
export const TEXT_MAX = 2000;
const WAIT_DEFAULT: Partial<Record<When, number>> = { support_silent: 10, person_silent: 24 * 60 };

export const isTimed = (when: When) => when in WAIT_DEFAULT;

export type Unit = "min" | "h";
export type Time = { amount: string; unit: Unit };
/** 90 → 90 min, 120 → 2 h. */
export function timeOf(minutes: number | null | undefined): Time {
  if (!minutes) return { amount: "", unit: "min" };
  return minutes % 60 === 0 ? { amount: String(minutes / 60), unit: "h" } : { amount: String(minutes), unit: "min" };
}
/** Whole minutes or hours from 1 minute to 7 days; anything else is null. */
export function minutesOf({ amount, unit }: Time): number | null {
  if (!/^\d+$/.test(amount.trim())) return null;
  const minutes = Number(amount) * (unit === "h" ? 60 : 1);
  return minutes >= 1 && minutes <= MINUTES_MAX ? minutes : null;
}

/** A new message starts off and empty: nothing is sent before an admin wrote it and switched it on. */
export function newMessage(id: string, when: When): AutoMessage {
  return withWhen({ id, when, on: false, texts: { en: "", sv: "", fr: "" } }, when);
}
/** Another "when": a timed one gets a time, the others have none. */
export function withWhen(message: AutoMessage, when: When): AutoMessage {
  const { afterMinutes, ...rest } = message;
  return isTimed(when) ? { ...rest, when, afterMinutes: afterMinutes ?? WAIT_DEFAULT[when] } : { ...rest, when };
}

/** The first message of each "when" is the standard one: switched off, never removed. One that was added can be. */
export function isAdded(messages: readonly AutoMessage[], message: AutoMessage): boolean {
  return messages.find((item) => item.when === message.when) !== message;
}

export type Issue = { kind: "text"; message: AutoMessage; lang: MessageLang } | { kind: "time"; message: AutoMessage } | { kind: "free" };
/** The first thing that must be put right before saving. */
export function issueOf(value: AutoMessagesValue): Issue | null {
  for (const message of value.messages) {
    if (isTimed(message.when) && !message.afterMinutes) return { kind: "time", message };
    const lang = MESSAGE_LANGS.find((code) => !message.texts[code].trim());
    if (lang) return { kind: "text", message, lang };
  }
  return value.freeAfterMinutes ? null : { kind: "free" };
}

export function sameValue(a: AutoMessagesValue, b: AutoMessagesValue): boolean {
  const plain = ({ messages, freeAfterMinutes }: AutoMessagesValue) => JSON.stringify([freeAfterMinutes, messages.map((m) => [m.id, m.when, m.on, m.afterMinutes ?? null, MESSAGE_LANGS.map((lang) => m.texts[lang])])]);
  return plain(a) === plain(b);
}

export function saveBody(country: Country, rev: number, value: AutoMessagesValue, isSuper: boolean): AutoMessagesSave {
  const messages = value.messages.map((m) => ({ ...m, texts: { en: m.texts.en.trim(), sv: m.texts.sv.trim(), fr: m.texts.fr.trim() } }));
  return { country, expectedRev: rev, messages, ...(isSuper && value.freeAfterMinutes ? { freeAfterMinutes: value.freeAfterMinutes } : {}) };
}
