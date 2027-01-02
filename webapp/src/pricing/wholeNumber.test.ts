import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { registerDictionary, setLanguage } from "../i18n/core.ts";
import { fr } from "../i18n/fr.ts";
import { sv } from "../i18n/sv.ts";
import { COORDINATE_DECIMALS, numberInputError, RATE_DECIMALS, readNumber } from "./numberInput.ts";

// A whole number (decimals 0) is digits only: "10,000" can mean 10 or 10000, so it is asked again and never guessed.
const WHOLE = "Enter a whole number.";
for (const text of ["10,000", "10.000", "1,500", "1,5", "10,", "10.", "10 000", "10\u00a0000", "1e3", "12x"]) {
  test(`whole: "${text}" is asked again`, () => assert.equal(numberInputError(text, 0, undefined, undefined, 0), WHOLE));
}
for (const text of ["0", "10000", " 10000 ", "007"]) {
  test(`whole: "${text}" is a number`, () => assert.equal(numberInputError(text, 0, undefined, undefined, 0), null));
}
test("whole: the limits and the empty box keep their own words", () => {
  assert.equal(numberInputError("5", 10, 1000, undefined, 0), "at least 10");
  assert.equal(numberInputError("5000", 10, 1000, "m", 0), "at most 1000 m");
  assert.equal(numberInputError("-5", 0, 1000, undefined, 0), "at least 0");
  assert.equal(numberInputError("", 0, 1000, undefined, 0), "Enter a number.");
});

test("whole: a number below 0 is refused in the admin's language, with the words the panel has", () => {
  registerDictionary("sv", sv);
  registerDictionary("fr", fr);
  for (const [language, said] of [["sv", "minst 0"], ["fr", "au moins 0"], ["en", "at least 0"]] as const) {
    setLanguage(language);
    try { assert.equal(numberInputError("-5", 0, undefined, undefined, 0), said); } finally { setLanguage("en"); }
  }
});

test("a group's Max riders is digits only", async () => {
  const dir = mkdtempSync(join(tmpdir(), "group-body-"));
  const out = join(dir, "group.mjs");
  const { build } = await import("esbuild");
  await build({
    entryPoints: [fileURLToPath(new URL("../riders/groups/GroupFormView.tsx", import.meta.url))],
    bundle: true, format: "esm", platform: "node", outfile: out, jsx: "automatic", logLevel: "silent", define: { "import.meta.env": "{}" },
    banner: { js: `import { createRequire } from "node:module"; const require = createRequire(import.meta.url);` },
  });
  const { bodyOf } = (await import(pathToFileURL(out).href)) as { bodyOf: (form: unknown, country: string) => { error: string } | { body: { maxRiders: number | null } } };
  rmSync(dir, { recursive: true, force: true });
  const form = (maxRiders: string) => bodyOf({ name: "x", cityZoneId: "", rules: [{ key: "rides", op: "gte", value: 3, periodDays: 30 }], maxRiders }, "SE");
  for (const text of ["10.000", "1.0", "1e3", "0x10", "10,000", "0"]) assert.deepEqual(form(text), { error: "Max riders is a whole number from 1, or empty for no limit." }, text);
  for (const [text, max] of [["10000", 10000], [" 25 ", 25], ["", null]] as const) assert.equal((form(text) as { body: { maxRiders: number | null } }).body.maxRiders, max);
});

