import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import contract from "../../../contracts/contract.json" with { type: "json" };
import { en } from "../i18n/en.ts";
import { sv } from "../i18n/sv.ts";
import { fr } from "../i18n/fr.ts";
import { COMMANDS } from "../commands/registry.ts";
import { SCREEN_ONLY_COMMANDS } from "../live/liveCommands.ts";
import { AdminTrace } from "./adminTrace.ts";
import { ALLOWED_MESSAGES, safeMessage } from "./sentryAllow.ts";
import {
  netErrorKind, parseSwitchAnswer, recheckAdminSentry, reportAdminNetError, resetAdminSentryForTest, sendAdminSentryTest, SENTRY_NET_ERROR_MESSAGES,
  SENTRY_TEST_MESSAGE, sentryTestPath, startAdminSentry, testArrived,
} from "./sentry.ts";

/**
 * Contract v0.18.201 (contract.json#sentryTest; owner 2026-12-04, Rules plan/sentry-check-2026-12-04.md): the owner's
 * one-shot Sentry test event, "Send network errors" per app (default off, rate-limited, no PII) and the DSN trim.
 * Rule 36: fails before — sentryTestPath, parseSwitchAnswer, sendAdminSentryTest, reportAdminNetError and the texts do not exist.
 */
type ST = { testMessage: string; netErrors: { kinds: Record<string, string> }; texts: Record<string, { en: string; sv: string; fr: string }> };
const st = (contract as unknown as { sentryTest: ST; sentry: { allow: { messages: string[] } } }).sentryTest;
const allow = (contract as unknown as { sentry: { allow: { messages: string[] } } }).sentry.allow.messages;

type Call = [string, ...unknown[]];
const fakeLib = (calls: Call[]) => ({
  init: (o: Record<string, unknown>) => calls.push(["init", o["dsn"]]),
  captureMessage: (m: string, level?: string) => calls.push(["message", m, level]),
  addBreadcrumb: (c: Record<string, unknown>) => calls.push(["crumb", c]),
  close: () => calls.push(["close"]),
});
const deps = (answer: () => unknown, calls: Call[], dsn = " https://k@o1.ingest.de.sentry.io/1\n") => ({
  dsn, release: "movera-admin@test", readSwitch: async () => parseSwitchAnswer(answer()), load: async () => fakeLib(calls),
});

test("the fixed texts match the contract and pass the allowlist", () => {
  assert.equal(SENTRY_TEST_MESSAGE, st.testMessage);
  assert.deepEqual({ ...SENTRY_NET_ERROR_MESSAGES }, st.netErrors.kinds);
  for (const m of [SENTRY_TEST_MESSAGE, ...Object.values(SENTRY_NET_ERROR_MESSAGES)]) {
    assert.ok(allow.includes(m), m);
    assert.ok(ALLOWED_MESSAGES.includes(m), m);
    assert.equal(safeMessage(m), m);
  }
});

test("texts sv / fr / en and the owner-only command", () => {
  for (const t of Object.values(st.texts)) {
    assert.equal((en as Record<string, string>)[t.en], t.en);
    assert.equal((sv as Record<string, string>)[t.en], t.sv);
    assert.equal((fr as Record<string, string>)[t.en], t.fr);
  }
  assert.ok(COMMANDS.find((c) => c.id === "admin.sentry.test"));
  assert.ok(SCREEN_ONLY_COMMANDS.has("admin.sentry.test"), "a live screen command (own request)");
  assert.equal(sentryTestPath("driver"), "/admin/sentry/driver/test");
  const ui = readFileSync(new URL("./SentryIssues.tsx", import.meta.url), "utf8");
  assert.match(ui, /role === "super"/, "the button is shown to the owner (super) only");
  assert.match(ui, /netErrors: \{ \[app\]: e\.target\.checked \}/, "Send network errors per app");
});

test("switch answer: netErrors and testId only while on", () => {
  assert.deepEqual(parseSwitchAnswer({ on: true, netErrors: true, testId: "0123456789abcdef" }), { on: true, netErrors: true, testId: "0123456789abcdef" });
  assert.deepEqual(parseSwitchAnswer({ on: false, netErrors: true, testId: "0123456789abcdef" }), { on: false, netErrors: false, testId: null });
  assert.equal(parseSwitchAnswer({ on: true, testId: "nope" })?.testId, null);
  assert.equal(parseSwitchAnswer(null), null);
});

