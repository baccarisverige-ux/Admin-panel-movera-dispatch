// S2 (account 3): proves that the three browser jobs together ran the same tests as the old single run.
// Usage: node browser-count.mjs <reports dir> <file with the output of `playwright test --list`>
// The reports dir holds results-<browser>.json, one per browser job (Playwright JSON reporter).
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

const [dir, listFile] = process.argv.slice(2);
const browsers = ["chromium", "firefox", "webkit"];

// The old single run: every test of all three projects, as `playwright test --list` counts them.
const listText = readFileSync(listFile, "utf8");
const total = listText.match(/^Total: (\d+) tests? in \d+ files?$/m);
if (!total) throw new Error("no 'Total:' line in the --list output");
const listed = Number(total[1]);
const listedPer = Object.fromEntries(browsers.map((b) => [b, 0]));
for (const line of listText.split("\n")) {
  const m = line.match(/^\s*\[(chromium|firefox|webkit)\] › /);
  if (m) listedPer[m[1]] += 1;
}

function walk(suite, out) {
  for (const spec of suite.specs ?? []) for (const t of spec.tests ?? []) out.push(t);
  for (const s of suite.suites ?? []) walk(s, out);
}

let fail = false;
let sum = 0;
const files = readdirSync(dir, { recursive: true }).map(String);
for (const b of browsers) {
  const f = files.find((x) => x.endsWith(`results-${b}.json`));
  if (!f) { console.log(`${b}: NO REPORT`); fail = true; continue; }
  const report = JSON.parse(readFileSync(join(dir, f), "utf8"));
  const tests = [];
  for (const s of report.suites ?? []) walk(s, tests);
  const other = tests.filter((t) => t.projectName !== b).length;
  const by = (s) => tests.filter((t) => t.status === s).length;
  const ran = tests.filter((t) => (t.results ?? []).some((r) => r.status !== "skipped")).length;
  console.log(`${b}: ${tests.length} tests (listed ${listedPer[b]}), ran ${ran}, passed ${by("expected")}, flaky ${by("flaky")}, failed ${by("unexpected")}, skipped ${by("skipped")}, other project ${other}`);
  // No test in e2e/ is skipped in code, so every listed test must really have run.
  if (tests.length !== listedPer[b] || ran !== tests.length || other !== 0 || by("unexpected") !== 0) fail = true;
  sum += tests.length;
}
console.log(`together: ${sum}; old single run (--list of all three on this commit): ${listed}`);
if (sum !== listed) fail = true;
if (fail) { console.log("COUNT CHECK FAILED"); process.exit(1); }
console.log("COUNT CHECK OK: the same number of tests as the single run");
