import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { tr, trx } from "../i18n";
import { ConfirmInfo } from "../ui/ConfirmInfo";
import { Modal } from "../ui/Modal";
import { useLiveSession } from "./LiveSessionContext";
import { errorText } from "./format";
import { DateText, isVersionMismatch } from "./ui";
import { sellerApproveLock, sellerBody, sellerFormOf, type SellerForm, type SellerHistoryItem } from "./invoiceAdmin";
import type { Fleet } from "./types";

/** The VAT answer in words (absent = not answered, never "no"). */
export function vatAnswerText(fleet: Pick<Fleet, "vatRegistered" | "vatNumber">): string {
  if (fleet.vatRegistered === true) return tr("VAT registered: {0}", [fleet.vatNumber ?? "—"]);
  if (fleet.vatRegistered === false) return tr("Not registered for VAT");
  return tr("VAT answer not given yet");
}

/**
 * v0.18.226 P1b admin step B (contract.json#sellerDetails.adminWrite, .history; owner 2026-12-16: the seller of a ride is
 * the driver's company): on the fleet panel, the company's seller details — address, VAT answer, VAT number and the day
 * the answer applies from — and their change history. Edit: PUT /admin/fleets/{fleetId}/seller-details with the version
 * seen and a reason (drivers.activate). History: GET …/seller-details/history (drivers.viewSensitive).
 */
