import { useCallback, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { useQueryClient } from "@tanstack/react-query";
import { statusLabel } from "../domain/labels";
import { tr, trn } from "../i18n";
import { Modal } from "../ui/Modal";
import { BANK_CHECK_RIGHT, BANK_LIST_KEY, FULL_NUMBER_STAYS_MS, bankChanged, canDecideBank, decideBank, decideBody, readBankCheck, type BankCheck } from "./bankCheck";
import { BANK_DETAILS_WORDS } from "./bankDetailsWords";
import { FilePreview, LOADING_FILE, loadFile, type FileView } from "./filePreview";
import { useLiveSession, useLiveSessionMaybe } from "./LiveSessionContext";
import { DecisionDialog, ErrorLine } from "./ui";

/** "Bank details" (owner 2026-12-26, pictures bank-step-1 and 3): only for those who check papers; it opens the window below. */
export function BankDetailsButton({ driverId, name, className, onChanged }: { driverId: string; name: string; className: string; onChanged?: () => void }) {
  const session = useLiveSessionMaybe();
  const queries = useQueryClient();
  const [open, setOpen] = useState(false);
  const close = useCallback(() => setOpen(false), []);
  if (!session?.can(BANK_CHECK_RIGHT)) return null;
  const changed = () => {
    for (const queryKey of [["live", "driver", driverId], ["records"], ["live", "onboarding"], BANK_LIST_KEY]) void queries.invalidateQueries({ queryKey });
    onChanged?.();
  };
  return (
    <>
      <button data-command="admin.server.documentOpen" type="button" className={className} onClick={() => setOpen(true)}>{tr("Bank details")}</button>
      {/* Outside the table: a table cell never breaks a line, and the number must be readable to its last digit. */}
      {open ? createPortal(<BankWindow driverId={driverId} name={name} onClose={close} onChanged={changed} />, document.body) : null}
    </>
  );
}

/**
 * The statement beside what the driver typed, and the one decision about the bank. The full number lives only in this
 * window's state: never in the query cache or a storage, read once when it opens and again only after a decision was refused
 * because something changed (each reading is one line in the audit log).
 */
function BankWindow({ driverId, name, onClose, onChanged }: { driverId: string; name: string; onClose: () => void; onChanged: () => void }) {
  const { client } = useLiveSession();
  const [reading, setReading] = useState(0);
  const [check, setCheck] = useState<BankCheck | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [changedNotice, setChangedNotice] = useState<unknown>(null);
  const [file, setFile] = useState<FileView>(LOADING_FILE);
  const [decision, setDecision] = useState<"approved" | "rejected" | null>(null);

  useEffect(() => {
    let live = true;
    setCheck(null);
    setError(null);
    readBankCheck(client, driverId).then((answer) => { if (live) setCheck(answer); }, (failure: unknown) => { if (live) setError(failure); });
    return () => { live = false; };
  }, [client, driverId, reading]);

  const documentId = check?.statement?.documentId;
  useEffect(() => {
    if (!documentId) return;
    let live = true;
    let url: string | null = null;
    setFile(LOADING_FILE);
    void loadFile(client, documentId).then((loaded) => {
      url = loaded.url;
      if (live) setFile(loaded);
      else if (url) URL.revokeObjectURL(url);
    });
    return () => {
      live = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [client, documentId]);

  useEffect(() => {
    if (FULL_NUMBER_STAYS_MS === null || !check?.bank) return;
    const timer = window.setTimeout(onClose, FULL_NUMBER_STAYS_MS);
    return () => window.clearTimeout(timer);
  }, [check, onClose]);

  const statement = check?.statement;
  const typed = check?.bank;
  const locked = !check || !canDecideBank(check);
  return (
    <>
      <Modal open title={tr("Bank details")} onClose={onClose}>
        {changedNotice ? <ErrorLine error={changedNotice} /> : null}
        {error ? <ErrorLine error={error} onRetry={() => setReading((count) => count + 1)} /> : !check ? <p className="state-line">{tr("Loading.")}</p> : (
          <div className="live-compare" data-testid="bank-check">
            <figure className="live-compare-side" data-side="statement">
              {statement ? <>
                <figcaption>{statement.status === "clear" ? trn("{0} · Clear", <strong>{tr("Bank statement")}</strong>) : <><strong>{tr("Bank statement")}</strong> · {statusLabel(statement.status, "documentStatus")}</>}</figcaption>
                <FilePreview view={file} name={name} type="bank_statement" />
              </> : <figcaption><strong>{tr("Missing bank statement")}</strong></figcaption>}
            </figure>
            <figure className="live-compare-side" data-side="typed">
              {typed ? <>
                <figcaption><strong>{tr("Typed by the driver")}</strong></figcaption>
                <dl className="live-bank-typed">
                  <dt>{tr("Name")}</dt><dd>{typed.holderName}</dd>
                  {typed.iban ? <><dt>IBAN</dt><dd>{(typed.iban.iban.match(/.{1,4}/g) ?? []).join(" ")}</dd></> : null}
                  {typed.se ? <><dt>{tr(BANK_DETAILS_WORDS.clearing)}</dt><dd>{typed.se.clearingNumber}</dd><dt>{tr(BANK_DETAILS_WORDS.account)}</dt><dd>{typed.se.accountNumber}</dd></> : null}
                </dl>
              </> : <figcaption><strong>{tr("Missing bank details")}</strong></figcaption>}
            </figure>
          </div>
        )}
        <div className="actions live-bank-actions">
          <button data-command="admin.driver.bankReview" type="button" className="primary-btn" disabled={locked} onClick={() => setDecision("approved")}>{tr("Approve")}</button>
          <button data-command="admin.driver.bankReview" type="button" className="secondary-btn" disabled={locked} onClick={() => setDecision("rejected")}>{tr("Reject")}</button>
        </div>
      </Modal>
      <DecisionDialog
        open={decision !== null}
        command="admin.driver.bankReview"
        title={decision === "rejected" ? tr("Reject") : tr("Approve")}
        summary={<><strong>{tr("Bank details")}</strong>.{decision === "rejected" ? <> {tr("The note stays in the admin. The driver does not see it.")}</> : null}</>}
        confirmLabel={decision === "rejected" ? tr("Reject") : tr("Approve")}
        note={decision === "rejected" ? "required" : "optional"}
        danger={decision === "rejected"}
        onClose={() => setDecision(null)}
        onConfirm={async ({ note }) => {
          const body = check && decision ? decideBody(check, decision, note) : null;
          if (!body) return;
          try {
            await decideBank(client, driverId, body);
          } catch (failure) {
            if (!bankChanged(failure)) throw failure;
            setChangedNotice(failure);
            setReading((count) => count + 1);
            onChanged();
            return;
          }
          onChanged();
          onClose();
        }}
      />
    </>
  );
}
