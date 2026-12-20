import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import contract from "../../../contracts/contract.json" with { type: "json" };
import { countryRulesOf } from "../live/configDocs.ts";
import { enC95PayInTheApp } from "../i18n/en/c95-pay-in-the-app.ts";
import { svC95PayInTheApp } from "../i18n/sv/c95-pay-in-the-app.ts";
import { frC95PayInTheApp } from "../i18n/fr/c95-pay-in-the-app.ts";
import { SETTING_INFO } from "../ui/settingInfoTexts.ts";
import {
  APP_METHODS,
  APP_METHOD_LABEL,
  APPROVE_WAIT,
  appMethodName,
  APP_REFUSAL_TEXT,
  appMethodRefusalText,
  appStatusOf,
  appSwitchesOf,
  approveWaitOf,
  lockOf,
  waitAsMinutes,
  waitProblem,
  withAppPaymentMethods,
} from "./appPaymentMethods.ts";

/**
 * v0.18.229 P2 step K3 (contract.json#appPaymentMethods; owner order 2026-12-16): Settings › Pay in the app. Three
 * country switches (Klarna, Revolut Pay, Link), default OFF, each locked with its true reason from the server's
 * appPaymentMethodsStatus (or the contract when the server does not say), and the approval wait (seconds, 30-600,
 * default 120). Fails on the base branch (e5cf3569): no config/appPaymentMethods.ts, no i18n area, no info texts.
 */
const A = (contract as unknown as { appPaymentMethods: { methods: string[]; support: Record<string, Record<string, string[]>>; ready: Record<string, Record<string, boolean>>; approveWait: { min: number; max: number; default: number }; errorTexts: Record<string, Record<"en" | "sv" | "fr", string>> } }).appPaymentMethods;

test("the three methods, their names and the wait range come from the contract", () => {
  assert.deepEqual([...APP_METHODS], A.methods);
  assert.deepEqual(APP_METHOD_LABEL, { klarna: "Klarna", revolut_pay: "Revolut Pay", link: "Link" });
  assert.deepEqual(APPROVE_WAIT, { min: 30, max: 600, default: 120 });
  // The admin reads the real id: its name on trip views (dashboard live trip, driver income).
  assert.deepEqual(["klarna", "revolut_pay", "link", "card", null].map(appMethodName), ["Klarna", "Revolut Pay", "Link", null, null]);
  for (const f of ["../dashboard/liveTrip.ts"]) assert.match(readFileSync(new URL(f, import.meta.url), "utf8"), /klarna: "Klarna", revolut_pay: "Revolut Pay", link: "Link"/);
});

test("status: the server's appPaymentMethodsStatus when it is whole, else the contract (all not ready in v0.18.229)", () => {
  assert.deepEqual(appStatusOf(undefined, "SE"), { klarna: { supported: true, ready: false }, revolut_pay: { supported: false, ready: false }, link: { supported: true, ready: false } });
  assert.deepEqual(appStatusOf(null, "FR").revolut_pay, { supported: true, ready: false });
  assert.deepEqual(appStatusOf(undefined, "TN"), { klarna: { supported: false, ready: false }, revolut_pay: { supported: false, ready: false }, link: { supported: false, ready: false } });
  const server = { klarna: { supported: true, ready: true }, revolut_pay: { supported: false, ready: false }, link: { supported: true, ready: false } };
  assert.deepEqual(appStatusOf(server, "SE"), server);
  // A broken answer (a method missing, a value not boolean) is not trusted: the contract decides.
  assert.deepEqual(appStatusOf({ klarna: { supported: true, ready: "yes" } }, "SE").klarna, { supported: true, ready: false });
});

test("lock: not offered here first, then not ready; a ready method is not locked", () => {
  assert.equal(lockOf({ supported: false, ready: false }), "not_supported");
  assert.equal(lockOf({ supported: true, ready: false }), "not_ready");
  assert.equal(lockOf({ supported: true, ready: true }), null);
  // Shipped state: every method of every country is locked.
  for (const country of ["SE", "FR", "TN"]) for (const m of APP_METHODS) assert.notEqual(lockOf(appStatusOf(undefined, country)[m]), null, `${country} ${m}`);
});

test("reading a country document: missing = OFF and 120 s; only exactly true is ON; a bad stored wait reads as 120", () => {
  assert.deepEqual(appSwitchesOf(undefined), { klarna: false, revolut_pay: false, link: false });
  assert.deepEqual(appSwitchesOf({ appPaymentMethods: { klarna: { enabled: true }, link: { enabled: "true" } } }), { klarna: true, revolut_pay: false, link: false });
  assert.equal(approveWaitOf(undefined), 120);
  assert.equal(approveWaitOf({ appPaymentMethods: { approveWaitSeconds: 90 } }), 90);
  for (const bad of [29, 601, 45.5, "120", null]) assert.equal(approveWaitOf({ appPaymentMethods: { approveWaitSeconds: bad } }), 120, String(bad));
});