export function LiveFleetSellerDetails({ fleet }: { fleet: Fleet }) {
  const { client, can } = useLiveSession();
  const queryClient = useQueryClient();
  const [form, setForm] = useState<SellerForm | null>(null);
  const [failure, setFailure] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const path = `/admin/fleets/${encodeURIComponent(fleet.fleetId)}/seller-details`;
  const history = useQuery({ queryKey: ["live", "fleet-seller-history", fleet.fleetId], enabled: can("drivers.viewSensitive"), queryFn: () => client.json<{ items: SellerHistoryItem[] }>(`${path}/history`) });
  const mayEdit = can("drivers.activate");

  async function save() {
    if (!form) return;
    const built = sellerBody(fleet, form);
    if ("problem" in built) { setFailure(trx(built.problem)); return; }
    setBusy(true);
    setFailure("");
    try {
      await client.put<Fleet>(path, built.body);
      setForm(null);
      setNotice(tr("Company details saved."));
    } catch (error) {
      setFailure(isVersionMismatch(error) ? tr("Someone else changed this record. It was reloaded; check it and try again.") : errorText(error));
      if (isVersionMismatch(error)) setForm(null);
    } finally {
      setBusy(false);
      void queryClient.invalidateQueries({ queryKey: ["live", "fleet", fleet.fleetId] });
      void queryClient.invalidateQueries({ queryKey: ["live", "fleet-seller-history", fleet.fleetId] });
      void queryClient.invalidateQueries({ queryKey: ["records"] });
    }
  }

  const set = (patch: Partial<SellerForm>) => form && setForm({ ...form, ...patch });
  return (
    <section className="panel" data-testid="fleet-seller-details" aria-label={tr("Company details (seller)")}>
      <div className="panel-title-row">
        <h3>{tr("Company details (seller)")}</h3>
        {mayEdit ? <button type="button" className="secondary-btn" data-command="admin.server.fleetSellerDetails" onClick={() => { setNotice(""); setFailure(""); setForm(sellerFormOf(fleet)); }}>{tr("Edit company details")}</button> : null}
      </div>
      <p className="fd-sub">{tr("The seller on the invoices of this company's rides.")}</p>
      <dl className="op-split-lines">
        <div><dt>{tr("Address")}</dt><dd data-testid="seller-address">{fleet.address?.trim() ? fleet.address : <span className="fd-banner amber">{tr("Missing — the company cannot be approved and its rides get no invoice.")}</span>}</dd></div>
        <div><dt>{tr("VAT")}</dt><dd data-testid="seller-vat">{vatAnswerText(fleet)}</dd></div>
        <div><dt>{tr("VAT answer applies from")}</dt><dd>{fleet.vatRegisteredFrom ?? "—"}</dd></div>
      </dl>
      {notice ? <p className="state-line" role="status">{notice}</p> : null}
      {!form && failure ? <p className="state-line live-error" role="alert">{failure}</p> : null}

      {can("drivers.viewSensitive") ? (
        <details data-testid="seller-history">
          <summary>{tr("Change history")}</summary>
          {history.isLoading ? <p className="state-line">{tr("Loading.")}</p> : (history.data?.items ?? []).length === 0 ? <p className="state-line">{tr("No changes yet.")}</p> : (
            <table className="live-table">
              <thead><tr><th>{tr("When")}</th><th>{tr("By")}</th><th>{tr("Reason")}</th><th>{tr("Change")}</th></tr></thead>
              <tbody>
                {(history.data?.items ?? []).map((item, i) => (
                  <tr key={`${item.at}-${i}`}>
                    <td><DateText value={item.at} /></td>
                    <td>{tr("Admin")}</td>
                    <td>{item.erased ? tr("Erased with the owner's account") : item.reason ?? "—"}</td>
                    <td><code>{changeText(item)}</code></td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </details>
      ) : null}

      {form ? (
        <Modal open title={tr("Edit company details")} onClose={() => setForm(null)}>
          <div className="live-form" data-testid="fleet-seller-dialog">
            <label>
              {tr("Address")}
              {/* info-skip: a company record field typed in a dialog, not a setting */}
              <input aria-label={tr("Address")} maxLength={200} value={form.address} onChange={(e) => set({ address: e.target.value })} />
            </label>
            <label>
              {tr("Registered for VAT?")}
              {/* info-skip: a company record field typed in a dialog, not a setting */}
              <select aria-label={tr("Registered for VAT?")} value={form.vat} onChange={(e) => set({ vat: e.target.value as SellerForm["vat"] })}>
                <option value="unknown">{tr("Not answered")}</option>
                <option value="yes">{tr("Yes")}</option>
                <option value="no">{tr("No")}</option>
              </select>
            </label>
            {form.vat === "yes" ? (
              <label>
                {tr("VAT number")}
                {/* info-skip: a company record field typed in a dialog, not a setting */}
                <input aria-label={tr("VAT number")} maxLength={40} value={form.vatNumber} onChange={(e) => set({ vatNumber: e.target.value })} />
              </label>
            ) : null}
            <label>
              {tr("VAT answer applies from")}
              {/* info-skip: a company record field typed in a dialog, not a setting */}
              <input type="date" aria-label={tr("VAT answer applies from")} value={form.vatRegisteredFrom} onChange={(e) => set({ vatRegisteredFrom: e.target.value })} />
            </label>
            <label>
              {tr("Reason")}
              {/* info-skip: the reason typed in the dialog */}
              <textarea aria-label={tr("Reason")} maxLength={500} value={form.reason} onChange={(e) => set({ reason: e.target.value })} />
            </label>
            <ConfirmInfo
              what={tr("The company's address and VAT details, as the seller on its rides' invoices.")}
              change={tr("Company details of {0}", [fleet.name])}
              where={tr("Only this company.")}
              who={tr("Invoices of this company's rides made from now on. The owner sees the change in the driver app.")}
              when={tr("At once. An invoice already made never changes.")}
              money={tr("No money moves.")}
              undo={tr("Edit again with the earlier values; the history keeps both.")}
              command="admin.server.fleetSellerDetails"
            />
            {failure ? <p className="state-line live-error" role="alert">{failure}</p> : null}
            <div className="actions">
              <button type="button" data-command="admin.confirm.cancel" className="secondary-btn" onClick={() => setForm(null)}>{tr("Cancel")}</button>
              <button type="button" className="primary-btn" data-command="admin.server.fleetSellerDetails" disabled={busy || !form.reason.trim()} onClick={() => void save()}>{busy ? tr("Saving.") : tr("Save")}</button>
            </div>
          </div>
        </Modal>
      ) : null}
    </section>
  );
}

/** One history row's change as "field: before → after" (only the fields that changed). */
function changeText(item: SellerHistoryItem): string {
  const keys = [...new Set([...Object.keys(item.before ?? {}), ...Object.keys(item.after ?? {})])];
  return keys.filter((k) => JSON.stringify(item.before?.[k]) !== JSON.stringify(item.after?.[k])).map((k) => `${k}: ${String(item.before?.[k] ?? "—")} → ${String(item.after?.[k] ?? "—")}`).join("; ");
}

/**
 * v0.18.226 P1b (Fable admin plan B, step 2G): the seller part of the company review, read only — a NEW approval needs the
 * address and the VAT answer (recorded by the admin from the company's documents); while either is missing it says so in
 * plain words and Approve is locked (sellerApproveLock; the server refuses with fleet_address_missing / fleet_vat_missing).
 */
export function SellerReviewLines({ fleet }: { fleet: Fleet }) {
  return (
    <div data-testid="company-review-seller">
      <p className="fd-sub"><strong>{tr("Address")}</strong> · {fleet.address?.trim() ? fleet.address : tr("Missing")}</p>
      <p className="fd-sub"><strong>{tr("VAT")}</strong> · {vatAnswerText(fleet)}</p>
      {sellerApproveLock(fleet).map((line) => (
        <p key={line} className="fd-banner red" data-testid={line.startsWith("No address") ? "company-review-address-missing" : "company-review-vat-missing"}>{tr(line)}</p>
      ))}
    </div>
  );
}
