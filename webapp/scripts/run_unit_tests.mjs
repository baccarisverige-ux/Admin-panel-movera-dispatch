// `npm test`: runs every unit test file (unit_test_files.mjs) with the same Node options the hand-kept list used.
// Extra arguments go to node before the files, e.g. `npm test -- --test-name-pattern=money`.
import { spawnSync } from 'node:child_process';
import { unitTestFiles, webapp } from './unit_test_files.mjs';

const files = unitTestFiles();
if (!files.length) {
  console.error('run_unit_tests: no *.test.ts(x) file found under src/: nothing would run.');
  process.exit(1);
}
const run = spawnSync(process.execPath, ['--experimental-strip-types', '--test', ...process.argv.slice(2), ...files], { cwd: webapp, stdio: 'inherit' });
process.exit(run.status ?? 1);
