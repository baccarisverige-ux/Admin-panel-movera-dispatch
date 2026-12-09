import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { COUNTRY_RULES_STANDARD_ONLY_KEPT, countryRulesOf, standardKey } from "./configDocs.ts";
import {
  WALLET_SETTING_ID,
  walletEnabledOn,
  withWalletEnabled,
  riderWalletEntriesPath,
  readRiderWalletHistory,
  walletEntryKindText,
} from "./riderWallet.ts";
import { voucherBody, voucherOf, voucherProblem, createVoucher, readVouchers, voucherRefusalText, VOUCHER_FORM_EMPTY } from "./vouchers.ts";
import fixture from "./fixtures/vouchers379.json" with { type: "json" };
import { en } from "../i18n/en.ts";
import { sv } from "../i18n/sv.ts";
import { fr } from "../i18n/fr.ts";

/**
 * Rider wallet, admin part (Rules plan/WALLET-STEPS-S2.md a3 + owner 2026-12-09 "voucher code entered on Wallet &
 * Payments; redeemed amount credited to wallet balance"; contract 0.18.214 draft, not in the contract copy yet):
 *  1. ONE setting money.wallet.enabled (CountryRules.wallet.enabled of the country Standard), country from the top selector, default OFF;
 *  2. the rider page shows the wallet balance per currency and its history (Add money stays);
 *  3. Riders › Vouchers: list + create, the server's shape from movera-server draft PR #379 (fixtures/vouchers379.json).
 */

/* ---------------------------------------------------------------- 1. the setting */

test("wallet_setting_follows_top_country_default_off: money.wallet.enabled, OFF unless a real true", () => {
  assert.equal(WALLET_SETTING_ID, "money.wallet.enabled");
  assert.equal(walletEnabledOn(null), false);
  assert.equal(walletEnabledOn(undefined), false);
  assert.equal(walletEnabledOn({ country: "SE" }), false);
  assert.equal(walletEnabledOn({ wallet: {} }), false);
  assert.equal(walletEnabledOn({ wallet: { enabled: "true" } }), false, "only a real true turns it on");
  assert.equal(walletEnabledOn({ wallet: { enabled: true } }), true);
});

test("the switch writes only wallet of that country's document; every other key is kept", () => {
  const stored = { version: 3, country: "FR", currency: "EUR", walletCreditMax: { amountMinor: 25000, currency: "EUR" }, payoutMode: "manual" };
  const on = withWalletEnabled(stored, true);
  assert.deepEqual(on, { ...stored, wallet: { enabled: true } });
  assert.deepEqual(withWalletEnabled(on, false), { ...stored, wallet: { enabled: false } });
  assert.equal(Object.hasOwn(stored, "wallet"), false, "the stored document is not changed in place");
});

test("the Tips & limits save of the country Standard keeps the wallet switch as stored", () => {
  // Contract 0.18.214 (CountryRules.wallet) is not in the contract copy yet, so wallet is not listed in
  // COUNTRY_RULES_STANDARD_ONLY_KEPT (scsU5 checks that list against the contract); the save keeps any stored key.
  assert.equal((COUNTRY_RULES_STANDARD_ONLY_KEPT as readonly string[]).includes("wallet"), false);
  const input = { tips: [10], raiseSteps: [5], driverBonus: { defaultLimit: 50, hardMax: 100 } };
  assert.deepEqual(countryRulesOf("SE", "SEK", input, { country: "SE", wallet: { enabled: true } })["wallet"], { enabled: true });
});

test("the setting panel follows the top country selector, asks before saving, has its 'i'", () => {
  const panel = readFileSync(new URL("./LiveWalletSetting.tsx", import.meta.url), "utf8");
  const page = readFileSync(new URL("../pages/RidersPage.tsx", import.meta.url), "utf8");
  assert.match(page, /<LiveWalletSetting country=\{place\.id\} countryName=\{place\.name\} \/>/, "the country picked at the top (useMarketScope)");
  assert.match(page, /<LiveVouchers place=\{place\} \/>/);
  assert.match(panel, /standardKey\(country\)/);
  assert.doesNotMatch(panel, /<select|COUNTRIES/, "no country picker inside the setting");
  assert.match(panel, /<ConfirmInfo/, "turning it on or off asks first");
  assert.match(panel, /<SettingInfo id="money.wallet.enabled"/);
  assert.equal(standardKey("SE"), "standard-SE");
});

/* ---------------------------------------------------------------- 2. rider page: balance + history */

test("history: GET /admin/riders/{riderId}/wallet/entries, newest first, the rider's WalletEntry shape", async () => {
  assert.equal(riderWalletEntriesPath("rdr_1"), "/admin/riders/rdr_1/wallet/entries?limit=20");
  assert.equal(riderWalletEntriesPath("rdr 2", "wlt_9"), "/admin/riders/rdr%202/wallet/entries?limit=20&cursor=wlt_9");
  const asked: string[] = [];
  const client = {
    json: async (path: string) => {
      asked.push(path);
      return { items: [
        { entryId: "wlt_2", ownerId: "rdr_1", amount: { amountMinor: 5000, currency: "SEK" }, kind: "adjustment", at: "2026-12-09T10:00:00Z" },
        { entryId: "wlt_1", ownerId: "rdr_1", amount: { amountMinor: -3000, currency: "SEK" }, kind: "charge", tripId: "trp_1", at: "2026-12-08T10:00:00Z" },
        { bad: true },
      ], nextCursor: null };
    },
  };
  const page = await readRiderWalletHistory(client as never, "rdr_1");
  assert.deepEqual(asked, ["/admin/riders/rdr_1/wallet/entries?limit=20"]);
  assert.equal(page.missing, false);
  assert.equal(page.items.length, 2, "a malformed row is left out");
  assert.equal(page.items[1]!.tripId, "trp_1");
  assert.equal(page.nextCursor, null);
});

