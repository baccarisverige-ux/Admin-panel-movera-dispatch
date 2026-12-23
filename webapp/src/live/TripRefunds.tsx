import { useQuery } from "@tanstack/react-query";
import { tr, trx, uiLocale } from "../i18n";
import { ApiError } from "../api/httpClient";
import { useLiveSession } from "./LiveSessionContext";
import { liveMoney, shortDateTime } from "./format";
import { ErrorLine } from "./ui";
import { CARD_REFUND_WORDS, tripRefundLine, tripRefundsOf } from "./cardRefunds";

/**
 * Server #467 (contract 0.18.245 Refund.cardRefund): under Give money back, one line for each refund of this trip:
 * amount · where it goes (back to the card / Apple Pay / Google Pay as paid, the Movera credit, Swish, the bank, or the
 * rider still chooses) · for the card part: on its way / sent {date} / failed: the rider chooses again / not charged. The existing
 * cx-lines look. Nothing shows when the trip has no refund, or when the role or the server cannot list refunds.
 */
const quiet = (error: unknown) => error instanceof ApiError && (error.status === 403 || error.status === 404);

export function TripRefunds({ tripId, paidWith }: { tripId: string; paidWith?: string | null }) {
  const { client } = useLiveSession();
  const list = useQuery({ queryKey: ["live", "trip-refunds", tripId], queryFn: async () => tripRefundsOf(await client.json<unknown>(`/admin/refunds?tripId=${encodeURIComponent(tripId)}&limit=50`)) });
  if (list.error) return quiet(list.error) ? null : <ErrorLine error={list.error} onRetry={() => void list.refetch()} />;
  if (!list.data || list.data.length === 0) return null;
  const day = (iso: string) => shortDateTime(iso, uiLocale());
  return (
    <div data-testid="trip-refunds">
      <p className="op-help"><b>{tr(CARD_REFUND_WORDS.heading)}</b></p>
      <ul className="cx-lines">
        {list.data.map((r) => {
          const line = tripRefundLine(r, (key, args) => trx(key, args), day, paidWith);
          return (
            <li key={r.refundId} data-testid="trip-refund" className={line.warn ? "warn" : undefined}>
              <b>{liveMoney(line.amount)}</b>{line.where ? ` · ${line.where}` : ""}{line.split ? ` ${liveMoney(line.split.toPlace)}` : ""}{line.state ? ` · ${line.state}` : ""}{line.split ? ` · ${trx(CARD_REFUND_WORDS.toDebt, [liveMoney(line.split.toDebt)])}` : ""}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
