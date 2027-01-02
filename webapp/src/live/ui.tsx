import { ConfirmInfo } from "../ui/ConfirmInfo";
import { useEffect, useState, type ReactNode } from "react";
import { useQuery, useQueryClient, type QueryKey } from "@tanstack/react-query";
import { ApiError } from "../api/httpClient";
import { statusPresentation, statusLabel } from "../domain/labels";
import { StatusDot } from "../ui/kit";
import { Modal } from "../ui/Modal";
import { tr, trx, uiLocale } from "../i18n";
import { useLiveSession } from "./LiveSessionContext";
import { errorText, shortDate, shortDateTime } from "./format";
import { EXPIRY_MAX_YEARS_AHEAD as EXPIRY_YEARS, endDateFrom, endDateTooFar, maxEndDate } from "../drivers/onboardingSettings";
import type { Page } from "./types";
import { DateInput } from "../ui/DateInput";
import { dayIn } from "../ui/dateText";
import { useKept } from "./keptSentence";

/** A failed call, in words: the server's message, "Your role cannot do that." on 403, the request id when unexpected. */
export function ErrorLine({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  const said = useKept(error);
  if (!said) return null;
  return (
    <p className="state-line live-error" role="alert">
      {errorText(said)}
      {onRetry ? (
        <>
          {" "}
          <button data-command="admin.server.reload" type="button" className="link-action" onClick={onRetry}>{tr("Try again")}</button>
        </>
      ) : null}
    </p>
  );
}

export function Status({ code }: { code: string }) {
  const status = statusPresentation(code);
  if (!status) return <>{statusLabel(code)}</>;
  return <StatusDot tone={status.tone}>{trx(status.label)}</StatusDot>;
}

export function DateText({ value, withTime = false }: { value: string | undefined; withTime?: boolean }) {
  if (!value) return <span className="live-muted">—</span>;
  return <time dateTime={value}>{withTime ? shortDateTime(value, uiLocale()) : shortDate(value, uiLocale())}</time>;
}

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="live-field">
      <span>{trx(label)}</span>
      <strong>{children ?? "—"}</strong>
    </div>
  );
}

/**
 * A cursor-paged list: the first page replaces on filter changes, "Load more" appends with nextCursor. The query key
 * carries the filters, so TanStack keeps one cache entry per tab.
 */
export function useLivePage<T>(key: QueryKey, path: (cursor: string | null) => string, enabled = true) {
  const { client } = useLiveSession();
  const queryClient = useQueryClient();
  const [cursor, setCursor] = useState<string | null>(null);
  const [extra, setExtra] = useState<T[]>([]);
  const [moreError, setMoreError] = useState<unknown>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const first = useQuery({ queryKey: [...key, "first"], queryFn: () => client.json<Page<T>>(path(null)), enabled });
  const serialized = JSON.stringify(key);
  useEffect(() => {
    setExtra([]);
    setMoreError(null);
    setCursor(null);
  }, [serialized]);
  const nextCursor = cursor ?? first.data?.nextCursor ?? null;
  const items = [...(first.data?.items ?? []), ...extra];
  async function loadMore() {
    if (!nextCursor || loadingMore) return;
    setLoadingMore(true);
    setMoreError(null);
    try {
      const page = await client.json<Page<T>>(path(nextCursor));
      setExtra((current) => [...current, ...page.items]);
      setCursor(page.nextCursor);
    } catch (error) {
      setMoreError(error);
    } finally {
      setLoadingMore(false);
    }
  }
  function reload() {
    setExtra([]);
    setCursor(null);
    void queryClient.invalidateQueries({ queryKey: key });
  }
  return { items, isLoading: first.isLoading, error: first.error ?? moreError, hasMore: Boolean(nextCursor) && !first.isLoading, loadMore, loadingMore, reload, refetch: first.refetch };
}

export function LoadMore({ hasMore, loading, onClick }: { hasMore: boolean; loading: boolean; onClick: () => void }) {
  if (!hasMore) return null;
  return (
    <div className="actions live-load-more">
      <button data-command="admin.server.loadMore" type="button" className="secondary-btn" disabled={loading} onClick={onClick}>
        {loading ? tr("Loading.") : tr("Load more")}
      </button>
    </div>
  );
}

