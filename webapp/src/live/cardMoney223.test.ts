import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { LiveClient } from "./session.ts";
import { CARD_REFUND_RULE, LOST_DISPUTE_RULE, cardMoneyOverviewOf, cardPaymentStateOf, cardStateLines, closeCardAlert, loadCardMoney } from "./cardMoney.ts";
import { liveMoney } from "./format.ts";
import { COMMANDS } from "../commands/registry.ts";
import { en } from "../i18n/en.ts";
import { sv } from "../i18n/sv.ts";
import { fr } from "../i18n/fr.ts";

/**
 * v0.18.223 Fable 2 payment review M8 (Rule 0: the admin sees what the server does with card money,
 * contract.json#cardPayments.adminViews) and the stale card texts. Fails before this change: no card-money module, the
 * live Failed / Disputes tabs said "Movera takes only Pay in car (cash) today: no card payment can fail or be disputed",
 * and the trip page did not show the card state.
 */
const SEK = (amountMinor: number) => ({ amountMinor, currency: "SEK" });
const OPENAPI = readFileSync(new URL("../../../contracts/openapi.yaml", import.meta.url), "utf8");
const CONTRACT = JSON.parse(readFileSync(new URL("../../../contracts/contract.json", import.meta.url), "utf8")) as { cardPayments: Record<string, string> };
const src = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

const OVERVIEW = {
  debts: [
    { tripId: "trp_1", riderId: "rdr_1", amount: SEK(4500), status: "open", retries: 2, nextRetryAt: "2026-12-15T08:00:00Z", createdAt: "2026-12-14T08:00:00Z", paidAt: null },
    { tripId: "trp_2", riderId: "rdr_2", amount: SEK(1000), status: "bogus", retries: 0, nextRetryAt: null, createdAt: "2026-12-14T08:00:00Z", paidAt: null },
  ],
  disputes: [{ disputeId: "dp_1", tripId: "trp_3", amount: SEK(3000), reason: "fraudulent", status: "lost", createdAt: "2026-12-10T08:00:00Z", closedAt: "2026-12-12T08:00:00Z", driverShareTaken: SEK(2400) }],
  heldShares: [{ payoutId: "po_1", tripId: "trp_3", driverId: "drv_1", amount: SEK(24000), kept: SEK(2400), reason: "dispute", outcome: "released", releasedAt: "2026-12-12T09:00:00Z", createdAt: "2026-12-10T08:00:00Z" }, { junk: true }],
  transfers: [{ payoutId: "po_2", driverId: "drv_1", transferId: "tr_1", amount: SEK(50000), reversed: SEK(0), createdAt: "2026-12-08T08:00:00Z" }],
  accounts: [{ driverId: "drv_1", firstName: "Ali", status: "active", createdAt: "2026-12-01T08:00:00Z", updatedAt: "2026-12-02T08:00:00Z" }, { driverId: "drv_2", firstName: "Bo", status: "restricted", createdAt: "x", updatedAt: "x" }],
  alerts: [{ alertKey: "refund_failed:trp_1/re 1", zoneId: "Z001", tripId: "trp_1", driverId: null, title: "Card refund refused", detail: "card_declined", createdAt: "2026-12-14T09:00:00Z", closedAt: null }],
};

test("M8: the contract copy has the admin card views this page reads", () => {
  for (const needle of ["/admin/payments/card:", "/admin/payments/card-alerts/{alertKey}/close:", "    CardMoneyOverview:", "    CardAlert:", "    CardPaymentState:", "    CloseCardAlertRequest:"]) assert.ok(OPENAPI.includes(needle), needle);
  assert.match(CONTRACT.cardPayments["adminViews"]!, /GET \/admin\/payments\/card \(finance\.read\)/);
  assert.match(CONTRACT.cardPayments["adminViews"]!, /card-alerts\/\{alertKey\}\/close \(finance\.edit, body \{ note\? \}\)/);
});

test("M8: CardMoneyOverview is read as the server sent it; unreadable rows are left out, money is the server's", () => {
  const o = cardMoneyOverviewOf(OVERVIEW);
  assert.deepEqual(o.debts.map((d) => [d.tripId, d.status, d.retries, d.amount.amountMinor]), [["trp_1", "open", 2, 4500]]);
  assert.deepEqual(o.disputes.map((d) => [d.disputeId, d.driverShareTaken.amountMinor]), [["dp_1", 2400]]);
  assert.deepEqual(o.heldShares.map((h) => [h.tripId, h.reason, h.outcome, h.kept.amountMinor]), [["trp_3", "dispute", "released", 2400]]);
  assert.deepEqual(o.transfers.map((t) => [t.transferId, t.reversed.amountMinor]), [["tr_1", 0]]);
  assert.deepEqual(o.accounts.map((a) => [a.driverId, a.status]), [["drv_1", "active"]]);
  assert.deepEqual(o.alerts.map((a) => a.alertKey), ["refund_failed:trp_1/re 1"]);
  assert.deepEqual(cardMoneyOverviewOf(null), { debts: [], disputes: [], heldShares: [], transfers: [], accounts: [], alerts: [] });
  assert.equal(liveMoney(o.disputes[0]!.driverShareTaken), liveMoney(SEK(2400)), "shown with the app's money formatter");
});

