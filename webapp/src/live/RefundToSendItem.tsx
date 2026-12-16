import { tr } from "../i18n";
import { liveMoney } from "./format";
import { refundCanBeMarkedPaid, refundDestinationLabel } from "./refundDestination";
import type { LiveMoney } from "./types";

export type RefundToSend = { refundId: string; tripId?: string; amount: LiveMoney; reason?: string; createdAt?: string; riderName: string; riderPhone: string; payoutTo?: unknown; destination?: unknown; payoutStatus?: unknown };

/**
 * One row of Payments › Payouts "Refunds to send by hand". Fable security C1: a card refund (destination card) says
 * "Back to card" and has no "Mark as paid" (the server sends it back to the card); other rows are as before.
 */
export function RefundToSendItem({ item, to, busy, onMarkPaid }: { item: RefundToSend; to: string; busy: boolean; onMarkPaid: () => void }) {
  const cardLabel = refundDestinationLabel(item.destination);
  return (
    <li data-refund={item.refundId}>
      <span className="pm-main"><b>{item.riderName} · {liveMoney(item.amount)}</b><small>{cardLabel ? <span data-testid="refund-back-to-card">{cardLabel}</span> : to} · {item.reason ?? ""}{item.tripId ? ` · ${item.tripId}` : ""}</small></span>
      {refundCanBeMarkedPaid(item) ? <button type="button" className="dash-btn small" data-command="admin.payment.markPaid" disabled={busy} onClick={onMarkPaid}>{tr("Mark as paid")}</button> : null}
    </li>
  );
}
