// Owner 2026-12-23 (ANSWERS 19:25): every screen-reader name (aria-label, aria-description, aria-valuetext, title,
// alt, placeholder, and the label of the panel's own fields, which becomes their aria-label) is in the admin's
// language. This test reads every .tsx/.ts file under src and finds the next one that is English only: a word in
// quotes inside such a name that does not go through tr(), trx(), trn() or say(). Codes (IBAN, BIC, https://, a
// promo code example) and names that are the same in every language are listed below with the reason.
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { test } from "node:test";

const ROOT = new URL("..", import.meta.url).pathname;
const ATTRS = ["aria-label", "aria-description", "aria-valuetext", "aria-roledescription", "title", "alt", "placeholder", "label"];

/** Same in every language, or not words at all. */
const KEPT = new Set(["IBAN", "BIC", "https://", "SPRING30", "Movera", "SMS", "PIN", "ID", "URL", "API", "QR"]);

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return name === "i18n" ? [] : files(path);
    return /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) ? [path] : [];
  });
}

/** The text of {…} from index i (at "{"), braces matched, strings skipped. */
function braced(source: string, i: number): string {
  let depth = 0;
  for (let j = i; j < source.length; j++) {
    const c = source[j];
    if (c === '"' || c === "'" || c === "`") {
      const q = c;
      for (j++; j < source.length && source[j] !== q; j++) if (source[j] === "\\") j++;
      continue;
    }
    if (c === "{") depth++;
    else if (c === "}" && --depth === 0) return source.slice(i + 1, j);
  }
  return "";
}

/** Drops every tr("…")/trx(…)/trn(…)/say(…) call with its arguments, and every ${…} of a template. */
function untranslated(expr: string): string[] {
  let text = expr;
  for (;;) {
    const m = /\b(?:tr|trx|trn|say|translate|statusLabel|categoryName|docLabel|appLabel)\s*\(/.exec(text);
    if (!m) break;
    let depth = 0;
    let end = m.index + m[0].length - 1;
    for (; end < text.length; end++) {
      const c = text[end];
      if (c === '"' || c === "'" || c === "`") {
        const q = c;
        for (end++; end < text.length && text[end] !== q; end++) if (text[end] === "\\") end++;
        continue;
      }
      if (c === "(") depth++;
      else if (c === ")" && --depth === 0) break;
    }
    text = text.slice(0, m.index) + "X" + text.slice(end + 1);
  }
  const words: string[] = [];
  for (const m of text.matchAll(/"([^"\\]*)"|'([^'\\]*)'|`([^`]*)`/g)) {
    const raw = m[1] ?? m[2] ?? m[3] ?? "";
    // A key ("payments.refund" for can(), "surge-hex"), not words.
    if (/^[a-z][\w]*(?:[.-][\w]+)+$/.test(raw)) continue;
    // A template's ${…} parts are names too ("on, turn off" in `${x}: ${on ? "on, turn off" : …}`).
    if (m[3] !== undefined) for (const part of templateParts(raw)) words.push(...untranslated(part));
    const body = m[3] !== undefined ? templateText(raw) : raw;
    // Comparisons and keys (status === "active") are not shown: only quoted text with a space or a capital is a sentence.
    const before = text.slice(Math.max(0, (m.index ?? 0) - 4), m.index);
    if (/[=!]==?\s*$/.test(before)) continue;
    for (const w of body.match(/[A-Za-zÀ-ÿ][A-Za-zÀ-ÿ'’]+(?:[ ,]+[A-Za-zÀ-ÿ'’]+)*/g) ?? []) {
      if (KEPT.has(w.trim())) continue;
      words.push(w.trim());
    }
  }
  return words;
}

/** The ${…} expressions of a template's text, braces matched. */
function templateParts(raw: string): string[] {
  const parts: string[] = [];
  for (let i = raw.indexOf("${"); i >= 0; i = raw.indexOf("${", i + 1)) parts.push(braced(raw, i + 1));
  return parts;
}

/** A template's own text, without its ${…} parts. */
function templateText(raw: string): string {
  let out = raw;
  for (const part of templateParts(raw)) out = out.replace("${" + part + "}", " ");
  return out;
}

export function englishNames(): string[] {
  const found: string[] = [];
  for (const path of files(ROOT)) {
    const source = readFileSync(path, "utf8");
    const rel = relative(ROOT, path);
    for (const attr of ATTRS) {
      const re = new RegExp(`(?<![\\w-])${attr}=\\{`, "g");
      for (const m of source.matchAll(re)) {
        const expr = braced(source, (m.index ?? 0) + m[0].length - 1);
        for (const word of untranslated(expr)) {
          const line = source.slice(0, m.index).split("\n").length;
          found.push(`${rel}:${line} ${attr}: "${word}"`);
        }
      }
    }
    for (const m of source.matchAll(/setAttribute\("(aria-label|title|alt)",\s*/g)) {
      const start = (m.index ?? 0) + m[0].length;
      const rest = source.slice(start, source.indexOf(");", start));
      for (const word of untranslated(rest)) found.push(`${rel}:${source.slice(0, m.index).split("\n").length} ${m[1]}: "${word}"`);
    }
  }
  return found;
}

test("every screen-reader name goes through the dictionary", () => {
  assert.deepEqual(englishNames(), []);
});
