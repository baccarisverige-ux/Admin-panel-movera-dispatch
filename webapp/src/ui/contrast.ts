/**
 * Badge text ink and outline (job 1, contract 0.18.208 contract.json#categoryBadge.ink / outlineRule; Fable r3 fixes 1+2).
 * WCAG relative luminance. Ink = white or pure black (#000000), whichever has the higher contrast (always >= 4.5:1).
 * Outline: when the badge colour vs the tile background is below 3:1, draw a 1 pt outline in the ink colour.
 */
export const TILE_BACKGROUND = "#FFFFFF";
export const INK_DARK = "#000000";
export const INK_LIGHT = "#FFFFFF";

function channel(v: number): number {
  const c = v / 255;
  return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

export function luminance(hex: string): number {
  const n = Number.parseInt(hex.slice(1, 7), 16);
  return 0.2126 * channel((n >> 16) & 255) + 0.7152 * channel((n >> 8) & 255) + 0.0722 * channel(n & 255);
}

export function contrastRatio(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

export function inkFor(hex: string): "#000000" | "#FFFFFF" {
  return contrastRatio(hex, INK_DARK) >= contrastRatio(hex, INK_LIGHT) ? INK_DARK : INK_LIGHT;
}

export function needsOutline(hex: string, tile: string = TILE_BACKGROUND): boolean {
  return contrastRatio(hex, tile) < 3;
}