export function SearchBox({ value, onChange, placeholder }: { value: string; onChange: (next: string) => void; placeholder: string }) {
  const [text, setText] = useState(value);
  useEffect(() => setText(value), [value]);
  return (
    <form
      className="live-search"
      onSubmit={(event) => {
        event.preventDefault();
        onChange(text.trim());
      }}
    >
      <input className="table-search" value={text} placeholder={placeholder} aria-label={placeholder} onChange={(event) => setText(event.target.value)} />
      <button data-command="admin.server.reload" type="submit" className="secondary-btn">{tr("Search")}</button>
    </form>
  );
}

export type DecisionDialogProps = {
  open: boolean;
  title: string;
  /** What the action does, shown above the fields. */
  summary: ReactNode;
  confirmLabel: string;
  /** "required" asks for a note (1..1000); "optional" offers one; "none" shows no note field. */
  note: "required" | "optional" | "none";
  noteLabel?: string;
  /** Offer an expiry date (document approval). */
  expiry?: boolean;
  /**
   * v0.17.0 (owner item 1: "admin types expiry when approving"): the type expires in the driver's country, so the date
   * must be typed (the server answers 400 expiry_required without it) and be in the future (expiry_in_past).
   */
  expiryRequired?: boolean;
  /** v0.18.3 (owner G2 R9): months the type is valid from its issue date in this country; the end date fills itself (editable). */
  validMonths?: number;
  /** The document country's time zone: "today" for the issue and end dates (default Europe/Stockholm). */
  timeZone?: string;
  danger?: boolean;
  /** The "?" of the dialog (ui/ConfirmInfo.tsx): where it acts, who it affects and how to undo it, when the screen knows more than the default. */
  where?: ReactNode;
  who?: ReactNode;
  undo?: ReactNode;
  /**
   * Round 2 (supervisor MF-1): the command this dialog sends (commands/registry.ts): its Money, Where, when and undo
   * lines come from it (ui/confirmDetails.ts). Required, so no decision dialog can show a default it cannot know.
   */
  command: string;
  /** The dialog's own words for the Money and the when parts; they win over the command's. */
  money?: ReactNode;
  when?: ReactNode;
  /** v0.18.226 (contract.json#documentNumbers): more fields of the caller's own (shown above the error line). */
  extra?: ReactNode;
  /** v0.18.226: the caller's own reason to keep Confirm disabled (its fields not filled yet); adds to the dialog's own. */
  confirmBlocked?: boolean;
  onClose: () => void;
  onConfirm: (input: { note: string; expiresAt?: string; issuedAt?: string }) => Promise<void>;
};

