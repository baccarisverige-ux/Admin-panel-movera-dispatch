import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { test } from "node:test";
import { numberInputError, parseNumberInput } from "./numberInput.ts";

// A money box takes at most the decimals of its currency (SEK and EUR 2, TND 3), the rule the refund and claim boxes
// already have (live/format.ts parseMinor). "1,500" is not read as 1.5 where it cannot be an amount.
const WRONG = "Enter a number like 12.5, without spaces or thousands separators.";
const SEK = 2;
const TND = 3;

for (const text of ["1,500", "1.500", "0,125", "12.345", "1,5000"]) {
  test(`SEK and EUR: "${text}" is not an amount`, () => assert.equal(numberInputError(text, 0, undefined, "kr", SEK), WRONG));
}
for (const [text, value] of [["1,50", 1.5], ["1.5", 1.5], ["1500", 1500], ["1500,00", 1500], ["12,", 12], ["0", 0]] as const) {
  test(`SEK and EUR: "${text}" is ${value}`, () => {
    assert.equal(numberInputError(text, 0, undefined, "kr", SEK), null);
    assert.equal(parseNumberInput(text), value);
  });
}
test("a space between the thousands stays refused", () => assert.equal(numberInputError("1 500", 0, undefined, "kr", SEK), WRONG));
test("TND has three decimals: \"1,500\" is 1.5, a fourth decimal is refused", () => {
  assert.equal(numberInputError("1,500", 0, undefined, "DT", TND), null);
  assert.equal(parseNumberInput("1,500"), 1.5);
  assert.equal(numberInputError("1,5000", 0, undefined, "DT", TND), WRONG);
});
test("a box that is not money keeps its decimals: \"1,500\" km is 1.5", () => assert.equal(numberInputError("1,500", 0, undefined, "km"), null));
test("the limits keep their own words", () => {
  assert.equal(numberInputError("1000,01", 0, 1000, "kr", SEK), "at most 1000 kr");
  assert.equal(numberInputError("-1", 0, 1000, "kr", SEK), "Must be 0 or more.");
});

/** Every number box of the Pricing folder, as its source text. */
const boxes = readdirSync(new URL(".", import.meta.url)).filter((file) => file.endsWith(".tsx") && file !== "NumberField.tsx").flatMap((file) => {
  const source = readFileSync(new URL(file, import.meta.url), "utf8");
  return [...source.matchAll(/<NumberField\b/g)].map((found) => ({ file, source: source.slice(found.index, source.indexOf("/>", found.index)) }));
});
test("every box with a currency behind it says whose money it is, and no other box does", () => {
  const isMoney = (box: string) => /unit=\{(symbol|currencySymbol\(currency\)|`\$\{symbol\}\/(km|min)`|unitOf\(row\.unit\))\}/.test(box);
  assert.ok(boxes.filter((box) => isMoney(box.source)).length >= 20);
  for (const box of boxes) assert.equal(/ money=\{/.test(box.source) || /\n\s+money=\{/.test(box.source), isMoney(box.source), `${box.file}: ${box.source.slice(0, 120)}`);
});

test("Dispatch: every box with a currency behind it says whose money it is, and no other box does", () => {
  const folder = new URL("../dispatch/", import.meta.url);
  const found = readdirSync(folder).filter((file) => file.endsWith(".tsx") && file !== "fields.tsx").flatMap((file) => {
    const source = readFileSync(new URL(file, folder), "utf8");
    return [...source.matchAll(/<(Num|OptionalMoney)\b/g)].map((box) => ({ file, source: source.slice(box.index, source.indexOf("/>", box.index)) }));
  });
  const isMoney = (box: string) => /unit=\{(symbol|percent \? "%" : symbol)\}/.test(box) || box.includes("rule[field]") || box.includes('field === "noShowFee"');
  assert.ok(found.filter((box) => isMoney(box.source)).length >= 8);
  for (const box of found) assert.equal(/ money=\{/.test(box.source), isMoney(box.source), `${box.file}: ${box.source.slice(0, 120)}`);
});

test("every box knows the published amount a refused text goes back to; only rows counted by their place and tries do not", () => {
  const byPlaceOrTry = /^TestRide\.tsx|^CommissionSteps\.tsx|^PickupPayPanel\.tsx.*("\{0\} (to km|per km|per minute)"|Example pickup)|^SurgePanel\.tsx.*stepIndex \+ 1/;
  const without = boxes.filter((box) => !/\bwas=\{/.test(box.source) && !/\{\.\.\.level\(/.test(box.source));
  for (const box of without) assert.match(`${box.file} ${box.source.replace(/\s+/g, " ").slice(0, 200)}`, byPlaceOrTry);
  assert.match(readFileSync(new URL("DriverSoundCard.tsx", import.meta.url), "utf8"), /was: saved\[key\]/);
});
