import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { ApiError } from "../api/httpClient.ts";
import { COMMANDS } from "../commands/registry.ts";
import { registerDictionary, setLanguage, tr } from "../i18n/core.ts";
import { fr } from "../i18n/fr.ts";
import { sv } from "../i18n/sv.ts";
import * as bh from "./bankHold.ts";
import { postPayoutPaid } from "./transferRefused.ts";
import type { LiveClient } from "./session.ts";

/**
 * v0.18.226 (Fable fix plan step 12, owner Q4 2026-12-16; contract.json#payoutHold.bankChange): the driver page shows the
 * server's bank change pause apart from the manual hold, with Release early (finance.edit, reason); Payments › Card has
 * the pause hours (settings.publish, reason, 0 = off); Mark as paid during the pause asks the admin to confirm (409
 * bank_hold_active) and only then sends confirmBankHold.
 */
const ROOT = new URL("../../../", import.meta.url);
const CONTRACT = JSON.parse(readFileSync(new URL("contracts/contract.json", ROOT), "utf8")) as { payoutHold: { note: string; bankChange: { defaults: { hours: number; hoursMax: number }; admin: string; setting: string; markPaidByHand: string } } };
const BC = CONTRACT.payoutHold.bankChange;
const UI = readFileSync(new URL("./LiveBankHold.tsx", import.meta.url), "utf8");
const PAYOUTS = readFileSync(new URL("./LivePayouts.tsx", import.meta.url), "utf8");
const DRIVER = readFileSync(new URL("../pages/DriverDetailPage.tsx", import.meta.url), "utf8");
const PAYMENTS = readFileSync(new URL("../pages/PaymentsPage.tsx", import.meta.url), "utf8");

function fakeClient(answer: unknown) {
  const calls: Array<{ method: string; path: string; body?: unknown }> = [];
  const client = {
    json: async (path: string) => { calls.push({ method: "GET", path }); return answer; },
    put: async (path: string, body: unknown) => { calls.push({ method: "PUT", path, body }); return answer; },
    post: async (path: string, body?: unknown) => { calls.push({ method: "POST", path, body }); return answer; },
  } as unknown as LiveClient;
  return { client, calls };
}

test("Q4 contract: payoutHold.bankChange in the copied contract (72 h, max 168, routes)", () => {
  assert.equal(BC.defaults.hours, 72);
  assert.equal(BC.defaults.hoursMax, bh.BANK_HOLD_HOURS_MAX);
  assert.match(BC.admin, /bank-hold\/release/);
  assert.match(BC.setting, /bank-change-hold/);
  assert.match(BC.markPaidByHand, /confirmBankHold/);
});

test("Q4: Driver.bankHold read as is; notices kept; anything unreadable is null", () => {
  const body = { driverId: "drv_1", payoutHold: { reason: "x", at: "2026-12-16T10:00:00Z" }, bankHold: { since: "2026-12-16T10:00:00Z", until: "2026-12-19T10:00:00Z", newLast4: "2222", oldLast4: "1111", bankName: "SEB", notices: [{ channel: "app", status: "sent" }, { channel: "sms", status: "failed" }, { channel: "email", status: "none" }, { channel: "fax", status: "sent" }] } };
  assert.deepEqual(bh.bankHoldOf(body), { since: "2026-12-16T10:00:00Z", until: "2026-12-19T10:00:00Z", newLast4: "2222", oldLast4: "1111", bankName: "SEB", notices: [{ channel: "app", status: "sent" }, { channel: "sms", status: "failed" }, { channel: "email", status: "none" }] });
  assert.equal(bh.bankHoldOf({ driverId: "drv_1" }), null);
  assert.equal(bh.bankHoldOf({ bankHold: { since: "x", until: "y", newLast4: "12", notices: [] } }), null);
  assert.deepEqual(bh.bankHoldSettingOf({ hours: 0, updatedAt: "2026-12-16T10:00:00Z" }), { hours: 0, updatedAt: "2026-12-16T10:00:00Z" });
  assert.equal(bh.bankHoldSettingOf({ hours: 169, updatedAt: "x" }), null);
  assert.equal(bh.hoursProblem("0"), null);
  assert.equal(bh.hoursProblem("168"), null);
  for (const bad of ["169", "-1", "2.5", ""]) assert.ok(bh.hoursProblem(bad), bad);
});

