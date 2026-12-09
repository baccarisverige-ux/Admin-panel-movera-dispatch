import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { moneyGroups } from "./kpis.ts";
import type { KpiDay } from "./types.ts";

// v0.18.209 (contract.json#moveraCredit.kpi, Lane B job 1 step A-3 money_report_promotion_cost): Reports › Money shows
// "Promotion cost (Movera pays)" = Σ KpiDay.promotionCost. It is already taken off moveraEarnings: never taken off again.
const day = (date: string, zoneId: string, extra: Partial<KpiDay> = {}): KpiDay => ({
  date, zoneId, source: "summary", currency: "SEK", completedTrips: 2, cancelledTrips: 0, noShows: 0, gross: 40000, commission: 8000, driverEarnings: 32000, pickupPay: 0, driverBonus: 0,
  cashCollected: 0, walletApplied: 0, newRiders: 0, newDrivers: 0, tips: 0, refunds: 0, moveraEarnings: 6500, ...extra,
}) as KpiDay;

test("v0.18.209: promotion cost is summed per currency, zone and day; Movera earnings stay the server's", () => {
  const days = [day("2026-12-07", "z1", { promotionCost: 1500 }), day("2026-12-08", "z1", { promotionCost: 0 }), day("2026-12-07", "z2", { promotionCost: 5000 }), day("2026-12-08", "z2", { promotionCost: 0 })];
  const [group] = moneyGroups(days, ["2026-12-07", "2026-12-08"]);
  assert.equal(group!.total.promotionCost, 6500);
  assert.equal(group!.total.moveraEarnings, 4 * 6500, "promotionCost is not taken off moveraEarnings a second time");
  assert.deepEqual(group!.zones.map((z) => [z.key, z.promotionCost]), [["z1", 1500], ["z2", 5000]]);
  assert.deepEqual(group!.days.map((d) => [d.key, d.promotionCost]), [["2026-12-07", 6500], ["2026-12-08", 0]]);
});

test("v0.18.209: an older server (no promotionCost) shows 0, not 'Not connected yet' (there was no credit before it)", () => {
  const [group] = moneyGroups([day("2026-12-07", "z1")], ["2026-12-07"]);
  assert.equal(group!.total.promotionCost, 0);
});

test("v0.18.209: the money report has the card and the zone column 'Promotion cost (Movera pays)'", () => {
  const page = readFileSync(new URL("./LiveMoneyReport.tsx", import.meta.url), "utf8");
  assert.match(page, /id: "promotion", label: "Promotion cost \(Movera pays\)", value: t\.promotionCost/);
  assert.match(page, /\{ id: "promotion", label: "Promotion cost \(Movera pays\)", value: \(row\) => row\.promotionCost/);
});