/** Every number box of a file, as its source text, found by the setting it changes. */
const boxes = (file: string) => {
  const source = readFileSync(new URL(`../${file}`, import.meta.url), "utf8");
  return [...source.matchAll(/<(?:Num|NumberField)\b/g)].map((found) => source.slice(found.index, source.indexOf("/>", found.index)).replace(/\s+/g, " "));
};
// The boxes the server reads as a whole number (or that are a count of something), file by file.
const WHOLE_BOXES: Record<string, readonly string[]> = {
  "config/GoogleBudgetPanel.tsx": ["shown.dailyLimit", "shown.quotesPerDay"],
  "config/RequestLimitsPanel.tsx": ["values[field]"],
  "pricing/SmsSignInCard.tsx": ["value.dailyCap"],
  "pricing/SmsOtherCountriesCard.tsx": ["value.dailyCap", "value.perCodeDailyCap", "value.perMinuteCap"],
  "pricing/FeesPanel.tsx": ["book.fees.minTripMeters", "value.askWithinHours"],
  "pricing/PickupLockCard.tsx": ["lock ? lock.meters : PICKUP_LOCK.default"],
  "dispatch/ZoneSettings.tsx": ["zone.pickupMove.maxMeters", "zone.stops.max", "zone.searchStopAfterMin"],
  "dispatch/ReservationSettings.tsx": ["bw.riderReminderMin", "bw.freeChangeBeforeMin", "bw.minAheadMin", "resv.radarBeforeMin"],
  "dispatch/CardPaymentsCard.tsx": ["value.holdPercent"],
};
for (const [file, values] of Object.entries(WHOLE_BOXES)) for (const value of values) test(`${file}: the box of ${value} takes a whole number only`, () => {
  const box = boxes(file).find((source) => source.includes(`value={${value}}`));
  assert.ok(box, "the box is there");
  assert.match(box, / whole\b/);
});

// Every other number box (a distance, hours, minutes with a part, a factor) takes a comma or a point and at most two decimals.
test("a box that is no money and not whole has at most two decimals, whatever its unit; an amount without its country is left as it was", async () => {
  const dir = mkdtempSync(join(tmpdir(), "number-field-"));
  const out = join(dir, "field.mjs");
  const { build } = await import("esbuild");
  await build({
    entryPoints: [fileURLToPath(new URL("./NumberField.tsx", import.meta.url))],
    bundle: true, format: "esm", platform: "node", outfile: out, jsx: "automatic", logLevel: "silent", define: { "import.meta.env": "{}" },
    banner: { js: `import { createRequire } from "node:module"; const require = createRequire(import.meta.url);` },
  });
  const { boxDecimals } = (await import(pathToFileURL(out).href)) as { boxDecimals?: (box: { unit?: string; whole?: boolean; money?: string; decimals?: number }) => number | undefined };
  rmSync(dir, { recursive: true, force: true });
  assert.ok(boxDecimals, "the rule is one function");
  for (const unit of ["km", "h", "min", "min left", "\u00d7", "per driver", "%", undefined]) assert.equal(boxDecimals({ unit }), 2, String(unit));
  for (const unit of ["kr", "\u20ac", "DT", "SEK", "EUR", "TND"]) assert.equal(boxDecimals({ unit }), undefined, unit);
  assert.equal(boxDecimals({ unit: "km", whole: true }), 0);
  assert.equal(boxDecimals({ unit: "km", decimals: 3 }), 3);
  assert.deepEqual(["SE", "TN"].map((money) => boxDecimals({ unit: "kr", money })), [2, 3]);
});

test("readNumber: the number a text means by the rule of its box, or NaN", () => {
  const read = (decimals: number, texts: string[]) => texts.map((text) => readNumber(text, decimals));
  assert.deepEqual(read(0, ["15", " 20 ", "0", "-3"]), [15, 20, 0, -3]);
  assert.deepEqual(read(0, ["", "1,5", "1.5", "1,500", "10,000", "10 000", "1e3"]), Array(7).fill(Number.NaN));
  assert.deepEqual(read(RATE_DECIMALS, ["7,5", "7.25", "45"]), [7.5, 7.25, 45]);
  assert.deepEqual(read(RATE_DECIMALS, ["1,500", "1 500", "1.500,5"]), Array(3).fill(Number.NaN));
  assert.deepEqual(read(COORDINATE_DECIMALS, ["59,33", "59.331234", "-4,486076"]), [59.33, 59.331234, -4.486076]);
  assert.deepEqual(read(COORDINATE_DECIMALS, ["59,3312345", "1.059,33", "59 33"]), Array(3).fill(Number.NaN));
});
