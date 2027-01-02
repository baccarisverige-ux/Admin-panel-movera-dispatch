import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { tr, trx, uiLocale } from "../i18n";
import { useLiveSession } from "./LiveSessionContext";
import { LIST_CUT_WORDS, readAllPages } from "./allPages";
import { readUncounted } from "./listTotalParam";
import { PAYOUT_LINE_LABEL, payoutLineLabel } from "./payoutLines";
import { liveMoney, shortDateTime } from "./format";
import { ErrorLine } from "./ui";
import type { Driver, LiveMoney, Page } from "./types";
import { companyLeft, memberLinesOf, payeeOf } from "./companyPay";
import { NotConnected } from "./NotConnected";
import { bankReviewOf, bankRowState, bankStopsPaying } from "./bankCheck";
import { statusLabel } from "../domain/labels";
import { useMarketScope } from "../markets/useMarketScope";
import { zoneFilterOf } from "./zoneFilter";
import { LivePayoutSettings } from "./LivePayoutSettings";
import { LiveMoveraCredit } from "./LiveMoveraCredit";
import { LiveCreditLedger } from "./LiveCreditLedger";
import { CREDIT_LINES_HELP, hasCreditLine } from "./moveraCredit";
import { LivePayoutParts } from "./LivePayoutParts";
import { CommandButton } from "../ui/CommandButton";
import { DateInput } from "../ui/DateInput";
import { payoutSummaryLines, runSummaryRows, type PayoutSummary, type SummaryLine } from "./moneyRows";
import { payoutShown, heldLine, type PayoutAdjustment, type PayoutBreakdown } from "./payoutAdjustments";
import { approveRunValue, freshCardLine, freshRunCard, runChangedError, type PayoutRunCard } from "./payoutRunGuard";
import { RefundToSendItem, type RefundToSend } from "./RefundToSendItem";
import { CARD_MONEY_KEY } from "./LiveCardMoney";
import { loadCardMoney } from "./cardMoney";
import { bankHoldWarning } from "./bankHold";
import { leftFleetOf } from "./payoutHoldReason";
import { PAID_REASON_HELP, PAID_REASON_LABEL, PAID_REASON_MAX, belowZero, markPaidErrorText, settledAgainstDebt, markPaidOutcome, needsReasonFor, paidReasonIssue, postPayoutPaid, refusedPayoutIds } from "./transferRefused";
import { heldMark, heldNoticeOf } from "./secondApproval"; import { SelfApproveCode } from "./LiveSecondApproval"; // v0.18.226 P1 step 4
import { useKept } from "./keptSentence";
import { moneyPost } from "./moneyKey.ts";
import { readPayoutById } from "./payoutById";
import { NotFoundRecord } from "../ui/NotFoundRecord";

/**
 * Live builds only, in the demo Payouts page (contract v0.9.0 §16, owner real-data decisions part 3): the server's
 * payouts with the lines behind each amount, Create payout by hand, Mark as paid, and the refunds to send by hand
 * (Swish / bank) with Mark as paid. Bank review, holds and payout runs have no server source yet.
 */

export type PayoutLine = { code: string; amount: LiveMoney; count?: number };
export type LivePayout = {
  payoutId: string;
  driverId: string;
  driverName?: string;
  amount: LiveMoney;
  status: string;
  periodStart: string;
  periodEnd: string;
  createdAt: string;
  paidAt?: string;
  paidBy?: string;
  source: "weekly" | "manual";
  tripCount: number;
  lines: PayoutLine[];
  note?: string;
  /** v0.18.92 (BQ-M22, contract.json#priceDisplay.payoutSummary): the admin's two numbers; absent from an older server. */
  summary?: PayoutSummary;
  /** v0.18.209 (contract.json#moveraCredit.payoutParts): each trip's Movera part (signed); absent without credits. */
  moveraParts?: unknown;
  /** v0.18.225 (contract.json#driverPayoutDetails): read by payoutShown ("Driver gets" = the driver page's Payout). */
  breakdown?: PayoutBreakdown;
  adjustments?: PayoutAdjustment[];
  /** v0.18.254 (contract.json#companyPay.payee, L-COMPANY-PAY): whom it is paid to; absent = the driver (companyPay.ts). */
  payee?: unknown;
  /** v0.18.254 (contract.json#companyPay.companyPayout): a company payout's lines per member. */
  memberLines?: unknown;
  /** The bank of the one who is paid (live/bankCheck.ts): its state and last 4, never the full number. */
  bankReview?: unknown;
  /** v0.18.343 round 2 (contract.json#debtModel.driverOwesNetting.view): paid by hand, the part that settled his minus payouts. */
  settledAgainstDebt?: LiveMoney;
};

