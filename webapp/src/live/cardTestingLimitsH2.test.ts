import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { ApiError } from "../api/httpClient.ts";
import { COMMANDS } from "../commands/registry.ts";
import { registerDictionary, setLanguage, tr } from "../i18n/core.ts";
import { fr } from "../i18n/fr.ts";
import { sv } from "../i18n/sv.ts";
import * as limits from "./cardLimits.ts";
import type { LiveClient } from "./session.ts";

/**
 * v0.18.226 (Fable security H2 / fix plan step 4, owner Q1 2026-12-16; contract.json#cardPayments.cardTestingLimits):
 * the admin reads and changes the server's card attempt limits (settings.publish, with a reason) and sees a rider's card
 * block with Unblock (finance.edit, with a reason). Nothing is counted in the panel; a body it cannot read is null.
 */
type Texts = Record<"en" | "sv" | "fr", string>;
const ROOT = new URL("../../../", import.meta.url);
const CONTRACT = JSON.parse(readFileSync(new URL("contracts/contract.json", ROOT), "utf8")) as { version: string; cardPayments: { cardTestingLimits: { defaults: Record<string, number>; bounds: Record<string, [number, number]>; adminSetting: string; adminRider: string }; errorTexts: Record<string, Texts> } };
const CTL = CONTRACT.cardPayments.cardTestingLimits;
const UI = readFileSync(new URL("./LiveCardLimits.tsx", import.meta.url), "utf8");
const PAYMENTS = readFileSync(new URL("../pages/PaymentsPage.tsx", import.meta.url), "utf8");
const RIDER = readFileSync(new URL("../pages/RiderDetailPage.tsx", import.meta.url), "utf8");

function fakeClient(answer: unknown) {
  const calls: Array<{ method: string; path: string; body?: unknown }> = [];
  const client = {
    json: async (path: string) => { calls.push({ method: "GET", path }); return answer; },
    put: async (path: string, body: unknown) => { calls.push({ method: "PUT", path, body }); return answer; },
    post: async (path: string, body?: unknown) => { calls.push({ method: "POST", path, body }); return answer; },
  } as unknown as LiveClient;
  return { client, calls };
}

test("H2 contract: the copied contract is 0.18.226 with cardTestingLimits; the panel's defaults and bounds are the contract's", () => {
  assert.ok(CONTRACT.version >= "0.18.226", CONTRACT.version);
  assert.deepEqual(CTL.defaults, { ...limits.CARD_LIMIT_DEFAULTS });
  assert.deepEqual(CTL.bounds, { perHour: [...limits.CARD_LIMIT_BOUNDS.perHour], perDay: [...limits.CARD_LIMIT_BOUNDS.perDay], blockHours: [...limits.CARD_LIMIT_BOUNDS.blockHours] });
  assert.match(CTL.adminSetting, /\/admin\/payments\/card-limits/);
  assert.match(CTL.adminRider, /card-block\/clear/);
  assert.ok(CONTRACT.cardPayments.errorTexts["card_attempts_blocked"]);
});

test("H2: the server's limits and block are read as is; a body the panel cannot read is null", () => {
  assert.deepEqual(limits.cardLimitsOf({ perHour: 3, perDay: 10, blockHours: 24, updatedAt: "2026-12-16T10:00:00Z", updatedBy: "adm_1" }), { perHour: 3, perDay: 10, blockHours: 24, updatedAt: "2026-12-16T10:00:00Z", updatedBy: "adm_1" });
  assert.equal(limits.cardLimitsOf({ perHour: 0, perDay: 10, blockHours: 24, updatedAt: "x" }), null);
  assert.equal(limits.cardLimitsOf({ perHour: 3, perDay: 10, blockHours: 24 }), null);
  assert.deepEqual(limits.riderCardBlockOf({ blocked: true, until: "2026-12-17T10:00:00Z", blockedAt: "2026-12-16T10:00:00Z", failuresLastHour: 3, failuresLastDay: 3, lastSources: ["hold", "made_up", "wallet_check"] }), { blocked: true, until: "2026-12-17T10:00:00Z", blockedAt: "2026-12-16T10:00:00Z", failuresLastHour: 3, failuresLastDay: 3, lastSources: ["hold", "wallet_check"] });
  assert.equal(limits.riderCardBlockOf({ blocked: true, failuresLastHour: 3, failuresLastDay: 3, lastSources: [] }), null, "blocked without until");
  assert.equal(limits.riderCardBlockOf(null), null);
});

