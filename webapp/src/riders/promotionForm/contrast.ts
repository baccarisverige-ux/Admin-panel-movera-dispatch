/** P11: the text on the band and the price tag is white or black, whichever is readable (WCAG >= 4.5:1). */

function channel(value: number): number {
  const c = value / 255;
  return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

export function luminance(hex: string): number {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return 0;
  const n = parseInt(m[1]!, 16);
  return 0.2126 * channel((n >> 16) & 255) + 0.7152 * channel((n >> 8) & 255) + 0.0722 * channel(n & 255);
}

export function contrastRatio(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

/** White when it reaches 4.5:1 on the colour, else black (one of the two always does). */
export function textColourOn(background: string): "#FFFFFF" | "#000000" {
  return contrastRatio("#FFFFFF", background) >= 4.5 ? "#FFFFFF" : "#000000";
}

export const isHexColour = (value: string) => /^#[0-9A-Fa-f]{6}$/.test(value);
