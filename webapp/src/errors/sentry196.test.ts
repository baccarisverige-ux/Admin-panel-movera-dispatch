import assert from "node:assert/strict";
import test from "node:test";
import contract from "../../../contracts/contract.json" with { type: "json" };
import fixture from "../../../contracts/fixtures/sentry_scrub.json" with { type: "json" };
import { en } from "../i18n/en.ts";
import { sv } from "../i18n/sv.ts";
import { fr } from "../i18n/fr.ts";
import { COMMANDS } from "../commands/registry.ts";
import { scrubEvent, scrubText } from "./sentryScrub.ts";
import { scrubExceptionValue, scrubValue } from "./sentryRules.ts";
import { scrubCrumb } from "./sentryScrub.ts";
import { htmlTreeAsString } from "@sentry/browser-utils";
import { personText, recheckAdminSentry, resetAdminSentryForTest, sentryIssuePath, sentryIssuesPath, SENTRY_SETTINGS_PATH, sentryOptions, setSentryAdmin, startAdminSentry } from "./sentry.ts";

/**
 * Contract v0.18.196 (contract.json#sentry; owner 2026-12-02 "Yes, add Sentry" (EU), "Owner + support role"): the admin
 * panel's own Sentry (scrubbed, user { id } only, started only with a DSN and the server switch on) and the Crashes &
 * errors › Sentry tab. Rule 36: fails on main — there is no sentryScrub.ts, sentry.ts, admin.sentry.settings or c81 texts.
 */
const sn = (contract as unknown as { sentry: { texts: Record<string, { en: string; sv: string; fr: string }>; options: Record<string, unknown> } }).sentry;

for (const c of fixture.cases) {
  test(`scrub: ${c.in}`, () => assert.equal(scrubText(c.in), c.out));
}
test("scrub: deep values and exception values (fixture)", () => {
  for (const v of fixture.values) assert.deepEqual(scrubValue(v.in), v.out);
  for (const e of fixture.exceptions) assert.equal(scrubExceptionValue(e.type, e.value), e.out);
});

test("scrubEvent: user is { id } only, messages, exceptions, breadcrumbs and extras scrubbed", () => {
  const out = scrubEvent({
    message: "mail anna@example.se",
    user: { ...fixture.user.in },
    exception: { values: [{ type: "Error", value: "phone +46701234567" }] },
    breadcrumbs: [{ message: "name: Anna", data: { email: "a@b.se", n: 3 } }],
    extra: { first_name: "Anna", note: "+33612345678" },
    request: { cookies: "x", headers: { a: "b" }, url: "https://x/admin/riders?q=Anna+Svensson", query_string: "q=Anna" },
    spans: [{ description: "GET https://api.x/admin/riders?q=anna%40x.se" }],
  });
  assert.deepEqual(out.user, fixture.user.out);
  assert.equal(out.message, "mail [email]");
  assert.equal(out.exception?.values?.[0]?.value, "phone [phone]");
  assert.equal(out.breadcrumbs?.[0]?.message, "name: [redacted]");
  assert.deepEqual(out.breadcrumbs?.[0]?.data, { email: "[redacted]", n: 3 });
  assert.deepEqual(out.extra, { first_name: "[redacted]", note: "[phone]" });
  assert.deepEqual(out.request, { url: "https://x/admin/riders" });
  assert.equal(out.spans?.[0]?.description, "GET https://api.x/admin/riders");
});

test("off means no send: no DSN = the switch is not even read and Sentry is not loaded", async () => {
  let read = 0;
  let loaded = 0;
  resetAdminSentryForTest();
  const started = await startAdminSentry({ dsn: "", release: "admin@1", readSwitch: async () => { read++; return true; }, load: async () => { loaded++; return { init: () => undefined }; } });
  assert.equal(started, false);
  assert.equal(read, 0);
  assert.equal(loaded, 0);
});

test("off means no send: switch off (or not answered) = Sentry is never loaded or started", async () => {
  for (const answer of [false, null]) {
    let loaded = 0;
    const started = await startAdminSentry({ dsn: "https://k@o1.ingest.de.sentry.io/1", release: "admin@1", readSwitch: async () => answer, load: async () => { loaded++; return { init: () => undefined }; } });
    assert.equal(started, false);
    assert.equal(loaded, 0);
  }
});

