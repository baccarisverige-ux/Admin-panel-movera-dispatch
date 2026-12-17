import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { FileText } from "lucide-react";
import { tr, trx } from "../i18n";
import { ConfirmInfo } from "../ui/ConfirmInfo";
import { Modal } from "../ui/Modal";
import { useLiveSessionMaybe, useLiveSession } from "./LiveSessionContext";
import { errorText, liveMoney } from "./format";
import { DateText, ErrorLine } from "./ui";
import { panelState, type InvoiceStatus } from "./invoiceAdmin";

type CreditNoteRow = { creditNoteId: string; number: string; issuedAt: string; totals: { amountMinor: number } };
type InvoiceView = { invoice: { number: string; issuedAt: string; currency: string; totals: { amountMinor: number } }; creditNotes: CreditNoteRow[] };

/**
 * v0.18.226 P1b admin step C (contract.json#sellerDetails.invoice.status, .routes, .pdf; Fable admin plan C): the trip's
 * invoice panel. It reads GET /admin/trips/{tripId}/invoice/status, which never creates anything. Made: number and date,
 * View (the audited JSON read with the credit notes) and the PDFs. Not made and possible: "Create invoice" behind a
 * confirm (it uses the seller's next invoice number; no number is shown in advance). Not possible: the reason in words.
 */
export function LiveTripInvoice({ tripId }: { tripId: string }) {
  const live = useLiveSessionMaybe();
  if (!live) return null;
  return <Panel tripId={tripId} />;
}

function Panel({ tripId }: { tripId: string }) {
  const { client, can } = useLiveSession();
  const queryClient = useQueryClient();
  const base = `/admin/trips/${encodeURIComponent(tripId)}`;
  const key = ["live", "trip-invoice-status", tripId];
  const status = useQuery({ queryKey: key, enabled: can("trips.read"), queryFn: () => client.json<InvoiceStatus>(`${base}/invoice/status`) });
  const [view, setView] = useState<InvoiceView | null>(null);
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState("");

  if (!can("trips.read")) return null;
  if (status.error) return <ErrorLine error={status.error} onRetry={() => void status.refetch()} />;
  if (!status.data) return <p className="state-line">{tr("Loading.")}</p>;
  const s = status.data;
  const state = panelState(s);

  async function readView() {
    setBusy(true);
    setFailure("");
    try {
      setView(await client.json<InvoiceView>(`${base}/invoice`));
      setAsking(false);
      void queryClient.invalidateQueries({ queryKey: key });
    } catch (error) {
      setFailure(errorText(error));
      void queryClient.invalidateQueries({ queryKey: key });
    } finally {
      setBusy(false);
    }
  }

  async function download(path: string, name: string) {
    setFailure("");
    try {
      const { blob } = await client.blob(path);
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = name;
      link.click();
      URL.revokeObjectURL(url);
    } catch (error) {
      setFailure(errorText(error));
    }
  }

  return (
    <section className="panel" data-testid="trip-invoice" data-state={state.kind} aria-label={tr("Invoice")}>
      <h4 className="op-sub"><FileText size={14} aria-hidden="true" /> {tr("Invoice")}</h4>
      {state.kind === "exists" ? (
        <>
          <p className="fd-sub" data-testid="trip-invoice-number">{tr("Invoice {0}", [s.number ?? "—"])} · <DateText value={s.issuedAt ?? ""} /> · {tr("Credit notes: {0}", [s.creditNotes])}</p>
          <div className="actions">
            <button type="button" className="secondary-btn" data-command="admin.server.tripInvoiceDownload" disabled={busy} onClick={() => void readView()}>{tr("View")}</button>
            <button type="button" className="secondary-btn" data-command="admin.server.tripInvoiceDownload" onClick={() => void download(`${base}/invoice.pdf`, `${s.number ?? "invoice"}.pdf`)}>{tr("Download PDF")}</button>
          </div>
        </>
      ) : state.kind === "create" ? (
        <>
          <p className="fd-sub">{tr("No invoice yet. The rider gets one on request; you can make it here.")}</p>
          <div className="actions">
            <button type="button" className="primary-btn" data-command="admin.server.tripInvoiceCreate" onClick={() => { setFailure(""); setAsking(true); }}>{tr("Create invoice")}</button>
          </div>
        </>
      ) : (
        <p className="fd-banner amber" data-testid="trip-invoice-blocked">
          {trx(state.text)}{state.details.length ? ` ${tr("Missing: {0}.", [state.details.join(", ")])}` : ""}
        </p>
      )}
      {view ? (
        <div data-testid="trip-invoice-view">
          <p className="fd-sub">{tr("Total {0}", [liveMoney({ amountMinor: view.invoice.totals.amountMinor, currency: view.invoice.currency })])}</p>
          {view.creditNotes.length ? (
            <table className="live-table">
              <thead><tr><th>{tr("Credit note")}</th><th>{tr("Date")}</th><th>{tr("Amount")}</th><th /></tr></thead>
              <tbody>
                {view.creditNotes.map((note) => (
                  <tr key={note.creditNoteId}>
                    <td>{note.number}</td>
                    <td><DateText value={note.issuedAt} /></td>
                    <td>{liveMoney({ amountMinor: note.totals.amountMinor, currency: view.invoice.currency })}</td>
                    <td><button type="button" className="link-action" data-command="admin.server.creditNoteDownload" onClick={() => void download(`${base}/credit-notes/${encodeURIComponent(note.creditNoteId)}.pdf`, `${note.number}.pdf`)}>{tr("Download PDF")}</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : <p className="state-line">{tr("No credit notes.")}</p>}
        </div>
      ) : null}
      {failure ? <p className="state-line live-error" role="alert">{failure}</p> : null}
      {asking ? (
        <Modal open title={tr("Create invoice")} onClose={() => setAsking(false)}>
          <div className="live-form" data-testid="trip-invoice-confirm">
            <p className="fd-banner amber">{tr("This creates the invoice for this ride and uses the seller's next invoice number. It cannot be undone.")}</p>
            <ConfirmInfo
              what={tr("The ride's invoice, with the seller's next invoice number.")}
              change={tr("Invoice of this ride: none → made")}
              where={tr("Only this ride.")}
              who={tr("The rider (the same invoice in the app) and the seller company (its number series).")}
              when={tr("At once.")}
              money={tr("No money moves.")}
              undo={tr("It cannot be undone. A later refund gives a credit note.")}
              command="admin.server.tripInvoiceCreate"
            />
            {failure ? <p className="state-line live-error" role="alert">{failure}</p> : null}
            <div className="actions">
              <button type="button" data-command="admin.confirm.cancel" className="secondary-btn" onClick={() => setAsking(false)}>{tr("Cancel")}</button>
              <button type="button" className="primary-btn" data-command="admin.server.tripInvoiceCreate" disabled={busy} onClick={() => void readView()}>{busy ? tr("Saving.") : tr("Create invoice")}</button>
            </div>
          </div>
        </Modal>
      ) : null}
    </section>
  );
}
