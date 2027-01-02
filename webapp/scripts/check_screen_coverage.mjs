// The coverage floor of the screens (TEN-COVERAGE-FLOORS, owner 2027-01-01): what the browser tests run of every *.tsx
// file, all screens together, lines and branches. Below the floor of screen-coverage-floor.json = red.
// A screen that no browser test opened is not in the browser's report: it counts here with nothing covered.
// A line that ran is not a line that was checked: the floor only says that tests did not disappear.
//
// Usage (from webapp/):
//   node scripts/check_screen_coverage.mjs <folder> [--base <floor file of the base branch>] [--files]
//     <folder> holds one folder per browser job, named <suite>-<shard>, with pages/ (scripts/e2e_coverage.mjs) and
//     dist/ (the build it tested, with its source maps). --files lists every screen, the least covered first.
//   node scripts/check_screen_coverage.mjs --self-test
// As with check_coverage.mjs: CI runs the base branch's copy, the higher floor counts, a lower one is red.
import { appendFileSync, existsSync, readFileSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { webapp, TEST_FILE } from './unit_test_files.mjs';
import { notLoaded } from './not_loaded.mjs';

const FLOOR = join(webapp, 'scripts/screen-coverage-floor.json');
const KINDS = ['lines', 'branches'];
const percent = ([hit, all]) => (all ? (100 * hit) / all : 0);

/** report: Map file -> { lines: [covered, all], branches }; sources: [file, () => text]. */
export function sum(report, sources) {
  const out = { lines: [0, 0], branches: [0, 0], files: 0, never: [] };
  for (const [name, text] of sources) {
    const found = report.get(name) ?? notLoaded(name, text());
    if (!found) continue;
    out.files += 1;
    if (!report.has(name)) out.never.push(name);
    for (const kind of KINDS) for (const i of [0, 1]) out[kind][i] += found[kind][i];
  }
  return out;
}

export function problems(total, floor, base) {
  const out = [];
  for (const kind of KINDS) {
    const held = Math.max(floor[kind] ?? 0, base?.[kind] ?? 0);
    if (!(floor[kind] > 0)) out.push(`no floor for ${kind}`);
    if (base && !(floor[kind] >= base[kind])) out.push(`the floor for ${kind} was ${base[kind]} and is ${floor[kind] ?? 'gone'}; a floor is never lowered`);
    if (!total[kind][1]) out.push(`no ${kind} in the report`);
    else if (percent(total[kind]) < held) out.push(`${kind} ${percent(total[kind]).toFixed(2)} % is below the floor ${held} %`);
  }
  return out;
}

/** Every browser job's pages, joined per suite (one build each), mapped back to the source files. */
async function readReport(folder) {
  const need = createRequire(join(webapp, 'package.json'));
  const { mergeProcessCovs } = need('@bcoe/v8-coverage');
  const { CoverageReport } = need('monocart-coverage-reports');
  const mapped = new CoverageReport({
    outputDir: join(folder, 'report'), logging: 'error', cleanCache: true, reports: [['v8-json']],
    sourceFilter: (path) => /(^|\/)src\/.+\.tsx$/.test(path) && !/node_modules/.test(path), sourcePath: (path) => path.replace(/^.*?(src\/)/, '$1'),
  });
  const suites = new Map();
  for (const job of readdirSync(folder).filter((name) => /^[a-z]+-\d+$/.test(name)).sort()) {
    const suite = job.replace(/-\d+$/, '');
    suites.set(suite, [...(suites.get(suite) ?? []), join(folder, job)]);
  }
  for (const [suite, jobs] of suites) {
    let all = null;
    for (const job of jobs) {
      const pages = readdirSync(join(job, 'pages'));
      console.log(`${suite}: ${pages.length} pages from ${job}`);
      if (!pages.length) throw new Error(`${job} has no pages`);
      for (let i = 0; i < pages.length; i += 40) {
        const some = pages.slice(i, i + 40).map((page) => ({ result: JSON.parse(gunzipSync(readFileSync(join(job, 'pages', page)))).map((e) => ({ scriptId: '0', url: e.url, functions: e.functions })) }));
        all = mergeProcessCovs(all ? [all, ...some] : some);
      }
    }
    const built = (url) => jobs.map((job) => join(job, 'dist', url)).find((file) => existsSync(file));
    // A test may serve a page it built itself (e2e/auto-messages.spec.ts): its scripts are not in this build and do not count.
    const other = all.result.filter((script) => !built(script.url)).map((script) => script.url);
    if (other.length) console.log(`${suite}: not from this build, not counted: ${other.join(', ')}`);
    await mapped.add(all.result.filter((script) => built(script.url)).map((script) => {
      const file = built(script.url);
      if (!existsSync(`${file}.map`)) throw new Error(`${suite}: ${script.url} ran, but its source map is not there`);
      return { url: `http://${suite}${script.url}`, source: readFileSync(file, 'utf8'), sourceMap: JSON.parse(readFileSync(`${file}.map`, 'utf8')), functions: script.functions };
    }));
  }
  const { files } = await mapped.generate();
  return new Map(files.map((file) => [file.sourcePath, Object.fromEntries(KINDS.map((kind) => [kind, [file.summary[kind].covered, file.summary[kind].total]]))]));
}

function selfTest() {
  const source = [['src/a.tsx', () => 'export const A = () => 1;\n'], ['src/b.tsx', () => 'export function B() {\n  return 2;\n}\n'], ['src/t.tsx', () => 'export type T = 1;\n']];
  const a = ['src/a.tsx', { lines: [1, 1], branches: [2, 2] }];
  const b = ['src/b.tsx', { lines: [3, 3], branches: [2, 2] }];
  const full = sum(new Map([a, b]), source);
  const less = sum(new Map([a]), source);
  const floor = { lines: 90, branches: 90 };
  const checks = {
    'above the floor is green': problems(full, floor).length === 0,
    'a file with types only does not count': full.files === 2,
    'a screen no test opened counts with nothing covered': less.lines.join() === '1,4' && less.never.join() === 'src/b.tsx',
    'tests that disappear are red, lines and branches': problems(less, floor).length === 2,
    'an empty report is red': problems(sum(new Map(), source), floor).length === 2,
    'no sources at all is red': problems(sum(new Map(), []), floor).length === 2,
    'no floor is red': problems(full, {}).length === 2,
    'a lower floor than the base branch is red': problems(full, { lines: 89, branches: 90 }, floor).length === 1,
    'a lower floor does not count: the one of the base branch does': problems(less, { lines: 1, branches: 1 }, floor).length === 4,
    'a higher floor is green': problems(full, { lines: 91, branches: 95 }, floor).length === 0,
  };
  for (const [name, ok] of Object.entries(checks)) console.log(`${ok ? 'ok' : 'FAIL'}: ${name}`);
  return Object.values(checks).every(Boolean);
}

const args = process.argv.slice(2);
if (args[0] === '--self-test') process.exit(selfTest() ? 0 : 1);
const report = await readReport(args[0]);
const screens = readdirSync(join(webapp, 'src'), { recursive: true }).map((f) => `src/${String(f).replaceAll('\\', '/')}`)
  .filter((f) => f.endsWith('.tsx') && !TEST_FILE.test(f) && !/^src\/testing\//.test(f)).sort();
const total = sum(report, screens.map((f) => [f, () => readFileSync(join(webapp, f), 'utf8')]));
const floor = JSON.parse(readFileSync(FLOOR, 'utf8'));
const base = args.includes('--base') ? JSON.parse(readFileSync(args[args.indexOf('--base') + 1], 'utf8')) : undefined;
if (args.includes('--files')) for (const [name, f] of [...report].sort((x, y) => percent(x[1].lines) - percent(y[1].lines))) console.log(`${KINDS.map((kind) => percent(f[kind]).toFixed(1).padStart(5)).join(' ')}  ${name}`);
const text = [`| ${total.files} screens (*.tsx), browser tests | % | Floor | Covered of |`, '|---|---|---|---|',
  ...KINDS.map((kind) => `| ${kind} | ${percent(total[kind]).toFixed(2)} | ${Math.max(floor[kind] ?? 0, base?.[kind] ?? 0)} | ${total[kind].join(' of ')} |`),
  '', `Opened by no browser test, counted with nothing covered: ${total.never.join(', ') || 'none'}.`].join('\n');
console.log(text);
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `### Browser test coverage of the admin's screens\n\n${text}\n`);
const found = problems(total, floor, base);
for (const p of found) console.error(`::error::screen coverage: ${p}`);
if (!found.length) console.log('Screen coverage: the floor holds.');
process.exit(found.length ? 1 : 0);