test("the wait field: a whole number of seconds from 30 to 600 (the server's own rule and text)", () => {
  for (const ok of [30, 120, 600, "45"]) assert.equal(waitProblem(ok), null, String(ok));
  for (const bad of [29, 601, 45.5, "", "abc", "1,5"]) assert.equal(waitProblem(bad), A.errorTexts["approve_wait_out_of_range"]!.en, String(bad));
  assert.deepEqual([30, 60, 90, 120, 600].map(waitAsMinutes), ["30 s", "1 min", "1 min 30 s", "2 min", "10 min"]);
});

test("saving: only appPaymentMethods changes; every other field and any unknown key inside the block is kept", () => {
  const doc = { country: "SE", tips: [1], riderFeeStripe: { enabled: true }, appPaymentMethods: { klarna: { enabled: false }, future: 1 } };
  assert.deepEqual(withAppPaymentMethods(doc, { approveWaitSeconds: 90 }), { country: "SE", tips: [1], riderFeeStripe: { enabled: true }, appPaymentMethods: { klarna: { enabled: false }, future: 1, approveWaitSeconds: 90 } });
  assert.deepEqual(withAppPaymentMethods({ country: "FR" }, { switches: { revolut_pay: true } }), { country: "FR", appPaymentMethods: { revolut_pay: { enabled: true } } });
  assert.equal((doc.appPaymentMethods as Record<string, unknown>)["approveWaitSeconds"], undefined, "the input is not changed");
});

test("a Tips & limits save of the Standard keeps the stored appPaymentMethods (countryRulesOf keeps unknown keys)", () => {
  const base = { country: "SE", currency: "SEK", appPaymentMethods: { klarna: { enabled: false }, approveWaitSeconds: 90 } };
  const saved = countryRulesOf("SE", "SEK", { tips: [10], raiseSteps: [20], driverBonus: { defaultLimit: 200, hardMax: 1000 } }, base, { standard: true });
  assert.deepEqual(saved["appPaymentMethods"], base.appPaymentMethods);
});

test("the server's four refusals read with the contract's texts (en / sv / fr); anything else is not ours", () => {
  for (const [reason, texts] of Object.entries(A.errorTexts)) {
    assert.equal(APP_REFUSAL_TEXT[reason], texts.en, reason);
    assert.equal(appMethodRefusalText({ reason }), texts.en, reason);
    assert.equal(svC95PayInTheApp[texts.en as keyof typeof enC95PayInTheApp], texts.sv, `sv ${reason}`);
    assert.equal(frC95PayInTheApp[texts.en as keyof typeof enC95PayInTheApp], texts.fr, `fr ${reason}`);
  }
  assert.equal(appMethodRefusalText({ reason: "version_mismatch" }), null);
  assert.equal(appMethodRefusalText(new Error("x")), null);
});

test("i18n area c95: the same keys in en, sv and fr, every value written", () => {
  const keys = Object.keys(enC95PayInTheApp).sort();
  assert.deepEqual(Object.keys(svC95PayInTheApp).sort(), keys);
  assert.deepEqual(Object.keys(frC95PayInTheApp).sort(), keys);
  for (const key of keys) {
    assert.ok(svC95PayInTheApp[key as keyof typeof enC95PayInTheApp].trim(), `sv ${key}`);
    assert.ok(frC95PayInTheApp[key as keyof typeof enC95PayInTheApp].trim(), `fr ${key}`);
  }
});

test("the 'i' texts of the section exist; the panel is on Settings and saves the Standard through savePublish", () => {
  for (const id of ["settings.payInApp.switch", "settings.payInApp.approveWait"]) assert.ok(SETTING_INFO[id], id);
  assert.match(SETTING_INFO["settings.payInApp.approveWait"]!.default, /120 seconds \(2 minutes\)/);
  const panel = readFileSync(new URL("./AppPaymentMethodsPanel.tsx", import.meta.url), "utf8");
  assert.match(panel, /savePublish\(live\.client, "country_rules", standardKey\(country\), read, withAppPaymentMethods\(read\.document as Doc, change\)\)/);
  assert.match(readFileSync(new URL("../pages/ConfigPage.tsx", import.meta.url), "utf8"), /<AppPaymentMethodsPanel editable=/);
});

test("owner Q1 (2026-12-16): every text about the wait says both halves: the saved card pays; no saved card, the route is not changed", () => {
  const panel = readFileSync(new URL("./AppPaymentMethodsPanel.tsx", import.meta.url), "utf8");
  const both = /Not approved in time: the rider's saved card pays\. No saved card: the route is not changed\./g;
  assert.equal(panel.match(both)?.length, 3, "Klarna facts, Revolut Pay facts, the note under the wait field");
  assert.match(SETTING_INFO["settings.payInApp.approveWait"]!.what, both);
  assert.doesNotMatch(panel, /else the rider's saved card pays|the ride is paid with the rider's saved card/);
  for (const key of Object.keys(enC95PayInTheApp).filter((k) => k.includes("saved card"))) {
    assert.match(svC95PayInTheApp[key as keyof typeof enC95PayInTheApp], /Inget sparat kort: rutten ändras inte\./, key);
    assert.match(frC95PayInTheApp[key as keyof typeof enC95PayInTheApp], /Pas de carte enregistrée : l’itinéraire ne change pas\./, key);
  }
});
