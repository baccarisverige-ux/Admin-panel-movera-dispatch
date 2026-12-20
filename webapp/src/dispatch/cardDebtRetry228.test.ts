import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { appConfigState, driverAppConfig, riderAppConfig } from "../config/appConfigs.ts";
import { OWNED, dispatchDocumentOf, dispatchOwnedFor, patchChanged, rulesOfDispatch, type Doc } from "../live/configDocs.ts";
import { zoneDefault } from "./rules.ts";
import { changeLines, copyParts } from "./rules/changes.ts";
import { CARD_DEBT_RETRY_DEFAULTS, clampTries } from "./cardDebtRetry.ts";
import contract from "../../../contracts/contract.json" with { type: "json" };
import { en } from "../i18n/en.ts";
import { fr } from "../i18n/fr.ts";
import { sv } from "../i18n/sv.ts";

/**
 * v0.18.228 (contract.json#debtWallet.settings; owner W1-W2 2026-12-15; P3 step 7): Dispatch › Rides & stops "Card
 * debt tries" per zone (on, tries per day 1-3, max tries 1-8), published as the rider document's cardDebtRetry (never
 * the driver's), read back, named in the change list, copied with Rides & stops; the Payments › card money page shows
 * the debts' tries, negative balances and the dispute pause (finance.edit). Fails before 0.18.228.
 */
const NOW = "2026-12-16T08:00:00Z";
const CARD_UI = readFileSync(new URL("./CardDebtRetryCard.tsx", import.meta.url), "utf8");
const ZONE_TAB = readFileSync(new URL("./ZoneSettings.tsx", import.meta.url), "utf8");
const DEBTS_UI = readFileSync(new URL("../live/CardDebts.tsx", import.meta.url), "utf8");
const MONEY_UI = readFileSync(new URL("../live/LiveCardMoney.tsx", import.meta.url), "utf8");
const DEF = (contract as unknown as { configDefaults: { cardDebtRetry: unknown } }).configDefaults.cardDebtRetry;

test("defaults are the contract's (on, 1 a day, 8 tries); typed numbers kept in range", () => {
  assert.deepEqual(DEF, { enabled: true, triesPerDay: 1, maxTries: 8 });
  assert.deepEqual(CARD_DEBT_RETRY_DEFAULTS, DEF);
  assert.equal(clampTries(5, 1, 3, 1), 3);
  assert.equal(clampTries(0, 1, 8, 8), 1);
  assert.equal(clampTries(Number.NaN, 1, 8, 8), 8);
  assert.equal(clampTries(2.4, 1, 3, 1), 2);
});

