import assert from "node:assert/strict";
import test from "node:test";
import contract from "../../../contracts/contract.json" with { type: "json" };
import fixture from "../../../contracts/fixtures/sentry_scrub.json" with { type: "json" };
import { en } from "../i18n/en.ts";
import { sv } from "../i18n/sv.ts";
import { fr } from "../i18n/fr.ts";
import { COMMANDS } from "../commands/registry.ts";
import { scrubEvent, scrubText } from "./sentryScrub.ts";
import { personText, sentryIssuePath, sentryIssuesPath, SENTRY_SETTINGS_PATH, sentryOptions, startAdminSentry } from "./sentry.ts";

/**
 * Contract v0.18.196 (contract.json#sentry; owner 2026-12-02 "Yes, add Sentry" (EU), "Owner + support role"): the admin
 * panel's own Sentry (scrubbed, user { id } only, started only with a DSN and the server switch on) and the Crashes &
 * errors › Sentry tab. Rule 36: fails on main — there is no sentryScrub.ts, sentry.ts, admin.sentry.settings or c81 texts.
 */
const sn = (contract as unknown as { sentry: { texts: Record<string, { en: string; sv: string; fr: string }>; options: Record<string, unknown> } }).sentry;

for (const c of fixture.cases) {
  test(`scrub: ${c.in}`, () => assert.equal(scrubText(c.in), c.out));
}

test("scrubEvent: user is { id } only, messages, exceptions, breadcrumbs and extras scrubbed", () => {
  const out = scrubEvent({
    message: "mail anna@example.se",
    user: { ...fixture.user.in },
    exception: { values: [{ type: "Error", value: "phone +46701234567" }] },
    breadcrumbs: [{ message: "name: Anna", data: { email: "a@b.se", n: 3 } }],
    extra: { first_name: "Anna", note: "+33612345678" },
    request: { cookies: "x", headers: { a: "b" }, url: "https://x/admin/riders/rdr_1" },
  });
  assert.deepEqual(out.user, fixture.user.out);
  assert.equal(out.message, "mail [email]");
  assert.equal(out.exception?.values?.[0]?.value, "phone [phone]");
  assert.equal(out.breadcrumbs?.[0]?.message, "name: [name]");
  assert.deepEqual(out.breadcrumbs?.[0]?.data, { email: "[email]", n: 3 });
  assert.deepEqual(out.extra, { first_name: "[name]", note: "[phone]" });
  assert.equal(out.request?.cookies, undefined);
  assert.equal(out.request?.headers, undefined);
});

test("off means no send: no DSN = the switch is not even read and Sentry is not loaded", async () => {
  let read = 0;
  let loaded = 0;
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
  let options: Record<string, unknown> | null = null;
  const started = await startAdminSentry({ dsn: "https://k@o1.ingest.de.sentry.io/1", release: "admin@1.2.3", readSwitch: async () => true, load: async () => ({ init: (o: Record<string, unknown>) => { options = o; } }) });
  assert.equal(started, true);
  assert.ok(options);
  const o = options as Record<string, unknown>;
  assert.equal(o["sendDefaultPii"], false);
  assert.equal(o["tracesSampleRate"], 0.1);
  assert.equal(o["release"], "admin@1.2.3");
  assert.equal(o["dsn"], "https://k@o1.ingest.de.sentry.io/1");
  const before = o["beforeSend"] as (e: Record<string, unknown>) => Record<string, unknown>;
  assert.deepEqual(before({ user: { id: "adm_1", email: "x@y.se" } })["user"], { id: "adm_1" });
  assert.equal(sentryOptions("d", "r").sendDefaultPii, sn.options["sendDefaultPii"]);
});

test("paths and the person text (label for everyone, name and phone only when the server sent them)", () => {
  assert.equal(SENTRY_SETTINGS_PATH, "/admin/sentry/settings");
  assert.equal(sentryIssuesPath("rider"), "/admin/sentry/rider/issues");
  assert.equal(sentryIssuesPath("driver", "0:100:0"), "/admin/sentry/driver/issues?cursor=0%3A100%3A0");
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
