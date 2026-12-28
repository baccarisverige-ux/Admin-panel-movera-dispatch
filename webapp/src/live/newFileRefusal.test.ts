import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { ApiError } from "../api/httpClient.ts";
import { registerDictionary, setLanguage } from "../i18n/core.ts";
import { en } from "../i18n/en.ts";
import { fr } from "../i18n/fr.ts";
import { sv } from "../i18n/sv.ts";
import { bankChanged, decideBank } from "./bankCheck.ts";
import { errorText } from "./format.ts";
import type { LiveClient } from "./session.ts";

/**
 * R4 + R5 (admin half): the driver sends a new paper while staff look at the old one. The server refuses the approval
 * with 409 version_mismatch and the document as it is now (projection.documentId). The old picture closes, the list is
 * read again and the true sentence is shown; the bank review says the same. Every other version_mismatch keeps its words.
 *
 * The real DocumentsTable is bundled with esbuild and drawn with react-dom/server (as q131OpenViewRender.test.ts does).
 * Its state is kept between two draws and its elements are noted, so its own buttons can be pressed without a browser.
 */
const here = fileURLToPath(new URL(".", import.meta.url));
const NEW_FILE = "The driver sent a new file after you opened this one. Open the new file, then approve.";
const OLD_TEXT = "Someone else changed this record. It was reloaded; check it and try again.";
const document = { documentId: "doc_1", type: "driving_licence", status: "in_review", hasFile: true };
const renewal = { documentId: "doc_2", type: "driving_licence", status: "in_review", hasFile: true, renewalOf: "doc_1" };
const refusal = (projection: unknown) => new ApiError(409, "The driver sent a new file after you opened it. Open it again before you approve.", { code: "version_mismatch", projection, requestId: "req_1", retryable: false });

type Props = Record<string, unknown> & { onClick?: () => void; onConfirm?: (input: { note: string }) => Promise<void> };
type Element = { type: unknown; props: Props };
type Table = {
  draw: () => string;
  press: (command: string, text: string) => Promise<void>;
  confirm: () => Promise<unknown>;
  dialog: () => Props;
  errorLine: (error: unknown) => string;
  posts: string[];
  changed: () => number;
};

