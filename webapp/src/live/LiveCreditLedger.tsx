import { useQuery } from "@tanstack/react-query";
import { tr, trx } from "../i18n";
import { useLiveSession } from "./LiveSessionContext";
import { liveMoney } from "./format";
import { CREDIT_LEDGER_TEXT, CREDIT_LINES_HELP, CREDIT_LINE_TEXT, hasCreditLine, ledgerRowOf, ledgerTripsPath, weeklyBalanceOf, type BalancePayout, type LedgerTrip } from "./moveraCredit";
import { ErrorLine } from "./ui";
import type { Page } from "./types";

/**
 * v0.18.209 (contract.json#moveraCredit.views / payoutLine; approved mockup Rules plan/mockups/lane-b-admin-ledger.png):
 * Payouts › Earnings ledger of the payout picked in the list. The driver's trips of the payout's period — full price,
 * cash collected in the car, Movera credit, what the driver earns, pay method — and the week's balance from the
 * payout's own lines. A credit shows the same number to the minor unit as the driver's and the rider's views.
 *
 * Tax labels (contract.json#moveraCredit.labels, research 2026-12-11): the driver's VAT base and the commission are on the
 * FULL fare, so Movera's part reads texts.line ("Movera promotion") and each amount carries texts.ledgerLine ("Promotion
 * paid by Movera on behalf of the rider, part of the fare for trip X").
 */
export function LiveCreditLedger({ payout }: { payout: BalancePayout & { payoutId: string; driverId: string; driverName?: string; periodStart: string; periodEnd: string } }) {
  const { client } = useLiveSession();
  const path = ledgerTripsPath(payout);
  const trips = useQuery({ queryKey: ["live", "credit-ledger", path], queryFn: () => client.json<Page<LedgerTrip>>(path) });
  const balance = weeklyBalanceOf(payout);
  const rows = (trips.data?.items ?? []).map(ledgerRowOf);
  const who = payout.driverName ?? payout.driverId;
  return (
    <section className="panel fn-panel" aria-label={tr("Earnings ledger")} data-testid="live-credit-ledger">
      <h3>{tr("Earnings ledger")}</h3>
      <h4>{tr("Trips")}</h4>
      {trips.isLoading ? <p className="state-line">{tr("Loading.")}</p> : trips.error ? <ErrorLine error={trips.error} onRetry={() => void trips.refetch()} /> : rows.length === 0 ? <p className="dx-calm">{tr("No trips in this period.")}</p> : (
        <table className="data-table" data-testid="credit-ledger-trips">
          <thead><tr><th scope="col">{tr("Trip")}</th><th scope="col">{tr("Driver")}</th><th scope="col" className="num">{tr("Full price")}</th><th scope="col" className="num">{tr("Cash collected")}</th><th scope="col" className="num">{trx(CREDIT_LINE_TEXT)}</th><th scope="col" className="num">{tr("Driver earns")}</th><th scope="col">{tr("Pay method")}</th></tr></thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.tripId} data-trip={row.tripId}>
                <td>{row.tripId}</td>
                <td>{row.driverName}</td>
                <td className="num">{liveMoney(row.fullPrice)}</td>
                <td className="num">{row.payInCar ? liveMoney(row.cashCollected) : "—"}</td>
                <td className={`num${row.moveraCredit.amountMinor > 0 && !row.reversed ? " plus" : ""}`} data-credit={row.moveraCredit.amountMinor} title={row.moveraCredit.amountMinor > 0 ? trx(CREDIT_LEDGER_TEXT, [row.tripId]) : undefined}>
                  {row.moveraCredit.amountMinor > 0 ? `+${liveMoney(row.moveraCredit)}` : liveMoney(row.moveraCredit)}
                  {row.reversed ? <small className="mc-reversed"> · {tr("reversed")}</small> : null}
                </td>
                <td className="num">{row.driverEarns ? liveMoney(row.driverEarns) : "—"}</td>
                <td>{row.payInCar ? tr("Pay in car") : "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <h4>{tr("Driver weekly balance — {0}", [who])}</h4>
      <dl className="op-split-lines" data-testid="credit-ledger-balance">
        <div data-line="collected"><dt>{tr("Collected in car (kept by driver)")}</dt><dd>{liveMoney(balance.collectedInCar)}</dd></div>
        <div data-line="movera_credit" className={balance.moveraCredit.amountMinor > 0 ? "plus" : balance.moveraCredit.amountMinor < 0 ? "minus" : undefined}><dt>{tr("Movera promotion, owed to the driver")}</dt><dd>{balance.moveraCredit.amountMinor > 0 ? `+${liveMoney(balance.moveraCredit)}` : liveMoney(balance.moveraCredit)}</dd></div>
        <div className="total" data-line="payout"><dt>{balance.payout.amountMinor < 0 ? tr("The driver owes Movera") : tr("Weekly payout to driver (Movera promotion paid out)")}</dt><dd>{liveMoney(balance.payout)}</dd></div>
      </dl>
      {hasCreditLine(payout.lines) ? <p className="op-help" data-testid="credit-ledger-lines-help">{trx(CREDIT_LINES_HELP)}</p> : null}
      <p className="op-help" data-testid="credit-ledger-tax-note">{tr("Movera promotion: a promotion paid by Movera on behalf of the rider, part of the fare. The driver's VAT and the commission are on the full fare.")}</p>
      <p className="op-help">{balance.paid ? tr("Status: paid in the weekly payout, {0}.", [payout.paidAt ? payout.paidAt.slice(0, 10) : ""]) : tr("Status: not paid yet.")}</p>
    </section>
  );
}
