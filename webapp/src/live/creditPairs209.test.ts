import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import contract from "../../../contracts/contract.json" with { type: "json" };
import fixture from "../../../contracts/fixtures/movera_credit.json" with { type: "json" };
import { ApiError } from "../api/httpClient.ts";
import { COMMANDS } from "../commands/registry.ts";
import { MENU } from "../nav.ts";
import { errorText } from "./format.ts";
import { en } from "../i18n/en.ts";
import { fr } from "../i18n/fr.ts";
import { sv } from "../i18n/sv.ts";
import { PAIRS_DEFAULT_WEEKS, PAIRS_MAX_WEEKS, PAIRS_PATH, PAIR_COLUMNS, PAIR_COLUMN_LABEL, PAIR_THRESHOLD, pairsProblem, pairsQuery } from "./creditPairs.ts";

// v0.18.209 owner D6 (contract.json#moveraCredit.pairs): Finance › Rider–driver pairs, GET /admin/finance/credit-pairs
// (finance.read). Ids, counts and Money only; the report only shows and never blocks a trip.
const C = contract as unknown as { moveraCredit: { pairs: { report: string; min: number; max: number; default: number } } };
const base = { country: "SE", fromDay: "", toDay: "", minTripsText: "" };

test("v0.18.209 pairs: the path, the range and the periods are the contract's", () => {
  assert.ok(C.moveraCredit.pairs.report.startsWith(`GET ${PAIRS_PATH}?country=XX`));
  assert.deepEqual(PAIR_THRESHOLD, { min: C.moveraCredit.pairs.min, max: C.moveraCredit.pairs.max, default: C.moveraCredit.pairs.default });
  assert.match(C.moveraCredit.pairs.report, new RegExp(`the last ${PAIRS_DEFAULT_WEEKS} payout weeks; at most ${PAIRS_MAX_WEEKS} weeks`));
  const openapi = readFileSync(new URL("../../../contracts/openapi.yaml", import.meta.url), "utf8");
  const at = openapi.indexOf(`  ${PAIRS_PATH}:`);
  assert.ok(at > 0, "the endpoint is in the contract copy");
  // v0.18.261 made the description longer: read the whole block of this path (up to the next path), not 1400 characters.
  const end = openapi.indexOf("\n  /", at + 1);
  assert.match(openapi.slice(at, end), /^ {6}x-permission: finance\.read$/m);
});

test("v0.18.209 pairs: the query — country always; dates, threshold, cursor and limit only when set", () => {
  assert.equal(pairsQuery(base), "country=SE");
  assert.equal(pairsQuery({ ...base, country: "FR", minTripsText: " 8 " }), "country=FR&minTrips=8");
  assert.equal(pairsQuery({ ...base, fromDay: "2026-11-02", toDay: "2026-11-29" }), "country=SE&from=2026-11-02T00%3A00%3A00.000Z&to=2026-11-30T00%3A00%3A00.000Z", "the To day is included");
  assert.equal(pairsQuery({ ...base, minTripsText: "5" }, { cursor: "abc", limit: 50 }), "country=SE&minTrips=5&cursor=abc&limit=50");
  assert.equal(pairsQuery(base, { cursor: null, limit: 50 }), "country=SE&limit=50");
});

test("v0.18.209 pairs: a wrong filter is refused before the read (threshold 2–50, both dates, at most 26 weeks)", () => {
  assert.equal(pairsProblem(base), null, "no dates and no number: the server's defaults");
  for (const bad of ["1", "51", "0", "2.5", "x", "-3"]) assert.equal(pairsProblem({ ...base, minTripsText: bad }), "threshold", bad);
  for (const good of ["2", "5", "50"]) assert.equal(pairsProblem({ ...base, minTripsText: good }), null, good);
  assert.equal(pairsProblem({ ...base, fromDay: "2026-11-02" }), "both_dates");
  assert.equal(pairsProblem({ ...base, toDay: "2026-11-02" }), "both_dates");
  assert.equal(pairsProblem({ ...base, fromDay: "2026-11-30", toDay: "2026-11-02" }), "invalid_period", "From after To");
  assert.equal(pairsProblem({ ...base, fromDay: "2026-11-02", toDay: "2026-11-02" }), null, "one day");
  assert.equal(pairsProblem({ ...base, fromDay: "2026-06-01", toDay: "2026-11-29" }), null, "26 weeks exactly (182 days)");
  assert.equal(pairsProblem({ ...base, fromDay: "2026-06-01", toDay: "2026-11-30" }), "invalid_period", "26 weeks and a day");
  assert.equal(pairsProblem({ ...base, fromDay: "nope", toDay: "2026-11-30" }), "invalid_period");
});