async function withTable(documents: unknown[], answer: () => unknown, run: (table: Table) => Promise<void>) {
  const dir = mkdtempSync(join(tmpdir(), "new-file-"));
  const g = globalThis as unknown as { __newFile?: unknown };
  try {
    const out = join(dir, "table.mjs");
    const { build } = await import("esbuild");
    const stubs: Record<string, string> = {
      react: `import * as R from "react-real"; export * from "react-real"; export default R;
export function useState(init) { const s = globalThis.__newFile; const i = s.next++; if (!(i in s.state)) s.state[i] = typeof init === "function" ? init() : init; return [s.state[i], (v) => { s.state[i] = typeof v === "function" ? v(s.state[i]) : v; }]; }`,
      "react/jsx-runtime": `import * as J from "jsx-real"; export const Fragment = J.Fragment;
const note = (make) => (type, props, key) => { globalThis.__newFile.elements.push({ type, props }); return make(type, props, key); };
export const jsx = note(J.jsx); export const jsxs = note(J.jsxs);`,
      "@tanstack/react-query": "export const useQuery = () => ({ data: undefined, error: null, isSuccess: false, isFetching: false }); export const useQueryClient = () => ({ invalidateQueries: async () => undefined });",
      "./LiveSessionContext": "export const useLiveSession = () => ({ client: globalThis.__newFile.client, can: () => true });",
      "../api/hooks": "export const useSlice = (key, value) => ({ value });",
      "./LicenceNumberDialog": "export const LicenceNumberDialog = () => null; export const DocumentNumberFields = () => null;",
    };
    await build({
      stdin: {
        contents: `import { createElement } from "react"; import { renderToStaticMarkup } from "react-dom/server"; import { DocumentsTable } from "./DocumentsTable.tsx"; import { ErrorLine } from "./ui.tsx"; import { ApiError } from "../api/httpClient.ts";
export { ApiError };
export const draw = (props) => renderToStaticMarkup(createElement(DocumentsTable, props));
export const errorLine = (error) => renderToStaticMarkup(createElement(ErrorLine, { error }));`,
        resolveDir: here, loader: "tsx",
      },
      bundle: true, format: "esm", platform: "node", outfile: out, jsx: "automatic", logLevel: "silent", define: { "import.meta.env": "{}" },
      banner: { js: `import { createRequire } from "node:module"; const require = createRequire(import.meta.url);` },
      plugins: [{
        name: "new-file-stubs",
        setup(b) {
          b.onResolve({ filter: /^(react|jsx)-real$/ }, (args) => ({ path: fileURLToPath(import.meta.resolve(args.path === "react-real" ? "react" : "react/jsx-runtime")) }));
          // esbuild matches file names without case and would take ConfirmInfo.tsx for confirmInfo.ts.
          b.onResolve({ filter: /\/confirmInfo$/ }, () => ({ path: fileURLToPath(new URL("../ui/confirmInfo.ts", import.meta.url)) }));
          // Only DocumentsTable gets the stubs; the dialog, the error line and React itself are the real ones.
          b.onResolve({ filter: /.*/ }, (args) => (args.importer.endsWith("DocumentsTable.tsx") && args.path in stubs ? { path: args.path, namespace: "new-file" } : undefined));
          b.onLoad({ filter: /.*/, namespace: "new-file" }, (args) => ({ contents: stubs[args.path] ?? "", loader: "js", resolveDir: here }));
        },
      }],
    });
    const page = (await import(pathToFileURL(out).href)) as { draw: (props: unknown) => string; errorLine: (error: unknown) => string; ApiError: typeof ApiError };
    const posts: string[] = [];
    let changed = 0;
    const store = {
      state: [] as unknown[], next: 0, elements: [] as Element[],
      client: {
        blob: async () => ({ blob: new Blob(["old"], { type: "image/png" }), mediaType: "image/png" }),
        json: async () => ({ items: [] }),
        // The bundle has its own ApiError class, so the refusal is made with that one.
        post: async (path: string) => { posts.push(path); const failure = answer(); if (failure instanceof ApiError) throw new page.ApiError(failure.status, failure.message, { code: failure.code, projection: failure.projection, ...(failure.reason ? { reason: failure.reason } : {}) }); return failure; },
      },
    };
    g.__newFile = store;
    const draw = () => { store.next = 0; store.elements = []; return page.draw({ required: ["driving_licence"], documents, onChanged: () => { changed += 1; } }); };
    const dialog = () => { draw(); const found = store.elements.find((item) => item.props["command"] === "admin.server.documentReview"); assert.ok(found, "the decision dialog is drawn"); return found.props; };
    await run({
      draw, dialog, posts, errorLine: page.errorLine, changed: () => changed,
      press: async (command, text) => {
        draw();
        const button = store.elements.find((item) => item.type === "button" && item.props["data-command"] === command && item.props["children"] === text);
        assert.ok(button?.props.onClick, `the button "${text}" is on the page`);
        button.props.onClick();
        await new Promise((resolve) => setTimeout(resolve, 20));
      },
      confirm: () => dialog().onConfirm!({ note: "" }).then(() => null, (error: unknown) => error),
    });
  } finally {
    delete g.__newFile;
    rmSync(dir, { recursive: true, force: true });
  }
}

