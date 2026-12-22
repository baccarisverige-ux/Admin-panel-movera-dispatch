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
import { BrowserClient, defaultStackParser, Scope } from "@sentry/browser";
import adversarial from "../../../contracts/fixtures/sentry_adversarial.json" with { type: "json" };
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
  assert.equal(o["tracesSampleRate"], 0);
  assert.deepEqual(o["ignoreSpans"], [/.*/]);
  assert.equal(o["release"], "admin@1.2.3");
  assert.equal(o["dsn"], "https://k@o1.ingest.de.sentry.io/1");
  assert.equal(o["environment"], "production");
  assert.equal(sentryOptions("d", "r")["environment"], "test");
  assert.equal((o["beforeSendTransaction"] as (e: unknown) => unknown)({ transaction: "/riders?q=Anna" }), null);
  const before = o["beforeSend"] as (e: Record<string, unknown>) => Record<string, unknown>;
  assert.deepEqual(before({ user: { id: "adm_1", email: "x@y.se" } })["user"], { id: "adm_42" });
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
  // Scrub first, then cut at a space (never inside an e-mail or a phone); no space = all of it goes.
  assert.equal(scrubText("a".repeat(9000)), "[truncated]");
  const cut = scrubText(`${"w ".repeat(4094)}anna@example.se`);
  assert.ok(cut.endsWith("[truncated]") && !cut.includes("anna"));
  assert.equal(scrubText("/".repeat(65536) + "?q=Anna"), "[truncated]");
  for (const [name, hostile] of Object.entries(HOSTILE)) assert.ok(growsWithLength(scrubText, hostile), `${name}: four times the text costs far more than four times the work`);
});

/** Hostile texts of n characters: each makes a careless pattern start over at every character. */
const HOSTILE: Record<string, (n: number) => string> = {
  letters: (n) => "a".repeat(n),
  digits: (n) => "0-".repeat(n / 2),
  keys: (n) => "a: ".repeat(n / 3),
  dots: (n) => "aaa.".repeat(n / 4),
  slashes: (n) => `${"/".repeat(n)}?q=Anna`,
};
/**
 * The work, not the machine's speed: four times the text is about 4 times the work when every character is read a fixed
 * number of times, and about 16 times when a pattern starts over at each one. Processor time, so waiting for a busy
 * machine is not counted; both lengths are run side by side and the cheapest of the rounds counts.
 */
function growsWithLength(run: (text: string) => unknown, hostile: (n: number) => string, length = 4096): boolean {
  const [short, long] = [hostile(length), hostile(length * 4)];
  const time = (text: string) => {
    const before = process.cpuUsage();
    run(text);
    const used = process.cpuUsage(before);
    return used.user + used.system;
  };
  // First without counting: a pattern is slower until it is compiled.
  for (let i = 0; i < 3; i++) [short, long].forEach(time);
  let [a, b] = [Infinity, Infinity];
  for (let round = 1; round <= 40; round++) {
    a = Math.min(a, time(short));
    b = Math.min(b, time(long));
    if (round >= 5 && a > 0 && b < a * 8) return true;
  }
  return false;
}
test("the hostile-text check itself: work that starts over at every character is refused", () => {
  assert.equal(growsWithLength((text) => /a+@/.test(text), HOSTILE["letters"]!, 2048), false);
});

/**
 * What was sent, without the random ids Sentry makes itself. Such an id can hold "75002" (a Paris postcode of the
 * fixture) by chance: 3 of 4,000 runs, 2026-12-22. Only these fields, and only when the value is exactly such an id.
 */
const SENTRY_ID: Record<string, RegExp> = { event_id: /^[0-9a-f]{32}$/, trace_id: /^[0-9a-f]{32}$/, span_id: /^[0-9a-f]{16}$/ };
const wireOf = (sent: unknown): string =>
  JSON.stringify(sent, (key, value: unknown) => (typeof value === "string" && Object.hasOwn(SENTRY_ID, key) && SENTRY_ID[key]!.test(value) ? "[sentry id]" : value));
const leaks = (wire: string): string[] => adversarial.cases.flatMap((c) => c.needles).filter((n) => wire.includes(n) || wire.includes(JSON.stringify(n).slice(1, -1)));

test("the leak check itself: a random Sentry id is no leak; 75002 anywhere else, or in such a field that is no id, is", () => {
  const id32 = "b26118222e444a2d89275002cccc7c73";
  const id16 = "2d89275002cccc7c";
  assert.deepEqual(leaks(wireOf([{ event_id: id32 }, [[{ type: "event" }, { event_id: id32, contexts: { trace: { trace_id: id32, span_id: id16 } } }]]])), []);
  const found = [
    { message: "75002" }, { extra: { note: id32 } }, { tags: { who: id16 } }, { user: { id: id32 } }, { breadcrumbs: [{ data: { from: "75002 Paris" } }] },
    { event_id: "75002" }, { event_id: `${id32} Paris` }, { event_id: id16 }, { event_id: id32.toUpperCase() }, { trace_id: "75002 Paris" }, { trace_id: id16 }, { span_id: "75002" }, { span_id: id32 }, { event_id: { text: "75002" } },
  ];
  for (const event of found) assert.ok(leaks(wireOf([event])).includes("75002"), JSON.stringify(event));
  for (const n of adversarial.cases.flatMap((c) => c.needles)) for (const field of ["event_id", "trace_id", "span_id", "message"]) assert.ok(leaks(wireOf([{ [field]: n }])).includes(n), `${field}: ${n}`);
});

test("allowlist through the real SDK hooks: no adversarial text reaches the sent event", async (t) => {
  // A set clock: the seconds of an event's own time can hold "75002" too (the next one is 2026-12-22 21:30:02 UTC).
  t.mock.timers.enable({ apis: ["Date"], now: Date.UTC(2026, 11, 22, 12) });
  resetAdminSentryForTest();
  setSentryAdmin("adm_42");
  const sent: unknown[] = [];
  const o = sentryOptions("https://k@o1.ingest.de.sentry.io/1", "movera-admin@test", "test") as Record<string, unknown>;
  const client = new BrowserClient({
    ...(o as object),
    integrations: [],
    stackParser: defaultStackParser,
    transport: () => ({ send: async (env: unknown) => { sent.push(env); return {}; }, flush: async () => true }),
  } as never);
  const scope = new Scope();
  scope.setClient(client);
  client.init();
  for (const c of adversarial.cases) {
    scope.addBreadcrumb({ category: "console", message: c.text, data: { arguments: [c.text], text: c.text } });
    scope.addBreadcrumb({ category: "navigation", data: { from: c.text, to: "/riders/" + c.text } });
    scope.addBreadcrumb({ category: "fetch", data: { method: "GET", url: "https://api.movera.se/riders/" + encodeURIComponent(c.text) + "?q=" + c.text, status_code: 500 } });
    scope.setExtra("note", c.text);
    scope.setTag("who", c.text);
    scope.setContext("trip", { text: c.text });
    scope.setUser({ id: "adm_42", email: "anna.svensson@example.se", username: c.text });
    scope.captureException(new Error(c.text));
    scope.captureMessage(c.text);
  }
  await client.flush(2000);
  const wire = wireOf(sent);
  assert.ok(sent.length >= adversarial.cases.length * 2, `sent ${sent.length}`);
  assert.deepEqual(leaks(wire), [], "leaked");
  assert.ok(wire.includes("[message removed]"));
  assert.ok(wire.includes('"role":"admin"'));
});