test("on: Sentry.init with sendDefaultPii false, traces 0.1, the scrubber as beforeSend, the release", async () => {
  resetAdminSentryForTest();
  let options: Record<string, unknown> | null = null;
  const users: unknown[] = [];
  setSentryAdmin("adm_42"); // signed in before the library loaded
  const started = await startAdminSentry({ dsn: "https://k@o1.ingest.de.sentry.io/1", release: "admin@1.2.3", environment: "production", readSwitch: async () => true, load: async () => ({ init: (o: Record<string, unknown>) => { options = o; }, setUser: (u: unknown) => users.push(u) }) });
  assert.deepEqual(users, [{ id: "adm_42" }]);
  assert.equal(started, true);
  assert.ok(options);
  const o = options as Record<string, unknown>;
  assert.equal(o["sendDefaultPii"], false);
  // sendDefaultPii is dead in @sentry/react 11: dataCollection turns the collection off.
  assert.deepEqual(o["dataCollection"], { userInfo: false, cookies: false, httpHeaders: false, httpBodies: [], urlQueryParams: false });
  assert.equal(o["tracesSampleRate"], 0.1);
  assert.equal(o["release"], "admin@1.2.3");
  assert.equal(o["dsn"], "https://k@o1.ingest.de.sentry.io/1");
  assert.equal(o["environment"], "production");
  assert.equal(sentryOptions("d", "r")["environment"], "test");
  const tx = (o["beforeSendTransaction"] as (e: Record<string, unknown>) => Record<string, unknown>)({ transaction: "/riders?q=Anna", user: { id: "a", email: "x@y.se" } });
  assert.equal(tx["transaction"], "/riders");
  assert.deepEqual(tx["user"], { id: "a" });
  const before = o["beforeSend"] as (e: Record<string, unknown>) => Record<string, unknown>;
  assert.deepEqual(before({ user: { id: "adm_1", email: "x@y.se" } })["user"], { id: "adm_1" });
  assert.equal(sentryOptions("d", "r").sendDefaultPii, sn.options["sendDefaultPii"]);
});

test("paths and the person text (label for everyone, name and phone only when the server sent them)", () => {
  assert.equal(SENTRY_SETTINGS_PATH, "/admin/sentry/settings");
  assert.equal(sentryIssuesPath("rider"), "/admin/sentry/rider/issues");
  assert.equal(sentryIssuesPath("driver", "0:100:0"), "/admin/sentry/driver/issues?cursor=0%3A100%3A0");
  assert.equal(sentryIssuesPath("rider", undefined, true), "/admin/sentry/rider/issues?view=open");
  assert.equal(sentryIssuePath("admin", "4501"), "/admin/sentry/admin/issues/4501");
  assert.equal(personText({ role: "rider", subjectId: "rdr_1234", label: "Rider #1234" }), "Rider #1234");
  assert.equal(personText({ role: "rider", subjectId: "rdr_1234", label: "Rider #1234", firstName: "Anna", phone: "+46701112233" }), "Rider #1234 · Anna · +46701112233");
});

test("the command and the sv/fr/en texts", () => {
  const cmd = COMMANDS.find((c) => c.id === "admin.sentry.settings");
  assert.equal(cmd?.permission, "settings.publish");
  for (const t of Object.values(sn.texts)) {
    assert.equal(en[t.en as keyof typeof en], t.en, t.en);
    assert.equal(sv[t.en as keyof typeof sv], t.sv, t.en);
    assert.equal(fr[t.en as keyof typeof fr], t.fr, t.en);
  }
});

test("off is quick: a visible tab reads the switch again and off closes Sentry", async () => {
  resetAdminSentryForTest();
  let closed = 0;
  const deps = (on: boolean) => ({ dsn: "https://k@o1.ingest.de.sentry.io/1", release: "r", readSwitch: async () => on, load: async () => ({ init: () => undefined, close: () => { closed++; } }) });
  assert.equal(await startAdminSentry(deps(true)), true);
  assert.equal(await recheckAdminSentry(deps(false)), false);
  assert.equal(closed, 1);
  assert.equal(await recheckAdminSentry(deps(true)), true);
});

test("contexts: browser / OS name and version stay, other values are scrubbed", () => {
  const out = scrubEvent({ contexts: { browser: { name: "Chrome", version: "131.0", type: "browser" }, os: { name: "macOS", version: "15.1" }, trip: { pickupAddress: "Storgatan 12", note: "a@b.se" } } });
  assert.deepEqual(out.contexts, { browser: { type: "browser", name: "Chrome", version: "131.0" }, os: { name: "macOS", version: "15.1" }, trip: { pickupAddress: "[redacted]", note: "[email]" } });
});

test("B1: DOM breadcrumbs off, and a ui.click crumb from the real SDK serializer loses its attribute values", () => {
  const o = sentryOptions("d", "r", "test", { breadcrumbsIntegration: (opt) => ({ name: "Breadcrumbs", opt }) as unknown as { name: string } });
  const list = (o.integrations as (d: { name: string }[]) => { name: string; opt?: unknown }[])([{ name: "Breadcrumbs" }, { name: "Dedupe" }]);
  assert.deepEqual(list.map((i) => i.name), ["Dedupe", "Breadcrumbs"]);
  assert.deepEqual(list[1]!.opt, { dom: false });
  const attrs: Record<string, string> = { "aria-label": "Call Anna Svensson", title: "Driver Bo Ek", type: "button" };
  const el = { tagName: "BUTTON", id: "", className: "dash-btn", getAttribute: (k: string) => attrs[k] ?? null, parentNode: null };
  const message = htmlTreeAsString(el as never);
  assert.match(message, /Anna Svensson/);
  const out = scrubCrumb({ category: "ui.click", message });
  assert.equal(out.message, "button.dash-btn[aria-label][type][title]");
});

test("8 KB cap: [truncated], and hostile text scrubs fast", () => {
  assert.equal(scrubText("a".repeat(9000)), `${"a".repeat(8192)}[truncated]`);
  for (const s of ["a".repeat(8192), "0-".repeat(4096), "a: ".repeat(2730), "aaa.".repeat(2048)]) {
    const t0 = performance.now();
    scrubText(s);
    assert.ok(performance.now() - t0 < 200);
  }
});
