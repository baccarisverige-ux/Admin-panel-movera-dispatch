/**
 * Automatic messages of the support chat (owner 2026-12-22, FOLLOWING-A-PLAN.md section 19; contract v0.18.231,
 * contract.json#supportDesk.autoMessages): what the page edits, its limits and its checks. The page talks to
 * AutoMessagesAdapter only: liveAdapter.ts is the server, standIn.ts is for tests.
 */
export const MESSAGE_LANGS = ["en", "sv", "fr"] as const;
export type MessageLang = (typeof MESSAGE_LANGS)[number];
export type When = "person_wrote" | "support_took" | "support_silent" | "person_silent" | "finished" | "reopened";
export type Country = "SE" | "FR" | "TN";

export type AutoMessage = {
  id: string;
  when: When;
  on: boolean;
  /** Only for support_silent and person_silent: minutes without an answer. null = the box is empty or not a number. */
  minutes?: number | null;
  text: Record<MessageLang, string>;
};
export type AutoMessagesValue = { messages: AutoMessage[]; /** Free a chat when support has not answered for this long. */ autoFreeMinutes: number | null };
export type AutoMessagesSaved = AutoMessagesValue & { country: Country; rev: number };
/** autoFreeMinutes is sent by a Super admin only; it is left out for everybody else. */
export type AutoMessagesSave = { country: Country; expectedRev: number; messages: AutoMessage[]; autoFreeMinutes?: number };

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
/**
 * v0.18.299 (contract.json#supportDesk.autoMessages, moment `reopened`): not one of the five standard messages. A list
 * without it sends nothing; an added message under End can become it, with this id, off until staff switch it on.
 */
export const REOPENED = "reopened";
export const isReopened = (message: AutoMessage): boolean => message.when === REOPENED;
/** PROPOSED texts (contract suggestedText, they wait for the owner's yes): filled in when staff add this message, to change as they like. */
export const REOPENED_MESSAGE: AutoMessage = {
  id: "reopened", when: "reopened", on: false,
  text: {
    en: "Support opened your conversation again.",
    sv: "Supporten har öppnat ditt ärende igen.",
    fr: "L'assistance a rouvert votre conversation.",
  },
};
export type SectionId = (typeof SECTIONS)[number]["id"];
/**
 * Owner 2026-12-27 19:30 local (Rules plan/PRIORITY.md A3-3 "ONE PART OUT", plan/2027.md no. 22): the Support page of
 * 2026 leaves WITHOUT the message `reopened`. The admin does not offer it; its code and texts stay (nothing deleted).
 * A list that already holds it keeps showing it, so staff can switch it off.
 */
export const OFFER_REOPENED = false;
/** The "when" choices of a message in a section: `reopened` only under End, only for one message, and only while offered. */
export function whensOf(sectionId: SectionId, whens: readonly When[], message: AutoMessage, messages: readonly AutoMessage[], offer: boolean = OFFER_REOPENED): readonly When[] {
  if (sectionId !== "end") return whens;
  if (isReopened(message)) return [...whens, REOPENED];
  return offer && !messages.some(isReopened) ? [...whens, REOPENED] : whens;
}


export const FREE_AFTER_DEFAULT = 60;
export const FREE_AFTER_PRESETS: readonly number[] = [30, 60, 120];
export type Limits = { min: number; max: number };
/** A silence message: 1 minute to 7 days, the same top as the first-answer limit of a topic. */
export const WAIT_LIMITS: Limits = { min: 1, max: 10_080 };
/** Freeing a chat: 10 minutes to 24 hours. */
export const FREE_LIMITS: Limits = { min: 10, max: 1440 };
export const TEXT_MAX = 1000;
export const MESSAGES_MAX = 30;
/** {name} is the support person's first name, so it only works once somebody has the chat. */
const NAME_ALLOWED: readonly When[] = ["support_took", "finished"];
const WAIT_DEFAULT: Partial<Record<When, number>> = { support_silent: 10, person_silent: 24 * 60 };

