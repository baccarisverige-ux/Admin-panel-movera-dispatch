import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { ApiError, type FetchLike, type FetchResponse } from "../api/httpClient.ts";
import { COMMANDS } from "../commands/registry.ts";
import { fr } from "../i18n/fr.ts";
import { sv } from "../i18n/sv.ts";
import { createLiveClient } from "./session.ts";
import * as tf from "./twoFactor.ts";
import type { LiveClient } from "./session.ts";

/**
 * v0.18.226 (contract.json#adminTwoFactor; fix plan 13a, owner Q6): the panel asks for the authenticator code after
 * the password, runs the forced set-up with the in-memory enrol token (QR, secret, first code, then the recovery
 * codes ONCE), shows "Two-step sign-in" on Team (super admin: the switch) and Reset for another admin.
 */
const ROOT = new URL("../../../", import.meta.url);
const CONTRACT = JSON.parse(readFileSync(new URL("contracts/contract.json", ROOT), "utf8")) as { adminTwoFactor: { errors: string[]; errorTexts: Record<string, Record<string, string>>; adminScreens: string } };
const src = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");

function respond(status: number, body: unknown): FetchResponse {
  return { ok: status >= 200 && status < 300, status, json: async () => body, headers: { get: () => null }, blob: async () => new Blob([JSON.stringify(body)]) };
}
type Call = { url: string; method: string; headers: Headers; body: unknown };
function server(answers: Array<(call: Call) => FetchResponse>) {
  const calls: Call[] = [];
  const fetchImpl: FetchLike = async (url, init) => {
    const call = { url, method: (init?.method ?? "GET").toUpperCase(), headers: new Headers(init?.headers), body: typeof init?.body === "string" ? JSON.parse(init.body) : undefined };
    calls.push(call);
    const next = answers.shift();
    if (!next) throw new Error(`unexpected ${call.method} ${url}`);
    return next(call);
  };
  return { calls, fetchImpl };
}
const ADMIN = { adminId: "A1", email: "a@movera.test", name: "A", role: "super", permissions: ["overview.read"], scope: { zones: "all" }, idleTimeoutSeconds: 900, approvalExempt: true };
const SESSION = { accessToken: "acc", refreshToken: "ref", expiresIn: 900, actor: "admin", admin: ADMIN };
const fakeClient = (answer: unknown) => {
  const calls: Array<{ method: string; path: string; body?: unknown }> = [];
  const client = {
    json: async (path: string) => (calls.push({ method: "GET", path }), answer),
    post: async (path: string, body: unknown) => (calls.push({ method: "POST", path, body }), answer),
    put: async (path: string, body: unknown) => (calls.push({ method: "PUT", path, body }), answer),
  } as unknown as LiveClient;
  return { client, calls };
};

test("Q6: sign-in sends the code in the same call; 401 totp_required / totp_enrol_required come back as ApiError with the token in details", async () => {
  const s = server([
    () => respond(401, { code: "unauthenticated", message: "x", reason: "totp_required", retryable: false }),
    (c) => (assert.deepEqual(c.body, { email: "a@movera.test", password: "pw", totpCode: "123456" }), respond(200, SESSION)),
    () => respond(401, { code: "unauthenticated", message: "x", reason: "totp_enrol_required", retryable: false, details: ["enrolToken:te1.abc.def"] }),
  ]);
  const client = createLiveClient({ baseUrl: "https://api.test", fetchImpl: s.fetchImpl, storage: null } as Parameters<typeof createLiveClient>[0]);
  await assert.rejects(client.signIn("a@movera.test", "pw"), (e: unknown) => e instanceof ApiError && e.reason === "totp_required");
  const me = await client.signIn("a@movera.test", "pw", { totpCode: "123456" });
  assert.equal(me.adminId, "A1");
  const err = await client.signIn("a@movera.test", "pw").catch((e: unknown) => e);
  assert.equal(tf.enrolTokenOf(err), "te1.abc.def");
});

test("Q6: the forced enrol sends the enrol token as Bearer; the confirm answers the session AND the codes; the session is adopted only after", async () => {
  const codes = Array.from({ length: 10 }, (_, i) => `abcde-fgh${String(i).padStart(2, "0")}`.slice(0, 11));
  const s = server([
    (c) => (assert.equal(c.headers.get("authorization"), "Bearer te1.tok.mac"), respond(200, { secret: "JBSWY3DPEHPK3PXP", otpauthUrl: "otpauth://totp/x", expiresAt: "2026-12-17T10:00:00Z" })),
    (c) => (assert.equal(c.headers.get("authorization"), "Bearer te1.tok.mac"), assert.deepEqual(c.body, { code: "654321" }), respond(200, { ...SESSION, recoveryCodes: codes })),
  ]);
  const client = createLiveClient({ baseUrl: "https://api.test", fetchImpl: s.fetchImpl, storage: null } as Parameters<typeof createLiveClient>[0]);
  assert.deepEqual(tf.enrolStartOf(await client.enrolStartWithToken("te1.tok.mac")), { secret: "JBSWY3DPEHPK3PXP", otpauthUrl: "otpauth://totp/x", expiresAt: "2026-12-17T10:00:00Z" });
  const done = await client.enrolConfirmWithToken("te1.tok.mac", "654321");
  assert.equal(done.recoveryCodes.length, 10);
  assert.equal(client.admin(), null, "not signed in before the codes were shown");
  client.adoptSession(done.session);
  assert.equal(client.admin()?.adminId, "A1");
});

