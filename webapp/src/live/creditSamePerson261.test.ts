import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import contract from "../../../contracts/contract.json" with { type: "json" };
import { en } from "../i18n/en.ts";
import { fr } from "../i18n/fr.ts";
import { sv } from "../i18n/sv.ts";
import { PAIR_COLUMNS, SAME_PERSON_COLUMNS, SAME_PERSON_COLUMN_LABEL, SAME_PERSON_LABEL, hasSamePersonFields, samePersonPairs, samePersonQuery, type CreditPairRow } from "./creditPairs.ts";

// L-CREDIT-FAKE-RIDE, admin part (contract v0.18.261 moveraCredit.pairsSamePerson, server b2582bec): the pairs report shows
// the wallet part and the same-person sign; ONE wallet-paid ride with a sign is shown at once (samePerson=true). It only
// shows: no ride, no credit and no switch (moveraCredit stays as it is). weeksOver may be 0 on such a row (Q108 is open).
const C = contract as unknown as { moveraCredit: { pairsSamePerson: string } };
const SEK = (amountMinor: number) => ({ amountMinor, currency: "SEK" });
const row = (extra: Partial<CreditPairRow> = {}): CreditPairRow => ({ riderId: "rdr_1", driverId: "drv_1", trips: 1, creditTrips: 0, credit: SEK(0), weeksOver: 0, firstAt: "2026-12-20T10:00:00Z", lastAt: "2026-12-20T10:00:00Z", ...extra });

test("v0.18.261: the signs, the query and the columns are the contract's", () => {
  for (const sign of ["same_phone", "same_account", "same_device", "none"] as const) assert.ok(C.moveraCredit.pairsSamePerson.includes(sign), sign);
  assert.deepEqual(Object.keys(SAME_PERSON_LABEL), ["same_phone", "same_account", "same_device", "none"]);
  assert.ok(C.moveraCredit.pairsSamePerson.includes("GET /admin/finance/credit-pairs?samePerson=true"));
  assert.equal(samePersonQuery({ country: "SE", fromDay: "", toDay: "", minTripsText: "7" }), "country=SE&samePerson=true", "no threshold: whatever the threshold");
  assert.equal(samePersonQuery({ country: "SE", fromDay: "2026-11-02", toDay: "2026-11-29", minTripsText: "" }), "country=SE&from=2026-11-02T00%3A00%3A00.000Z&to=2026-11-30T00%3A00%3A00.000Z&samePerson=true");
  assert.deepEqual([...SAME_PERSON_COLUMNS], ["walletPaid", "walletTrips", "samePerson"]);
  assert.deepEqual([...PAIR_COLUMNS], ["riderId", "driverId", "trips", "creditTrips", "credit", "weeksOver", "firstAt", "lastAt"], "the old columns stay");
});

test("v0.18.261: the new words are in en, sv and fr", () => {
  const words = [...Object.values(SAME_PERSON_LABEL), ...Object.values(SAME_PERSON_COLUMN_LABEL)];
  const view = readFileSync(new URL("./LiveCreditPairs.tsx", import.meta.url), "utf8");
  for (const m of view.matchAll(/tr\("([^"]+)"/g)) words.push(m[1]!);
  for (const word of words) for (const [name, dictionary] of [["en", en], ["sv", sv], ["fr", fr]] as const) assert.ok((dictionary as Record<string, string>)[word], `${name}: ${word}`);
});

test("v0.18.261: an older server sends none of the three fields: no new column and no same-person list", () => {
  assert.equal(hasSamePersonFields([row(), row({ riderId: "rdr_2" })]), false);
  assert.equal(hasSamePersonFields([]), false);
  assert.equal(hasSamePersonFields([row(), row({ walletPaid: SEK(5000), walletTrips: 1, samePerson: "none" })]), true);
  assert.deepEqual(samePersonPairs([row()]), [], "an older server ignores samePerson=true and answers the plain report: nothing is taken for a sign");
});

test("v0.18.261: ONE wallet-paid ride with a sign is listed, with weeksOver 0; 'none' or no wallet part is not", () => {
  const one = row({ walletPaid: SEK(12_000), walletTrips: 1, samePerson: "same_phone", weeksOver: 0 });
  const plain = row({ riderId: "rdr_2", walletPaid: SEK(9_000), walletTrips: 1, samePerson: "none" });
  const noWallet = row({ riderId: "rdr_3", walletPaid: SEK(0), walletTrips: 0, samePerson: "same_device" });
  const unknown = row({ riderId: "rdr_4", walletPaid: SEK(100), walletTrips: 1, samePerson: "something_new" as never });
  assert.deepEqual(samePersonPairs([one, plain, noWallet, unknown]), [one]);
});

test("v0.18.261: the page reads only, shows the columns only with the fields, and the same-person list with role=alert", () => {
  const view = readFileSync(new URL("./LiveCreditPairs.tsx", import.meta.url), "utf8");
  assert.match(view, /hasSamePersonFields\(rows\)/);
  assert.match(view, /samePersonQuery\(filter/);
  assert.match(view, /data-testid="credit-pairs-same-person"[^>]*role="alert"|role="alert"[^>]*data-testid="credit-pairs-same-person"/);
  assert.doesNotMatch(view, /weeksOver\s*(>=|>|<)\s*1|weeksOver - 1|\/\s*row\.weeksOver/, "never assumes weeksOver >= 1");
  assert.doesNotMatch(view, /client\.(post|put|del)\(/, "the report reads only");
  assert.doesNotMatch(view, /firstName|lastName|riderName|driverName|\.phone|\.email|\.lat\b|\.lng\b/, "still no name, phone or position");
});