test("H2: Save sends PUT with the three numbers and the reason; Unblock POSTs the reason; no reason = nothing sent", async () => {
  const body = { perHour: 1, perDay: 5, blockHours: 2, updatedAt: "2026-12-16T10:00:00Z" };
  const put = fakeClient(body);
  assert.deepEqual(await limits.saveCardLimits(put.client, { perHour: 1, perDay: 5, blockHours: 2 }, "  card testing wave  "), body);
  assert.deepEqual(put.calls, [{ method: "PUT", path: "/admin/payments/card-limits", body: { perHour: 1, perDay: 5, blockHours: 2, reason: "card testing wave" } }]);
  await assert.rejects(limits.saveCardLimits(put.client, { perHour: 1, perDay: 5, blockHours: 2 }, " "));
  assert.equal(put.calls.length, 1);
  const post = fakeClient({ blocked: false, failuresLastHour: 0, failuresLastDay: 0, lastSources: [] });
  await limits.unblockRiderCards(post.client, "rdr/1", "rider called support");
  assert.deepEqual(post.calls, [{ method: "POST", path: "/admin/riders/rdr%2F1/card-block/clear", body: { reason: "rider called support" } }]);
  await assert.rejects(limits.unblockRiderCards(post.client, "rdr_1", "no"));
  assert.equal(post.calls.length, 1);
});

test("H2: the form's numbers are checked against the bounds before Save", () => {
  assert.equal(limits.limitProblem("perHour", "3"), null);
  assert.equal(limits.limitProblem("blockHours", "168"), null);
  for (const bad of ["0", "21", "2.5", "", "x", "10.000", "3.0", "1e1"]) assert.ok(limits.limitProblem("perHour", bad), bad);
  assert.ok(limits.limitProblem("blockHours", "169"));
  // Fable step 1 S1: the day limit is at least the hour limit.
  assert.ok(limits.limitsPairProblem("5", "4"));
  assert.equal(limits.limitsPairProblem("5", "5"), null);
  assert.equal(limits.cardLimitsErrorText(new ApiError(400, "Server English", { code: "invalid_request", reason: "card_limits_invalid" })), "Refused attempts per day must be at least the number per hour.");
});

test("H2: the server's reasons read in en / sv / fr (never the server's English)", () => {
  registerDictionary("sv", sv);
  registerDictionary("fr", fr);
  try {
    for (const lang of ["en", "sv", "fr"] as const) {
      setLanguage(lang);
      const gone = limits.cardLimitsErrorText(new ApiError(409, "Server English", { code: "conflict", reason: "card_block_not_found" }));
      assert.equal(gone, tr("This rider is not blocked any more. The page was reloaded."));
      assert.ok(!gone.includes("Server English"));
      if (lang !== "en") assert.notEqual(gone, "This rider is not blocked any more. The page was reloaded.", lang);
      assert.equal(limits.cardLimitsErrorText(new ApiError(400, "Server English", { code: "invalid_request", reason: "reason_required" })), tr("Write a reason."));
      // The server writes route_change for a route change AND a raised offer (payments/extraHold.ts): true for both.
      assert.equal(tr(limits.SOURCE_LABEL.route_change as Parameters<typeof tr>[0]), { en: "Higher price: card refused", sv: "Höjt pris: kortet nekades", fr: "Prix plus élevé\u00a0: carte refusée" }[lang]);
      for (const label of Object.values(limits.SOURCE_LABEL)) assert.ok(tr(label as Parameters<typeof tr>[0]), label);
    }
  } finally {
    setLanguage("en");
  }
});

test("H2: permissions and wiring: read finance.read, change settings.publish, Unblock finance.edit; on Payments › Card and the rider page", () => {
  assert.match(UI, /can\("finance\.read"\)/);
  assert.match(UI, /can\("settings\.publish"\)/);
  assert.match(UI, /can\("finance\.edit"\)/);
  assert.match(UI, /data-command="admin\.server\.cardLimitsSave"/);
  assert.match(UI, /data-command="admin\.server\.riderCardUnblock"/);
  const save = COMMANDS.find((c) => c.id === "admin.server.cardLimitsSave");
  const unblock = COMMANDS.find((c) => c.id === "admin.server.riderCardUnblock");
  assert.deepEqual([save?.permission, save?.reason], ["settings.publish", false]);
  assert.deepEqual([unblock?.permission, unblock?.reason], ["finance.edit", false]);
  assert.match(PAYMENTS, /<LiveCardLimits \/>/);
  assert.match(RIDER, /<LiveRiderCardBlock riderId=\{rider\.id\} \/>/);
});
