import { useRef, useState } from "react";
import { Link } from "react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { CreditCard } from "lucide-react";
import { tr, uiLocale } from "../i18n";
import { ApiError } from "../api/httpClient";
import { useLiveSessionMaybe } from "./LiveSessionContext";
import { liveMoney, shortDateTime } from "./format";
import { ErrorLine } from "./ui";
import { ConfirmInfo } from "../ui/ConfirmInfo";
import { heldMark, heldNoticeOf } from "./secondApproval";
import { CARD_REFUND_WORDS, failedCardRefundsOf } from "./cardRefunds";
import { moneyPost } from "./moneyKey.ts";

/**
 * Server #467 (main d558e1fc, plan job 13): Payments › card alerts › Card refunds that failed (GET
 * /admin/refunds/card-failed, finance.read). One row each: amount, ride, rider, when, what to do. The server never sends
 * such a refund to the card again; its one button lets the rider choose where the money goes (POST
 * …/card-failed/{failureId}/let-rider-choose, payments.refund, with a reason). A server without the list (404) shows nothing.
 */
export const FAILED_CARD_REFUNDS_KEY = ["live", "card-refunds-failed"] as const;
const when = (value: string) => shortDateTime(value, uiLocale());

export function FailedCardRefunds() {
  const session = useLiveSessionMaybe();
  const queries = useQueryClient();
  const list = useQuery({ queryKey: FAILED_CARD_REFUNDS_KEY, enabled: Boolean(session), queryFn: async () => failedCardRefundsOf(await session!.client.json<unknown>("/admin/refunds/card-failed")) });
  const [why, setWhy] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState<unknown>(null);
  const inFlight = useRef(false);
  // Leading 09:41 + 09:49 (0.18.254 givenBack): the open dialog and its required note. The key is moneyPost's (one open
  // request per failure), so a press after a lost answer repeats the same request (the server then says settled).
  const [givenBack, setGivenBack] = useState<{ failureId: string } | null>(null);
  const [note, setNote] = useState("");
  if (!session) return null;
  if (list.error instanceof ApiError && list.error.status === 404) return null;
  const canAct = session.can("payments.refund");
  const canGiveBack = session.can("finance.edit");
  const markGivenBack = async (failureId: string) => {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true); setError(null); setNotice("");
    try {
      const answer = heldMark(await moneyPost<unknown>(session.client, `card-refund-given-back:${failureId}`, `/admin/refunds/card-failed/${encodeURIComponent(failureId)}/given-back`, { note: note.trim(), approvalAware: true }));
      setGivenBack(null); setNote("");
      setNotice(heldNoticeOf(answer) ?? tr(CARD_REFUND_WORDS.givenBackDone));
      await queries.invalidateQueries({ queryKey: FAILED_CARD_REFUNDS_KEY });
    } catch (caught) {
      setError(caught);
      // moneyPost (main's money key): a press after no answer sends the first request again, with its key; a changed note
      // is held and asked in the box at the top. Settled (also a repeat after the first went through) or gone: the row
      // is no longer open.
      if (caught instanceof ApiError && (caught.reason === "card_refund_failure_settled" || caught.reason === "card_refund_failure_not_found")) {
        setGivenBack(null); setNote("");
        await queries.invalidateQueries({ queryKey: FAILED_CARD_REFUNDS_KEY });
      }
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  };
  const letChoose = async (failureId: string) => {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true); setError(null); setNotice("");
    try {
      await moneyPost(session.client, `card-refund-let-rider-choose:${failureId}`, `/admin/refunds/card-failed/${encodeURIComponent(failureId)}/let-rider-choose`, { reason: (why[failureId] ?? "").trim() });
      setWhy((all) => ({ ...all, [failureId]: "" }));
      setNotice(tr(CARD_REFUND_WORDS.done));
      await queries.invalidateQueries({ queryKey: FAILED_CARD_REFUNDS_KEY });
    } catch (caught) {
      setError(caught);
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  };
  return (
    <article className="panel" data-testid="card-refunds-failed">
      <h3><CreditCard size={16} aria-hidden="true" /> {tr(CARD_REFUND_WORDS.failedHeading)}</h3>
      <p className="dx-note">{tr(CARD_REFUND_WORDS.failedNote)}</p>
      {list.error ? <ErrorLine error={list.error} onRetry={() => void list.refetch()} /> : !list.data ? <p className="state-line">{tr("Loading.")}</p> : list.data.length === 0 ? <p className="state-line">{tr(CARD_REFUND_WORDS.none)}</p> : (
        <table className="data-table">
          <thead><tr><th>{tr("Amount")}</th><th>{tr("Trip")}</th><th>{tr("Rider")}</th><th>{tr("When")}</th><th>{tr(CARD_REFUND_WORDS.whatToDo)}</th></tr></thead>
          <tbody>{list.data.map((f) => (
            <tr key={f.failureId} data-testid="card-refund-failed">
              <td>{liveMoney(f.amount)}</td>
              <td><Link to={`/trips/${encodeURIComponent(f.tripId)}`}>{f.tripId}</Link></td>
              <td><Link to={`/riders/${encodeURIComponent(f.riderId)}`}>{f.riderName ?? f.riderId}</Link></td>
              <td>{when(f.createdAt)}</td>
              <td>{!f.canLetChoose ? tr(CARD_REFUND_WORDS.noRow) : canAct ? (
                <div className="op-inline wrap">
                  <input aria-label={tr("Why?")} maxLength={1000} placeholder={tr("Why?")} value={why[f.failureId] ?? ""} onChange={(event) => setWhy((all) => ({ ...all, [f.failureId]: event.target.value }))} />
                  <button type="button" className="dash-btn small" data-command="admin.server.cardRefundLetChoose" disabled={busy || !(why[f.failureId] ?? "").trim()} onClick={() => void letChoose(f.failureId)}>{tr(CARD_REFUND_WORDS.letChoose)}</button>
                </div>
              ) : tr(CARD_REFUND_WORDS.letChoose)}
                {canGiveBack && f.canMarkGivenBack ? <button type="button" className="dash-btn small ghost" data-command="admin.server.cardRefundGivenBack" disabled={busy} onClick={() => { setGivenBack({ failureId: f.failureId }); setNote(""); setError(null); setNotice(""); }}>{tr(CARD_REFUND_WORDS.givenBack)}</button> : null}</td>
            </tr>
          ))}</tbody>
        </table>
      )}
      {givenBack ? (() => {
        const row = list.data?.find((f) => f.failureId === givenBack.failureId);
        return row ? (
          <div className="fd-banner given-back" role="dialog" aria-label={tr(CARD_REFUND_WORDS.givenBack)} data-testid="card-given-back">
            <p>{tr(CARD_REFUND_WORDS.givenBackWhole, [liveMoney(row.amount)])}</p>
            <ConfirmInfo what={tr(CARD_REFUND_WORDS.givenBackWhole, [liveMoney(row.amount)])} where={tr("Trip {0}", [row.tripId])} command="admin.server.cardRefundGivenBack" />
            <label>{tr("Note (required)")}
              <textarea aria-label={tr("Note (required)")} required maxLength={1000} rows={2} value={note} onChange={(event) => setNote(event.target.value)} />
            </label>
            <div className="op-inline wrap">
              <button type="button" className="dash-btn small" data-command="admin.server.cardRefundGivenBack" disabled={busy || !note.trim()} onClick={() => void markGivenBack(givenBack.failureId)}>{tr(CARD_REFUND_WORDS.givenBack)}</button>
              <button type="button" className="dash-btn small ghost" data-command="admin.confirm.cancel" disabled={busy} onClick={() => { setGivenBack(null); setNote(""); }}>{tr("Cancel")}</button>
            </div>
          </div>
        ) : null;
      })() : null}
      {notice ? <p className="state-line" role="status">{notice}</p> : null}
      {error ? <ErrorLine error={error} /> : null}
    </article>
  );
}
