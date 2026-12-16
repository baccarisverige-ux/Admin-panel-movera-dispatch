import { useEffect, useState } from "react";
import { Check } from "lucide-react";
import { ConfirmInfo } from "../ui/ConfirmInfo";
import { Modal } from "../ui/Modal";
import { tr } from "../i18n";
import { useLiveSession } from "./LiveSessionContext";
import { ErrorLine } from "./ui";
import { reasonValid, type ChecksState, type NumbersInput } from "./documentNumbers";
import type { FleetView } from "./types";

/**
 * v0.18.226 (contract.json#documentNumbers.adminEdit): add or correct a company's licence number, with a reason
 * (PATCH /admin/fleets/{fleetId}/licence-number, drivers.activate). The fleet's version is read when the dialog opens;
 * a 409 version_mismatch shows its line and the admin sends again. The number is never logged or toasted.
 */
export function LicenceNumberDialog({ open, fleetId, current, onClose, onSaved }: { open: boolean; fleetId: string | undefined; current?: string | undefined; onClose: () => void; onSaved: () => void }) {
  const { client } = useLiveSession();
  const [number, setNumber] = useState("");
  const [reason, setReason] = useState("");
  const [version, setVersion] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  useEffect(() => {
    if (!open || !fleetId) return;
    setNumber(current ?? "");
    setReason(tr("Typed from the approved document"));
    setError(null);
    setBusy(false);
    setVersion(null);
    let gone = false;
    client.json<FleetView>(`/admin/fleets/${encodeURIComponent(fleetId)}`).then((view) => { if (!gone) setVersion(view.fleet.version); }, (failure) => { if (!gone) setError(failure); });
    return () => { gone = true; };
  }, [open, fleetId, current, client]);
  const blocked = busy || version === null || number.trim() === "" || !reasonValid(reason);
  return (
    <Modal open={open} title={current ? tr("Edit licence number") : tr("Add licence number")} onClose={onClose}>
      <form
        className="live-dialog"
        data-testid="licence-number-dialog"
        onSubmit={async (event) => {
          event.preventDefault();
          if (blocked || !fleetId || version === null) return;
          setBusy(true);
          setError(null);
          try {
            await client.patch(`/admin/fleets/${encodeURIComponent(fleetId)}/licence-number`, { expectedVersion: version, licenceNumber: number, reason: reason.trim() });
            onSaved();
            onClose();
          } catch (failure) {
            setError(failure);
            // A newer fleet version: read it again so the next send can pass.
            client.json<FleetView>(`/admin/fleets/${encodeURIComponent(fleetId)}`).then((view) => setVersion(view.fleet.version), () => undefined);
          } finally {
            setBusy(false);
          }
        }}
      >
        <p>{tr("The licence number is saved on the company and printed on rider invoices. Type the number shown on the approved document.")}</p>
        <ConfirmInfo what={<>{current ? tr("Edit licence number") : tr("Add licence number")}</>} command="admin.server.licenceNumber" />
        <label>
          {tr("Licence number")}
          <input data-testid="licence-number-input" value={number} maxLength={30} autoComplete="off" onChange={(event) => setNumber(event.target.value)} aria-invalid={number.trim() === ""} />
        </label>
        <label>
          {tr("Why (required, 3 to 300 characters)")}
          <textarea data-testid="licence-number-reason" value={reason} maxLength={300} rows={2} onChange={(event) => setReason(event.target.value)} aria-invalid={!reasonValid(reason)} />
        </label>
        {error ? <ErrorLine error={error} /> : null}
        <div className="actions">
          <button data-command="admin.server.licenceNumber" type="submit" className="primary-btn" disabled={blocked}>{busy ? tr("Sending.") : tr("Save licence number")}</button>
          <button data-command="admin.server.dialogCancel" type="button" className="secondary-btn" onClick={onClose} disabled={busy}>{tr("Cancel")}</button>
        </div>
      </form>
    </Modal>
  );
}

/** The fields Approve needs for a licence / company / car registration document (the DecisionDialog's `extra`). */
export function DocumentNumberFields({ field, checks, value, input, onInput }: { field: "licenceNumber" | "orgNumber" | "plate"; checks: ChecksState; value: string | undefined; input: NumbersInput; onInput: (next: NumbersInput) => void }) {
  if (checks.kind === "off") return null;
  if (checks.kind === "loading") return <p className="state-line" data-testid="numbers-loading">{tr("Loading the number to check.")}</p>;
  if (checks.kind === "failed") return <p className="vh-help live-error" role="alert" data-testid="numbers-failed">{tr("The number to check could not be read. Try again before approving.")}</p>;
  if (field === "licenceNumber") {
    return (
      <label data-testid="licence-field">
        {tr("Licence number")}
        <input data-testid="licence-number-approve" value={input.licenceNumber} maxLength={30} autoComplete="off" required aria-invalid={input.licenceNumber.trim() === ""} onChange={(event) => onInput({ ...input, licenceNumber: event.target.value })} />
        <small className="vh-help">{tr("Type the licence number shown on the document.")}</small>
      </label>
    );
  }
  const shown = value ?? "";
  return (
    <div className="live-number-check" data-testid="number-tick" data-field={field}>
      <p data-testid="number-shown">{field === "orgNumber" ? tr("Org. number typed by the company: {0}", [shown]) : tr("Plate typed by the company: {0}", [shown])}</p>
      <label className="check-row live-check">
        <input type="checkbox" data-testid="number-tick-box" checked={input.ticked} disabled={shown.trim() === ""} onChange={(event) => onInput({ ...input, ticked: event.target.checked })} />
        <Check size={14} aria-hidden="true" />{tr("Matches the document")}
      </label>
      <small className="vh-help">{tr("Tick when the number on the document is the same.")}</small>
    </div>
  );
}
