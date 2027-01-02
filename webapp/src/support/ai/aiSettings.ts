import { ApiError } from "../../api/httpClient.ts";
import { tr, trSentences, type MessageKey } from "../../i18n/index.ts";
import type { MarketId } from "../../markets/markets.ts";
import { numberInputError, RATE_DECIMALS, readNumber } from "../../pricing/numberInput.ts";
import { say } from "../autoMessages/texts.ts";

/**
 * The AI in the support chat (contract v0.18.323, contract.json#supportDesk.aiFirst.settings): the form of its settings,
 * without the page. Apart from SupportSettings, with a version of its own. No number and no model is filled in here:
 * they are empty until a Super admin writes them. Every new sentence is a PROPOSAL (i18n area c109-support-ai).
 */
export type AiLimits = Record<"answersPerTicket" | "answersPerPersonDay" | "usdPerDay" | "usdPerMonth" | "maxMessageChars" | "answerSeconds" | "pauseAfterErrors" | "pauseMinutes", number>;
export type AiTester = { person: "rider" | "driver"; personId: string; addedBy: string; addedAt: string };
export type SupportAiSettings = { rev: number; countries: Record<MarketId, boolean>; model: string | null; limits: AiLimits | null; ready: boolean; missing: string[]; models: string[]; testers: AiTester[] };

/** The ranges of the contract (openapi SupportAiLimits); each number is above 0. */
export const AI_LIMITS: readonly { key: keyof AiLimits; label: MessageKey; max: number; whole: boolean }[] = [
  { key: "answersPerTicket", label: "Answers in one conversation", max: 50, whole: true },
  { key: "answersPerPersonDay", label: "Answers to one person in 24 hours", max: 1000, whole: true },
  { key: "usdPerDay", label: "Most for one day (US dollars)", max: 1000, whole: false },
  { key: "usdPerMonth", label: "Most for one month (US dollars)", max: 10_000, whole: false },
  { key: "maxMessageChars", label: "Longest message (characters)", max: 5000, whole: true },
  { key: "answerSeconds", label: "Wait for an answer (seconds)", max: 60, whole: true },
  { key: "pauseAfterErrors", label: "Pause after errors in a row", max: 100, whole: true },
  { key: "pauseMinutes", label: "Length of the pause (minutes)", max: 1440, whole: true },
];

/** What is on the page: numbers as they are typed, "" = empty; `rev` = the version it began from. */
export type AiDraft = { rev: number; countries: Record<MarketId, boolean>; model: string; limits: Record<keyof AiLimits, string> };
export const draftOf = (saved: SupportAiSettings): AiDraft => ({
  rev: saved.rev, countries: saved.countries, model: saved.model ?? "",
  limits: Object.fromEntries(AI_LIMITS.map(({ key }) => [key, saved.limits ? String(saved.limits[key]) : ""])) as AiDraft["limits"],
});

const decimalsOf = (key: keyof AiLimits): number => (AI_LIMITS.find((one) => one.key === key)!.whole ? 0 : RATE_DECIMALS);
/** The number a box means, or NaN. `saved`: the number that is there already is never asked again, also when it has more decimals than can be typed today. */
const numberOf = (draft: AiDraft, key: keyof AiLimits, saved?: AiLimits | null): number => (saved && draft.limits[key] === String(saved[key]) ? saved[key] : readNumber(draft.limits[key], decimalsOf(key)));
const isEmpty = (draft: AiDraft): boolean => AI_LIMITS.every(({ key }) => !draft.limits[key].trim());

/** The first thing the server would refuse, or null. The limits go together: all eight or none. */
export function aiIssue(draft: AiDraft, saved?: AiLimits | null): string | null {
  if (isEmpty(draft)) return null;
  for (const { key, label, max, whole } of AI_LIMITS) {
    if (!draft.limits[key].trim() || draft.limits[key] === String(saved?.[key])) continue;
    const value = numberOf(draft, key);
    if (Number.isNaN(value) && !whole) return `${tr(label)}: ${trSentences(numberInputError(draft.limits[key], 0, undefined, undefined, RATE_DECIMALS) ?? "")}`;
    if (!(value > 0) || value > max || (whole && !Number.isInteger(value))) return whole ? `${tr(label)}: ${tr("A whole number from {0} to {1}.", [1, max])}` : value > max ? tr("{0} can be at most {1}.", [tr(label), max]) : `${tr(label)}: ${tr("The amount must be above 0.")}`;
  }
  const empty = AI_LIMITS.filter(({ key }) => !draft.limits[key].trim());
  if (empty.length) return tr("Missing: {0}.", [empty.map(({ label }) => tr(label)).join(", ")]);
  return numberOf(draft, "usdPerDay", saved) > numberOf(draft, "usdPerMonth", saved) ? tr("{0} can be at most {1}.", [tr("Most for one day (US dollars)"), draft.limits.usdPerMonth.trim()]) : null;
}

export const saveBody = (draft: AiDraft, saved?: AiLimits | null) => ({
  expectedRev: draft.rev, countries: draft.countries, model: draft.model || null,
  limits: isEmpty(draft) ? null : (Object.fromEntries(AI_LIMITS.map(({ key }) => [key, numberOf(draft, key, saved)])) as AiLimits),
});

const MISSING: Partial<Record<string, MessageKey>> = { key: "the key on the server", danger_words: "the list of danger words", model: "AI model", limits: "Limits" };
/** What the AI still needs before it can be switched on; null = nothing. */
export const missingText = (missing: readonly string[]): string | null =>
  missing.length ? tr("Missing: {0}.", [missing.map((part) => { const words = MISSING[part]; return words ? tr(words) : part; }).join(", ")]) : null;

/** A refused save in the page's words; anything else as it came. */
export function aiRefusal(failure: unknown): unknown {
  if (!(failure instanceof ApiError)) return failure;
  if (failure.reason === "ai_not_ready") return new Error(missingText(failure.details) ?? tr("This is not possible right now. Reload the page to see what is true now."));
  return failure.code === "version_mismatch" ? new Error(say("conflict")) : failure;
}
