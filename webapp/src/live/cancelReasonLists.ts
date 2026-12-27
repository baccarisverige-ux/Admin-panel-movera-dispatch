/**
 * C9: a country's changed DRIVER cancel reasons over one driver document, without cutting what the document holds on
 * its own. The lists are plain lists of codes, so the generic patch (patchChanged) would replace each list whole: an
 * airport or a zone with a longer list of its own would get the country's shorter one. And the words are written only
 * where the admin changed a word: a reason that is only switched on again writes no title.
 */
import { STANDARD_DRIVER_GROUPS, placed, standardOrder } from "../dispatch/standardReasons.ts";

type Doc = Record<string, unknown>;
const isPlain = (value: unknown): value is Doc => typeof value === "object" && value !== null && !Array.isArray(value);
const codesOf = (value: unknown): string[] | null => (Array.isArray(value) && value.every((item) => typeof item === "string") ? [...(value as string[])] : null);
const sameList = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((item, index) => item === b[index]);

/**
 * `target` (a document's `cancelReasons`) with, per driver group whose country list changed from `before` to `after`:
 * what the country took off taken off, reasons only the document has kept, a move followed (the document's own extra
 * reasons stay at the end), each newly added code put in its place. A list never becomes empty: then the country's
 * list is used. A document without the list starts from the country's old list. Undefined when nothing changes.
 */
export function patchReasonLists(target: unknown, before: unknown, after: unknown): Doc | undefined {
  const was = isPlain(before) ? before : {};
  const now = isPlain(after) ? after : {};
  const own = isPlain(target) ? target : undefined;
  let next: Doc | undefined;
  for (const group of STANDARD_DRIVER_GROUPS) {
    const b = codesOf(was[group]) ?? [];
    const a = codesOf(now[group]);
    if (!a || sameList(a, b)) continue;
    let list = (codesOf(own?.[group]) ?? b).filter((code) => b.includes(code) ? a.includes(code) : true);
    const common = (from: readonly string[]) => from.filter((code) => a.includes(code) && b.includes(code));
    if (!sameList(common(b), common(a))) {
      const rank = new Map(a.map((code, index) => [code, index]));
      list = [...list.filter((code) => rank.has(code)).sort((x, y) => rank.get(x)! - rank.get(y)!), ...list.filter((code) => !rank.has(code))];
    }
    const standard = standardOrder(group);
    for (const code of a.filter((item) => !b.includes(item))) list = placed(list, code, standard.includes(code) ? standard : a, (item) => item);
    if (!list.length) list = [...a];
    if (sameList(list, codesOf(own?.[group]) ?? [])) continue;
    next = { ...(next ?? own ?? {}), [group]: list };
  }
  return next;
}

/**
 * `target` (a document's `texts`) with ONLY the words that differ between `before` and `after` written (or removed
 * when `after` has none); every other word stays as the document has it. Makes no empty objects. Undefined when the
 * document had no words and none is written.
 */
export function patchReasonWords(target: unknown, before: unknown, after: unknown): Doc | undefined {
  const languages = (texts: unknown): Doc => (isPlain(texts) && isPlain(texts["byLanguage"]) ? texts["byLanguage"] : {});
  const was = languages(before);
  const now = languages(after);
  const own = isPlain(target) ? target : undefined;
  let byLanguage: Doc | undefined;
  for (const lang of new Set([...Object.keys(was), ...Object.keys(now)])) {
    const b = isPlain(was[lang]) ? was[lang] : {};
    const a = isPlain(now[lang]) ? now[lang] : {};
    for (const key of new Set([...Object.keys(b), ...Object.keys(a)])) {
      if (b[key] === a[key]) continue;
      const current = byLanguage ?? languages(own);
      const words = isPlain(current[lang]) ? current[lang] : undefined;
      if (a[key] === undefined) {
        if (!words || !(key in words)) continue;
        const rest = { ...words };
        delete rest[key];
        byLanguage = { ...current, [lang]: rest };
      } else {
        if (words?.[key] === a[key]) continue;
        byLanguage = { ...current, [lang]: { ...(words ?? {}), [key]: a[key] } };
      }
    }
  }
  if (!byLanguage) return own;
  return { ...(own ?? {}), byLanguage };
}
