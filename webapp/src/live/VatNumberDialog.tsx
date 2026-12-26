import { useEffect, useState } from "react";
import { tr, trx } from "../i18n";
import { ConfirmInfo } from "../ui/ConfirmInfo";
import { Modal } from "../ui/Modal";
import { FilePreview, LOADING_FILE, loadFile, type FileView } from "./filePreview";
import { errorText } from "./format";
import { sellerBody, sellerFormOf, type SellerForm } from "./invoiceAdmin";
import { useLiveSession } from "./LiveSessionContext";
import type { Fleet, FleetView } from "./types";
import { ErrorLine, isVersionMismatch } from "./ui";

export type VatDocument = { documentId: string; name: string; type: string; approved: boolean; fleetId: string };

/**
 * "VAT number" on a document's row (owner 2026-12-26, pictures vat-1 and vat-2): the document beside the company's VAT
 * answer and number, saved with PUT /admin/fleets/{fleetId}/seller-details as Company details (seller) does. The reason
 * is sent by itself. The number is never logged or toasted.
 */
export function VatNumberDialog({ document, onClose, onSaved }: { document: VatDocument | null; onClose: () => void; onSaved: (fleetId: string) => void }) {
  return (
    <Modal open={document !== null} title={tr("VAT number")} onClose={onClose}>
      {document ? <VatForm key={document.documentId} document={document} onClose={onClose} onSaved={onSaved} /> : null}
    </Modal>
  );
}

function VatForm({ document, onClose, onSaved }: { document: VatDocument; onClose: () => void; onSaved: (fleetId: string) => void }) {
  const { client } = useLiveSession();
  const { documentId, fleetId } = document;
  const path = `/admin/fleets/${encodeURIComponent(fleetId)}`;
  const [file, setFile] = useState<FileView>(LOADING_FILE);
  const [fleet, setFleet] = useState<Fleet | null>(null);
  const [form, setForm] = useState<SellerForm | null>(null);
  const [readError, setReadError] = useState<unknown>(null);
  const [failure, setFailure] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let gone = false;
    let url: string | null = null;
    void loadFile(client, documentId).then((view) => {
      url = view.url;
      if (!gone) setFile(view);
      else if (url) URL.revokeObjectURL(url);
    });
    client.json<FleetView>(path).then((view) => {
      if (gone) return;
      setFleet(view.fleet);
      setForm(sellerFormOf(view.fleet));
    }, (error: unknown) => { if (!gone) setReadError(error); });
    return () => {
      gone = true;
      if (url) URL.revokeObjectURL(url);
    };
  }, [client, documentId, path]);

  const blocked = busy || !fleet || !form || form.vat === "unknown" || (form.vat === "yes" && !form.vatNumber.trim());
  async function save() {
    if (blocked || !fleet || !form) return;
    const built = sellerBody(fleet, { ...form, reason: document.approved ? tr("Typed from the approved document") : tr("Typed from the document") });
    if ("problem" in built) { setFailure(trx(built.problem)); return; }
    setBusy(true);
    setFailure("");
    try {
      await client.put<Fleet>(`${path}/seller-details`, built.body);
      onSaved(fleetId);
      onClose();
    } catch (error) {
      const changed = isVersionMismatch(error);
      // The company is read again, so the next Save can pass. Changed by someone else: what is stored now is shown.
      const now = await client.json<FleetView>(path).then((view) => view.fleet, () => null);
      if (now) setFleet(now);
      if (now && changed) setForm(sellerFormOf(now));
      setFailure(changed ? tr("Someone else changed this record. It was reloaded; check it and try again.") : errorText(error));
      setBusy(false);
    }
  }

  return (
    <form className="live-dialog" data-testid="vat-number-dialog" onSubmit={(event) => { event.preventDefault(); void save(); }}>
      <div className="live-compare">
        <figure className="live-compare-side">
          <figcaption><strong>{document.name}</strong></figcaption>
          <FilePreview view={file} name={document.name} type={document.type} />
        </figure>
        <div className="live-compare-side">
          {readError ? <ErrorLine error={readError} /> : !form ? <p className="state-line">{tr("Loading.")}</p> : (
            <fieldset className="live-vat-answer">
              <legend><strong>{tr("VAT registered")}</strong></legend>
              <label className="check-row"><input type="radio" name="vat-row-answer" checked={form.vat === "yes"} onChange={() => setForm({ ...form, vat: "yes" })} /> {tr("Yes")}</label>
              <label className="check-row"><input type="radio" name="vat-row-answer" checked={form.vat === "no"} onChange={() => setForm({ ...form, vat: "no" })} /> {tr("No")}</label>
              {form.vat === "yes" ? (
                <label>
                  {tr("VAT number")}
                  <input value={form.vatNumber} maxLength={40} autoComplete="off" onChange={(event) => setForm({ ...form, vatNumber: event.target.value })} />
                </label>
              ) : null}
            </fieldset>
          )}
        </div>
      </div>
      {failure ? <p className="state-line live-error" role="alert">{failure}</p> : null}
      <ConfirmInfo
        what={tr("The company's address and VAT details, as the seller on its rides' invoices.")}
        change={tr("Company details of {0}", [fleet?.name ?? ""])}
        where={tr("Only this company.")}
        who={tr("Invoices of this company's rides made from now on. The owner sees the change in the driver app.")}
        when={tr("At once. An invoice already made never changes.")}
        money={tr("No money moves.")}
        undo={tr("Edit again with the earlier values; the history keeps both.")}
        command="admin.server.fleetSellerDetails"
      />
      <div className="actions">
        <button type="submit" className="primary-btn" data-command="admin.server.fleetSellerDetails" disabled={blocked}>{busy ? tr("Saving.") : tr("Save")}</button>
        <button type="button" className="secondary-btn" data-command="admin.server.dialogCancel" onClick={onClose} disabled={busy}>{tr("Cancel")}</button>
      </div>
    </form>
  );
}