/** The payout card's two lines (owner 2026-11-14 "how much driver get and how much movera get thats all no details"). */
function SummaryLines({ lines, testId }: { lines: SummaryLine[]; testId: string }) {
  return (
    <dl className="op-split-lines" data-testid={testId}>
      {lines.map((line) => <div key={line.key} className={line.amount.amountMinor < 0 ? "minus" : undefined} data-line={line.key}><dt>{line.label}</dt><dd>{line.text}</dd></div>)}
    </dl>
  );
}

// S5 J9: the line words moved to payoutLines.ts (+ paid_to_movera "Paid to Movera"); kept exported from here.
export { PAYOUT_LINE_LABEL, payoutLineLabel };

const day = (iso: string) => iso.slice(0, 10);

/** The payout list's money cell: the summary's 2 lines when sent, else Payout.amount (an older server). */
function payoutCell(item: LivePayout) {
  const lines = payoutSummaryLines(item);
  if (!lines) return liveMoney(payoutShown(item));
  return <span className="po-summary-cell" data-testid="live-payout-row-summary">{lines.map((line) => <span key={line.key} data-line={line.key}>{line.label} {line.text}<br /></span>)}</span>;
}

function payoutTo(value: unknown): string {
  if (typeof value === "string") return value;
  if (value && typeof value === "object") {
    const to = value as { method?: string; phone?: string; swish?: { phone?: string }; bank?: { iban?: string; accountNumber?: string } };
    if (to.swish?.phone || to.method === "swish") return `Swish ${to.swish?.phone ?? to.phone ?? ""}`.trim();
    if (to.bank) return `${tr("Bank")} ${to.bank.iban ?? to.bank.accountNumber ?? ""}`.trim();
  }
  return tr("Not connected yet");
}

/** The period the server used, not the one that was asked: for a driver who left a fleet it ends when they left. */
const payoutCreatedText = (answer: unknown): string => {
  const { periodStart, periodEnd } = (answer ?? {}) as { periodStart?: unknown; periodEnd?: unknown };
  return typeof periodStart === "string" && typeof periodEnd === "string" ? tr("Payout created for {0} – {1}.", [shortDateTime(periodStart, uiLocale()), shortDateTime(periodEnd, uiLocale())]) : tr("Payout created.");
};

/** L-COMPANY-PAY (0.18.254 companyPay.admin): the driver's name, and for a company payout also "Company: <name>" (existing words only). */
function payeeText(payout: LivePayout): string {
  const payee = payeeOf(payout);
  // L's NO on b3aa493a: release 1 has one company payout per member, so a company payout names the member AND the company.
  return payee.kind === "company" ? `${payout.driverName ?? payout.driverId} · ${tr("{0}: {1}", [tr("Company"), payee.name])}` : payee.name;
}

