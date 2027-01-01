/** One decimal separator (comma or point), optional minus; "12," and "0." are fine while typing. No exponents, no thousands separators. */
const NUMBER = /^\s*-?(\d+([.,]\d*)?|[.,]\d+)\s*$/;

function withUnit(value: number, unit?: string): string {
  if (!unit) return String(value);
  return unit === "%" ? `${value}%` : `${value} ${unit}`;
}

/** True when the typed amount has more decimals than its currency: "1,500" kr is asked again and not read as 1.5. */
export function tooManyDecimals(text: string, decimals: number): boolean {
  return (/[.,](\d*)\s*$/.exec(text)?.[1]?.length ?? 0) > decimals;
}

/**
 * What is wrong with the typed text, or null when it is a number inside the bounds. `decimals`, for an amount of money:
 * the most its currency has (the rule of live/format.ts parseMinor), so "1,500" kr is asked again and not read as 1.5.
 */
export function numberInputError(text: string, min: number, max: number | undefined, unit?: string, decimals?: number): string | null {
  if (text.trim() === "") return "Enter a number.";
  if (!NUMBER.test(text) || (decimals !== undefined && tooManyDecimals(text, decimals))) return "Enter a number like 12.5, without spaces or thousands separators.";
  const parsed = parseNumberInput(text);
  if (!Number.isFinite(parsed)) return "Enter a number.";
  if (parsed < min) return min === 0 ? "Must be 0 or more." : `Min ${withUnit(min, unit)}.`;
  if (max !== undefined && parsed > max) return `Max ${withUnit(max, unit)}.`;
  return null;
}

export function parseNumberInput(text: string): number {
  return Number(text.trim().replace(",", "."));
}