test("v0.18.209 pairs: the server's 400 invalid_period is shown in words", () => {
  const refused = new ApiError(400, "invalid", { code: "invalid_request", reason: "invalid_period" } as never);
  assert.equal(errorText(refused), "The period is not valid: From must be before To, and at most 26 weeks.");
});

test("v0.18.209 pairs: the table shows ids, counts and money only — never a name, a phone or a position", () => {
  assert.deepEqual([...PAIR_COLUMNS], ["riderId", "driverId", "trips", "creditTrips", "credit", "weeksOver", "firstAt", "lastAt"]);
  for (const column of PAIR_COLUMNS) {
    const label = PAIR_COLUMN_LABEL[column];
    assert.ok(label, column);
    for (const [name, dictionary] of [["en", en], ["sv", sv], ["fr", fr]] as const) assert.ok((dictionary as Record<string, string>)[label], `${name}: ${label}`);
  }
  // The contract fixture's expected rows carry only keys the table knows.
  const expected = (fixture as unknown as { pairs: { expect: Record<string, unknown>[] } }).pairs.expect;
  assert.ok(expected.length > 0);
  for (const row of expected) for (const key of Object.keys(row)) assert.ok((PAIR_COLUMNS as readonly string[]).includes(key), key);
  const view = readFileSync(new URL("./LiveCreditPairs.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(view, /firstName|lastName|riderName|driverName|\.phone|\.email|\.lat\b|\.lng\b/, "no name, phone, e-mail or position is read or shown");
  assert.match(view, /<td>\{row\.riderId\}<\/td>\s*<td>\{row\.driverId\}<\/td>/);
});

test("v0.18.209 pairs: the page — under Finance with finance.read, country picker, period, threshold, paging, empty state, 'only shows' note", () => {
  const item = MENU.find((entry) => entry.id === "credit-pairs");
  assert.deepEqual(item && [item.path, item.group, item.permission], ["/credit-pairs", "Finance", "finance.read"]);
  const finance = MENU.filter((entry) => entry.group === "Finance").map((entry) => entry.id);
  assert.deepEqual(finance, ["payments", "payouts", "driver-income", "cleaning-claims", "credit-pairs"]);
  assert.equal(COMMANDS.find((command) => command.id === "admin.server.creditPairs")?.permission, "finance.read");
  const app = readFileSync(new URL("../App.tsx", import.meta.url), "utf8");
  assert.match(app, /<Route path="credit-pairs" element=\{<Screen id="credit-pairs" \/>\} \/>/);
  assert.match(app, /if \(id === "credit-pairs"\) return <CreditPairsPage \/>;/);
  const view = readFileSync(new URL("./LiveCreditPairs.tsx", import.meta.url), "utf8");
  assert.match(view, /data-testid="credit-pairs-country"/);
  assert.match(view, /allowedCountries\(/, "only the countries in the admin's scope");
  assert.match(view, /scope\.market\.id/, "it starts on the country picked at the top");
  assert.match(view, /data-testid="credit-pairs-from"[\s\S]*data-testid="credit-pairs-to"[\s\S]*data-testid="credit-pairs-min-trips"/);
  assert.match(view, /enabled: !problem/, "a refused filter is never sent");
  assert.match(view, /getNextPageParam: \(last\) => last\.nextCursor \?\? null/);
  assert.match(view, /list\.hasNextPage \? <button data-command="admin\.server\.loadMore"/);
  assert.match(view, /data-testid="credit-pairs-empty"/);
  const note = "This report only shows. It never blocks a trip or a Movera promotion; the weekly limit per driver does that.";
  assert.ok(view.includes(`tr("${note}")`));
  for (const [name, dictionary] of [["en", en], ["sv", sv], ["fr", fr]] as const) assert.ok((dictionary as Record<string, string>)[note], name);
  assert.doesNotMatch(view, /client\.(post|put|del)\(/, "the report reads only");
});
