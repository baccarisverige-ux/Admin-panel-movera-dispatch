import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { CHAT_DEFAULTS, QUICK_REPLY_OPTIONAL, optionalQuickReplies, chatSettingsIssues } from "../config/chatSettings.ts";

/**
 * Contract v0.18.265 (leading 2026-12-24 02:31, N5's question 1): the optional driver quick reply here_outside. The admin
 * may add it to a country's driver list; it is never in the default lists, so nothing changes until an admin adds it.
 */
const C = JSON.parse(readFileSync(new URL("../../../contracts/contract.json", import.meta.url), "utf8"));
const src = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");

test("v0.18.265: the admin's optional quick replies are chat.quickReplies.optional of the contract copy", () => {
  const { driver, rider } = C.chat.quickReplies.optional;
  assert.deepEqual(QUICK_REPLY_OPTIONAL, { driver, rider });
  assert.deepEqual(QUICK_REPLY_OPTIONAL.driver.map((item) => item.id), ["here_outside"]);
  // Not in the defaults: an app shows it only when an admin added it to the list.
  for (const side of ["driver", "rider"] as const) assert.ok(CHAT_DEFAULTS.quickReplies[side].every((item) => item.id !== "here_outside"));
});

test("v0.18.265: offered while the list lacks it and has room; once added it is an ordinary, valid entry", () => {
  const list = CHAT_DEFAULTS.quickReplies.driver;
  assert.deepEqual(optionalQuickReplies("driver", list).map((item) => item.id), ["here_outside"]);
  assert.deepEqual(optionalQuickReplies("rider", CHAT_DEFAULTS.quickReplies.rider), []);
  const added = [...list, ...optionalQuickReplies("driver", list)];
  assert.deepEqual(optionalQuickReplies("driver", added), []);
  assert.deepEqual(chatSettingsIssues("Sweden", { ...CHAT_DEFAULTS, quickReplies: { ...CHAT_DEFAULTS.quickReplies, driver: added } }), []);
  const full = Array.from({ length: 8 }, (_, i) => ({ id: `r_${i}`, text: { sv: "a", fr: "a", en: "a" } }));
  assert.deepEqual(optionalQuickReplies("driver", full), []);
  // A copy: editing the added entry never changes the offered one.
  added[added.length - 1]!.text.en = "changed";
  assert.equal(QUICK_REPLY_OPTIONAL.driver[0]!.text.en, "I'm here, outside");
});

test("v0.18.265: the Chat card has an add button per optional entry, inside the side's list", () => {
  const card = src("../pricing/ChatSettingsCard.tsx");
  assert.match(card, /optionalQuickReplies\(side, list\)/);
  assert.match(card, /data-testid=\{`chat-qr-add-\$\{side\}-\$\{item\.id\}`\}/);
});
