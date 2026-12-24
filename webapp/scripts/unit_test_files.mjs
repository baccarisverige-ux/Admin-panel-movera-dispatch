// The unit test files `npm test` runs: every *.test.ts(x) under src/, outside SKIP_DIRS, sorted. Plain Node, no deps.
// Boss's order (2026-12-24, 07:51): the test script found its files in a hand-kept list in package.json, and two jobs
// that each added a test clashed in it on every join. The files are now found by this rule, the same rule
// check_test_list.mjs used to check that list, so exactly the same files run and there is no list to clash in.
import { readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

export const webapp = join(dirname(fileURLToPath(import.meta.url)), '..');

// Directories under src/ that hold no unit tests (e2e specs run with Playwright).
export const SKIP_DIRS = new Set(['e2e']);

export const TEST_FILE = /\.test\.tsx?$/;

// What looks like a test file under src/ (check_test_list.mjs names each one npm test does not run): any .test or
// .spec file with a JS/TS extension. Small find 2026-12-24 08:30 (L): .spec was missing, so x.spec.ts passed unseen.
export const LOOKS_LIKE_TEST = /\.(test|spec)\.[cm]?[jt]sx?$/;

export function unitTestFiles() {
  const found = [];
  const walk = (dir, rel) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const relPath = rel ? `${rel}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        if (!SKIP_DIRS.has(entry.name)) walk(join(dir, entry.name), relPath);
      } else if (TEST_FILE.test(entry.name)) {
        found.push(`src/${relPath}`);
      }
    }
  };
  walk(join(webapp, 'src'), '');
  return found.sort();
}
