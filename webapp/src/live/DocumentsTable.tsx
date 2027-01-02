import { Fragment, useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router";
import { Modal } from "../ui/Modal";
import { tr, trn, trx } from "../i18n";
import { useLiveSession } from "./LiveSessionContext";
import { useSlice } from "../api/hooks";
import { ONBOARDING_SETTINGS_KEY, emptySettingsBook, normalizeSettingsBook } from "../drivers/onboardingSettings";
import { DEFAULT_MARKET, isMarketId, market, type MarketId } from "../markets/markets";
import { documentHasFile, documentRows, documentTypeName, isAdminCheck, type DocumentRow } from "./format";
import { DateText, DecisionDialog, ErrorLine, Status } from "./ui";
import type { BankReview, DocumentRecord, DocumentSummary, FleetView } from "./types";
import { FilePreview, LOADING_FILE, loadFile, type FileView } from "./filePreview";
import { bankRowState, isBankPaper, statementReviewBody, withBankPaper } from "./bankCheck";
import { BankDetailsButton } from "./LiveBankCheck";
import { EMPTY_NUMBERS, approveBlocked, checkFor, checksFromError, checksOf, fieldsFor, isStaleValue, numberChipFor, numberFieldFor, numbersBody, startInput, type ChecksState, type NumberCheck, type NumbersInput } from "./documentNumbers";
import { isNewFile } from "./newFile";
import { checkBody, didNotPass, driverReview, IDENTITY_DOCUMENT, IDENTITY_REVIEWS_KEY, reviewReasonText } from "./identityCheck";
import { DocumentNumberFields, LicenceNumberDialog } from "./LicenceNumberDialog";
import { VatNumberDialog, type VatDocument } from "./VatNumberDialog";

type Props = {
  /** The required types, in the contract's order. */
  required: readonly string[];
  documents: readonly DocumentSummary[] | undefined;
  /** Called after a decision so the owner (driver, vehicle) is reloaded. */
  onChanged: () => void;
  title?: string;
  /** The account the documents belong to: an admin_check type is marked held with POST /admin/drivers/{driverId}/documents/{type}/check. */
  driverId?: string;
  /** The country whose onboarding settings say which types expire (owner items 1, 14, 15). */
  country?: string;
  /** v0.18.226 (contract.json#documentNumbers): the car whose documents these are (its plate check). */
  vehicleId?: string;
  /** The driver's bank (contract.json#driverBankDetails), as the server sends it on the driver. */
  bankReview?: BankReview;
  /** The person's papers of a driver without a company: the bank statement is here, also when only the details were typed. */
  bankRow?: boolean;
};

type Viewer = { row: DocumentRow; url: string | null; mediaType: string; error: unknown; loading: boolean };
/** v0.18.5 (owner G2-D1): the approved document and its renewal, side by side. */
type Compare = { row: DocumentRow; current: FileView; next: FileView };

/**
 * One row per required document type (plus any extra upload): status, expiry and, for uploads, Open (the file is
 * fetched with the bearer token into a blob URL; the token never goes in a URL), Approve and Reject (a note is required).
 */
export function DocumentsTable({ required, documents, onChanged, title, driverId, country, vehicleId, bankReview, bankRow = false }: Props) {
  const { client, can } = useLiveSession();
  const queryClient = useQueryClient();
  const settings = useSlice(ONBOARDING_SETTINGS_KEY, emptySettingsBook());
  const countryDoc = country && country in normalizeSettingsBook(settings.value).countries ? normalizeSettingsBook(settings.value).countries[country as MarketId].document : null;
  const expiring = new Set(countryDoc?.expiringTypes ?? []);
  const [check, setCheck] = useState<DocumentRow | null>(null);
  const [identity, setIdentity] = useState<"approved" | "rejected" | null>(null);
  const mayReview = can("documents.approve");
  const rows = documentRows(bankRow ? withBankPaper(required, documents ?? [], bankReview) : required, documents).map((row) => ({ ...row, required: required.includes(row.type) }));
  const [viewer, setViewer] = useState<Viewer | null>(null);
  const [decision, setDecision] = useState<{ row: DocumentRow; kind: "approved" | "rejected"; renewal?: boolean } | null>(null);
  const [compare, setCompare] = useState<Compare | null>(null);
  // R4 + R5: the decision refused because the driver sent a new file: its dialog says so and can no longer be confirmed.
  const [outdated, setOutdated] = useState<typeof decision>(null);
  // v0.18.226 (contract.json#documentNumbers): the number checks of these documents (GET /admin/document-numbers), read
  // only when a licence, company or car registration is in the table; an older server answers 404 and nothing changes.
  const numbersWanted = rows.some((row) => numberFieldFor(row.type) !== null) && Boolean(vehicleId ?? driverId);
  const numbersKey = ["live", "documentNumbers", vehicleId ? `vehicle:${vehicleId}` : `driver:${driverId ?? ""}`];
  const numbersQuery = useQuery({
    queryKey: numbersKey,
    queryFn: () => client.json<{ items: NumberCheck[] }>(`/admin/document-numbers?${vehicleId ? `vehicleId=${encodeURIComponent(vehicleId)}` : `driverId=${encodeURIComponent(driverId ?? "")}`}`),
    enabled: numbersWanted,
    retry: false,
  });
  const checks: ChecksState = !numbersWanted ? { kind: "off" } : numbersQuery.data ? { kind: "ready", items: numbersQuery.data.items } : numbersQuery.error ? checksFromError(numbersQuery.error) : { kind: "loading" };
  // Job 33: the driver's waiting identity check, if any. Off, an older server or nothing waiting: the row stays as today.
  const identityQuery = useQuery({
    queryKey: [...IDENTITY_REVIEWS_KEY, "driver", driverId ?? ""],
    queryFn: () => driverReview(client, driverId ?? ""),
    enabled: Boolean(driverId) && mayReview && rows.some((row) => row.type === IDENTITY_DOCUMENT && row.status !== "approved"),
    retry: false,
  });
  const waiting = identityQuery.data ?? null;
  // "Mark held" for the session only once that read succeeded: a check that did not pass is never marked held unseen.
  const identityRead = identityQuery.isSuccess && !identityQuery.isFetching;
  const [numbers, setNumbers] = useState<NumbersInput>(EMPTY_NUMBERS);
  const [licenceFor, setLicenceFor] = useState<NumberCheck | null>(null);
  const [vatFor, setVatFor] = useState<VatDocument | null>(null);
  // Every number read (this table's checks and the Onboarding to-do list) is read again after a save or an approval.
  const reloadNumbers = () => void queryClient.invalidateQueries({ queryKey: ["live", "documentNumbers"] });
  const bankDecision = Boolean(decision && isBankPaper(decision.row.type));
  const decisionDocId = decision?.row.document?.documentId;
  const decisionFields = decision?.kind === "approved" ? fieldsFor(decision.row.type, checks, decisionDocId) : [];
  const decisionField = decisionFields[0] ?? null;
  // P1d-2: the stored company address prefills the address field (read with the fleet when the dialog asks for it).
  const addressFleetId = decisionFields.includes("address") && decision ? checkFor(checks, decision.row.type, decisionDocId, "address")?.fleetId : undefined;
  const addressQuery = useQuery({
    queryKey: ["live", "documentNumbers", "fleet", addressFleetId ?? ""],
    queryFn: () => client.json<FleetView>(`/admin/fleets/${encodeURIComponent(addressFleetId ?? "")}`),
    enabled: Boolean(addressFleetId),
    retry: false,
  });
  const storedAddress = addressFleetId ? addressQuery.data?.fleet.address : undefined;
  // A new decision starts empty: the licence number and the address prefilled with the company's stored ones; the tick
  // off; the plate, the VAT answer and the VAT number never prefilled.
  const decisionKey = decision ? `${decision.row.type}:${decision.kind}:${decision.renewal ? "r" : "d"}` : "";
  useEffect(() => {
    setNumbers(decisionKey && decision ? startInput(checks, decision.row.type, decisionDocId, storedAddress) : EMPTY_NUMBERS);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reset when a decision opens, and when it closes: the next one starts empty
  }, [decisionKey]);
  // The stored address arrives after the dialog opened: fill it in once, unless the admin already typed one.
  useEffect(() => {
    if (decisionKey && storedAddress?.trim()) setNumbers((value) => (value.address === "" ? { ...value, address: storedAddress } : value));
  }, [decisionKey, storedAddress]);

  useEffect(() => {
    const url = viewer?.url;
    return () => {
      if (url) URL.revokeObjectURL(url);
    };
  }, [viewer?.url]);
  const currentUrl = compare?.current.url;
  const nextUrl = compare?.next.url;
  useEffect(() => () => {
    for (const url of [currentUrl, nextUrl]) if (url) URL.revokeObjectURL(url);
  }, [currentUrl, nextUrl]);

  /** G2-D1: the current (approved) file and the new one side by side; the new one is reviewed with its own id. */
  async function openCompare(row: DocumentRow) {
    if (!row.document || !row.renewal) return;
    setCompare({ row, current: LOADING_FILE, next: LOADING_FILE });
    const [current, next] = await Promise.all([loadFile(client, row.document.documentId), loadFile(client, row.renewal.documentId)]);
    setCompare((value) => (value && value.row.type === row.type ? { row, current, next } : value));
  }

  async function open(row: DocumentRow) {
    if (!row.document) return;
    setViewer({ row, url: null, mediaType: "", error: null, loading: true });
    const file = await loadFile(client, row.document.documentId);
    setViewer({ row, ...file });
  }

  // Outside the company's papers the bank statement is the driver's own: it does not carry the company's name for it.
  const name = (row: DocumentRow) => (bankRow && isBankPaper(row.type) ? tr("Bank statement") : documentTypeName(row.type, undefined, country));
  /**
   * What "Open" and "Compare and review" offer. The bank statement (owner 2026-12-26) is only marked clear or rejected; once
   * clear only Reject is left (OPEN with the owner), nothing once the bank is approved, and an older file is not decided.
   */
  function offers(row: DocumentRow, renewal: boolean): { yes: boolean; no: boolean } {
    if (!isBankPaper(row.type)) {
      const open = renewal ? row.renewal?.status === "in_review" : row.status !== "approved";
      return { yes: open, no: open };
    }
    const status = bankReview?.statement ?? (renewal ? row.renewal?.status : row.status);
    if (bankReview?.state === "approved" || status === "approved" || (!renewal && row.renewal) || (renewal && status === "rejected")) return { yes: false, no: false };
    return { yes: status !== "clear", no: true };
  }

  return (
    <section className="panel live-documents">
      <div className="panel-title-row">
        <h3>{title ?? tr("Documents")}</h3>
        <p>{trn("{0} of {1} approved", rows.filter((row) => row.required && row.status === "approved").length, rows.filter((row) => row.required).length)}</p>
      </div>
      {rows.length === 0 ? <p className="state-line">{tr("No documents are required.")}</p> : (
        <div className="table-wrap">
          <table className="live-table">
            <thead>
              <tr>
                <th>{tr("Document")}</th>
                <th>{tr("Status")}</th>
                <th>{tr("Valid until")}</th>
                <th>{tr("Actions")}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => {
                const uploaded = row.document && row.status !== "missing";
                const adminCheck = isAdminCheck(row.type);
                // v0.18.164 (documents.reviewNeedsFile, owner 2026-11-25 "Yes, fix all 3"): a file document without a file is never opened or approved.
                const fileType = documentHasFile(row.type);
                const hasFile = row.document?.hasFile !== false; // an older server sends no hasFile: keep the old buttons (the server still refuses no_file)
                const noFile = Boolean(uploaded && fileType && !hasFile);
                const canOpen = Boolean(uploaded && fileType && hasFile);
                // G2-D1: with a renewal the new upload is reviewed (Compare and review), not the current document.
                const bankPaper = isBankPaper(row.type);
                const canDecide = Boolean(!bankPaper && uploaded && mayReview && row.status !== "approved" && !adminCheck && !row.renewal && !noFile);
                const canReject = Boolean(!bankPaper && uploaded && mayReview && row.status !== "approved" && !adminCheck && !row.renewal);
                // v0.17.0 (owner items 8, 13): the info session is held by Movera; the driver sees "Waiting for Movera".
                const canMarkHeld = Boolean(adminCheck && mayReview && driverId && row.status !== "approved");
                const identityWaiting = canMarkHeld && row.type === IDENTITY_DOCUMENT ? waiting : null;
                const renewal = row.renewal;
                const renewalWaiting = renewal?.status === "in_review";
                // The company whose VAT answer this document carries, as the server's number check says.
                const vatFleetId = row.document && can("drivers.activate") ? checksOf(checks, row.document.documentId).find((item) => item.field === "vat")?.fleetId : undefined;
                return (
                  <Fragment key={row.type}>
                  <tr data-document-type={row.type}>
                    <td>
                      {name(row)}
                      {!row.required && row.document && !isBankPaper(row.type) ? <span className="chip">{tr("Extra")}</span> : null}
                    </td>
                    <td>{adminCheck && row.status !== "approved" && row.status !== "rejected" ? <span className="chip warn" data-testid="waiting-for-movera">{tr("Waiting for Movera")}</span> : <Status code={bankPaper ? bankRowState(row.document, row.renewal, bankReview) : row.status} />}{expiring.has(row.type) && !bankPaper ? <span className="chip">{tr("Expires")}</span> : null}
                      {checksOf(checks, row.document?.documentId).map((item) => <NumberLine key={item.field} check={item} canAdd={can("drivers.activate")} vatButton={Boolean(vatFleetId)} onAdd={setLicenceFor} {...(driverId ? { fleetPage: `/fleets/${encodeURIComponent(driverId)}` } : {})} />)}
                      {identityWaiting ? <small className="vh-help" data-testid="identity-review-line">{" "}{tr("Identity check: {0}.", [trx(reviewReasonText(identityWaiting.reason))])} {tr("No picture of the scan is kept: compare the papers and the profile photo.")}</small> : null}
                      {row.type === IDENTITY_DOCUMENT && identityQuery.error ? <small className="vh-help live-error" role="alert">{" "}{tr("Could not read whether an identity check is waiting. Reload the page.")}</small> : null}</td>
                    <td><DateText value={bankPaper ? undefined : row.document?.expiresAt} /></td>
                    <td className="live-actions">
                      {canOpen && mayReview ? <button data-command="admin.server.documentOpen" type="button" className="link-action" onClick={() => void open(row)}>{tr("Open")}</button> : null}
                      {identityWaiting ? <>
                        <button data-command="admin.server.documentCheck" type="button" className="link-action" onClick={() => setIdentity("approved")}>{tr("Approve")}</button>
                        <button data-command="admin.server.documentCheck" type="button" className="link-action live-danger-link" onClick={() => setIdentity("rejected")}>{tr("Reject")}</button>
                      </> : canMarkHeld && (row.type !== IDENTITY_DOCUMENT || identityRead) ? <button data-command="admin.server.documentCheck" type="button" className="link-action" onClick={() => setCheck(row)}>{tr("Mark held")}</button> : null}
                      {canDecide ? <button data-command="admin.server.documentReview" type="button" className="link-action" onClick={() => setDecision({ row, kind: "approved" })}>{tr("Approve")}</button> : null}
                      {noFile ? <span className="live-muted" data-testid="no-file">{tr("No file")}</span> : null}
                      {canReject ? <button data-command="admin.server.documentReview" type="button" className="link-action live-danger-link" onClick={() => setDecision({ row, kind: "rejected" })}>{tr("Reject")}</button> : null}
                      {!uploaded && !adminCheck && !(bankPaper && driverId && mayReview) ? <span className="live-muted">{tr("Nothing uploaded yet")}</span> : null}
                      {renewal && mayReview ? <button data-command="admin.server.documentOpen" type="button" className="link-action" onClick={() => void openCompare(row)}>{renewalWaiting ? tr("Compare and review") : tr("Compare")}</button> : null}
                      {bankPaper && driverId ? <BankDetailsButton driverId={driverId} name={name(row)} className="link-action" onChanged={onChanged} /> : null}
                      {vatFleetId && row.document ? <button data-command="admin.server.fleetSellerDetails" type="button" className="link-action" onClick={() => setVatFor({ documentId: row.document!.documentId, name: name(row), type: row.type, approved: row.status === "approved", fleetId: vatFleetId })}>{tr("VAT number")}</button> : null}
                    </td>
                  </tr>
                  {renewal ? (
                    <tr className="live-renewal-row" data-renewal-of={row.type} data-testid="renewal-row">
                      <td colSpan={4}>
                        <span className={renewalWaiting ? "chip warn" : "chip"}>{renewalWaiting ? tr("Renewal waiting") : tr("Renewal rejected")}</span>{" "}
                        {bankPaper ? null : renewalWaiting
                          ? trn("New document waiting for review – the current one stays valid until {0}.", <DateText value={row.document?.expiresAt} />)
                          : trn("The new document was rejected – the current one stays valid until {0}.", <DateText value={row.document?.expiresAt} />)}
                      </td>
                    </tr>
                  ) : null}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      <Modal open={Boolean(viewer)} title={viewer ? name(viewer.row) : ""} onClose={() => setViewer(null)}>
        {viewer?.error ? <ErrorLine error={viewer.error} onRetry={() => void open(viewer.row)} /> : viewer ? <FilePreview view={viewer} name={name(viewer.row)} type={viewer.row.type} /> : null}
        {viewer?.url && mayReview ? <ReviewButtons offer={offers(viewer.row, false)} yes={isBankPaper(viewer.row.type) ? tr("Mark clear") : tr("Approve")} no={tr("Reject")} onPick={(kind) => setDecision({ row: viewer.row, kind })} /> : null}
      </Modal>

      <Modal open={Boolean(compare)} title={compare ? tr("{0}: current and new", [name(compare.row)]) : ""} onClose={() => setCompare(null)}>
        {compare ? (
          <div className="live-compare" data-testid="renewal-compare">
            <figure className="live-compare-side" data-side="current">
              <figcaption><strong>{tr("Current")}</strong> · <Status code={compare.row.status} /> · {trn("valid until {0}", <DateText value={compare.row.document?.expiresAt} />)}</figcaption>
              <FilePreview view={compare.current} name={name(compare.row)} type={compare.row.type} />
            </figure>
            <figure className="live-compare-side" data-side="new">
              <figcaption><strong>{tr("New")}</strong> · <Status code={compare.row.renewal?.status ?? "in_review"} />{compare.row.renewal?.expiresAt ? <> · {trn("end date sent: {0}", <DateText value={compare.row.renewal.expiresAt} />)}</> : null}</figcaption>
              <FilePreview view={compare.next} name={name(compare.row)} type={compare.row.type} />
            </figure>
          </div>
        ) : null}
        {compare && mayReview ? <ReviewButtons offer={offers(compare.row, true)} yes={isBankPaper(compare.row.type) ? tr("Mark clear") : tr("Approve the new one")} no={tr("Reject the new one")} onPick={(kind) => setDecision({ row: compare.row, kind, renewal: true })} /> : null}
      </Modal>

      <DecisionDialog
        open={Boolean(decision)}
        command="admin.server.documentReview"
        title={decision?.kind === "rejected" ? tr("Reject document") : bankDecision ? tr("Mark clear") : tr("Approve document")}
        summary={decision && bankDecision ? <><strong>{name(decision.row)}</strong>.{decision.kind === "rejected" ? <> {tr("The note stays in the admin. The driver does not see it.")}</> : null}</> : decision ? (decision.renewal
          ? (decision.kind === "rejected"
            ? trn("Reject the new {0}. The current one stays valid until {1}; the driver sees the note.", <strong>{name(decision.row)}</strong>, <DateText value={decision.row.document?.expiresAt} />)
            : trn("Approve the new {0}. It replaces the current one (valid until {1}).", <strong>{name(decision.row)}</strong>, <DateText value={decision.row.document?.expiresAt} />))
          : (decision.kind === "rejected" ? trn("Reject {0}. The driver sees the note and uploads again.", <strong>{name(decision.row)}</strong>) : trn("Approve {0}.", <strong>{name(decision.row)}</strong>))) : null}
        confirmLabel={decision?.kind === "rejected" ? tr("Reject") : bankDecision ? tr("Mark clear") : tr("Approve")}
        note={decision?.kind === "rejected" ? "required" : "optional"}
        expiry={decision?.kind === "approved" && !bankDecision}
        expiryRequired={Boolean(decision && !bankDecision && expiring.has(decision.row.type))}
        {...(decision && countryDoc?.validMonths?.[decision.row.type] ? { validMonths: countryDoc.validMonths[decision.row.type] } : {})}
        timeZone={isMarketId(country) ? market(country).timeZone : market(DEFAULT_MARKET).timeZone}
        danger={decision?.kind === "rejected"}
        // v0.18.226 (contract.json#documentNumbers.fields): the typed numbers / the tick on Approve of the number types.
        {...(decision && decision.kind === "approved" && numberFieldFor(decision.row.type) ? { extra: <DocumentNumberFields fields={decisionFields} checks={checks} orgValue={checkFor(checks, decision.row.type, decisionDocId, "orgNumber")?.value} input={numbers} onInput={setNumbers} />, confirmBlocked: decision === outdated || approveBlocked(decision.row.type, checks, numbers, decisionDocId) } : { confirmBlocked: decision !== null && decision === outdated })}
        onClose={() => setDecision(null)}
        onConfirm={async ({ note, expiresAt, issuedAt }) => {
          // G2-D1: a renewal is reviewed with its own documentId; approving it moves its file onto the approved one.
          if (!decision) return;
          const target = decision.renewal ? decision.row.renewal : decision.row.document;
          if (!target) return;
          try {
            await client.post<DocumentRecord>(`/admin/documents/${encodeURIComponent(target.documentId)}/review`, {
              ...(bankDecision ? statementReviewBody(decision.kind) : { decision: decision.kind }),
              ...(note ? { note } : {}),
              ...(issuedAt ? { issuedAt: new Date(`${issuedAt}T00:00:00Z`).toISOString() } : {}),
              ...(expiresAt ? { expiresAt } : {}),
              ...(decision.kind === "approved" ? numbersBody(decision.row.type, checks, numbers, decisionDocId) : {}),
            });
          } catch (failure) {
            // The org number changed since it was shown: show the new value, untick, and say so (a wrong plate keeps its text).
            if (isStaleValue(failure)) {
              setNumbers((value) => ({ ...value, ticked: false }));
              reloadNumbers();
            }
            // R4 + R5: the picture shown is not the driver's file any more: close it and read the list again.
            if (isNewFile(failure)) {
              setOutdated(decision);
              setViewer(null);
              setCompare(null);
              onChanged();
            }
            throw failure;
          }
          setViewer(null);
          setCompare(null);
          if (decisionField) reloadNumbers();
          onChanged();
        }}
      />
      <DecisionDialog
        open={Boolean(check)}
        command="admin.server.documentCheck"
        title={tr("Mark held")}
        summary={check ? trn("{0} was held. It then counts as approved for activation.", <strong>{name(check)}</strong>) : null}
        confirmLabel={tr("Mark held")}
        note="optional"
        onClose={() => setCheck(null)}
        onConfirm={async ({ note }) => {
          if (!check || !driverId) return;
          await client.post<DocumentRecord>(`/admin/drivers/${encodeURIComponent(driverId)}/documents/${encodeURIComponent(check.type)}/check`, { decision: "approved", ...(note ? { note } : {}) });
          onChanged();
        }}
      />
      <DecisionDialog
        open={identity !== null}
        command="admin.server.documentCheck"
        title={identity === "rejected" ? tr("Reject the identity check") : tr("Approve the identity check")}
        summary={identity === "rejected" ? tr("The driver sees your note and gets three new tries.") : tr("The virtual session then counts as approved for activation.")}
        confirmLabel={identity === "rejected" ? tr("Reject") : tr("Approve")}
        note={identity === "rejected" ? "required" : "optional"}
        danger={identity === "rejected"}
        {...(identity === "approved" && waiting && didNotPass(waiting.reason) ? { extra: <p className="pl-warn" role="alert" data-testid="identity-not-passed">{tr("This check did not pass: {0}. Approve only if you have checked the person another way.", [trx(reviewReasonText(waiting.reason))])}</p> } : {})}
        onClose={() => setIdentity(null)}
        onConfirm={async ({ note }) => {
          if (!identity || !driverId) return;
          await client.post<DocumentRecord>(`/admin/drivers/${encodeURIComponent(driverId)}/documents/${IDENTITY_DOCUMENT}/check`, checkBody(identity, note));
          void queryClient.invalidateQueries({ queryKey: IDENTITY_REVIEWS_KEY });
          onChanged();
        }}
      />
      <LicenceNumberDialog open={Boolean(licenceFor)} fleetId={licenceFor?.fleetId} onClose={() => setLicenceFor(null)} onSaved={() => { reloadNumbers(); onChanged(); }} />
      <VatNumberDialog
        document={vatFor}
        onClose={() => setVatFor(null)}
        onSaved={(fleetId) => {
          reloadNumbers();
          for (const key of [["live", "fleet", fleetId], ["live", "fleet-seller-history", fleetId], ["records"]]) void queryClient.invalidateQueries({ queryKey: key });
          onChanged();
        }}
      />
    </section>
  );
}

/**
 * v0.18.226: one number line of a document row: neutral "Number checked", red stale tick / missing licence number; P1d-2:
 * the VAT answer / address recorded (neutral) or missing — before approval a neutral hint (filled in at Approve), on an
 * approved paper red with where to record it (P1b's Company details (seller) edit on the fleet page).
 */
function NumberLine({ check, canAdd, vatButton, onAdd, fleetPage }: { check: NumberCheck; canAdd: boolean; vatButton: boolean; onAdd: (check: NumberCheck) => void; fleetPage?: string }) {
  const chip = numberChipFor(check);
  if (!chip) return null;
  return (
    <span className="live-number-line" data-testid="number-line" data-field={check.field} data-tone={chip.tone}>
      {" "}<span className={chip.tone === "red" ? "chip bad" : "chip"}>{tr(chip.text)}</span>
      {chip.hint && !(vatButton && check.field === "vat" && chip.tone === "neutral") ? <>{" "}<small className="vh-help" data-testid="number-hint">{tr(chip.hint)}</small></> : null}
      {chip.sellerEdit && fleetPage ? <>{" "}<Link className="link-action" data-testid="open-company-details" to={fleetPage}>{tr("Open company details")}</Link></> : null}
      {chip.addLicence && canAdd && check.fleetId ? <>{" "}<button data-command="admin.server.licenceNumber" type="button" className="link-action" onClick={() => onAdd(check)}>{tr("Add licence number")}</button></> : null}
    </span>
  );
}

function ReviewButtons({ offer, yes, no, onPick }: { offer: { yes: boolean; no: boolean }; yes: string; no: string; onPick: (kind: "approved" | "rejected") => void }) {
  if (!offer.yes && !offer.no) return null;
  return (
    <div className="actions">
      {offer.yes ? <button data-command="admin.server.documentReview" type="button" className="primary-btn" onClick={() => onPick("approved")}>{yes}</button> : null}
      {offer.no ? <button data-command="admin.server.documentReview" type="button" className="secondary-btn" onClick={() => onPick("rejected")}>{no}</button> : null}
    </div>
  );
}