export const isTimed = (when: When) => when in WAIT_DEFAULT;

export type Unit = "min" | "h";
export type Time = { amount: string; unit: Unit };
/** 90 → 90 min, 120 → 2 h. */
export function timeOf(minutes: number | null | undefined): Time {
  if (!minutes) return { amount: "", unit: "min" };
  return minutes % 60 === 0 ? { amount: String(minutes / 60), unit: "h" } : { amount: String(minutes), unit: "min" };
}
/** Whole minutes or hours inside the limits; anything else is null. */
export function minutesOf({ amount, unit }: Time, { min, max }: Limits): number | null {
  if (!/^\d+$/.test(amount.trim())) return null;
  const minutes = Number(amount) * (unit === "h" ? 60 : 1);
  return minutes >= min && minutes <= max ? minutes : null;
}

/** A new message starts off and empty: nothing is sent before an admin wrote it and switched it on. */
export function newMessage(id: string, when: When): AutoMessage {
  return withWhen({ id, when, on: false, text: { en: "", sv: "", fr: "" } }, when);
}
/** Another "when": a timed one gets a time, the others have none. */
export function withWhen(message: AutoMessage, when: When): AutoMessage {
  const { minutes, ...rest } = message;
  return isTimed(when) ? { ...rest, when, minutes: minutes ?? WAIT_DEFAULT[when] } : { ...rest, when };
}

/** The choice of "when" on an added message. The reopened one has its own id and suggested texts; written words stay. */
export function chooseWhen(message: AutoMessage, when: When, freshId: string): AutoMessage {
  if (when === REOPENED) {
    const text = { ...REOPENED_MESSAGE.text };
    for (const lang of MESSAGE_LANGS) if (message.text[lang].trim()) text[lang] = message.text[lang];
    return { ...REOPENED_MESSAGE, on: message.on, text };
  }
  return withWhen(isReopened(message) ? { ...message, id: freshId } : message, when);
}

/** The standard messages carry their "when" as id: switched off, never removed. Every other message can be removed. */
const STANDARD_IDS: ReadonlySet<string> = new Set<When>(SECTIONS.flatMap((section) => [...section.whens]));
export const isAdded = (message: AutoMessage) => !STANDARD_IDS.has(message.id);

export type Issue = { kind: "text"; message: AutoMessage; lang: MessageLang } | { kind: "time" | "name"; message: AutoMessage } | { kind: "free" };
/** The first thing that must be put right before saving. */
export function issueOf(value: AutoMessagesValue): Issue | null {
  for (const message of value.messages) {
    if (isTimed(message.when) && !message.minutes) return { kind: "time", message };
    const lang = MESSAGE_LANGS.find((code) => !message.text[code].trim());
    if (lang) return { kind: "text", message, lang };
    if (!NAME_ALLOWED.includes(message.when) && MESSAGE_LANGS.some((code) => message.text[code].includes("{name}"))) return { kind: "name", message };
  }
  return value.autoFreeMinutes ? null : { kind: "free" };
}

export function sameValue(a: AutoMessagesValue, b: AutoMessagesValue): boolean {
  const plain = ({ messages, autoFreeMinutes }: AutoMessagesValue) => JSON.stringify([autoFreeMinutes, messages.map((m) => [m.id, m.when, m.on, m.minutes ?? null, MESSAGE_LANGS.map((lang) => m.text[lang])])]);
  return plain(a) === plain(b);
}

export function saveBody(country: Country, rev: number, value: AutoMessagesValue, isSuper: boolean): AutoMessagesSave {
  const messages = value.messages.map((m) => ({ ...m, text: { en: m.text.en.trim(), sv: m.text.sv.trim(), fr: m.text.fr.trim() } }));
  return { country, expectedRev: rev, messages, ...(isSuper && value.autoFreeMinutes ? { autoFreeMinutes: value.autoFreeMinutes } : {}) };
}
