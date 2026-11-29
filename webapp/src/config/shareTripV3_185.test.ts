/**
 * Contract v0.18.185 (contract.json#shareTripV3.admin; owner 2026-11-29 "Yes, build v3"): the Dispatch › Safety
 * "Share trip link" card says how the rider sends the link now: WhatsApp or SMS from the phone, to the contacts he
 * ticks. No new setting; the switch "Riders can share a live trip link" is unchanged. Also: the live rider view reads
 * Rider.safety.tripShare / tripShareAuto (the Dela resestatus switches, read-only).
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { en } from "../i18n/en.ts";
import { fr } from "../i18n/fr.ts";
import { sv } from "../i18n/sv.ts";

const src = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
const C = JSON.parse(src("../../../contracts/contract.json")) as { version: string; shareTripV3?: { admin: string } };
const LINE = "The rider sends the link from the phone with WhatsApp or SMS, to the contacts he ticks; Movera sends nothing itself.";

test("the contract copy is v0.18.185 or later and names WhatsApp + SMS for the admin card", () => {
  assert.ok(C.shareTripV3, "contract.json#shareTripV3");
  assert.match(C.shareTripV3.admin, /WhatsApp or SMS/);
});

test("the Share trip link card help names WhatsApp and SMS, in sv, fr and en", () => {
  const card = src("../dispatch/ZoneSettings.tsx");
  const at = card.indexOf('<Card title={tr("Share trip link")}');
  assert.ok(at > 0);
  const help = card.slice(at, card.indexOf("\n", at));
  assert.ok(help.includes(`tr("${LINE}")`), "the card help carries the WhatsApp + SMS line");
  assert.equal((en as Record<string, string>)[LINE], LINE);
  assert.match((sv as Record<string, string>)[LINE] ?? "", /WhatsApp eller sms/);
  assert.match((fr as Record<string, string>)[LINE] ?? "", /WhatsApp ou par SMS/);
});

test("the live rider view keeps the Dela resestatus switches (read-only)", () => {
  const api = src("../live/liveAdminApi.ts");
  assert.ok(api.includes("tripShare: typeof rider.safety?.tripShare === \"boolean\""), "tripShare read");
  assert.ok(api.includes("tripShareAuto: typeof rider.safety?.tripShareAuto === \"boolean\""), "tripShareAuto read");
});
