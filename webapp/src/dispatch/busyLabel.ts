import contract from "../../../contracts/contract.json" with { type: "json" };

/**
 * v0.18.200 (contract.json#busyCategory; owner 2026-12-03 "Busy but still can book", "V1 grey Busy pill"): the grey
 * busy pill on the rider's Choose your ride per zone (RiderAppConfig.busyLabel). Dispatch › Safety, card "Busy on Choose
 * your ride". The same reading rules as the server: a missing or bad value = the default.
 */
export type BusyLang = { sv: string; fr: string; en: string };
export type BusyLabel = { on: boolean; text: BusyLang };

const FALLBACK: BusyLabel = { on: true, text: { sv: "Upptagen", fr: "Occupé", en: "Busy" } };
const D = (contract.configDefaults as unknown as { busyLabel?: BusyLabel }).busyLabel ?? FALLBACK;
export const BUSY_TEXT_MAX = 24;

export function busyLabelDefault(): BusyLabel {
  return structuredClone(D);
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const okText = (v: unknown): v is string => typeof v === "string" && v.trim().length >= 1 && v.length <= BUSY_TEXT_MAX;

/** The setting read from a stored value (rider document or the zone rules). */
export function busyLabelOf(raw: unknown): BusyLabel {
  const own = isObj(raw) ? raw : {};
  const text = isObj(own["text"]) ? own["text"] : {};
  const d = busyLabelDefault();
  return {
    on: typeof own["on"] === "boolean" ? own["on"] : d.on,
    text: { sv: okText(text["sv"]) ? text["sv"] : d.text.sv, fr: okText(text["fr"]) ? text["fr"] : d.text.fr, en: okText(text["en"]) ? text["en"] : d.text.en },
  };
}

/**
 * Fable 2026-12-03: what the card shows while the admin edits. Like busyLabelOf, but a text the admin is typing (even
 * empty) is kept as typed; the default comes back on blur (busyTextOnBlur) and on save (busyLabelOf in the documents).
 */
export function busyLabelDraft(raw: unknown): BusyLabel {
  const own = isObj(raw) ? raw : {};
  const text = isObj(own["text"]) ? own["text"] : {};
  const d = busyLabelDefault();
  const typed = (lang: keyof BusyLang) => (typeof text[lang] === "string" ? (text[lang] as string).slice(0, BUSY_TEXT_MAX) : d.text[lang]);
  return { on: typeof own["on"] === "boolean" ? own["on"] : d.on, text: { sv: typed("sv"), fr: typed("fr"), en: typed("en") } };
}

/** On blur: an empty or too long text = the default of that language. */
export function busyTextOnBlur(lang: keyof BusyLang, value: string): string {
  return okText(value) ? value : busyLabelDefault().text[lang];
}
