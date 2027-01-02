// What a source file adds to a coverage sum when no test loaded it. Used by check_coverage.mjs (unit tests) and
// check_screen_coverage.mjs (browser tests).
import ts from 'typescript';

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
