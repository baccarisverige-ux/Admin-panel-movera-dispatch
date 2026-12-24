// Step 51 (owner Q45b, 2026-11-09; rules audit A16 T1-T3): every unit test file must be run by `npm test`.
// Boss's order (2026-12-24, 07:51): `npm test` no longer reads a hand-kept file list; it runs every file that
// unit_test_files.mjs finds (every *.test.ts(x) under src/ outside SKIP_DIRS). This check now keeps it that way:
//   - the "test" script must run scripts/run_unit_tests.mjs;
//   - it must name no test file itself (a hand list next to the pattern would be a second list to keep and clash in);
//   - at least one test file must be found.
// Plain Node, no deps. Usage: node scripts/check_test_list.mjs (from webapp/); exit 1 naming the problem.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { unitTestFiles, webapp, TEST_FILE } from './unit_test_files.mjs';

const pkg = JSON.parse(readFileSync(join(webapp, 'package.json'), 'utf8'));
const script = String(pkg.scripts?.test ?? '');
const problems = [];
if (!/(^|\s)node scripts\/run_unit_tests\.mjs(\s|$)/.test(script)) problems.push('the "test" script does not run scripts/run_unit_tests.mjs, so not every unit test file would run');
const named = script.split(/\s+/).filter((t) => TEST_FILE.test(t) || /\.test(\.\w+)?$/.test(t));
if (named.length) problems.push(`the "test" script names test files by hand (${named.slice(0, 3).join(', ')}${named.length > 3 ? ', …' : ''}); they are found by the pattern`);
const found = unitTestFiles();
if (!found.length) problems.push('no *.test.ts(x) file found under src/');
if (problems.length) {
  for (const p of problems) console.error(`check_test_list: ${p}`);
  process.exit(1);
}
console.log(`check_test_list: ok, all ${found.length} test files under src/ are in npm test.`);