test("M8: GET /admin/payments/card; Close POSTs the alert key (encoded) with the optional note, through client.post (Idempotency-Key)", async () => {
  const calls: Array<{ method: string; path: string; body?: unknown }> = [];
  const client = {
    json: async (path: string) => { calls.push({ method: "GET", path }); return OVERVIEW; },
    post: async (path: string, body: unknown) => { calls.push({ method: "POST", path, body }); return { ...OVERVIEW.alerts[0], closedAt: "2026-12-14T10:00:00Z" }; },
  } as unknown as LiveClient;
  assert.equal((await loadCardMoney(client)).debts.length, 1);
  const closed = await closeCardAlert(client, "refund_failed:trp_1/re 1", "  Called the bank  ");
  assert.equal(closed.closedAt, "2026-12-14T10:00:00Z");
  await closeCardAlert(client, "k2", "   ");
  assert.deepEqual(calls, [
    { method: "GET", path: "/admin/payments/card" },
    { method: "POST", path: "/admin/payments/card-alerts/refund_failed%3Atrp_1%2Fre%201/close", body: { note: "Called the bank" } },
    { method: "POST", path: "/admin/payments/card-alerts/k2/close", body: {} },
  ]);
  // client.post is the session's mutation call: it always sends a fresh Idempotency-Key (live/session.ts).
  assert.match(src("live/session.ts"), /post<T>\(path: string, body\?: unknown\)[^\n]*\n[^\n]*idempotencyKey: newKey\(\)/);
});

test("M8: the card state of a trip / receipt: lines in order, zero refunds left out, a queued refund never shown as sent", () => {
  const state = cardPaymentStateOf({ state: "captured", hold: SEK(36000), captured: SEK(30000), availableOn: "2026-12-21T00:00:00Z", refundQueued: SEK(5000), refundSent: SEK(0), refundRefused: SEK(0), debt: { amount: SEK(1200), status: "next_payment" }, openDisputes: 1 });
  assert.ok(state);
  assert.deepEqual(cardStateLines(state).map((l) => l.label), ["Card state", "Held on the card", "Paid by card", "Money available on", "Card refund waiting to be sent", "Card debt", "Open disputes"]);
  assert.equal(cardStateLines(state)[0]!.text, "Paid by card");
  assert.equal(cardPaymentStateOf(undefined), null, "a cash ride has no cardPayment");
  assert.equal(cardPaymentStateOf({ state: "maybe" }), null);
  const debt = cardPaymentStateOf({ state: "debt", hold: null, captured: null, availableOn: null, refundQueued: SEK(0), refundSent: SEK(0), refundRefused: SEK(800), debt: null, openDisputes: 0 });
  assert.deepEqual(cardStateLines(debt!).map((l) => [l.label, Boolean(l.warn)]), [["Card state", true], ["Card refund refused by Stripe", true]]);
});

test("M8: Payments on live shows card money (Failed, Disputes, Card money), read with finance.read, Close with finance.edit", () => {
  const page = src("pages/PaymentsPage.tsx");
  assert.ok(page.includes('<LiveCardMoney testId="live-payments-failed" sections={["alerts", "debts"]} />'));
  assert.ok(page.includes('<LiveCardMoney testId="live-payments-disputes" sections={["disputes", "heldShares"]} />'));
  assert.ok(page.includes('sections={["alerts", "debts", "disputes", "heldShares", "transfers", "accounts"]}'));
  const view = src("live/LiveCardMoney.tsx");
  assert.ok(view.includes('session?.can("finance.read")') && view.includes("enabled: Boolean(session) && canRead"));
  assert.ok(view.includes('session?.can("finance.edit")') && view.includes('data-command="admin.server.cardAlertClose"'));
  assert.ok(view.includes("liveMoney(") && !/amountMinor \/ 100/.test(view), "money through the app's formatter");
  const command = COMMANDS.find((c) => c.id === "admin.server.cardAlertClose");
  assert.deepEqual([command?.label, command?.permission], ["Close a card alert", "finance.edit"]);
});