test("history: a server without the admin route (404) says so, it does not crash", async () => {
  const client = { json: async () => { throw Object.assign(new Error("not found"), { status: 404 }); } };
  assert.deepEqual(await readRiderWalletHistory(client as never, "rdr_1"), { items: [], nextCursor: null, missing: true });
  const failing = { json: async () => { throw Object.assign(new Error("boom"), { status: 500 }); } };
  await assert.rejects(readRiderWalletHistory(failing as never, "rdr_1"));
});

test("history: every WalletEntry kind has a plain name", () => {
  for (const kind of ["topup", "charge", "refund", "payout", "adjustment", "fee", "debt_paid"]) assert.ok(walletEntryKindText(kind).length > 0);
  assert.equal(walletEntryKindText("adjustment"), "Credit from Movera");
  assert.equal(walletEntryKindText("something_new"), "something_new");
});

test("the rider page keeps Add money and shows the wallet balance + history beside it", () => {
  const page = readFileSync(new URL("../pages/RiderDetailPage.tsx", import.meta.url), "utf8");
  assert.match(page, /<LiveWalletCredit /, "Add money stays");
  assert.match(page, /<LiveRiderWallet riderId=\{rider\.id\} /);
});

/* ---------------------------------------------------------------- 3. vouchers (server PR #379 shape) */

test("voucher form → the exact POST /admin/vouchers body of the server (fixture)", () => {
  const form = { ...VOUCHER_FORM_EMPTY, code: " welcome-50 ", amount: "50", maxUses: "200", budget: "10000", startsLocal: "2026-12-10T00:00", endsLocal: "2027-01-31T23:59" };
  assert.deepEqual(voucherBody(form, { country: "SE", currency: "SEK", timeZone: "Europe/Stockholm" }), fixture.createBody);
});

test("voucher save rules mirror the server (code, limits, budget ≥ amount, dates)", () => {
  const ok = fixture.createBody;
  assert.equal(voucherProblem(ok), null);
  assert.equal(voucherProblem({ ...ok, code: "AB" }), "voucher_code_invalid");
  assert.equal(voucherProblem({ ...ok, code: "WEL COME" }), "voucher_code_invalid");
  assert.equal(voucherProblem({ ...ok, amountMinor: 0 }), "fraud_limits_required");
  assert.equal(voucherProblem({ ...ok, maxUsesTotal: null }), "fraud_limits_required");
  assert.equal(voucherProblem({ ...ok, budgetMinor: 4999 }), "limits_invalid");
  assert.equal(voucherProblem({ ...ok, endsLocal: ok.startsLocal }), "dates_invalid");
  for (const reason of ["voucher_code_invalid", "fraud_limits_required", "limits_invalid", "dates_invalid", "voucher_code_taken"]) assert.notEqual(voucherRefusalText(reason), reason);
});

test("the server's voucher row (snake case, bigint strings) becomes the list row", () => {
  const row = voucherOf(fixture.createAnswer);
  assert.deepEqual(row, {
    voucherId: "vch_01JF0000000000000000000001", code: "WELCOME-50", country: "SE", status: "running",
    amount: { amountMinor: 5000, currency: "SEK" }, budget: { amountMinor: 1000000, currency: "SEK" }, paid: { amountMinor: 60000, currency: "SEK" },
    uses: 12, maxUsesTotal: 200, startsLocal: "2026-12-10T00:00", endsLocal: "2027-01-31T23:59", timeZone: "Europe/Stockholm",
  });
  assert.equal(voucherOf({ code: "X" }), null, "a row without id is left out");
});

test("create posts the body to /admin/vouchers; a refused save is not sent", async () => {
  const sent: Array<[string, unknown]> = [];
  const client = { post: async (path: string, body: unknown) => { sent.push([path, body]); return fixture.createAnswer; } };
  const row = await createVoucher(client as never, fixture.createBody);
  assert.deepEqual(sent, [["/admin/vouchers", fixture.createBody]]);
  assert.equal(row.code, "WELCOME-50");
  await assert.rejects(createVoucher(client as never, { ...fixture.createBody, budgetMinor: 1 }));
  assert.equal(sent.length, 1);
});

test("list: GET /admin/vouchers?country=; a server without the list (404) says so", async () => {
  const asked: string[] = [];
  const page = await readVouchers({ json: async (path: string) => { asked.push(path); return { items: [fixture.createAnswer, { junk: 1 }] }; } } as never, "SE");
  assert.deepEqual(asked, ["/admin/vouchers?country=SE"]);
  assert.equal(page.missing, false);
  assert.equal(page.items.length, 1);
  const missing = await readVouchers({ json: async () => { throw Object.assign(new Error("nf"), { status: 404 }); } } as never, "SE");
  assert.deepEqual(missing, { items: [], missing: true });
});

test("texts sv/en/fr: every new text of the wallet panels is translated", () => {
  const files = ["./LiveWalletSetting.tsx", "./LiveRiderWallet.tsx", "./LiveVouchers.tsx", "./riderWallet.ts", "./vouchers.ts"];
  const keys = new Set<string>();
  for (const file of files) {
    const source = readFileSync(new URL(file, import.meta.url), "utf8");
    for (const match of source.matchAll(/\btrn?\("((?:[^"\\]|\\.)*)"/g)) keys.add(JSON.parse(`"${match[1]}"`) as string);
  }
  assert.ok(keys.size > 20);
  const missing = [...keys].filter((key) => !(key in en) || !(key in sv) || !(key in fr));
  assert.deepEqual(missing, []);
});
