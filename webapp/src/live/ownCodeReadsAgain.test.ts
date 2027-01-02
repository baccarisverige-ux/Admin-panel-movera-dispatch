import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";

/**
 * After an admin's own code every list under "live" and "records" is read again (LiveSecondApproval.tsx, SelfApproveCode).
 * A list under another first word is not, so it may show what is no longer true. A money list belongs under "live". A new
 * first word stops this test until somebody has looked: no money in it = it goes in the list below.
 */
const NO_MONEY = ["admin-page", "assign-nearby", "assign-offers", "audit", "errors", "freshness", "inbox", "revision", "search", "sentryIssue", "sentryIssues", "sentrySettings", "sentryViews", "slice", "stripe-server-status", "trace", "traceSettings", "traceSwitch", "traces", "trip-record", "trip-road-record", "trip-trace"];
const SRC = new URL("../", import.meta.url);
const files = readdirSync(SRC, { recursive: true, encoding: "utf8" }).filter((file) => /\.tsx?$/.test(file) && !/\.test\.tsx?$/.test(file));

test("every list that is read from the server stands under a first word the own code reads again, or holds no money", () => {
  const found = new Map<string, string>();
  for (const file of files) {
    const text = readFileSync(new URL(file, SRC), "utf8");
    if (!/queryKey|QueryKey|[kK]ey\b.*\["|KEY\b.*\["/.test(text)) continue;
    // queryKey: ["x", … and a name that ends in key or KEY (also a function) that gives ["x", …
    for (const hit of text.matchAll(/(?:queryKey:\s*|\b\w*(?:[kK]ey|KEY)\s*(?::[^=\n]*)?=\s*(?:\([^)]*\)[^=\n]*=>\s*)?)\[\s*"([A-Za-z-]+)"/g)) found.set(hit[1]!, file);
  }
  assert.ok(found.has("live") && found.has("records"), "the two words are found in the code");
  const others = [...found].filter(([word]) => word !== "live" && word !== "records" && !NO_MONEY.includes(word));
  assert.deepEqual(others, []);
});

test("the own code reads both again", () => {
  const code = readFileSync(new URL("LiveSecondApproval.tsx", import.meta.url), "utf8").split("export function SelfApproveCode")[1]!;
  for (const word of ["live", "records"]) assert.ok(code.includes(`invalidateQueries({ queryKey: ["${word}"] })`), word);
});