test("M8: the trip page shows the trip's and the receipt's card state; a card refund notice never says it was sent", () => {
  const money = src("live/LiveTripMoney.tsx");
  assert.ok(money.includes("cardPaymentStateOf(trip.data?.cardPayment)"));
  assert.ok(money.includes("client.json<ReceiptRead>(`${path}/receipt`)") && money.includes("cardPaymentStateOf(receipt.data?.cardPayment)"));
  assert.ok(money.includes('title={tr("Card payment")} testId="trip-card-payment"') && money.includes('title={tr("Card payment on the receipt")} testId="receipt-card-payment"'));
  assert.ok(money.includes('tr("The card gets it back when the server sends it: see Card payment.")'));
});

test("stale texts: no 'cash only, nothing can be disputed' line on live, the lost-dispute share rule and the refund rule as the contract says", () => {
  for (const dict of [en, sv, fr] as Record<string, string>[]) {
    assert.ok(!Object.keys(dict).some((key) => /no card payment can fail or be disputed/.test(key)), "the old cash-only line is gone");
    for (const text of Object.values(dict)) assert.doesNotMatch(text, /keeps the held share|behåller den innehållna andelen|garde la part retenue/i);
  }
  assert.doesNotMatch(src("pages/PaymentsPage.tsx"), /no card payment can fail or be disputed/);
  // contract.json#cardPayments.disputeHold: the driver loses only his share of the disputed amount (300 kr, 30 kr, 80 % → 24 kr).
  assert.match(CONTRACT.cardPayments["disputeHold"]!, /300 kr ride, 30 kr disputed and lost, his share 80 %: 24 kr/);
  assert.match(LOST_DISPUTE_RULE, /ONLY his share of the disputed amount.*300 kr ride, 30 kr disputed, his share 80 %: 24 kr/);
  // contract.json#cardPayments.refunds: at most what the card paid; lowers the open card debt first; queued, never shown as sent.
  assert.match(CARD_REFUND_RULE, /first lowers its open card debt.*at most what the card paid.*never as sent/);
  for (const key of [LOST_DISPUTE_RULE, CARD_REFUND_RULE, "Card money", "Close alert", "Card payment", "Card payment on the receipt", "Close a card alert", "The card gets it back when the server sends it: see Card payment."]) {
    assert.ok(key in en, `${key}: en`);
    for (const [name, dict] of [["sv", sv], ["fr", fr]] as const) {
      const text = (dict as Record<string, string>)[key];
      assert.ok(text && text !== key, `${key}: ${name} translated`);
    }
  }
  assert.match((sv as Record<string, string>)[LOST_DISPUTE_RULE]!, /24 kr/);
  assert.match((fr as Record<string, string>)[LOST_DISPUTE_RULE]!, /24 kr/);
});

test("owner rule: no card-ride text offers paying in the car (contract.json#cardPayments.noCarOffer)", () => {
  const cardTexts = Object.keys(en).filter((key) => /card|Apple Pay|Google Pay/i.test(key));
  const offers = cardTexts.filter((key) => /(switch|change|move)[^.]*to (pay in (the )?car|cash)|pay in (the )?car instead|cash instead/i.test(key));
  assert.deepEqual(offers, []);
});

test("stale texts: Settings › Payment methods follows contract.json#cardPayments.served (per zone switch, never 'Coming soon' / 'only Pay in car')", () => {
  const served = (CONTRACT.cardPayments["served"] ?? "") as string;
  assert.match(served, /only when the zone's cardPayments\.on is true AND the admin turned the method on in paymentMethods AND the server takes it/);
  assert.match(served, /never shown greyed while cardPayments\.on is false/);
  const panel = src("config/CountryAppsPanel.tsx");
  const info = src("ui/settingInfo/settings.ts");
  for (const [name, text] of [["CountryAppsPanel.tsx", panel], ["settingInfo/settings.ts", info]] as const) {
    assert.doesNotMatch(text, /Today Movera takes only Pay in car|Coming soon/, name);
  }
  for (const dict of [en, sv, fr] as Record<string, string>[]) {
    assert.ok(!Object.keys(dict).some((key) => key.startsWith("Today Movera takes only Pay in car")), "the old 'only Pay in car / Coming soon' note is gone");
  }
  const NOTE = "Pay in car always works. Card, Apple Pay and Google Pay (Android) are offered to riders only in zones where Dispatch › Rides & stops › Card & Apple Pay is on, the method is ticked here and the server takes it; elsewhere the rider app does not show them. Tunisia is cash only.";
  const MARK = "only where Card & Apple Pay is on in the zone";
  assert.ok(panel.includes(`tr("${NOTE}")`) && panel.includes(`tr("${MARK}")`));
  for (const key of [NOTE, MARK]) {
    assert.ok(key in en, key);
    for (const dict of [sv, fr] as Record<string, string>[]) assert.ok(dict[key] && dict[key] !== key, `${key} translated`);
  }
});
