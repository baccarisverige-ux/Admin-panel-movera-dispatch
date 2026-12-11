import { can, type Role } from "../../auth/permissions.ts";
import { BADGE_MAX_CHARS, BADGE_READY_LIST, emptyBadge, isHexColour, type BadgeLanguage, type CategoryBadge } from "../../api/categoryBadge.ts";
import { inkFor, needsOutline } from "../../ui/contrast.ts";

/** Pure steps of the Badges & look table (job 1 A-3), so node tests walk them without a browser. */

export const setOn = (b: CategoryBadge, on: boolean): CategoryBadge => ({ ...b, on });
export const setAlways = (b: CategoryBadge, always: boolean): CategoryBadge => ({ ...b, always });
export const setColour = (b: CategoryBadge, hex: string): CategoryBadge => ({ ...b, colour: isHexColour(hex) ? hex.toUpperCase() : hex });

export function choosePreset(b: CategoryBadge | undefined, key: string): CategoryBadge {
  const word = BADGE_READY_LIST.find((w) => w.key === key);
  const base = b ?? { ...emptyBadge(), on: true };
  return word ? { ...base, preset: word.key, text: { sv: word.sv, en: word.en, fr: word.fr } } : base;
}

function withoutPreset(b: CategoryBadge): CategoryBadge {
  const rest: CategoryBadge = { on: b.on, always: b.always, text: { ...b.text }, colour: b.colour };
  return rest;
}

export function startOwnWords(b: CategoryBadge): CategoryBadge {
  return withoutPreset(b);
}

export function setWord(b: CategoryBadge, lang: BadgeLanguage, value: string): CategoryBadge {
  const rest = withoutPreset(b);
  return { ...rest, text: { ...rest.text, [lang]: value.slice(0, BADGE_MAX_CHARS) } };
}

export type BadgeError = "invalid_colour" | "invalid_badge_text";
export function badgeErrors(b: CategoryBadge): BadgeError[] {
  const errors: BadgeError[] = [];
  if (!isHexColour(b.colour)) errors.push("invalid_colour");
  const texts = [b.text.sv, b.text.en, b.text.fr].map((t) => (t ?? "").trim());
  if (texts.some((t) => t.length < 1 || t.length > BADGE_MAX_CHARS)) errors.push("invalid_badge_text");
  return errors;
}

export type BadgePreview = { shown: boolean; place: "edge" | "description"; word: string; colour: string; ink: string; outline: boolean; freeTextWarning: boolean };
export function previewOf(b: CategoryBadge, lang: BadgeLanguage): BadgePreview {
  const colour = isHexColour(b.colour) ? b.colour.toUpperCase() : "#2563EB";
  return {
    shown: b.on,
    place: b.always ? "edge" : "description",
    word: (b.text[lang] ?? "").toUpperCase(),
    colour,
    ink: inkFor(colour),
    outline: needsOutline(colour),
    freeTextWarning: !b.preset,
  };
}

export function badgeTabAccess(role: Role): { visible: boolean; canEdit: boolean } {
  const canEdit = can(role, "settings.publish");
  return { visible: canEdit || can(role, "settings.read"), canEdit };
}