/** One dialog for every live decision: a summary, a note when the contract needs one, Confirm and Cancel. */
export function DecisionDialog({ open, title, summary, confirmLabel, note, noteLabel, expiry = false, expiryRequired = false, validMonths, timeZone = "Europe/Stockholm", danger = false, where, who, undo, command, money, when, extra, confirmBlocked = false, onClose, onConfirm }: DecisionDialogProps) {
  const [text, setText] = useState("");
  const [expiresAt, setExpiresAt] = useState("");
  const [issuedAt, setIssuedAt] = useState("");
  const [typedEnd, setTypedEnd] = useState(false);
  // Doc dates review: a box whose text is not a real day blocks Confirm (its last good value is never sent instead).
  const [issuedBad, setIssuedBad] = useState(false);
  const [expiresBad, setExpiresBad] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  useEffect(() => {
    if (open) {
      setText("");
      setExpiresAt("");
      setIssuedAt("");
      setTypedEnd(false);
      setIssuedBad(false);
      setExpiresBad(false);
      setError(null);
      setBusy(false);
    }
  }, [open]);
  const trimmed = text.trim();
  const noteMissing = note === "required" && trimmed.length === 0;
  const tooLong = trimmed.length > 1000;
  // Doc dates (2026-11-24): today and tomorrow in the document's country (default Stockholm), never the UTC day.
  const tomorrow = dayIn(Date.now() + 86_400_000, timeZone);
  const today = dayIn(Date.now(), timeZone);
  const issuedInFuture = expiry && Boolean(issuedAt) && issuedAt > today;
  const expiryMissing = expiry && expiryRequired && (!expiresAt || expiresAt < tomorrow);
  // v0.18.5 (owner G2-D5.8): at most 15 years from today; later is "Check the end date" and is not sent.
  const latestEnd = maxEndDate();
  const expiryTooFar = expiry && Boolean(expiresAt) && endDateTooFar(expiresAt);
  const datesBad = expiry && (issuedBad || expiresBad);
  const blocked = noteMissing || tooLong || expiryMissing || expiryTooFar || issuedInFuture || datesBad || busy || confirmBlocked;
  return (
    <Modal open={open} title={title} onClose={onClose}>
      <form
        className="live-dialog"
        onSubmit={async (event) => {
          event.preventDefault();
          if (blocked) return;
          setBusy(true);
          setError(null);
          try {
            await onConfirm({ note: trimmed, ...(expiry && issuedAt ? { issuedAt } : {}), ...(expiry && expiresAt ? { expiresAt: new Date(`${expiresAt}T00:00:00Z`).toISOString() } : {}) });
            onClose();
          } catch (caught) {
            setError(caught);
          } finally {
            setBusy(false);
          }
        }}
      >
        <p>{summary}</p>
        <ConfirmInfo what={<>{title}: {summary}</>} who={who} undo={undo} where={where} command={command} money={money} when={when} />
        {note !== "none" ? (
          <label>
            {noteLabel ?? (note === "required" ? tr("Note (required)") : tr("Note (optional)"))}
            <textarea value={text} maxLength={1000} rows={3} onChange={(event) => setText(event.target.value)} aria-invalid={noteMissing || tooLong} />
          </label>
        ) : null}
        {expiry ? (
          <label>
            {tr("Issue date (on the document)")}
            <DateInput data-testid="issued-at" value={issuedAt} max={today} aria-invalid={issuedInFuture || issuedBad} onValidity={(valid) => setIssuedBad(!valid)} onChange={(event) => {
              const next = event.target.value;
              setIssuedAt(next);
              // The end date follows the issue date until the admin types one (owner G2 R9: "Auto 6 months, editable").
              if (!typedEnd && validMonths) setExpiresAt(endDateFrom(next, validMonths));
            }} />
            {validMonths ? <small className="vh-help">{tr("Valid {0} months from the issue date; the end date fills itself and can be changed.", [validMonths])}</small> : null}
          </label>
        ) : null}
        {issuedInFuture ? <p className="vh-help" data-testid="issued-in-future">{tr("The issue date cannot be in the future.")}</p> : null}
        {expiry ? (
          <label>
            {expiryRequired ? tr("Valid until (required)") : tr("Valid until (optional)")}
            <DateInput data-testid="expires-at" value={expiresAt} min={expiryRequired ? tomorrow : undefined} max={latestEnd} required={expiryRequired} aria-invalid={expiryMissing || expiryTooFar || expiresBad} onValidity={(valid) => { setExpiresBad(!valid); if (!valid) setTypedEnd(true); }} onChange={(event) => { setTypedEnd(true); setExpiresAt(event.target.value); }} />
          </label>
        ) : null}
        {expiryTooFar ? <p className="vh-help live-error" role="alert" data-testid="expiry-too-far">{tr("Check the end date")} · {tr("At most {0} years from today.", [EXPIRY_YEARS])}</p> : null}
        {expiryMissing ? <p className="vh-help" data-testid="expiry-required">{tr("This document expires: type the expiry date from the document (after today).")}</p> : null}
        {extra}
        {error ? <ErrorLine error={error} /> : null}
        <div className="actions">
          <button data-command="admin.server.dialogConfirm" type="submit" className={danger ? "primary-btn live-danger" : "primary-btn"} disabled={blocked}>
            {busy ? tr("Sending.") : confirmLabel}
          </button>
          <button data-command="admin.server.dialogCancel" type="button" className="secondary-btn" onClick={onClose} disabled={busy}>{tr("Cancel")}</button>
        </div>
      </form>
    </Modal>
  );
}

/** True for the 409 that means the record moved under us: the screen reloads and says so. */
export function isVersionMismatch(error: unknown): boolean {
  return error instanceof ApiError && error.status === 409 && error.code === "version_mismatch";
}