test("the panel sends ONE test event per testId (switch check or button), trimmed DSN", async () => {
  resetAdminSentryForTest();
  const calls: Call[] = [];
  let answer: unknown = { on: true, testId: "0123456789abcdef" };
  assert.equal(await startAdminSentry(deps(() => answer, calls)), true);
  assert.deepEqual(calls[0], ["init", "https://k@o1.ingest.de.sentry.io/1"]);
  await recheckAdminSentry(deps(() => answer, calls));
  assert.equal(sendAdminSentryTest("0123456789abcdef"), false);
  assert.deepEqual(calls.filter((c) => c[0] === "message"), [["message", SENTRY_TEST_MESSAGE, "info"]]);
  // The button's own test (app admin) goes at once; the next check does not send it again.
  assert.equal(sendAdminSentryTest("fedcba9876543210"), true);
  answer = { on: true, testId: "fedcba9876543210" };
  await recheckAdminSentry(deps(() => answer, calls));
  assert.equal(calls.filter((c) => c[0] === "message").length, 2);
  resetAdminSentryForTest();
});

test("network errors: only with netErrors on; 5xx and offline only; 1 per kind per 5 min, 10 per hour; no query", async () => {
  let now = 0;
  resetAdminSentryForTest(() => now);
  const calls: Call[] = [];
  let answer: unknown = { on: true, netErrors: false };
  await startAdminSentry(deps(() => answer, calls));
  assert.equal(reportAdminNetError("GET", "/api/v1/admin/trips", 503), false, "netErrors off");
  answer = { on: true, netErrors: true };
  await recheckAdminSentry(deps(() => answer, calls));
  assert.equal(netErrorKind(404), null);
  assert.equal(reportAdminNetError("POST", "/api/v1/admin/riders/rdr_1?q=Anna", 409), false, "4xx never");
  assert.equal(reportAdminNetError("post", "/api/v1/admin/riders/rdr_1?q=Anna", 503), true);
  assert.equal(reportAdminNetError("GET", "/x", 500), false, "same kind within 5 min");
  assert.equal(reportAdminNetError("GET", "/x", "offline"), true);
  const crumb = calls.find((c) => c[0] === "crumb")![1] as { data: Record<string, unknown> };
  assert.deepEqual(crumb.data, { method: "POST", url: "/api/v1/admin/riders/rdr_1", status_code: 503 });
  assert.ok(!JSON.stringify(calls).includes("Anna"));
  assert.deepEqual(calls.filter((c) => c[0] === "message").map((c) => c[1]), ["Network error: server", "Network error: connection"]);
  for (let i = 0; i < 8; i++) {
    now += 5 * 60_000;
    assert.equal(reportAdminNetError("GET", "/x", 500), true);
  }
  now += 5 * 60_000;
  assert.equal(reportAdminNetError("GET", "/x", 500), false, "10 in the hour");
  answer = { on: false };
  await recheckAdminSentry(deps(() => answer, calls));
  now += 3_600_000;
  assert.equal(reportAdminNetError("GET", "/x", 500), false, "off closes");
  resetAdminSentryForTest();
});

test("the bug log hands failed calls to the hook", () => {
  const t = new AdminTrace();
  const seen: unknown[] = [];
  t.netErrorHook = (m, u, s) => seen.push([m, u, s]);
  t.net("GET", "/api/v1/admin/trips", 200, 5);
  t.net("GET", "/api/v1/admin/trips", 502, 5);
  t.net("POST", "/api/v1/admin/trips", "offline", 5);
  assert.deepEqual(seen, [["GET", "/api/v1/admin/trips", 502], ["POST", "/api/v1/admin/trips", "offline"]]);
});

test("the card shows the test arrived only for the test title seen at or after the request", () => {
  const at = "2026-12-04T10:00:00.000Z";
  const issue = (title: string, lastSeen: string) => ({ issueId: "1", title, count: 1, userCount: 0, lastSeen });
  assert.equal(testArrived([issue("Movera Sentry test", "2026-12-04T09:59:00.000Z")], at), undefined);
  assert.equal(testArrived([issue("StateError: [message removed]", "2026-12-04T10:01:00.000Z")], at), undefined);
  assert.equal(testArrived([issue("Movera Sentry test", "2026-12-04T10:01:00.000Z")], at)?.issueId, "1");
});

test("release DSN check: pages.yml runs it; the script trims, validates and never prints the DSN", async () => {
  const { spawnSync } = await import("node:child_process");
  const yml = readFileSync(new URL("../../../.github/workflows/pages.yml", import.meta.url), "utf8");
  assert.match(yml, /check_sentry_dsn\.sh release/);
  const script = new URL("../../../tools/check_sentry_dsn.sh", import.meta.url).pathname;
  const run = (mode: string, dsn: string) => spawnSync("sh", [script, mode], { env: { ...process.env, SENTRY_DSN: dsn, GITHUB_EVENT_NAME: "workflow_run" }, encoding: "utf8" });
  const good = `https://${"a".repeat(32)}@o4512531880280064.ingest.de.sentry.io/4512531948961872`;
  assert.equal(run("release", ` ${good}\n`).status, 0);
  assert.notEqual(run("release", "").status, 0);
  assert.equal(run("test", "").status, 0);
  const bad = run("test", "https://abc@o1.ingest.sentry.io/1");
  assert.notEqual(bad.status, 0);
  assert.ok(!`${bad.stdout}${bad.stderr}`.includes("abc@"));
});
