import assert from "node:assert/strict";
import test from "node:test";
import { ApiError } from "../api/httpClient.ts";
import { en } from "../i18n/en.ts";
import { fr } from "../i18n/fr.ts";
import { sv } from "../i18n/sv.ts";
import { errorText } from "./format.ts";

/** Rule 0 (auditor 2026-12-22): the support release's refusals in the admin's language, known by their reason. */
const SERVER = "The server's own English words";
const refusal = (status: number, reason: string, details: string[] = []) => new ApiError(status, SERVER, { code: status === 403 ? "forbidden" : "invalid_request", reason, details });

test("the support refusals have our words in three languages", () => {
  for (const [status, reason, details] of [[400, "auto_message_invalid", ["message:m1"]], [400, "auto_message_invalid", ["autoMessages"]], [400, "auto_message_name_not_allowed", ["message:m1"]], [403, "super_admin_only", []]] as [number, string, string[]][]) {
    const text = errorText(refusal(status, reason, details));
    assert.ok(!text.includes(SERVER), reason);
    assert.notEqual(text, "Your role cannot do that.", reason);
    for (const [language, dictionary] of Object.entries({ en, sv, fr } as unknown as Record<string, Record<string, string>>)) {
      assert.ok(dictionary[text]?.trim(), `${language}: ${text}`);
      if (language !== "en") assert.notEqual(dictionary[text], text, language);
    }
  }
});

test("another 403 and another reason stay as they were", () => {
  assert.equal(errorText(refusal(403, "another_reason")), "Your role cannot do that.");
  assert.equal(errorText(refusal(400, "a_new_reason")), SERVER);
});
