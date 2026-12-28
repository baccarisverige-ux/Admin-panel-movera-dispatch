import assert from "node:assert/strict";
import test from "node:test";
import { ApiError } from "../api/httpClient.ts";
import { registerDictionary, setLanguage, tr } from "../i18n/core.ts";
import { fr } from "../i18n/fr.ts";
import { sv } from "../i18n/sv.ts";
import * as bh from "./bankHold.ts";
import type { LiveClient } from "./session.ts";

/**
 * R10 (contract v0.18.301, payoutHold.bankChange.whoMayShorten / freshCode): the pause after a bank change is made
 * shorter, or ended early, by a Super admin with a fresh code and a reason; longer goes as before, without a code.
 */
function fakeClient(answer: unknown = null) {
  const calls: Array<{ path: string; body?: unknown }> = [];
  const send = async (path: string, body?: unknown) => { calls.push({ path, body }); return answer; };
  return { client: { put: send, post: send } as unknown as LiveClient, calls };
}

test("Release early sends the reason and the code (the app's or a recovery code); without a code nothing is sent", async () => {
  const { client, calls } = fakeClient();
  await bh.releaseBankHold(client, "drv_1", " driver called ", "123 456");
  await bh.releaseBankHold(client, "drv_1", "driver called", "ABCDE-FGHJK");
  assert.deepEqual(calls.map((c) => c.body), [{ reason: "driver called", totpCode: "123456" }, { reason: "driver called", recoveryCode: "ABCDE-FGHJK" }]);
  for (const code of ["", "123", "ABC"]) await assert.rejects(bh.releaseBankHold(client, "drv_1", "driver called", code));
  await assert.rejects(bh.releaseBankHold(client, "drv_1", "x", "123456"));
  assert.equal(calls.length, 2);
});

test("the hours: shorter sends the code and needs one; the same or longer sends none", async () => {
  const { client, calls } = fakeClient({ hours: 24, updatedAt: "2026-12-25T10:00:00Z" });
  await bh.saveBankHoldSetting(client, { hours: 24, now: 72, reason: "shorter", code: "123456" });
  await bh.saveBankHoldSetting(client, { hours: 0, now: 72, reason: "off for now", code: "ABCDE-FGHJK" });
  await bh.saveBankHoldSetting(client, { hours: 72, now: 72, reason: "the same", code: "" });
  await bh.saveBankHoldSetting(client, { hours: 100, now: 72, reason: "longer", code: "" });
  assert.deepEqual(calls.map((c) => c.body), [
    { hours: 24, reason: "shorter", totpCode: "123456" },
    { hours: 0, reason: "off for now", recoveryCode: "ABCDE-FGHJK" },
    { hours: 72, reason: "the same" },
    { hours: 100, reason: "longer" },
  ]);
  await assert.rejects(bh.saveBankHoldSetting(client, { hours: 71, now: 72, reason: "shorter", code: "" }));
  assert.equal(calls.length, 4);
});

test("the server's refusals in the panel's own words, in en / sv / fr, never the server's English", () => {
  registerDictionary("sv", sv);
  registerDictionary("fr", fr);
  const words = { super_admin_only: "Only the Super admin can change this.", invalid_totp_code: "That code is not right. Wait for a new code and try again.", totp_not_enrolled: "Set up two-step sign-in for your own account first." } as const;
  try {
    for (const lang of ["en", "sv", "fr"] as const) {
      setLanguage(lang);
      for (const [reason, text] of Object.entries(words)) {
        const said = bh.bankHoldErrorText(new ApiError(403, "Server English", { code: "forbidden", reason }));
        assert.equal(said, tr(text as (typeof words)[keyof typeof words]), `${lang} ${reason}`);
        if (lang !== "en") assert.notEqual(said, text);
      }
      const locked = bh.bankHoldErrorText(new ApiError(429, "Server English", { code: "rate_limited", reason: "sign_in_locked", retryAfterSeconds: 600 }));
      assert.equal(locked, tr("Too many attempts. Wait {0} s.", [600]));
      assert.equal(bh.bankHoldErrorText(new ApiError(403, "Server English", { code: "forbidden", reason: "missing_permission" })), tr("Your role cannot do that."));
    }
  } finally {
    setLanguage("en");
  }
});