export function LivePayouts() {
  const { client, can } = useLiveSession();
  const queryClient = useQueryClient();
  // v0.17.2: the payouts of the country and zones picked in the top bar.
  const scope = useMarketScope();
  const zoneFilter = zoneFilterOf(scope.effective);
  const zoneQuery = new URLSearchParams(zoneFilter.params).toString();
  const payouts = useQuery({ queryKey: ["live", "payouts", zoneQuery], queryFn: () => (zoneFilter.denied ? Promise.resolve({ items: [], nextCursor: null } as Page<LivePayout>) : readUncounted<Page<LivePayout>>(client, `/admin/payouts?limit=100${zoneQuery ? `&${zoneQuery}` : ""}`)) });
  const refunds = useQuery({ queryKey: ["live", "refund-payouts"], queryFn: () => client.json<Page<RefundToSend>>("/admin/refunds/payouts?payoutStatus=pending") });
  const drivers = useQuery({ queryKey: ["live", "payout-drivers"], queryFn: () => readAllPages<Driver>(client, "/admin/drivers?limit=200") });
  // Fable security H1: the open card alerts say which payouts Stripe refused (the same read as Payments › card money).
  const cardMoney = useQuery({ queryKey: CARD_MONEY_KEY, enabled: can("finance.read"), retry: false, queryFn: () => loadCardMoney(client) });
  // ?payout=<id> (a transfer_refused card alert's link) picks that payout.
  const [selectedId, setSelectedId] = useState<string | null>(() => (typeof window === "undefined" ? null : new URLSearchParams(window.location.search).get("payout")));
  const [notice, setNotice] = useState("");
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  // Fable security H1: payouts the server answered 400 reason_required for, and the reason typed (how it was paid).
  const [reasonAsked, setReasonAsked] = useState<ReadonlySet<string>>(() => new Set());
  const [paidReason, setPaidReason] = useState("");
  const [paidFailure, setPaidError] = useState<unknown>(null);
  const paidError = useKept(paidFailure);
  // v0.18.226 (payoutHold.bankChange.markPaidByHand): the bank change warning the admin must confirm first.
  const [bankAsk, setBankAsk] = useState<{ payoutId: string; text: string } | null>(null);
  const [form, setForm] = useState({ driverId: "", from: "", to: "", note: "" });
  // BQ-V38 (owner 105 "Refresh, approve again"): the server's fresh card of a run whose Approve was refused (run_changed).
  const [freshCards, setFreshCards] = useState<Record<string, PayoutRunCard>>({});
  const keepFresh = (failure: unknown) => { const card = freshRunCard(failure); if (card) setFreshCards((cards) => ({ ...cards, [`${card.country}|${card.periodEnd}`]: card })); };
  const dropFresh = (key: string) => setFreshCards((cards) => { const next = { ...cards }; delete next[key]; return next; });
  const items = payouts.data?.items ?? [];
  // v0.18.29 A2 (fix job 0) (owner Q4): a manual country's runs wait for one admin's approval, one run per period end.
  const waitingRuns = [...new Set(items.filter((item) => item.status === "pending_approval").map((item) => item.periodEnd))].sort().map((periodEnd) => {
    const rows = items.filter((item) => item.status === "pending_approval" && item.periodEnd === periodEnd);
    const totals = new Map<string, number>();
    for (const row of rows) totals.set(row.amount.currency, (totals.get(row.amount.currency) ?? 0) + row.amount.amountMinor);
    // BQ-M22: each payout's own 2 lines (the server's summary), nothing added up here; an older server: today's totals.
    return { periodEnd, periodStart: rows[0]!.periodStart, rows, count: rows.length, totals: [...totals].map(([currency, amountMinor]) => ({ amountMinor, currency }) as LiveMoney), summaries: runSummaryRows(rows) };
  });
  // A named payout (the address or a click) is that one or none, never another driver's; none named = the first.
  // v0.18.312: a named payout that is not in the list is read by its id. An older server without that read: the line below.
  const listed = selectedId ? items.find((item) => item.payoutId === selectedId) : items[0];
  const oneNeeded = Boolean(selectedId) && !listed && !payouts.isLoading;
  const one = useQuery({ queryKey: ["live", "payouts", "one", selectedId], enabled: oneNeeded, queryFn: () => readPayoutById<LivePayout>(client, selectedId!) });
  const selected = listed ?? (oneNeeded && one.data?.kind === "found" ? one.data.payout : undefined);
  const bank = bankReviewOf(selected?.bankReview);
  // No approved bank, no money: neither the button, nor its reason, nor the pause question (which never passes this).
  const bankStops = Boolean(selected && selected.status !== "paid" && bankStopsPaying(selected));
  const notListed = oneNeeded && one.data?.kind === "unsupported" && payouts.data !== undefined && !payouts.error;
  const canEdit = can("finance.edit");
  // The bank-change question belongs to one payout: any other card on screen (a row, a link, a country, a new list) closes it.
  if (bankAsk && bankAsk.payoutId !== selected?.payoutId) setBankAsk(null);
  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ["live", "payouts"] });
    void queryClient.invalidateQueries({ queryKey: ["live", "refund-payouts"] });
  };
  async function run(action: () => Promise<unknown>, done: string | ((result: unknown) => string)) {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const result = await action();
      setNotice(heldNoticeOf(result) ?? (typeof done === "function" ? done(result) : done)); // v0.18.226 P1 step 4: a held refund says so, never the done text
      refresh();
    } catch (failure) {
      setError(failure);
    } finally {
      setBusy(false);
    }
  }
  const refusedIds = refusedPayoutIds(cardMoney.data?.alerts);
  // Fleet stop (server #444): a paused driver who left a fleet with money earned there: the admin can pay the fleet instead.
  const selectedDriver = drivers.data?.items.find((driver) => driver.driverId === selected?.driverId);
  // L-COMPANY-PAY leftDriver (0.18.254): a left driver's company payout is closed only as paid outside to the company (reason).
  const fleet = (selected ? companyLeft(selected, selectedDriver as never) : null) ?? leftFleetOf(selectedDriver?.payoutHold?.reason);
  const needsReason = needsReasonFor(selected, reasonAsked, refusedIds, fleet !== null);
  const reasonIssue = needsReason ? paidReasonIssue(paidReason) : null;
  async function markPaid(payoutId: string, confirmBankHold = false) {
    if (busy) return;
    setBankAsk(null);
    setBusy(true);
    setError(null);
    setPaidError(null);
    // Fable H1 re-check: success forgets the ask and the text; card_job_running (or any refusal) keeps the typed reason.
    const apply = (result: Parameters<typeof markPaidOutcome>[2]) => {
      const next = markPaidOutcome({ reasonAsked, reason: paidReason }, payoutId, result);
      setReasonAsked(next.reasonAsked);
      setPaidReason(next.reason);
    };
    try {
      // v0.18.226: confirmBankHold only after the admin confirmed the bank change warning below.
      await (confirmBankHold ? postPayoutPaid(client, payoutId, needsReason ? paidReason : null, true) : postPayoutPaid(client, payoutId, needsReason ? paidReason : null));
      apply({ ok: true });
      setNotice(tr("Payout marked as paid."));
      refresh();
      // The server closed the transfer_refused alert (solved): re-read the open card alerts so the field is not asked again.
      await queryClient.invalidateQueries({ queryKey: CARD_MONEY_KEY });
    } catch (failure) {
      // v0.18.226: 409 bank_hold_active = the warning (both last 4, the end), asked below; nothing was paid.
      const warning = bankHoldWarning(failure, (iso) => shortDateTime(iso, uiLocale()));
      if (warning) setBankAsk({ payoutId, text: warning });
      else {
        apply({ ok: false, error: failure });
        setPaidError(failure);
      }
    } finally {
      setBusy(false);
    }
  }
  const fromIso = form.from ? new Date(`${form.from}T00:00:00`).toISOString() : "";
  const toIso = form.to ? new Date(`${form.to}T00:00:00`).toISOString() : "";
  const formIssue = !form.driverId ? tr("Pick a driver.") : !form.from || !form.to ? tr("Pick the first and the last day.") : fromIso >= toIso ? tr("The first day must be before the last day.") : null;

  return (
    <div className="live-payouts" data-testid="live-payouts">
      {notice ? <p className="state-line" role="status">{notice}</p> : null}
      {error ? <ErrorLine error={error} onRetry={() => setError(null)} /> : null}

      <LivePayoutSettings country={scope.market.id} countryName={scope.market.name} />
      {/* v0.18.209 (contract.json#moveraCredit.switch): one switch, for the country picked at the top (default OFF). */}
      <LiveMoveraCredit country={scope.market.id} countryName={scope.market.name} />

      {waitingRuns.length ? (
        <section className="panel fn-panel" aria-label={tr("Runs waiting for approval")} data-testid="live-payout-runs">
          <h3>{tr("Runs waiting for approval")}</h3>
          <ul className="pm-list">
            {waitingRuns.map((runRow) => (
              <li key={runRow.periodEnd} data-run={runRow.periodEnd}>
                <span className="pm-main"><b>{day(runRow.periodStart)} – {day(runRow.periodEnd)}</b><small>{tr("{0} drivers", [runRow.count])}{runRow.summaries ? "" : ` · ${runRow.totals.map(liveMoney).join(" + ")}`}</small>
                  {runRow.summaries ? runRow.summaries.map((row) => <span key={row.payoutId} className="po-run-driver" data-payout={row.payoutId}><small>{row.who}</small><SummaryLines lines={row.lines} testId="live-payout-run-summary" /></span>) : null}</span>
                {freshCards[`${scope.market.id}|${runRow.periodEnd}`] ? <small className="po-run-fresh" data-testid="live-payout-run-fresh">{freshCardLine(freshCards[`${scope.market.id}|${runRow.periodEnd}`]!)}</small> : null}
                <CommandButton command="admin.payout.approveRun" className="dash-btn small" targetId={`${scope.market.id} ${day(runRow.periodEnd)}`} confirmTarget={false} before={tr("Waiting for approval")} after={tr("To pay")} value={approveRunValue({ country: scope.market.id, periodEnd: runRow.periodEnd }, runRow.rows, freshCards[`${scope.market.id}|${runRow.periodEnd}`] ?? null)} disabled={!can("finance.edit")}
                  onError={(failure) => { keepFresh(failure); refresh(); }}
                  onDone={(result) => { dropFresh(`${scope.market.id}|${runRow.periodEnd}`); setNotice(result?.status === "pending_approval" ? tr("Over the limit: waiting for a second admin.") : tr("Run approved: the payouts can be paid.")); refresh(); }}>{tr("Approve run")}</CommandButton>
                {/* v0.18.226 Part B (contract.json#adminApproval.partB): one approval for the whole run; the only admin uses their own code. */}
                <SelfApproveCode withReason doneText={tr("Run approved: the payouts can be paid.")} send={(secondFactor, reason) => moneyPost(client, `payout-run:${scope.market.id}:${runRow.periodEnd}`, "/admin/payouts/runs/approve", { ...approveRunValue({ country: scope.market.id, periodEnd: runRow.periodEnd }, runRow.rows, freshCards[`${scope.market.id}|${runRow.periodEnd}`] ?? null), reason: reason.trim().slice(0, 300), approvalAware: true, secondFactor })
                  .then((answer) => { dropFresh(`${scope.market.id}|${runRow.periodEnd}`); return answer; }, (failure: unknown) => { keepFresh(failure); throw runChangedError(failure) ?? failure; }).finally(refresh)} />
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <section className="panel fn-panel" aria-label={tr("Payouts")}>
        <h3>{tr("Payouts")}</h3>
        <p className="op-help">{tr("Every week (Monday to Monday) the server makes one payout per driver. Amount = trips + waiting + pickup pay + bonus + tips + fees − cash collected; below zero, the driver owes Movera.")}</p>
        {payouts.isLoading ? <p className="state-line">{tr("Loading.")}</p> : payouts.error ? <ErrorLine error={payouts.error} onRetry={() => void payouts.refetch()} /> : items.length === 0 ? <p className="dx-calm">{tr("No payouts yet.")}</p> : (
          <table className="data-table" data-testid="live-payout-list">
            <thead><tr><th scope="col">{tr("Period")}</th><th scope="col">{tr("Driver")}</th><th scope="col">{tr("Trips")}</th><th scope="col">{tr("Amount")}</th><th scope="col">{tr("Status")}</th><th scope="col">{tr("Made by")}</th></tr></thead>
            <tbody>
              {items.map((item) => (
                <tr key={item.payoutId} className={item.payoutId === selected?.payoutId ? "selected" : undefined} onClick={() => { if (item.payoutId !== selected?.payoutId) { setPaidReason(""); setPaidError(null); } setSelectedId(item.payoutId); }} data-payout={item.payoutId}>
                  <td>{day(item.periodStart)} – {day(item.periodEnd)}</td>
                  <td>{payeeText(item)}</td>
                  <td>{item.tripCount}</td>
                  <td className={item.amount.amountMinor < 0 ? "minus" : undefined}>{payoutCell(item)}</td>
                  <td>{item.status === "paid" ? tr("Paid") : item.status === "pending_approval" ? tr("Waiting for approval") : tr("To pay")}</td>
                  <td>{item.source === "weekly" ? tr("Weekly") : tr("By hand")}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      {oneNeeded && one.isLoading ? <p className="state-line">{tr("Loading.")}</p> : null}
      {oneNeeded && one.error ? <ErrorLine error={one.error} onRetry={() => void one.refetch()} /> : null}
      {oneNeeded && one.data?.kind === "missing" ? <NotFoundRecord kind="Payout" id={selectedId!} list="/payouts" back={tr("Back to payouts")} /> : null}
      {notListed ? <p className="state-line" role="status" data-testid="live-payout-not-listed">{tr("This payout is not in the list shown here. Choose its country in the top bar, or open it from the driver's page.")}</p> : null}
      {selected ? (
        <article className="panel fn-panel" data-testid="live-payout-detail">
          <h3>{payeeText(selected)} · {day(selected.periodStart)} – {day(selected.periodEnd)}</h3>
          {/* BQ-M22 (contract.json#priceDisplay.payoutSummary.display): exactly the 2 lines of Payout.summary, no other detail.
              An older server (no summary) keeps today's card (the server's lines and Payout.amount), nothing worked out. */}
          {payoutSummaryLines(selected) ? <SummaryLines lines={payoutSummaryLines(selected)!} testId="live-payout-summary" /> : (
            <dl className="op-split-lines" data-testid="live-payout-lines">
              {selected.lines.map((line) => (
                <div key={line.code} className={line.amount.amountMinor < 0 ? "minus" : undefined} data-line={line.code}>
                  <dt>{payoutLineLabel(line.code)}{line.count !== undefined ? ` (${line.count})` : ""}</dt>
                  <dd>{liveMoney(line.amount)}</dd>
                </div>
              ))}
              <div className="total"><dt>{payoutShown(selected).amountMinor < 0 ? tr("The driver owes Movera") : tr("Driver gets")}</dt><dd>{liveMoney(payoutShown(selected))}</dd></div>
            </dl>
          )}
          {/* v0.18.343 round 2 (contract.json#debtModel.driverOwesNetting.view): of which settled against debt. */}
          {settledAgainstDebt(selected) ? <p className="op-help" data-testid="payout-settled-debt">{tr("Of which settled against debt: {0}", [liveMoney(settledAgainstDebt(selected)!)])}</p> : null}
          {/* L-COMPANY-PAY (0.18.254 companyPay.admin): a company payout's lines per member (release 1: the member). */}
          {memberLinesOf(selected).length ? (
            <table className="data-table" data-testid="payout-member-lines">
              <thead><tr><th scope="col">{tr("Driver")}</th><th scope="col">{tr("Trips")}</th><th scope="col">{tr("Amount")}</th></tr></thead>
              <tbody>{memberLinesOf(selected).map((line) => <tr key={line.driverId}><td>{line.driverName ?? line.driverId}</td><td>{line.tripCount}</td><td className={line.amount.amountMinor < 0 ? "minus" : undefined}>{liveMoney(line.amount)}</td></tr>)}</tbody>
            </table>
          ) : null}
          {/* Wallet follow-up 2 (#255 breakdown.held): the part of the card transfer held out and sent in a later transfer. */}
          {heldLine(selected.breakdown?.held) ? <p className="op-help" data-testid="payout-held">{tr(heldLine(selected.breakdown?.held)!.text, [liveMoney(heldLine(selected.breakdown?.held)!.amount)])}</p> : null}
          {/* Owner 2026-12-11: only on a payout that has Movera's line (live/moveraCredit.ts hasCreditLine); otherwise nothing is added. */}
          {hasCreditLine(selected.lines) ? <p className="op-help" data-testid="payout-credit-lines-help">{trx(CREDIT_LINES_HELP)}</p> : null}
          {/* v0.18.209 (contract.json#moveraCredit.payoutParts): each trip's Movera part and its CSV; nothing without parts. */}
          <LivePayoutParts payout={selected} />
          <p className="op-help">{selected.status === "paid" ? tr("Paid {0}.", [selected.paidAt ? day(selected.paidAt) : ""]) : tr("Not paid yet.")} {selected.note ?? ""}</p>
          <p className="op-help" data-testid="payout-bank">{tr("Bank details")}: {bank ? [bank.last4 ? `•••• ${bank.last4}` : "", statusLabel(bankRowState(null, null, bank), "documentStatus")].filter(Boolean).join(" · ") : <NotConnected />}</p>
          {/* Fable security H1 (contract.json#cardPayments.transferRefused): a transfer Stripe refused is closed with a
              required reason (5-500 characters, how it was paid), and so is fleet money the admin paid the fleet; every other payout's Mark as paid sends {} as before. */}
          {needsReason && !bankStops && canEdit ? (
            <label className="po-paid-reason" data-testid="payout-paid-reason">{tr(PAID_REASON_LABEL)}
              <textarea aria-label={tr(PAID_REASON_LABEL)} required minLength={5} maxLength={PAID_REASON_MAX} rows={2} value={paidReason} onChange={(event) => setPaidReason(event.target.value)} />
              {fleet ? <small className="op-help" data-testid="payout-paid-reason-fleet">{tr("This driver is no longer in the fleet {0} and has money earned there. If you paid the fleet outside Movera, write how.", [fleet])}</small> : null}
              <small className="op-help" data-testid="payout-paid-reason-help">{tr(PAID_REASON_HELP)}</small>
              {reasonIssue ? <small className="op-help">{reasonIssue}</small> : null}
            </label>
          ) : null}
          {paidError ? <p className="state-line live-error" role="alert" data-testid="payout-paid-error">{markPaidErrorText(paidError, fleet !== null)}</p> : null}
          {bankAsk && !bankStops ? (
            <div className="fd-banner red" role="alert" data-testid="payout-bank-hold-ask">
              <p>{bankAsk.text}</p>
              <button type="button" className="dash-btn small" data-command="admin.payment.markPaid" disabled={busy} onClick={() => { if (bankAsk.payoutId === selected.payoutId) void markPaid(bankAsk.payoutId, true); else setBankAsk(null); }}>{tr("Mark paid anyway")}</button>
              <button type="button" className="dash-btn small ghost" data-command="admin.confirm.cancel" disabled={busy} onClick={() => setBankAsk(null)}>{tr("Cancel")}</button>
            </div>
          ) : null}
          {/* v0.18.343 (contract.json#priceDisplay.payoutSummary.markPaidBelowZero): no Mark as paid on a payout below 0. */}
          {belowZero(selected) && selected.status !== "paid" ? <p className="op-help" role="note" data-testid="payout-below-zero">{tr("This driver owes Movera on this payout. Use \"Driver paid Movera\" with the amount received.")}</p> : bankStops ? <p className="fd-banner red" role="note" data-testid="payout-bank-stops">{tr("The bank is not approved. This payout cannot be paid yet.")}</p> : canEdit ? <button type="button" className="primary-btn" data-command="admin.payment.markPaid" disabled={busy || selected.status === "paid" || selected.status === "pending_approval" || Boolean(reasonIssue)} title={selected.status === "pending_approval" ? tr("Approve the run first.") : undefined} onClick={() => void markPaid(selected.payoutId)}>{tr("Mark as paid")}</button> : null}
        </article>
      ) : null}

      {/* v0.18.209 (contract.json#moveraCredit.views): the picked payout's trips and week, credit beside cash. */}
      {selected ? <LiveCreditLedger payout={selected} /> : null}

      <section className="panel fn-panel" aria-label={tr("Create payout")} data-testid="live-payout-create">
        <h3>{tr("Create payout")}</h3>
        <p className="op-help">{tr("For one driver and a date range. Trips already in a payout are not counted again.")}</p>
        <div className="field-grid">
          <label>{tr("Driver")}
            <select aria-label={tr("Payout driver")} value={form.driverId} onChange={(event) => setForm({ ...form, driverId: event.target.value })}>
              <option value="">{tr("Pick a driver")}</option>
              {(drivers.data?.items ?? []).map((driver) => <option key={driver.driverId} value={driver.driverId}>{[driver.firstName, driver.lastName].filter(Boolean).join(" ")}</option>)}
            </select>
          </label>
          <label>{tr("First day")}<DateInput aria-label={tr("First day")} value={form.from} onChange={(event) => setForm({ ...form, from: event.target.value })} /></label>
          <label>{tr("Up to (not included)")}<DateInput aria-label={tr("Up to (not included)")} value={form.to} onChange={(event) => setForm({ ...form, to: event.target.value })} /></label>
          <label>{tr("Note")}<input aria-label={tr("Payout note")} value={form.note} onChange={(event) => setForm({ ...form, note: event.target.value })} /></label>
        </div>
        {drivers.error ? <ErrorLine error={drivers.error} onRetry={() => void drivers.refetch()} /> : null}
        {drivers.data?.cut ? <p className="op-help" data-testid="drivers-list-cut">{tr(LIST_CUT_WORDS, [String(drivers.data.items.length)])}</p> : null}
        {formIssue ? <p className="op-help">{formIssue}</p> : null}
        <button type="button" className="secondary-btn" data-command="admin.payout.schedule" disabled={busy || Boolean(formIssue)} onClick={() => void run(async () => heldMark(await moneyPost(client, `payout-create:${form.driverId}:${fromIso}:${toIso}`, "/admin/payouts", { driverId: form.driverId, from: fromIso, to: toIso, ...(form.note ? { note: form.note } : {}), approvalAware: true })), payoutCreatedText)}>{tr("Create payout")}</button>
        <SelfApproveCode disabled={busy || Boolean(formIssue)} doneText={payoutCreatedText} send={(secondFactor) => moneyPost(client, `payout-create:${form.driverId}:${fromIso}:${toIso}`, "/admin/payouts", { driverId: form.driverId, from: fromIso, to: toIso, ...(form.note ? { note: form.note } : {}), approvalAware: true, secondFactor }).finally(refresh)} />{/* v0.18.226 Part B */}
      </section>

      <section className="panel fn-panel" aria-label={tr("Refunds to send by hand")} data-testid="live-refunds-to-send">
        <h3>{tr("Refunds to send by hand")}</h3>
        {refunds.isLoading ? <p className="state-line">{tr("Loading.")}</p> : refunds.error ? <ErrorLine error={refunds.error} onRetry={() => void refunds.refetch()} /> : (refunds.data?.items ?? []).length === 0 ? <p className="dx-calm">{tr("No refund waits to be sent.")}</p> : (
          <ul className="pm-list">
            {(refunds.data?.items ?? []).map((item) => (
              // Fable security C1: a card refund (destination card) says Back to card and has no Mark as paid.
              <RefundToSendItem key={item.refundId} item={item} to={payoutTo(item.payoutTo)} busy={busy} onMarkPaid={() => void run(async () => heldMark(await moneyPost(client, `refund-paid:${item.refundId}`, `/admin/refunds/${encodeURIComponent(item.refundId)}/paid`, { approvalAware: true })), tr("Refund marked as paid."))} selfApprove={<SelfApproveCode doneText={tr("Refund marked as paid.")} send={(secondFactor) => moneyPost(client, `refund-paid:${item.refundId}`, `/admin/refunds/${encodeURIComponent(item.refundId)}/paid`, { approvalAware: true, secondFactor })} />} />
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
