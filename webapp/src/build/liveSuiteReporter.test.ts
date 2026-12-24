import { test } from "node:test";
import assert from "node:assert/strict";
import config from "../../playwright.live.config.ts";

// Small find 2026-12-24 01:25 UTC (boss): the live browser suite printed only dots (Playwright's default on CI) and
// kept no report. It prints each test's name ("list") and keeps a JSON report of the run.
type Reporter = readonly [string, Record<string, unknown>?];
test("small find 01:25: the live suite prints test names and keeps a report", () => {
  const reporters = (Array.isArray(config.reporter) ? config.reporter : []) as unknown as Reporter[];
  const names = reporters.map((r) => r[0]);
  assert.ok(names.includes("list"), `reporters: ${JSON.stringify(config.reporter)}`);
  const json = reporters.find((r) => r[0] === "json");
  assert.ok(json && typeof json[1]?.["outputFile"] === "string", "a JSON report file is kept");
});
