import { useRef, useState } from "react";
import { Link } from "react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { CreditCard } from "lucide-react";
import { tr, uiLocale } from "../i18n";
import { ApiError } from "../api/httpClient";
import { useLiveSessionMaybe } from "./LiveSessionContext";
import { liveMoney, shortDateTime } from "./format";
import { ErrorLine } from "./ui";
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
  if (!session) return null;
  if (list.error instanceof ApiError && list.error.status === 404) return null;
  const canAct = session.can("payments.refund");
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
              ) : tr(CARD_REFUND_WORDS.letChoose)}</td>
            </tr>
          ))}</tbody>
        </table>
      )}
      {notice ? <p className="state-line" role="status">{notice}</p> : null}
      {error ? <ErrorLine error={error} /> : null}
    </article>
  );
}