test("Q6: helpers and API calls (state, switch, reset); OFF and reset need a reason", async () => {
  assert.equal(tf.codeOf(" 123 456 "), "123456");
  assert.equal(tf.codeOf("12345"), null);
  assert.equal(tf.secretGroups("JBSWY3DPEHPK3PXP"), "JBSW Y3DP EHPK 3PXP");
  assert.ok(tf.qrSvgPath("otpauth://totp/x?secret=JBSWY3DPEHPK3PXP", 100).length > 100);
  assert.deepEqual(tf.totpStateOf({ enrolled: true, recoveryCodesLeft: 9, required: false }), { enrolled: true, recoveryCodesLeft: 9, required: false });
  assert.equal(tf.totpStateOf({ enrolled: "yes" }), null);
  const a = fakeClient({ required: true, updatedAt: "2026-12-17T10:00:00Z" });
  await assert.rejects(tf.saveTwoFactorSetting(a.client, false, "123456", ""));
  assert.equal(a.calls.length, 0);
  assert.deepEqual(await tf.saveTwoFactorSetting(a.client, true, "123456", ""), { required: true, updatedAt: "2026-12-17T10:00:00Z" });
  assert.deepEqual(a.calls, [{ method: "PUT", path: "/admin/security/two-factor", body: { required: true, totpCode: "123456" } }]);
  const b = fakeClient(null);
  await assert.rejects(tf.resetTotp(b.client, "adm/2", "123456", "x"));
  await tf.resetTotp(b.client, "adm/2", "123456", "lost phone");
  assert.deepEqual(b.calls, [{ method: "POST", path: "/admin/agents/adm%2F2/totp/reset", body: { totpCode: "123456", reason: "lost phone" } }]);
});

test("Q6: every contract error has a panel text in en / sv / fr; screens and commands are wired; the token is never stored", () => {
  for (const reason of CONTRACT.adminTwoFactor.errors) {
    const text = tf.twoFactorErrorText(new ApiError(401, "x", { code: "unauthenticated", reason, retryable: false }));
    assert.ok(text, reason);
    for (const dict of [sv, fr] as Array<Record<string, string>>) assert.ok(dict[text!], `${reason} in sv/fr`);
  }
  assert.match(src("./LiveLoginPage.tsx"), /data-testid="totp-code"/);
  assert.match(src("./LiveLoginPage.tsx"), /TotpEnrolFlow/);
  assert.match(src("./LiveSetupPasswordPage.tsx"), /enrolTokenOf\(caught\)/);
  assert.match(src("./LiveTeamNames.tsx"), /<LiveTotpReset adminId=\{item\.adminId\} \/>/);
  assert.match(src("../pages/TeamPage.tsx"), /<LiveTwoFactorSecurity \/>/);
  for (const file of ["./twoFactor.ts", "./LiveTwoFactor.tsx", "./LiveLoginPage.tsx", "./LiveSetupPasswordPage.tsx"]) assert.doesNotMatch(src(file), /localStorage|sessionStorage/, file);
  for (const id of ["admin.server.signInRecovery", "admin.server.totpEnrolStart", "admin.server.totpEnrolConfirm", "admin.server.totpCodesSaved", "admin.server.twoFactorRequired", "admin.server.totpReset"]) assert.ok(COMMANDS.some((c) => c.id === id), id);
  assert.match(CONTRACT.adminTwoFactor.adminScreens, /Team/);
});

test("Q6 fix round: set-up through a session sends the password (F3); OFF takes a recovery code, ON only the app code (F5); setup-password with 401 totp_required asks to sign in (F1)", async () => {
  const a = fakeClient({ secret: "JBSWY3DPEHPK3PXP", otpauthUrl: "otpauth://totp/x", expiresAt: "2026-12-17T10:00:00Z" });
  await tf.enrolStart(a.client, "my password");
  assert.deepEqual(a.calls, [{ method: "POST", path: "/admin/auth/totp/enrol", body: { password: "my password" } }]);
  assert.deepEqual(tf.switchCodeOf("123456", true), { totpCode: "123456" });
  assert.equal(tf.switchCodeOf("abcde-fghjk", true), null);
  assert.deepEqual(tf.switchCodeOf("abcde-fghjk", false), { recoveryCode: "abcde-fghjk" });
  const b = fakeClient({ required: false });
  await tf.saveTwoFactorSetting(b.client, false, "abcde-fghjk", "key lost");
  assert.deepEqual(b.calls, [{ method: "PUT", path: "/admin/security/two-factor", body: { required: false, recoveryCode: "abcde-fghjk", reason: "key lost" } }]);
  assert.match(src("./LiveTwoFactor.tsx"), /askPassword start=\{\(pw\) => enrolStart\(session\.client, pw\)\}/);
  assert.match(src("./LiveSetupPasswordPage.tsx"), /caught\.reason === "totp_required"/);
  assert.match(src("./LiveSetupPasswordPage.tsx"), /data-testid="password-saved-code-next"/);
  assert.equal(tf.twoFactorErrorText(new ApiError(400, "x", { code: "invalid_request", reason: "password_required", retryable: false })), "Enter your password to set up two-step sign-in.");
});