test("Q4: Release early and the hours setting send what the server expects; no reason = nothing sent", async () => {
  const rel = fakeClient(null);
  await bh.releaseBankHold(rel.client, "drv/1", "  driver called  ");
  assert.deepEqual(rel.calls, [{ method: "POST", path: "/admin/drivers/drv%2F1/bank-hold/release", body: { reason: "driver called" } }]);
  await assert.rejects(bh.releaseBankHold(rel.client, "drv_1", "x"));
  assert.equal(rel.calls.length, 1);
  const put = fakeClient({ hours: 24, updatedAt: "2026-12-16T10:00:00Z" });
  assert.deepEqual(await bh.saveBankHoldSetting(put.client, 24, "shorter"), { hours: 24, updatedAt: "2026-12-16T10:00:00Z" });
  assert.deepEqual(put.calls, [{ method: "PUT", path: "/admin/payments/bank-change-hold", body: { hours: 24, reason: "shorter" } }]);
});

test("Q4: Mark as paid: the 409 bank_hold_active warning names both last 4 and the end; confirmBankHold only after confirming", async () => {
  const fmt = (iso: string) => `T(${iso})`;
  const err = new ApiError(409, "Server English", { code: "conflict", reason: "bank_hold_active", details: ["until:2026-12-19T10:00:00.000Z", "newLast4:2222", "oldLast4:1111"] });
  const text = bh.bankHoldWarning(err, fmt)!;
  assert.ok(text.includes("1111") && text.includes("2222") && text.includes("T(2026-12-19T10:00:00.000Z)"), text);
  assert.ok(!text.includes("Server English"));
  assert.ok(bh.bankHoldWarning(new ApiError(409, "x", { code: "conflict", reason: "bank_hold_active", details: ["until:2026-12-19T10:00:00.000Z", "newLast4:2222"] }), fmt)!.includes("2222"));
  assert.equal(bh.bankHoldWarning(new ApiError(409, "x", { code: "conflict", reason: "card_job_running" }), fmt), null);
  const sent = fakeClient({});
  await postPayoutPaid(sent.client as never, "pyt_1");
  await postPayoutPaid(sent.client as never, "pyt_1", null, true);
  assert.deepEqual(sent.calls.map((c) => c.body), [{}, { confirmBankHold: true }]);
  assert.match(PAYOUTS, /markPaid\(bankAsk\.payoutId, true\)/);
  assert.doesNotMatch(PAYOUTS, /window\.confirm/);
});

test("Q4: the panel's texts in en / sv / fr", () => {
  registerDictionary("sv", sv);
  registerDictionary("fr", fr);
  try {
    for (const lang of ["en", "sv", "fr"] as const) {
      setLanguage(lang);
      const gone = bh.bankHoldErrorText(new ApiError(409, "Server English", { code: "conflict", reason: "bank_hold_not_found" }));
      assert.equal(gone, tr("No bank change pause is running for this driver any more. The page was reloaded."));
      if (lang !== "en") assert.notEqual(gone, "No bank change pause is running for this driver any more. The page was reloaded.", lang);
    }
  } finally {
    setLanguage("en");
  }
});

test("Q4: wiring and permissions: driver page apart from the manual hold; Payments › Card; commands", () => {
  assert.match(DRIVER, /<LivePayoutHold driverId=\{driver\.id\}/);
  assert.match(DRIVER, /<LiveBankHold driverId=\{driver\.id\} \/>/);
  assert.match(PAYMENTS, /<LiveBankHoldSetting \/>/);
  assert.match(UI, /can\("finance\.edit"\)/);
  assert.match(UI, /can\("settings\.publish"\)/);
  assert.match(UI, /data-command="admin\.server\.bankHoldRelease"/);
  assert.match(UI, /data-command="admin\.server\.bankHoldSetting"/);
  assert.deepEqual(COMMANDS.find((c) => c.id === "admin.server.bankHoldRelease")?.permission, "finance.edit");
  assert.deepEqual(COMMANDS.find((c) => c.id === "admin.server.bankHoldSetting")?.permission, "settings.publish");
});

