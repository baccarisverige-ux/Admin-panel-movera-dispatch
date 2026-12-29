/**
 * v0.18.343 round 2 (owner 2026-12-29): a payout paid by hand shows "of which settled against debt"
 * (contract.json#debtModel.driverOwesNetting.view); the server's money alerts cash_short, fee_waived and payout_missed are
 * known kinds of the money group (contract.json#alertDesk.kindGroups).
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { KINDS as KIND_DEFS } from "../alerts/engine.ts";
import { LIVE_KIND_SOURCE } from "../alerts/reads.ts";
import { settledAgainstDebt } from "./transferRefused.ts";

const contract = JSON.parse(readFileSync(new URL("../../../contracts/contract.json", import.meta.url), "utf8")) as { alertDesk: { kindGroups: Record<string, string> } };

test("of which settled against debt: shown only when above 0 in the payout's currency", () => {
  const sek = (amountMinor: number) => ({ amountMinor, currency: "SEK" });
  assert.deepEqual(settledAgainstDebt({ amount: sek(2000), settledAgainstDebt: sek(2000) }), sek(2000));
  assert.equal(settledAgainstDebt({ amount: sek(2000), settledAgainstDebt: sek(0) }), null);
  assert.equal(settledAgainstDebt({ amount: sek(2000) }), null);
  assert.equal(settledAgainstDebt({ amount: sek(2000), settledAgainstDebt: { amountMinor: 50, currency: "EUR" } }), null);
  assert.equal(settledAgainstDebt(undefined), null);
});

test("the three money alerts are server kinds of the money group, as in the contract", () => {
  for (const kind of ["cash_short", "fee_waived", "payout_missed"] as const) {
    assert.equal(contract.alertDesk.kindGroups[kind], "money", kind);
    assert.equal(KIND_DEFS.find((k) => k.id === kind)?.group, "money", kind);
    assert.equal(LIVE_KIND_SOURCE[kind], "server", kind);
  }
});
