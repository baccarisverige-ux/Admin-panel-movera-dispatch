import { tr, trx } from "../i18n";
import { liveMoney } from "./format";
import { MOVERA_PARTS_CSV, MOVERA_PARTS_TITLE, RECEIPT_NUMBER_TEXT, moveraPartsCsv, moveraPartsFileName, moveraPartsOf } from "./taximeterLine";

/**
 * v0.18.209 (contract.json#moveraCredit.payoutParts; owner 2026-12-11; Fable build order D): the picked payout's Movera
 * parts, one row per trip (date and time, receipt number, signed amount: a reversal is its own negative row), exactly as
 * the server sent them, and the CSV of the same rows. Nothing shown when the payout has none.
 */
export function LivePayoutParts({ payout }: { payout: { payoutId: string; moveraParts?: unknown } }) {
  const parts = moveraPartsOf(payout);
  if (parts.length === 0) return null;
  const when = (iso: string) => new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
  function download() {
    const blob = new Blob([moveraPartsCsv(payout.payoutId, parts)], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = moveraPartsFileName(payout.payoutId);
    document.body.append(link);
    link.click();
    link.remove();
    globalThis.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  return (
    <section className="po-movera-parts" data-testid="live-payout-movera-parts" aria-label={trx(MOVERA_PARTS_TITLE)}>
      <h4>{trx(MOVERA_PARTS_TITLE)}</h4>
      <table className="data-table">
        <thead><tr><th scope="col">{tr("Trip")}</th><th scope="col">{tr("Ended")}</th><th scope="col">{trx(RECEIPT_NUMBER_TEXT)}</th><th scope="col">{tr("Amount")}</th></tr></thead>
        <tbody>
          {parts.map((part, index) => (
            <tr key={`${part.tripId}-${index}`} data-trip={part.tripId} className={part.amount.amountMinor < 0 ? "minus" : undefined}>
              <td>{part.tripId}</td>
              <td>{when(part.endedAt)}</td>
              <td>{part.receiptNumber ?? "—"}</td>
              <td>{liveMoney(part.amount)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <button type="button" className="secondary-btn" data-command="admin.payout.moveraPartsCsv" data-testid="payout-movera-parts-csv" onClick={download}>{trx(MOVERA_PARTS_CSV)}</button>
    </section>
  );
}