test("2b: the driver page says when Stripe's own payouts are held (manual) or being set back; absent = nothing shown", async () => {
  assert.equal(bh.stripePayoutsOf({ stripePayouts: { state: "manual" } }), "manual");
  assert.equal(bh.stripePayoutsOf({ stripePayouts: { state: "restoring" } }), "restoring");
  assert.equal(bh.stripePayoutsOf({ stripePayouts: { state: "weird" } }), null);
  assert.equal(bh.stripePayoutsOf({}), null);
  const read = await bh.loadBankHold(fakeClient({ stripePayouts: { state: "restoring" } }).client, "d1");
  assert.deepEqual(read, { hold: null, stripePayouts: "restoring" });
  assert.match(UI, /data-testid="stripe-payouts"/);
  assert.match(BC_TEXT(), /pausing \| manual \| restoring/);
  for (const dict of [sv, fr] as Array<Record<string, string>>) for (const text of Object.values(bh.STRIPE_PAYOUTS_TEXT)) assert.ok(dict[text], text);
});
function BC_TEXT(): string {
  return (CONTRACT.payoutHold.bankChange as unknown as { stripePayouts: string }).stripePayouts;
}

/** Fleet stop (server #444, src/payments/companyStop.ts holdLeavingMember): the server's own pause reason, in our words. */
test("payout pause: the server's fleet reason is said in our words; every other or joined reason stays as it was sent", async () => {
  const { payoutHoldReason, releaseWarnings } = await import("./payoutHoldReason.ts");
  const { registerDictionary, setLanguage } = await import("../i18n/core.ts");
  const { sv } = await import("../i18n/sv.ts");
  const { fr } = await import("../i18n/fr.ts");
  const fleet = "left company Söder Taxi AB with money earned there";
  registerDictionary("sv", sv);
  registerDictionary("fr", fr);
  try {
    for (const [language, reason, ...warnings] of [
      ["en", "No longer in fleet Söder Taxi AB, with money earned there", "Releasing sends ALL waiting money to the driver, also the part earned in the fleet.", "To pay the fleet instead: first press \"Create payout\" for this driver, so that the money not yet in a payout becomes one (it also takes what the driver earned after leaving). Pay the fleet outside Movera. Close those payouts with \"Mark as paid\" and a reason. Then release the pause for the rest."],
      ["sv", "Inte längre i flottan Söder Taxi AB, med pengar intjänade där", "Om du släpper utbetalningarna får föraren ALLA väntande pengar, även den del som tjänades i flottan.", "För att betala flottan i stället: tryck först på \"Skapa utbetalning\" för föraren, så att pengarna som inte ligger i någon utbetalning än hamnar i en (den tar också med det som föraren tjänade efter tiden i flottan). Betala flottan utanför Movera. Stäng de utbetalningarna med \"Markera som betald\" och en orsak. Släpp sedan pausen för resten."],
      ["fr", "N'est plus dans la flotte Söder Taxi AB, avec de l'argent gagné dans cette flotte", "La reprise des versements envoie TOUT l'argent en attente au chauffeur, y compris la part gagnée dans la flotte.", "Pour payer la flotte à la place\u00a0: appuyez d'abord sur «\u00a0Créer un versement\u00a0» pour ce chauffeur, afin que l'argent qui n'est encore dans aucun versement en forme un (il comprend aussi ce que le chauffeur a gagné après son départ de la flotte). Payez la flotte hors de Movera. Clôturez ces versements avec «\u00a0Marquer comme payé\u00a0» et un motif. Reprenez ensuite les versements pour le reste."],
    ] as const) {
      setLanguage(language);
      assert.equal(payoutHoldReason(fleet), reason);
      assert.deepEqual(releaseWarnings(fleet), warnings);
      assert.deepEqual(releaseWarnings(`Licence under review · ${fleet}`), warnings, "a joined reason: the money is the same, so the warning shows");
    }
  } finally {
    setLanguage("en");
  }
  for (const other of ["Licence under review", `Licence under review · ${fleet}`, `${fleet} · ${fleet}`, `${fleet} · Bank check`, "left company with money earned there", ""]) assert.equal(payoutHoldReason(other), other);
  assert.deepEqual(releaseWarnings("Licence under review"), []);
});
