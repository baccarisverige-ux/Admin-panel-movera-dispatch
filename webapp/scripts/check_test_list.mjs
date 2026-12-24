// Step 51 (owner Q45b, 2026-11-09; rules audit A16 T1-T3): every unit test file must be run by `npm test`.
// Boss's order (2026-12-24, 07:51): `npm test` no longer reads a hand-kept file list; it runs every file that
// unit_test_files.mjs finds (every *.test.ts(x) under src/ outside SKIP_DIRS). This check now keeps it that way:
//   - the "test" script must be exactly TEST_SCRIPT (no filter, no other option, no hand list);
//   - it must name no test file itself (a hand list next to the pattern would be a second list to keep and clash in);
//   - at least one test file must be found;
//   - no test-looking file under src/ may be left out by the rule (another extension, or inside e2e/).
// Plain Node, no deps. Usage: node scripts/check_test_list.mjs (from webapp/); exit 1 naming the problem.
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { unitTestFiles, webapp, TEST_FILE } from './unit_test_files.mjs';

const pkg = JSON.parse(readFileSync(join(webapp, 'package.json'), 'utf8'));
const script = String(pkg.scripts?.test ?? '');
// L's find on 09643611: a filter after the runner (e.g. --test-name-pattern=money) ran 448 of 2334 tests and passed.
// So the script must be exactly this text; a filter belongs on the command line (npm test -- ...), never in the file.
export const TEST_SCRIPT = 'node scripts/check_test_list.mjs && node scripts/run_unit_tests.mjs';
const problems = [];
if (script !== TEST_SCRIPT) problems.push(`the "test" script must be exactly "${TEST_SCRIPT}" (it is "${script.length > 160 ? `${script.slice(0, 160)}…` : script}"), so that every test of every file runs`);
const named = script.split(/\s+/).filter((t) => TEST_FILE.test(t) || /\.test(\.\w+)?$/.test(t));
if (named.length) problems.push(`the "test" script names test files by hand (${named.slice(0, 3).join(', ')}${named.length > 3 ? ', …' : ''}); they are found by the pattern`);
const found = unitTestFiles();
if (!found.length) problems.push('no *.test.ts(x) file found under src/');
// Release session's (c), 2026-12-24: a test-looking file under src/ that the rule does not find would never run
// (another extension such as .test.mts or .test.js, or a test inside e2e/). Every such file fails the check by name.
// L's find on 45c87f4e: a *.spec.ts under src/ passed too and never ran (Playwright specs live in e2e/, outside src/).
const LOOKS_LIKE_TEST = /\.(test|spec)\.[cm]?[jt]sx?$/;
const runs = new Set(found);
const unfound = [];
const walkAll = (dir, rel) => {
  for (const entry of readdirSync(join(webapp, dir), { withFileTypes: true })) {
    const relPath = `${rel}/${entry.name}`;
    if (entry.isDirectory()) walkAll(`${dir}/${entry.name}`, relPath);
    else if (LOOKS_LIKE_TEST.test(entry.name) && !runs.has(relPath)) unfound.push(relPath);
  }
};
walkAll('src', 'src');
if (unfound.length) problems.push(`these test files are not found by the rule (*.test.ts(x) under src/, outside e2e/), so npm test would never run them: ${unfound.sort().join(', ')}`);
if (problems.length) {
  for (const p of problems) console.error(`check_test_list: ${p}`);
  process.exit(1);
}
console.log(`check_test_list: ok, all ${found.length} test files under src/ are in npm test.`);
