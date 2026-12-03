/**
 * Contract v0.18.189 (contract.json#biometricSignIn; owner 2026-11-29 "Build now", "SMS only the first time to sign in"):
 * Pricing › Tips & limits › "Face ID sign-in" (CountryRules.biometricSignIn, country Standard only) and the Face ID card
 * on the rider and driver pages (list, revoke one or all with a reason). Written before the code: none of it existed.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { BIOMETRIC_MAX_AGE, BIOMETRIC_SIGN_IN_DEFAULT, BIOMETRIC_ASK_AGAIN, biometricSignInIssues, biometricSignInLines, biometricSignInOf } from "./biometricSignIn.ts";
import { countryRulesOf, COUNTRY_RULES_PANEL_KEYS } from "../live/configDocs.ts";
import { COUNTRY_WIDE_FIELDS, PRICING_FIELDS } from "./countrySettings.ts";
import { ApiError } from "../api/httpClient.ts";
import { commandById } from "../commands/registry.ts";
import { createLiveAdminApi } from "../live/liveAdminApi.ts";
import { LIVE_COMMANDS } from "../live/liveCommands.ts";
import { BIOMETRIC_PERMISSIONS, biometricDevicesPath, biometricLine } from "../live/biometricDevices.ts";
import type { LiveClient } from "../live/session.ts";
import { en } from "../i18n/en.ts";
import { fr } from "../i18n/fr.ts";
import { sv } from "../i18n/sv.ts";
import { enC78Biometric } from "../i18n/en/c78-biometric.ts";

const src = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
type Bio = { configDefaults: { biometricSignIn: { enabled: boolean; maxAgeDays: number | null } }; biometricSignIn: { maxAgeDaysRange: [number, number]; permissions: Record<string, string>; routes: Record<string, string> } };
const C = JSON.parse(src("../../../contracts/contract.json")) as Bio;

test("defaults and range are the contract's (on, no limit; 1-365)", () => {
  assert.deepEqual(BIOMETRIC_SIGN_IN_DEFAULT, C.configDefaults.biometricSignIn);
  assert.deepEqual([BIOMETRIC_MAX_AGE.min, BIOMETRIC_MAX_AGE.max], C.biometricSignIn.maxAgeDaysRange);
  assert.deepEqual(biometricSignInOf(undefined), { enabled: true, maxAgeDays: null, askScreen: true, invitePush: false, askAgainDays: 30, autoScan: true, keepAfterSignOut: true });
  assert.deepEqual(biometricSignInOf({ enabled: false, maxAgeDays: 30, askScreen: true, invitePush: false, askAgainDays: 30, autoScan: true, keepAfterSignOut: true }), { enabled: false, maxAgeDays: 30, askScreen: true, invitePush: false, askAgainDays: 30, autoScan: true, keepAfterSignOut: true });
  assert.deepEqual(biometricSignInOf({ enabled: "no", maxAgeDays: 0 }), { enabled: true, maxAgeDays: null, askScreen: true, invitePush: false, askAgainDays: 30, autoScan: true, keepAfterSignOut: true });
  assert.deepEqual(biometricSignInIssues("Sweden", { enabled: true, maxAgeDays: 400, askScreen: true, invitePush: false, askAgainDays: 30, autoScan: true, keepAfterSignOut: true }).length, 1);
  assert.deepEqual(biometricSignInIssues("Sweden", { enabled: true, maxAgeDays: null, askScreen: true, invitePush: false, askAgainDays: 30, autoScan: true, keepAfterSignOut: true }), []);
});

test("save dialog lines and the document written (only when not the default, or already stored)", () => {
  assert.deepEqual(biometricSignInLines({ enabled: true, maxAgeDays: null, askScreen: true, invitePush: false, askAgainDays: 30, autoScan: true, keepAfterSignOut: true }, { enabled: false, maxAgeDays: 30, askScreen: true, invitePush: false, askAgainDays: 30, autoScan: true, keepAfterSignOut: true }), ["Face ID sign-in: on → off", "Days without SMS: no limit → 30 days"]);
  const input = { tips: [], raiseSteps: [], driverBonus: { defaultLimit: 0, hardMax: 0 } };
  assert.equal(countryRulesOf("SE", "SEK", { ...input, biometricSignIn: { enabled: true, maxAgeDays: null, askScreen: true, invitePush: false, askAgainDays: 30, autoScan: true, keepAfterSignOut: true } }, null)["biometricSignIn"], undefined);
  assert.deepEqual(countryRulesOf("SE", "SEK", { ...input, biometricSignIn: { enabled: false, maxAgeDays: null, askScreen: true, invitePush: false, askAgainDays: 30, autoScan: true, keepAfterSignOut: true } }, null)["biometricSignIn"], { enabled: false, maxAgeDays: null, askScreen: true, invitePush: false, askAgainDays: 30, autoScan: true, keepAfterSignOut: true });
  assert.deepEqual(countryRulesOf("SE", "SEK", { ...input, biometricSignIn: { enabled: true, maxAgeDays: null, askScreen: true, invitePush: false, askAgainDays: 30, autoScan: true, keepAfterSignOut: true } }, { biometricSignIn: { enabled: false, maxAgeDays: null, askScreen: true, invitePush: false, askAgainDays: 30, autoScan: true, keepAfterSignOut: true } })["biometricSignIn"], { enabled: true, maxAgeDays: null, askScreen: true, invitePush: false, askAgainDays: 30, autoScan: true, keepAfterSignOut: true });
  assert.ok((COUNTRY_RULES_PANEL_KEYS as readonly string[]).includes("biometricSignIn"));
  assert.ok((COUNTRY_WIDE_FIELDS as readonly string[]).includes("biometricSignIn") && (PRICING_FIELDS as readonly string[]).includes("biometricSignIn"));
  assert.match(src("../pricing/CountryExtrasPanel.tsx"), /<BiometricSignInCard /);
});

test("revoke commands: live, reason, the contract's permissions and paths", async () => {
  for (const [id, permission] of [["admin.rider.biometricRevoke", C.biometricSignIn.permissions["revokeRider"]], ["admin.driver.biometricRevoke", C.biometricSignIn.permissions["revokeDriver"]]] as const) {
    assert.ok(LIVE_COMMANDS.has(id), `${id} is sent to the server`);
    const spec = commandById(id);
    assert.equal(spec?.permission, permission);
    assert.equal(spec?.reason, true);
  }
  assert.equal(BIOMETRIC_PERMISSIONS.rider.read, C.biometricSignIn.permissions["listRider"]);
  assert.equal(BIOMETRIC_PERMISSIONS.driver.read, C.biometricSignIn.permissions["listDriver"]);
  assert.equal(biometricDevicesPath("rider", "rdr 1"), "/admin/riders/rdr%201/biometric-devices");
  assert.equal(`GET ${biometricDevicesPath("driver", "{driverId}").replace("%7B", "{").replace("%7D", "}")}`, C.biometricSignIn.routes["listDriver"]);
  const posts: Array<{ path: string; body: unknown }> = [];
  const client = { baseUrl: "x", state: () => ({ accessToken: "a" }), admin: () => ({ adminId: "adm_1" }), subscribe: () => () => undefined, json: async () => ({ items: [] }), post: async (path: string, body: unknown) => { posts.push({ path, body }); return { revoked: 1, items: [] }; }, put: async () => ({}), del: async () => ({}) } as unknown as LiveClient;
  const api = createLiveAdminApi(client);
  const base = { before: "", after: "" };
  await api.command({ ...base, action: "admin.rider.biometricRevoke", targetId: "rdr_1", reason: " Lost phone ", value: { deviceId: "dev-1234567890abcdef" } });
  await api.command({ ...base, action: "admin.driver.biometricRevoke", targetId: "drv_1", reason: "Shared phone", value: { all: true } });
  assert.deepEqual(posts, [
    { path: "/admin/riders/rdr_1/biometric-devices/revoke", body: { deviceId: "dev-1234567890abcdef", reason: "Lost phone" } },
    { path: "/admin/drivers/drv_1/biometric-devices/revoke", body: { all: true, reason: "Shared phone" } },
  ]);
  await assert.rejects(api.command({ ...base, action: "admin.rider.biometricRevoke", targetId: "rdr_1", reason: " ", value: { all: true } }), (e: unknown) => e instanceof ApiError && e.reason === "reason_required");
  await assert.rejects(api.command({ ...base, action: "admin.rider.biometricRevoke", targetId: "rdr_1", reason: "Why", value: {} }), (e: unknown) => e instanceof ApiError && e.reason === "device_or_all");
  assert.equal(posts.length, 2);
});

test("the card is on both pages; the method line; every text in sv / fr / en", () => {
  assert.match(src("../pages/DriverDetailPage.tsx"), /<LiveBiometricDevices kind="driver"/);
  assert.match(src("../pages/RiderDetailPage.tsx"), /<LiveBiometricDevices kind="rider"/);
  assert.equal(biometricLine({ deviceId: "d", platform: "ios", kind: "face", createdAt: "", lastUsedAt: null, lastSmsAt: "" }), "iPhone · Face ID");
  assert.equal(biometricLine({ deviceId: "d", platform: "ios", kind: "fingerprint", createdAt: "", lastUsedAt: null, lastSmsAt: "" }), "iPhone · Touch ID");
  assert.equal(biometricLine({ deviceId: "d", platform: "android", kind: "fingerprint", createdAt: "", lastUsedAt: null, lastSmsAt: "" }), "Android · fingerprint");
  for (const key of Object.keys(enC78Biometric)) {
    assert.ok(key in en, key);
    assert.ok((sv as Record<string, string>)[key] && (sv as Record<string, string>)[key] !== key, `sv ${key}`);
    assert.ok((fr as Record<string, string>)[key] && (fr as Record<string, string>)[key] !== key, `fr ${key}`);
  }
  assert.equal((sv as Record<string, string>)["Face ID sign-in"], "Inloggning med Face ID");
});

// Revoke fix 1 (owner 2026-12-02; contract v0.18.195 biometricSignIn.adminRevokeHolds): the revoke confirmation tells the
// admin that the revoked phone cannot turn Face ID on again until an SMS sign-in. Fail-before: it only said the person
// stays signed in.
test("revoke fix 1: the revoke confirmation says Face ID stays off until an SMS sign-in (sv, fr, en)", () => {
  const C2 = JSON.parse(src("../../../contracts/contract.json")) as { biometricSignIn: { adminRevokeHolds: string } };
  assert.match(C2.biometricSignIn.adminRevokeHolds, /403 biometric_revoked/);
  const key = "The person stays signed in until the session ends, but that phone cannot turn Face ID on again until an SMS sign-in. Your reason is kept in the audit and is not shown to them.";
  assert.ok(key in enC78Biometric, "en key");
  assert.match(sv[key as keyof typeof sv] as string, /SMS/);
  assert.match(fr[key as keyof typeof fr] as string, /SMS/);
  assert.match(src("../live/biometricDevices.ts"), /cannot turn Face ID on again until an SMS sign-in/);
});

// v0.18.195 (owner 2026-12-02; contract biometricSignIn.setting / invitePush): the Face ID question screen on/off and
// the one-time push on/off per country with "Send now". Fail-before: neither setting existed, no command, no route.
test("askScreen + invitePush: defaults, save lines, the document written, the card", () => {
  const C3 = JSON.parse(src("../../../contracts/contract.json")) as { configDefaults: { biometricSignIn: Record<string, unknown> }; biometricSignIn: { routes: Record<string, string> } };
  assert.deepEqual(BIOMETRIC_SIGN_IN_DEFAULT, C3.configDefaults.biometricSignIn);
  assert.equal(BIOMETRIC_SIGN_IN_DEFAULT.askScreen, true);
  assert.equal(BIOMETRIC_SIGN_IN_DEFAULT.invitePush, false);
  assert.deepEqual(biometricSignInOf({ askScreen: false, invitePush: true }), { enabled: true, maxAgeDays: null, askScreen: false, invitePush: true, askAgainDays: 30, autoScan: true, keepAfterSignOut: true });
  assert.deepEqual(biometricSignInLines(BIOMETRIC_SIGN_IN_DEFAULT, { ...BIOMETRIC_SIGN_IN_DEFAULT, askScreen: false, invitePush: true }), ["Face ID question screen: on → off", "Face ID push to existing accounts: off → on"]);
  const input = { tips: [], raiseSteps: [], driverBonus: { defaultLimit: 0, hardMax: 0 } };
  assert.deepEqual(countryRulesOf("SE", "SEK", { ...input, biometricSignIn: { ...BIOMETRIC_SIGN_IN_DEFAULT, invitePush: true } }, null)["biometricSignIn"], { enabled: true, maxAgeDays: null, askScreen: true, invitePush: true, askAgainDays: 30, autoScan: true, keepAfterSignOut: true });
  const card = src("../pricing/BiometricSignInCard.tsx");
  assert.match(card, /biometric-ask-screen/);
  assert.match(card, /biometric-invite-push/);
  assert.match(card, /admin\.settings\.biometricInviteSend/);
  assert.equal(C3.biometricSignIn.routes["invitePushSend"], "POST /admin/biometric-invite/send");
});

test("Send now: a live command with settings.publish, posting { country }", async () => {
  assert.ok(LIVE_COMMANDS.has("admin.settings.biometricInviteSend"));
  assert.equal(commandById("admin.settings.biometricInviteSend")?.permission, "settings.publish");
  const posts: Array<{ path: string; body: unknown }> = [];
  const client = { baseUrl: "x", state: () => ({ accessToken: "a" }), admin: () => ({ adminId: "adm_1" }), subscribe: () => () => undefined, json: async () => ({}), post: async (path: string, body: unknown) => { posts.push({ path, body }); return { sent: 3, quietHours: 1, already: 2 }; }, put: async () => ({}), del: async () => ({}) } as unknown as LiveClient;
  const api = createLiveAdminApi(client);
  const result = await api.command({ before: "", after: "", action: "admin.settings.biometricInviteSend", targetId: "SE", reason: "", value: { country: "SE" } });
  assert.deepEqual(posts, [{ path: "/admin/biometric-invite/send", body: { country: "SE" } }]);
  assert.match(result.message, /3/);
});

// Owner 2026-12-02 answer 3 (contract biometricSignIn.apps.askAgain / setting): "Ställ in senare" asks once more after
// askAgainDays, an admin setting (default 30, 7-180). Fail-before: no askAgainDays anywhere in the admin.
test("askAgainDays: default 30, 7-180, save line, the document written, the card, the setting info", () => {
  assert.equal(BIOMETRIC_SIGN_IN_DEFAULT.askAgainDays, 30);
  assert.deepEqual(BIOMETRIC_ASK_AGAIN, { min: 7, max: 180 });
  assert.equal(biometricSignInOf({ askAgainDays: 90 }).askAgainDays, 90);
  assert.equal(biometricSignInOf({ askAgainDays: 500 }).askAgainDays, 30);
  assert.equal(biometricSignInIssues("Sweden", { ...BIOMETRIC_SIGN_IN_DEFAULT, askAgainDays: 6 }).length, 1);
  assert.equal(biometricSignInIssues("Sweden", { ...BIOMETRIC_SIGN_IN_DEFAULT, askAgainDays: 180 }).length, 0);
  assert.deepEqual(biometricSignInLines(BIOMETRIC_SIGN_IN_DEFAULT, { ...BIOMETRIC_SIGN_IN_DEFAULT, askAgainDays: 60 }), ["Ask again after: 30 days → 60 days"]);
  const input = { tips: [], raiseSteps: [], driverBonus: { defaultLimit: 0, hardMax: 0 } };
  assert.deepEqual(countryRulesOf("SE", "SEK", { ...input, biometricSignIn: { ...BIOMETRIC_SIGN_IN_DEFAULT, askAgainDays: 60 } }, null)["biometricSignIn"], { enabled: true, maxAgeDays: null, askScreen: true, invitePush: false, askAgainDays: 60, autoScan: true, keepAfterSignOut: true });
  const card = src("../pricing/BiometricSignInCard.tsx");
  assert.match(card, /biometric-ask-again-days/);
  assert.match(card, /tips\.biometricSignIn\.askAgainDays/);
  assert.match(src("../ui/settingInfo/tips.ts"), /"tips\.biometricSignIn\.askAgainDays"/);
});

// Owner 2026-12-02 "Yes, automatic" (contract biometricSignIn.apps.autoScan): "Start Face ID automatically", default on.
// Fable review 2026-12-02: the push texts say that Send now again reaches those skipped in quiet hours (no morning send).
test("autoScan switch + the push texts", () => {
  assert.equal(BIOMETRIC_SIGN_IN_DEFAULT.autoScan, true);
  assert.equal(biometricSignInOf({ autoScan: false }).autoScan, false);
  assert.deepEqual(biometricSignInLines(BIOMETRIC_SIGN_IN_DEFAULT, { ...BIOMETRIC_SIGN_IN_DEFAULT, autoScan: false }), ["Start Face ID automatically: on → off"]);
  const input = { tips: [], raiseSteps: [], driverBonus: { defaultLimit: 0, hardMax: 0 } };
  assert.equal((countryRulesOf("SE", "SEK", { ...input, biometricSignIn: { ...BIOMETRIC_SIGN_IN_DEFAULT, autoScan: false } }, null)["biometricSignIn"] as { autoScan: boolean }).autoScan, false);
  const card = src("../pricing/BiometricSignInCard.tsx");
  assert.match(card, /biometric-auto-scan/);
  assert.match(src("../ui/settingInfo/tips.ts"), /"tips\.biometricSignIn\.autoScan"/);
  for (const file of ["../pricing/BiometricSignInCard.tsx", "../live/liveAdminApi.ts", "../ui/settingInfo/tips.ts"]) {
    assert.doesNotMatch(src(file), /wait for the morning|at the next send/);
  }
  assert.match(src("../pricing/BiometricSignInCard.tsx"), /press Send now again/);
});

// Fable round 3 (item 38): the admin's Face ID texts say that an admin sign-out also ends Face ID on that phone, and
// the question-screen info says Ställ in senare asks once more.
test("round 3 texts", () => {
  const card = src("../live/LiveBiometricDevices.tsx");
  assert.match(card, /Signing a person out also turns Face ID off on their phones/);
  assert.match(src("../ui/settingInfo/tips.ts"), /once more after Ask again after \(days\)/);
  for (const lang of [en, fr, sv]) assert.ok(Object.keys(lang).length > 0);
});

// Fable round 4 (item 4): Send now is disabled while Face ID sign-in is off too, and its tooltip says why.
test("Send now tooltip covers Face ID off", () => {
  const card = src("../pricing/BiometricSignInCard.tsx");
  assert.match(card, /Turn Face ID sign-in on and save first\./);
  assert.match(card, /!saved\.enabled \? tr\("Turn Face ID sign-in on and save first\."\)/);
});

// v0.18.199 (owner 2026-12-03 "Keep Face ID after logout"; contract biometricSignIn.keepAfterSignOut): the switch
// "Keep Face ID after logging out" in the Face ID card, default on, saved with the country rules (reason + audit).
test("v0.18.199 keepAfterSignOut switch: default on, read, saved, texts sv / fr / en", () => {
  assert.equal(BIOMETRIC_SIGN_IN_DEFAULT.keepAfterSignOut, true);
  assert.equal(biometricSignInOf(undefined).keepAfterSignOut, true);
  assert.equal(biometricSignInOf({ keepAfterSignOut: false }).keepAfterSignOut, false);
  assert.equal(biometricSignInOf({ keepAfterSignOut: "no" }).keepAfterSignOut, true);
  assert.deepEqual(biometricSignInLines(BIOMETRIC_SIGN_IN_DEFAULT, { ...BIOMETRIC_SIGN_IN_DEFAULT, keepAfterSignOut: false }), ["Keep Face ID after logging out: on → off"]);
  const input = { tips: [], raiseSteps: [], driverBonus: { defaultLimit: 0, hardMax: 0 } };
  assert.equal((countryRulesOf("SE", "SEK", { ...input, biometricSignIn: { ...BIOMETRIC_SIGN_IN_DEFAULT, keepAfterSignOut: false } }, null)["biometricSignIn"] as { keepAfterSignOut: boolean }).keepAfterSignOut, false);
  assert.equal(countryRulesOf("SE", "SEK", { ...input, biometricSignIn: { ...BIOMETRIC_SIGN_IN_DEFAULT } }, null)["biometricSignIn"], undefined);
  assert.match(src("../pricing/BiometricSignInCard.tsx"), /data-testid="biometric-keep-after-sign-out"/);
  assert.match(src("../ui/settingInfo/tips.ts"), /"tips\.biometricSignIn\.keepAfterSignOut"/);
  const key = "Keep Face ID after logging out";
  assert.equal(enC78Biometric[key], key);
  assert.equal((sv as Record<string, string>)[key], "Behåll Face ID efter utloggning");
  assert.equal((fr as Record<string, string>)[key], "Garder Face ID après la déconnexion");
  assert.equal((en as Record<string, string>)[key], key);
});