test("publish: the rider document carries cardDebtRetry, the driver document never; read back; change lines name it", () => {
  assert.ok(OWNED.dispatch.rider.includes("cardDebtRetry"));
  assert.ok(!OWNED.dispatch.driver.includes("cardDebtRetry"));
  assert.ok(!dispatchOwnedFor(false).rider.includes("cardDebtRetry"), "not written when the rider document could not be read");
  assert.ok(dispatchOwnedFor(true).rider.includes("cardDebtRetry"));
  const zone = zoneDefault("Z001");
  const changed = { ...zone, cardDebtRetry: { enabled: false, triesPerDay: 2, maxTries: 5 } };
  const before = riderAppConfig("Z001", appConfigState({ now: NOW })) as unknown as Doc;
  const after = riderAppConfig("Z001", appConfigState({ now: NOW, dispatch: { live: { Z001: changed } } } as never)) as unknown as Doc;
  assert.equal(before["cardDebtRetry"], undefined, "never set = not sent: the server reads the defaults (older zones' documents unchanged)");
  const set = riderAppConfig("Z001", appConfigState({ now: NOW, dispatch: { live: { Z001: { ...zone, cardDebtRetry: { enabled: true, triesPerDay: 9, maxTries: 8 } } } } } as never)) as unknown as Doc;
  assert.deepEqual(set["cardDebtRetry"], { enabled: true, triesPerDay: 1, maxTries: 8 }, "a bad value is sent as the default");
  assert.deepEqual(patchChanged({ zoneId: "Z001" }, before, after, OWNED.dispatch.rider)["cardDebtRetry"], { enabled: false, triesPerDay: 2, maxTries: 5 });
  const driver = driverAppConfig("Z001", appConfigState({ now: NOW, dispatch: { live: { Z001: changed } } } as never)) as unknown as Doc;
  assert.equal(driver["cardDebtRetry"], undefined, "DriverAppConfig has no such field");
  const doc = dispatchDocumentOf(zone, "Z001", null);
  assert.deepEqual(rulesOfDispatch(doc, null, zone, { cardDebtRetry: { enabled: false, triesPerDay: 3, maxTries: 2 } }).cardDebtRetry, { enabled: false, triesPerDay: 3, maxTries: 2 });
  assert.deepEqual(rulesOfDispatch(doc, null, zone, { cardDebtRetry: { triesPerDay: 9 } }).cardDebtRetry, { enabled: true, triesPerDay: 1, maxTries: 8 }, "bad value = default, as the server");
  assert.equal(rulesOfDispatch(doc, null, zone, {}).cardDebtRetry, undefined, "never saved = not set");
  const lines = changeLines({ ...zone, cardDebtRetry: CARD_DEBT_RETRY_DEFAULTS }, changed);
  for (const label of ["Card debt: daily tries on the card", "Card debt: tries per day", "Card debt: max tries"]) assert.ok(lines.some((l) => l.startsWith(label)), lines.join(" | "));
  assert.deepEqual(copyParts(changed, zone, ["rides"]).cardDebtRetry, changed.cardDebtRetry, "copied with Rides & stops");
  assert.equal(copyParts(changed, zone, ["radar"]).cardDebtRetry, undefined);
});

test("the card is on Rides & stops next to Card & Apple Pay, translated", () => {
  assert.ok(ZONE_TAB.includes("<CardDebtRetryCard zone={zone}"));
  for (const key of ["Card debt tries", "Try the card once a day", "Tries per day", "Max tries", "A card ride the card could not pay in full is tried again on the same card, off-session. After the max tries the rider pays it with Pay now or the next card ride. Movera credit always pays it first. It never blocks booking."]) {
    assert.ok(CARD_UI.includes(`tr("${key}"`), key);
    assert.ok(key in en && key in sv && key in fr, `${key} translated`);
  }
});

test("card money page: the debts with tries, negative balances and the dispute pause (finance.edit), translated", () => {
  assert.ok(MONEY_UI.includes("<CardDebts old={"), "one mount: the new view, the older table for an older server");
  assert.ok(DEBTS_UI.includes('can("finance.edit")'));
  assert.ok(DEBTS_UI.includes("disputeAttempt(") && DEBTS_UI.includes('data-command="admin.server.cardDebtDispute"'));
  assert.ok(DEBTS_UI.includes('data-testid="card-negative-balances"') && DEBTS_UI.includes('data-testid="card-debt-tries"'));
  for (const key of ["Negative balances", "Shown balance", "Pause (disputed)", "Resume", "Why? (3 to 500 characters)", "Open: daily tries running", "Waiting: next ride or Pay now", "Disputed: paused", "Max tries used", "The bank asks the rider", "Card stopped: {0}", "{0} of {1}", "Daily", "Next ride", "Pay now", "Bank asks the rider", "Write a reason (3 to 500 characters).", "A payment is being made right now. Try again in a moment.", "This debt is already closed (paid, waived or written off).", "This debt was not found (or it is in a zone you do not cover).", "Your role cannot do this.", "Debt paused.", "Debt resumed."]) {
    assert.ok(key in en && key in sv && key in fr, `${key} translated`);
  }
});
