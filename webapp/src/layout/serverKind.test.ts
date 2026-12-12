import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { apiHostOf, liveFooterText, serverKindOf } from "./serverKind.ts";

/**
 * Owner 2026-12-12 (supervisor order): the Pages root, /app/ and /legacy/ open the REAL admin (/prod/); the /live/ build
 * talks to the TEST server and says so on every page ("TEST SERVER", footer "Test data"); the footer names the API host.
 */
const here = fileURLToPath(new URL(".", import.meta.url));

test("server kind: only test / production; anything else (local, demo, e2e) shows no banner", () => {
  assert.equal(serverKindOf("test"), "test");
  assert.equal(serverKindOf("production"), "production");
  for (const raw of [undefined, "", "prod", "TEST", "staging"]) assert.equal(serverKindOf(raw), "none");
});

test("footer: the API host next to the commit; Test data on the test server, Live data on the real one", () => {
  assert.equal(apiHostOf("https://movera-server.onrender.com"), "movera-server.onrender.com");
  assert.equal(apiHostOf("https://movera-server-prod.onrender.com/"), "movera-server-prod.onrender.com");
  assert.equal(apiHostOf("http"), "", "same origin: no host to show");
  assert.equal(apiHostOf(undefined), "");
  assert.equal(liveFooterText("test", "movera-server.onrender.com", "abc1234"), "Test data · movera-server.onrender.com · abc1234");
  assert.equal(liveFooterText("production", "movera-server-prod.onrender.com", "abc1234"), "Live data · movera-server-prod.onrender.com · abc1234");
  assert.equal(liveFooterText("none", "", "local"), "Live data · local");
});

test("the TEST SERVER banner: shown only on the test build, with the API host; nothing on /prod/ or local", async () => {
  const dir = mkdtempSync(join(tmpdir(), "test-banner-"));
  try {
    const out = join(dir, "banner.mjs");
    const { build } = await import("esbuild");
    await build({
      stdin: { contents: `import { createElement } from "react"; import { renderToStaticMarkup } from "react-dom/server"; import { TestServerBanner } from "./TestServerBanner.tsx";
export const draw = (p) => renderToStaticMarkup(createElement(TestServerBanner, p));`, resolveDir: here, loader: "tsx" },
      bundle: true, format: "esm", platform: "node", outfile: out, jsx: "automatic", logLevel: "silent", define: { "import.meta.env": "{}" },
      banner: { js: `import { createRequire } from "node:module"; const require = createRequire(import.meta.url);` },
    });
    const { draw } = (await import(pathToFileURL(out).href)) as { draw: (p: Record<string, unknown>) => string };
    const html = draw({ kind: "test", api: "https://movera-server.onrender.com" });
    assert.match(html, /data-testid="test-server-banner"/);
    assert.match(html, /TEST SERVER/);
    assert.match(html, /movera-server\.onrender\.com/);
    assert.match(html, /position:fixed/);
    assert.match(html, /pointer-events:none/);
    assert.equal(draw({ kind: "production", api: "https://movera-server-prod.onrender.com" }), "");
    assert.equal(draw({ kind: undefined, api: "http" }), "");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("Pages workflow: root, /app/ and /legacy/ open /prod/ when the real admin is built; /live/ is the test build", () => {
  const yml = readFileSync(join(here, "../../../.github/workflows/pages.yml"), "utf8");
  const live = yml.slice(yml.indexOf("- name: Test and build the live admin"), yml.indexOf("- name: Assemble the site"));
  const prod = yml.slice(yml.indexOf("- name: Build and add the real admin"), yml.indexOf("- uses: actions/configure-pages"));
  assert.match(live, /VITE_SERVER_KIND: test/);
  assert.match(prod, /VITE_SERVER_KIND: production/);
  const assemble = yml.slice(yml.indexOf("- name: Assemble the site"), yml.indexOf("- name: Build and add the real admin"));
  assert.match(assemble, /DEFAULT_ADMIN="\/Admin-panel-movera-dispatch\/prod\/"/);
  assert.match(assemble, /for page in _site\/index\.html _site\/app\/index\.html _site\/legacy\/index\.html/);
  assert.ok(!assemble.includes('url=/Admin-panel-movera-dispatch/live/"'), "no hard-coded redirect to the test admin");
});
