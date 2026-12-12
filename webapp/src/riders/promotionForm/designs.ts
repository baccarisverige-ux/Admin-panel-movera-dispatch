import type { Languages, Problem } from "./model.ts";

/**
 * Step 8 Home screen (P13, Fable fix 2): a design stores ONLY the media id from the Home cards upload pipeline (no own
 * upload code here) plus a description in the three languages.
 */
export type HomeDesign = { id: string; mediaId: string; on: boolean; description: Languages };

export function designProblems(designs: readonly HomeDesign[]): Problem[] {
  const out: Problem[] = [];
  designs.forEach((design, index) => {
    if (!design.mediaId) out.push({ field: `home.designs.${index}.mediaId`, message: "Choose a picture or video." });
    for (const lang of ["en", "sv", "fr"] as const) {
      if (!design.description[lang].trim()) out.push({ field: `home.designs.${index}.description.${lang}`, message: "Describe it in Swedish, English and French." });
    }
  });
  return out;
}
