import { tr } from "../i18n/index.ts";

/** One decimal separator (comma or point), optional minus; "12," and "0." are fine while typing. No exponents, no thousands separators. */
const NUMBER = /^\s*-?(\d+([.,]\d*)?|[.,]\d+)\s*$/;

/** A whole number: digits only. "10,000" and "10.000" can mean two numbers, so they are asked again and never guessed. */
const DIGITS = /^\s*-?\d+\s*$/;

/** The most decimals a percent, a rating, a distance, a time or a factor can be typed with: "1,500" is asked again and not read as 1.5. */
export const RATE_DECIMALS = 2;

/** The most decimals of a latitude or a longitude: the sixth is about 0.1 m. */
export const COORDINATE_DECIMALS = 6;

function withUnit(value: number, unit?: string): string {
  if (!unit) return String(value);
  return unit === "%" ? `${value}%` : `${value} ${unit}`;
}

/** True when the typed amount has more decimals than its currency: "1,500" kr is asked again and not read as 1.5. */
export function tooManyDecimals(text: string, decimals: number): boolean {
  return (/[.,](\d*)\s*$/.exec(text)?.[1]?.length ?? 0) > decimals;
}

/**
 * What is wrong with the typed text, or null when it is a number inside the bounds. `decimals`: the most it may have, so
 * "1,500" kr is asked again and not read as 1.5 (money: its currency's, as live/format.ts parseMinor). 0 = a whole number.
 * The two limits come in the admin's language; the other sentences are translated where they are shown (trSentences).
 */
export function numberInputError(text: string, min: number, max: number | undefined, unit?: string, decimals?: number): string | null {
  if (text.trim() === "") return "Enter a number.";
  if (decimals === 0 && !DIGITS.test(text)) return "Enter a whole number.";
  if (!NUMBER.test(text) || (decimals !== undefined && tooManyDecimals(text, decimals))) return "Enter a number like 12.5, without spaces or thousands separators.";
  const parsed = parseNumberInput(text);
  if (!Number.isFinite(parsed)) return "Enter a number.";
  if (parsed < min) return min === 0 ? "Must be 0 or more." : tr("at least {0}", [withUnit(min, unit)]);
  if (max !== undefined && parsed > max) return tr("at most {0}", [withUnit(max, unit)]);
  return null;
}

/** The number a text means, or NaN when it is not one with at most `decimals` decimals (0 = a whole number). */
export function readNumber(text: string, decimals: number): number {
  return numberInputError(text, Number.NEGATIVE_INFINITY, undefined, undefined, decimals) ? Number.NaN : parseNumberInput(text);
}

export function parseNumberInput(text: string): number {
  return Number(text.trim().replace(",", "."));
}