test("a new file came while the old one was open: the picture closes, the list is read again, the true sentence is shown", async () => {
  await withTable([document], () => refusal(document), async (table) => {
    await table.press("admin.server.documentOpen", "Open");
    assert.match(table.draw(), /class="live-file"/, "the old picture is open");
    await table.press("admin.server.documentReview", "Approve");
    const error = await table.confirm();
    assert.deepEqual(table.posts, ["/admin/documents/doc_1/review"]);
    assert.ok(error, "the dialog gets the refusal, so it stays open and shows it");
    assert.doesNotMatch(table.draw(), /class="live-file"/, "the old picture is closed");
    assert.equal(table.changed(), 1, "the list is asked again");
    assert.ok(table.errorLine(error).includes(NEW_FILE), table.errorLine(error));
    assert.ok(!table.errorLine(error).includes("Someone else changed this record"));
    assert.equal(table.dialog()["confirmBlocked"], true, "the same dialog cannot approve the unseen file");
    // The new file, opened by the admin, can be decided again.
    (table.dialog()["onClose"] as () => void)();
    await table.press("admin.server.documentOpen", "Open");
    await table.press("admin.server.documentReview", "Approve");
    assert.notEqual(table.dialog()["confirmBlocked"], true);
  });
});

test("a new renewal came while the two files were compared: the compare box closes and the list is read again", async () => {
  await withTable([{ ...document, status: "approved" }, renewal], () => refusal(renewal), async (table) => {
    await table.press("admin.server.documentOpen", "Compare and review");
    assert.match(table.draw(), /data-testid="renewal-compare"/);
    await table.press("admin.server.documentReview", "Approve the new one");
    const error = await table.confirm();
    assert.deepEqual(table.posts, ["/admin/documents/doc_2/review"]);
    assert.doesNotMatch(table.draw(), /data-testid="renewal-compare"/, "the compare box is closed");
    assert.equal(table.changed(), 1);
    assert.ok(table.errorLine(error).includes(NEW_FILE), table.errorLine(error));
  });
});

test("another refusal of a review keeps the picture open, reads nothing again and keeps its words", async () => {
  await withTable([document], () => refusal({ fleetId: "F1", version: 4 }), async (table) => {
    await table.press("admin.server.documentOpen", "Open");
    await table.press("admin.server.documentReview", "Approve");
    const error = await table.confirm();
    assert.match(table.draw(), /class="live-file"/);
    assert.equal(table.changed(), 0);
    assert.ok(table.errorLine(error).includes(OLD_TEXT));
    assert.notEqual(table.dialog()["confirmBlocked"], true);
  });
});

/** The bank's two-step review (decideBank, v0.18.332): the server answers the same refusal for a new statement file. */
function bankReview(projection: unknown) {
  const client = { post: async () => { throw refusal(projection); } } as unknown as LiveClient;
  return decideBank(client, "D1", { decision: "approved", documentId: "doc_9", documentVersion: 1, bankId: "bnk_1" }).then(() => null, (error: unknown) => error);
}

test("bank review: the same refusal says the driver sent a new file, in en, sv and fr", async () => {
  registerDictionary("sv", sv);
  registerDictionary("fr", fr);
  const words = {
    en: NEW_FILE,
    sv: "Föraren har skickat en ny fil efter att du öppnade den här. Öppna den nya filen och godkänn sedan.",
    fr: "Le chauffeur a envoyé un nouveau fichier après l'ouverture de celui-ci. Ouvrez le nouveau fichier, puis approuvez.",
  };
  try {
    for (const language of ["en", "sv", "fr"] as const) {
      setLanguage(language);
      const error = await bankReview({ documentId: "doc_9", type: "bank_statement", status: "in_review" });
      assert.ok(error instanceof ApiError);
      assert.equal(error.status, 409);
      assert.equal(errorText(error), words[language]);
      // The bank window reads the bank and the new file again, as for its own stale reasons (bankCheck.ts bankChanged).
      assert.equal(bankChanged(error), true);
      assert.equal(({ en, sv, fr }[language] as Record<string, string>)[NEW_FILE], words[language]);
    }
  } finally {
    setLanguage("en");
  }
});

test("any other 409 version_mismatch still reads the old sentence", async () => {
  for (const projection of [undefined, null, { driverId: "D1", version: 3 }, { fleetId: "F1" }]) {
    assert.equal(errorText(refusal(projection)), OLD_TEXT);
    const error = await bankReview(projection);
    assert.equal(errorText(error), OLD_TEXT);
    assert.equal(bankChanged(error), false);
  }
});
