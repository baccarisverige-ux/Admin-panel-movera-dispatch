import assert from "node:assert/strict";
import test from "node:test";
import { contrastRatio, inkFor, needsOutline, TILE_BACKGROUND } from "./contrast.ts";
import { BADGE_QUICK_PICKS } from "../api/categoryBadge.ts";

/** Job 1 A-3 (plan/JOB1-STEPS-S1.md A-3, Fable r3 fixes 1 + 2): badge text ink and the low-contrast outline. */

test("light colours get pure black ink #000000 (fix 1)", () => {
  for (const hex of ["#FFFFFF", "#F2F2F2", "#EAB308", "#FDE047"]) assert.equal(inkFor(hex), "#000000", hex);
});

test("dark colours get white ink", () => {
  for (const hex of ["#2563EB", "#111111", "#16803D", "#7C3AED"]) assert.equal(inkFor(hex), "#FFFFFF", hex);
});

test("outline_when_contrast_below_3: white and light grey on the white tile get a 1 pt ink outline; blue does not (fix 2)", () => {
  assert.equal(TILE_BACKGROUND, "#FFFFFF");
  assert.equal(needsOutline("#FFFFFF"), true);
  assert.equal(needsOutline("#F2F2F2"), true);
  assert.equal(needsOutline("#2563EB"), false);
});

test("every chosen ink is >= 4.5:1 over a step-17 sweep, the 8 quick picks, #777777 and #808080", () => {
  const steps: string[] = [];
  for (let r = 0; r <= 255; r += 17) for (let g = 0; g <= 255; g += 17) for (let b = 0; b <= 255; b += 17) {
    steps.push(`#${[r, g, b].map((v) => v.toString(16).padStart(2, "0")).join("").toUpperCase()}`);
  }
  for (const hex of [...steps, ...BADGE_QUICK_PICKS, "#777777", "#808080"]) {
    const ink = inkFor(hex);
    assert.ok(ink === "#000000" || ink === "#FFFFFF");
    assert.ok(contrastRatio(hex, ink) >= 4.5, `${hex} -> ${ink} ${contrastRatio(hex, ink).toFixed(2)}`);
  }
  assert.equal(BADGE_QUICK_PICKS.length, 8);
});
