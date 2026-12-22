import assert from "node:assert/strict";
import test from "node:test";
import { ApiError } from "../api/httpClient.ts";
import { en } from "../i18n/en.ts";
import { fr } from "../i18n/fr.ts";
import { sv } from "../i18n/sv.ts";
import { REVIEW_REASONS, checkBody, didNotPass, driverReview, failureKind, menuShows, readReviews, readSettings, reviewReasonText, settingFor, switchState, type IdentityReview, type IdentitySetting } from "./identityCheck.ts";

/** Job 33 (server note identity-check.md): the pure parts of the "Virtual session (identity check)" switch and its list. */
const setting = (patch: Partial<IdentitySetting> = {}): IdentitySetting => ({ country: "SE", enabled: false, providerConnected: true, updatedAt: null, updatedBy: null, ...patch });
const review = (driverId: string, patch: Partial<IdentityReview> = {}): IdentityReview => ({ sessionId: `idv_${driverId}`, driverId, country: "SE", reason: "scan_ready", at: "2026-12-20T10:00:00Z", ...patch });
/** A client that answers pages in turn and keeps the paths asked. */
const pages = (answers: unknown[]) => {
  const paths: string[] = [];
  return { paths, client: { json: async (path: string) => { paths.push(path); const next = answers.shift(); if (next instanceof Error) throw next; return next; } } as never };
};

test("the switch: OFF can be turned on only with a provider; ON can always be turned off", () => {
  assert.deepEqual(switchState(setting()), { canSwitch: true, note: null });
  assert.deepEqual(switchState(setting({ providerConnected: false })), { canSwitch: false, note: "no_provider" });
  assert.deepEqual(switchState(setting({ enabled: true })), { canSwitch: true, note: null });
  assert.deepEqual(switchState(setting({ enabled: true, providerConnected: false })), { canSwitch: true, note: "on_without_provider" });
});

test("the setting of the country at the top, or null: never an invented OFF", async () => {
  const items = [setting(), setting({ country: "FR", enabled: true })];
  assert.equal(settingFor(items, "FR")?.enabled, true);
  assert.equal(settingFor(items, "TN"), null);
  assert.deepEqual(await readSettings(pages([{ items }]).client), items);
  await assert.rejects(readSettings(pages([{}]).client), "an answer without a list is an error, not an empty list");
});

test("what a failure means: an older server, off in every country, or a real error", () => {
  assert.equal(failureKind(new ApiError(404, "No route")), "older_server");
  assert.equal(failureKind(new ApiError(404, "x", { reason: "country_not_found" })), "error");
  assert.equal(failureKind(new ApiError(403, "x", { reason: "identity_check_off" })), "off");
  assert.equal(failureKind(new ApiError(403, "x", { reason: "missing_permission" })), "error");
  assert.equal(failureKind(new ApiError(503, "x")), "error");
  assert.equal(failureKind(new Error("x")), "error");
});

test("the list: one page asks the limit and the cursor; a wrong answer is an error, not an empty list", async () => {
  const fake = pages([{ items: [review("D1")], nextCursor: "a b" }, { items: [], nextCursor: null }]);
  assert.deepEqual(await readReviews(fake.client, null), { items: [review("D1")], nextCursor: "a b" });
  await readReviews(fake.client, "a b");
  assert.deepEqual(fake.paths, ["/admin/identity/reviews?limit=50", "/admin/identity/reviews?limit=50&cursor=a+b"]);
  await assert.rejects(readReviews(pages([{}]).client, null));
});

test("one driver's waiting check: looked for on every page; off or an older server means none", async () => {
  const fake = pages([{ items: [review("D1")], nextCursor: "n1" }, { items: [review("D2", { reason: "no_attestation" })], nextCursor: "n2" }]);
  assert.equal((await driverReview(fake.client, "D2"))?.reason, "no_attestation");
  assert.equal(fake.paths.length, 2, "stops when found");
  assert.equal(await driverReview(pages([{ items: [review("D1")], nextCursor: null }]).client, "D9"), null);
  assert.equal(await driverReview(pages([new ApiError(404, "No route")]).client, "D1"), null);
  assert.equal(await driverReview(pages([new ApiError(403, "x", { reason: "identity_check_off" })]).client, "D1"), null);
  await assert.rejects(driverReview(pages([new ApiError(503, "x")]).client, "D1"));
});

test("staff's answer: approved, or rejected with a note", () => {
  assert.deepEqual(checkBody("approved", ""), { decision: "approved" });
  assert.deepEqual(checkBody("approved", " Looks right "), { decision: "approved", note: "Looks right" });
  assert.deepEqual(checkBody("rejected", "Other face"), { decision: "rejected", note: "Other face" });
});

test("the three reasons have words in English, Swedish and French; an unknown one shows its code", () => {
  for (const reason of REVIEW_REASONS) {
    const key = reviewReasonText(reason);
    assert.notEqual(key, reason);
    for (const dict of [en, sv, fr] as Record<string, string>[]) assert.ok(dict[key]?.trim(), `${reason}: ${key}`);
    assert.notEqual((sv as Record<string, string>)[key], key);
    assert.notEqual((fr as Record<string, string>)[key], key);
  }
  assert.equal(reviewReasonText("something_new"), "something_new");
});

test("only a check that did not pass is warned about before Approve", () => {
  assert.equal(didNotPass("three_failures"), true);
  assert.equal(didNotPass("no_attestation"), true);
  assert.equal(didNotPass("scan_ready"), false);
});

test("the menu item shows only once the server has a list: not while off, on an older server or still asking", () => {
  assert.equal(menuShows({ answered: true, error: null }), true);
  assert.equal(menuShows({ answered: false, error: null }), false);
  assert.equal(menuShows({ answered: false, error: new ApiError(404, "No route") }), false);
  assert.equal(menuShows({ answered: false, error: new ApiError(403, "x", { reason: "identity_check_off" }) }), false);
  assert.equal(menuShows({ answered: false, error: new Error("network") }), true);
  // Turned off since the last answer: the newest answer counts.
  assert.equal(menuShows({ answered: true, error: new ApiError(404, "No route") }), false);
});
