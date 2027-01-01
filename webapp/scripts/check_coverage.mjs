// Coverage floors of the admin (TEN-COVERAGE-FLOORS, owner 2027-01-01). Reads the lcov report of the unit tests and fails
// when lines, branches or functions of the whole part, or of a folder named in coverage-floors.json, are below the floor.
//
// A file that no test loads is not in Node's report. It would vanish from the sum, so deleting a test could even RAISE
// the percentage. Here such a file counts with nothing covered: all its lines (Node counts every line of a file too),
// its functions, and one branch per function plus one for the file (what V8 reports for code that never ran).
// Screens (*.tsx) are not in these numbers: Node's test runner cannot load them, the browser tests (Playwright) run them.
// With a floor over them every new screen would be red, whatever its browser tests are. The table says how many there are.
//
// Usage (from webapp/):
//   node scripts/check_coverage.mjs <lcov file>                  check
//   node scripts/check_coverage.mjs <lcov file> --table          every folder, with and without a floor
//   node scripts/check_coverage.mjs <lcov file> --update         write higher floors; it never lowers one
//   node scripts/check_coverage.mjs --self-test                  proves the rules above on made-up numbers
//   ... --base <floors of the base branch>, with a check: the higher of the two floors counts, and a lower one is red
// On a pull request CI runs the base branch's copy of this file (from webapp/.coverage-base/) with the base branch's
// floors, so a pull request cannot weaken the gate by editing this file or the floors. A change counts from the next one on.
import { appendFileSync, existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import ts from 'typescript';
import { webapp, TEST_FILE } from './unit_test_files.mjs';

const FLOORS = join(webapp, 'scripts/coverage-floors.json');
const KINDS = ['lines', 'branches', 'functions'];
// Left out, by name: type declarations; test helpers; the dictionaries (words only, generated from the tr() calls:
// 100 % as soon as they are loaded, a quarter of all lines, so they would hide a fall in real code).
const LEFT_OUT = [/\.d\.ts$/, /^src\/(testing|contract)\//, /^src\/i18n\/(en|fr|sv)(\/|\.ts$)/];
const counts = (f) => /^src\/.+\.ts$/.test(f) && !TEST_FILE.test(f) && !LEFT_OUT.some((r) => r.test(f));

export function readLcov(text) {
  const KEY = { LH: ['lines', 0], LF: ['lines', 1], BRH: ['branches', 0], BRF: ['branches', 1], FNH: ['functions', 0], FNF: ['functions', 1] };
  const files = new Map();
  let now;
  for (const line of text.split('\n')) {
    const at = line.indexOf(':');
    const [key, value] = [line.slice(0, at), line.slice(at + 1).trim()];
    if (key === 'SF') files.set(value.replaceAll('\\', '/'), (now = { lines: [0, 0], branches: [0, 0], functions: [0, 0] }));
    else if (KEY[key]) now[KEY[key][0]][KEY[key][1]] = Number(value);
  }
  return files;
}

/** What a file that no test loaded adds: nothing covered. Null for a file with types only (nothing in it can run). */
export function notLoaded(name, text) {
  const js = ts.transpileModule(text, { fileName: name, compilerOptions: { target: ts.ScriptTarget.ESNext, module: ts.ModuleKind.ESNext, removeComments: true } }).outputText;
  if (!js.replace(/export \{\s*\};?/g, '').trim()) return null;
  let functions = 0;
  const walk = (node) => { if (ts.isFunctionLike(node) && node.body) functions += 1; ts.forEachChild(node, walk); };
  walk(ts.createSourceFile(name, text, ts.ScriptTarget.ESNext, true));
  const lines = text.split('\n').length - (text.endsWith('\n') ? 1 : 0);
  return { lines: [0, lines], branches: [0, functions + 1], functions: [0, functions] };
}

/** { "(whole)" | "src/<folder>": { lines: [covered, all], branches, functions, files, notLoaded } } */
export function sums(report, sources) {
  const out = {};
  for (const [name, text] of sources) {
    const found = report.get(name) ?? notLoaded(name, text());
    if (!found) continue;
    const folder = name.split('/').length > 2 ? name.split('/').slice(0, 2).join('/') : '(files directly in src)';
    for (const key of ['(whole)', folder]) {
      const sum = (out[key] ??= { lines: [0, 0], branches: [0, 0], functions: [0, 0], files: 0, notLoaded: 0 });
      for (const kind of KINDS) for (const i of [0, 1]) sum[kind][i] += found[kind][i];
      sum.files += 1;
      if (!report.has(name)) sum.notLoaded += 1;
    }
  }
  return out;
}

const percent = ([hit, all]) => (all ? (100 * hit) / all : 100);

export function problems(sum, floors) {
  const out = [];
  if (!floors['(whole)']) out.push('no floor for the whole part');
  for (const [folder, floor] of Object.entries(floors)) {
    if (!sum[folder]) { out.push(`${folder}: has a floor but no file that counts (renamed? then its floor moves with it)`); continue; }
    for (const kind of KINDS) {
      if (!Number.isInteger(floor[kind])) out.push(`${folder}: no floor for ${kind}`);
      else if (!sum[folder][kind][1]) out.push(`${folder}: no ${kind} in the report`);
      else if (percent(sum[folder][kind]) < floor[kind]) out.push(`${folder}: ${kind} ${percent(sum[folder][kind]).toFixed(2)} % is below the floor ${floor[kind]} %`);
    }
  }
  return out;
}

/**
 * Folders of the base branch's floors that have no source file any more and no floor here: removed or renamed.
 * `held` = every source file in src, also the ones that do not count: a folder whose .ts files became .tsx is still there.
 */
export const leftBehind = (sum, base, floors, held) => Object.keys(base)
  .filter((folder) => folder !== '(whole)' && !sum[folder] && !floors[folder] && !held.some((f) => f.startsWith(`${folder}/`)));
const stillThere = (sum, base, floors, held) => Object.entries(base).filter(([folder]) => !leftBehind(sum, base, floors, held).includes(folder));

export function lowered(sum, base, floors, held) {
  return stillThere(sum, base, floors, held).flatMap(([folder, floor]) => KINDS
    .filter((kind) => !(floors[folder]?.[kind] >= floor[kind]))
    .map((kind) => `${folder}: the floor for ${kind} was ${floor[kind]} and is ${floors[folder]?.[kind] ?? 'gone'}; a floor is never lowered`));
}

/** For each floor the higher of the base branch and this one. */
export function higher(sum, base, floors, held) {
  return { ...floors, ...Object.fromEntries(stillThere(sum, base, floors, held).map(([folder, floor]) => [folder,
    Object.fromEntries(KINDS.map((kind) => [kind, Math.max(floors[folder]?.[kind] ?? 0, floor[kind])]))])) };
}

function raised(sum, floors) {
  return Object.fromEntries(Object.entries(floors).map(([folder, floor]) => [folder, Object.fromEntries(KINDS.map((kind) =>
    [kind, Math.max(floor[kind] ?? 0, Math.floor(percent(sum[folder][kind])))]))]));
}

const inSrc = () => readdirSync(join(webapp, 'src'), { recursive: true }).map((f) => `src/${String(f).replaceAll('\\', '/')}`);

function sourceFiles() {
  return inSrc().filter(counts).sort().map((f) => [f, () => readFileSync(join(webapp, f), 'utf8')]);
}

function table(sum, floors, all) {
  const cell = (key, kind) => `${percent(sum[key][kind]).toFixed(2)}${floors[key] ? ` (${floors[key][kind]})` : ''}`;
  return ['| Folder | Lines % (floor) | Branches % (floor) | Functions % (floor) | Files | of them loaded by no test |', '|---|---|---|---|---|---|',
    ...Object.keys(sum).sort().filter((key) => all || floors[key])
      .map((key) => `| ${key} | ${KINDS.map((kind) => cell(key, kind)).join(' | ')} | ${sum[key].files} | ${sum[key].notLoaded} |`)].join('\n');
}

function selfTest() {
  const source = [['src/pay/a.ts', () => 'export const a = () => 1;\n'], ['src/pay/b.ts', () => 'export function b() {\n  return 2;\n}\n'], ['src/pay/t.ts', () => 'export type T = 1;\n']];
  const a = 'SF:src/pay/a.ts\nFNF:1\nFNH:1\nBRF:2\nBRH:2\nLF:1\nLH:1\nend_of_record\n';
  const b = 'SF:src/pay/b.ts\nFNF:1\nFNH:1\nBRF:2\nBRH:2\nLF:3\nLH:3\nend_of_record\n';
  const full = sums(readLcov(a + b), source);
  const less = sums(readLcov(a), source); // the test of b.ts was deleted: b.ts is not in the report any more
  const noBranches = sums(readLcov((a + b).replace(/^BR.*\n/gm, '')), source);
  const noFunctions = sums(readLcov((a + b).replace(/^FN.*\n/gm, '')), source);
  const floors = { '(whole)': { lines: 100, branches: 100, functions: 100 }, 'src/pay': { lines: 100, branches: 100, functions: 100 } };
  const old = { ...floors, 'src/old': floors['src/pay'] };
  const low = { ...floors, 'src/pay': { lines: 99, branches: 100, functions: 100 } };
  const files = source.map(([name]) => name);
  const checks = {
    'all covered is green': problems(full, floors).length === 0,
    'a file with types only does not count': full['(whole)'].files === 2,
    'a file no test loads counts with nothing covered': less['src/pay'].lines.join() === '1,4' && less['src/pay'].notLoaded === 1,
    'a deleted test is red for every kind, whole and folder': problems(less, floors).length === 6,
    'an empty report is red': problems(sums(readLcov(''), source), floors).length === 6,
    'a report without branches is red': problems(noBranches, floors).length === 2,
    'a report without functions is red': problems(noFunctions, floors).length === 2,
    'a floor for a folder that is gone is red': problems(full, { ...floors, 'src/gone': floors['src/pay'] }).length === 1,
    'no floor for the whole is red': problems(full, {}).length === 1,
    'a lower floor is red': lowered(full, floors, low, files).length === 1,
    'a floor taken away is red': lowered(full, floors, { '(whole)': floors['(whole)'] }, files).length === 3,
    'a higher floor and a new one are green': lowered(full, low, { ...floors, 'src/new': floors['src/pay'] }, files).length === 0,
    'the higher floor of the two branches counts': higher(full, floors, low, files)['src/pay'].lines === 100 && higher(full, low, floors, files)['src/pay'].lines === 100,
    'a floor taken away still counts': problems(less, higher(less, floors, {}, files)).length === 6,
    'the floor of a removed folder goes, never the one of the whole': leftBehind(full, old, {}, files).join() === 'src/old' && lowered(full, old, floors, files).length === 0 && !higher(full, old, floors, files)['src/old'],
    'a removed folder is red as long as its line stands in the floors file': problems(full, higher(full, old, old, files)).length === 1 && leftBehind(full, old, old, files).length === 0,
    'files renamed to .tsx and the floor line dropped is red': lowered(full, old, floors, [...files, 'src/old/a.tsx']).length === 3 && problems(full, higher(full, old, floors, [...files, 'src/old/a.tsx'])).length === 1,
    '--update never lowers': raised(less, floors)['src/pay'].lines === 100,
  };
  for (const [name, ok] of Object.entries(checks)) console.log(`${ok ? 'ok' : 'FAIL'}: ${name}`);
  return Object.values(checks).every(Boolean);
}

function finish(found, good) {
  for (const p of found) console.error(`::error::coverage: ${p}`);
  if (!found.length) console.log(good);
  process.exit(found.length ? 1 : 0);
}

const args = process.argv.slice(2);
if (args[0] === '--self-test') process.exit(selfTest() ? 0 : 1);
let floors = JSON.parse(readFileSync(FLOORS, 'utf8'));
if (!args[0] || !existsSync(args[0])) finish([`no report ${args[0] ?? '(none named)'}`]);
const sum = sums(readLcov(readFileSync(args[0], 'utf8')), sourceFiles());
if (args[1] === '--update') {
  const lines = Object.entries(raised(sum, floors)).map(([key, floor]) => `  ${JSON.stringify(key)}: ${JSON.stringify(floor)}`);
  writeFileSync(FLOORS, `{\n${lines.join(',\n')}\n}\n`);
  finish([], 'coverage-floors.json written: floors only went up.');
}
let fell = [];
if (args.includes('--base')) {
  const held = inSrc().filter((f) => /\.tsx?$/.test(f) && !TEST_FILE.test(f));
  const base = JSON.parse(readFileSync(args[args.indexOf('--base') + 1], 'utf8'));
  for (const folder of leftBehind(sum, base, floors, held)) {
    console.log(`::warning::coverage: ${folder} has no source file any more, its floor is gone. Renamed? Then give the new folder the same floor.`);
  }
  fell = lowered(sum, base, floors, held);
  floors = higher(sum, base, floors, held);
}
const screens = inSrc().filter((f) => f.endsWith('.tsx') && !TEST_FILE.test(f)).length;
const text = `${table(sum, floors, args.includes('--table'))}\n\nNot in these numbers: ${screens} screen files (*.tsx), run by the browser tests only.`;
console.log(text);
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `### Unit test coverage of the admin\n\n${text}\n`);
finish([...fell, ...problems(sum, floors)], 'Coverage: every floor holds.');
