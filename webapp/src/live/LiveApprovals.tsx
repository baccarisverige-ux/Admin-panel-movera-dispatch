import { useRef, useState, type ReactNode } from "react";
import { useInfiniteQuery, useQuery, useQueryClient } from "@tanstack/react-query";
import { useLiveRefetch } from "../api/hooks";
import { PAYMENT_METHOD_LABEL } from "../config/countrySettings";
import { tr, trx } from "../i18n";
import { Modal } from "../ui/Modal";
import {
  APPROVALS_KEY, aboutLine, approveSentence, askedLine, askedValue, decidedEntry, decidedLine, earlierLines, mayDecide, payerText, payoutsText, periodText, readDetails, readHistory,
  refundedText, refusalText, sendDecision, signedAmount, tripIdOf, type ApprovalDetails, type ApprovalRequest,
} from "./approvals";
import { useWaiting } from "./ApprovalsCount";
import { liveMoney, shortId } from "./format";
import { useLiveSession } from "./LiveSessionContext";
import { ACTION_LABEL, directionLabel } from "./secondApproval";
import { ErrorLine, LoadMore } from "./ui";
import "../styles/approvals.css";

/**
 * The Approvals page (owner 25 Dec: "Yes show all admins that approved and saved history in same section"; contract
 * 0.18.320 contract.json#adminApproval.page): what waits, the history under it, and one window with the details of a
 * request. The server decides who sees and who may decide what; the page only shows it.
 */
const titleOf = (item: ApprovalRequest) => ACTION_LABEL[item.action] ?? item.action;

type Decide = (item: ApprovalRequest, decision: "approve" | "reject", reason?: string) => void;

/** Approve is one touch. The first touch on Reject opens the reason (it may stay empty), the second sends. */
function DecideButtons({ item, busy, onDecide }: { item: ApprovalRequest; busy: boolean; onDecide: Decide }) {
  const [reason, setReason] = useState<string | null>(null);
  return (
    <div className="ap-buttons">
      {reason === null ? null : <input autoFocus aria-label={tr("Reason for the refusal")} placeholder={tr("Reason for the refusal")} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} />}
      <button type="button" className="ap-yes" data-command="admin.server.approvalApprove" disabled={busy} onClick={() => onDecide(item, "approve")}>{tr("Approve")}</button>
      <button type="button" className="ap-no" data-command="admin.server.approvalReject" disabled={busy} onClick={() => (reason === null ? setReason("") : onDecide(item, "reject", reason))}>{tr("Reject")}</button>
    </div>
  );
}

function Row({ item, me, onOpen, children }: { item: ApprovalRequest; me: string; onOpen: (item: ApprovalRequest) => void; children?: ReactNode }) {
  const decided = decidedLine(item);
  const why = refusalText(item);
  const about = decided ? "" : aboutLine(item);
  const amount = signedAmount(item);
  return (
    <li>
      <button type="button" className="ap-open" data-command="admin.server.approvals" data-testid="approval-open" aria-haspopup="dialog" onClick={() => onOpen(item)}>
        <span className="ap-head"><strong>{trx(titleOf(item))}</strong>{amount ? <b>{amount}</b> : null}</span>
        <span className="ap-line">{askedLine(item, me)}</span>
        {decided ? <span className="ap-line">{decided}</span> : null}
        {about ? <span className="ap-line ap-cut">{about}</span> : null}
        {why ? <span className="ap-line ink">{why}</span> : null}
      </button>
      {children}
    </li>
  );
}

export function LiveApprovals() {
  const { client, admin, can } = useLiveSession();
  const queries = useQueryClient();
  const me = admin?.adminId ?? "";
  const canDecide = can("approval.decide");
  const waiting = useWaiting();
  const refetchInterval = useLiveRefetch("approvals", 60_000);
  const history = useInfiniteQuery({ queryKey: [...APPROVALS_KEY, "history"], initialPageParam: null as string | null, refetchInterval, queryFn: ({ pageParam }) => readHistory(client, pageParam), getNextPageParam: (last) => last.nextCursor });
  const [open, setOpen] = useState<ApprovalRequest | null>(null);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const inFlight = useRef(false);

  const decide: Decide = (item, decision, reason = "") => {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setNotice("");
    setError(null);
    void sendDecision(client, item.approvalId, decision, reason)
      .then((words) => { setNotice(words); setOpen(null); }, setError)
      .then(() => queries.invalidateQueries({ queryKey: APPROVALS_KEY }))
      .finally(() => { inFlight.current = false; setBusy(false); });
  };
  const show = (item: ApprovalRequest) => { setError(null); setOpen(item); };

  const items = waiting.data ?? [];
  const done = history.data?.pages.flatMap((page) => page.items) ?? [];
  return (
    <div className="ap-page">
      {items.length > 0 ? <p className="ap-sub">{tr("{0} waiting for a second admin", [items.length])}</p> : null}
      {notice ? <p role="status" className="ap-notice">{notice}</p> : null}
      {error && !open ? <ErrorLine error={error} /> : null}
      {waiting.error ? <ErrorLine error={waiting.error} onRetry={() => void waiting.refetch()} /> : null}
      {waiting.isLoading ? <p className="state-line">{tr("Loading.")}</p> : null}
      {waiting.data && items.length === 0 ? <p className="dx-calm">{tr("Nothing waits.")}</p> : null}
      {items.length > 0 ? (
        <ul className="ap-list" data-testid="approvals-waiting">
          {items.map((item) => (
            <Row key={item.approvalId} item={item} me={me} onOpen={show}>
              {mayDecide(item, me, canDecide) ? <DecideButtons item={item} busy={busy} onDecide={decide} /> : item.requestedBy === me ? <p className="ap-own">{tr("A second admin must approve. You asked for this change.")}</p> : null}
            </Row>
          ))}
        </ul>
      ) : null}
      {history.error ? <ErrorLine error={history.error} onRetry={() => void history.refetch()} /> : null}
      {done.length > 0 || history.hasNextPage ? (
        <section className="ap-history" data-testid="approvals-history">
          <h2>{tr("History")}</h2>
          {done.length > 0 ? <ul className="ap-list">{done.map((item) => <Row key={item.approvalId} item={item} me={me} onOpen={show} />)}</ul> : null}
          <LoadMore hasMore={history.hasNextPage} loading={history.isFetchingNextPage} onClick={() => void history.fetchNextPage()} />
        </section>
      ) : null}
      {open ? <RequestWindow key={open.approvalId} row={open} me={me} canDecide={canDecide} busy={busy} error={error} onDecide={decide} onClose={() => setOpen(null)} /> : null}
    </div>
  );
}

/** A line without a value is not there. */
const Line = ({ name, id, children }: { name: string; id?: string; children: ReactNode }) => (children ? <div className="ap-detail" data-testid={id}><dt>{name}</dt><dd>{children}</dd></div> : null);

function RequestWindow({ row, me, canDecide, busy, error, onDecide, onClose }: { row: ApprovalRequest; me: string; canDecide: boolean; busy: boolean; error: unknown; onDecide: Decide; onClose: () => void }) {
  const { client } = useLiveSession();
  const read = useQuery({ queryKey: [...APPROVALS_KEY, "details", row.approvalId], retry: false, queryFn: () => readDetails(client, row.approvalId) });
  const details = read.data ?? undefined;
  const item = details?.approval ?? row;
  const person = details?.person ?? item.person;
  const waits = item.status === "pending_approval";
  const amount = signedAmount(item);
  const way = directionLabel(item);
  const decided = decidedEntry(item);
  const earlier = details ? earlierLines(details) : [];
  return (
    <Modal open title={titleOf(item)} onClose={onClose}>
      <dl className="ap-details">
        <Line name={tr("Amount")}>{amount ? <b>{amount}</b> : null}</Line>
        <Line name={tr("Asked by")}>{askedValue(item, me)}</Line>
        <Line name={tr("Add or take")}>{way ? trx(way) : null}</Line>
        <Line name={tr("Reason")}>{item.reason}</Line>
        {person ? <Line name={person.type === "rider" ? tr("Rider") : tr("Driver")}>{person.firstName ?? shortId(person.id)}</Line> : null}
        <RideLines item={item} details={details} />
        <Line name={tr("Period")}>{periodText(item)}</Line>
        <PayoutLines item={item} payouts={details?.payouts} />
        <Line name={tr("Who pays")}>{payerText(details?.payer, item.reasonCode)}</Line>
        {waits ? <Line name={tr("If you approve")}>{approveSentence(item, details?.ride?.paymentMethod)}</Line> : null}
        <Line name={tr("Earlier requests, same person")}>{earlier.length > 0 ? earlier.map((line, i) => <span className="ap-row" key={details!.earlier[i]!.approvalId}>{line}</span>) : null}</Line>
        {decided ? <Line name={decided.name}>{decided.value}</Line> : null}
        <Line name={tr("Reason for the refusal")}>{refusalText(item)}</Line>
      </dl>
      {read.isLoading ? <p className="state-line">{tr("Loading.")}</p> : null}
      <ErrorLine error={read.error} onRetry={() => void read.refetch()} />
      <ErrorLine error={error} />
      {mayDecide(item, me, canDecide) ? <DecideButtons item={item} busy={busy} onDecide={onDecide} /> : null}
      {waits && item.requestedBy === me ? <p className="ap-own">{tr("A second admin must approve. You asked for this change.")}</p> : null}
    </Modal>
  );
}

function RideLines({ item, details }: { item: ApprovalRequest; details: ApprovalDetails | undefined }) {
  const ride = details?.ride;
  const tripId = ride?.tripId ?? tripIdOf(item);
  const method = (PAYMENT_METHOD_LABEL as Record<string, string>)[ride?.paymentMethod ?? ""];
  return (
    <>
      <Line name={tr("Trip")}>{tripId ? <span title={tripId}>{shortId(tripId)}</span> : null}</Line>
      <Line name={tr("Route")}>{ride?.pickupAddress && ride.dropoffAddress ? `${ride.pickupAddress} → ${ride.dropoffAddress}` : ride?.pickupAddress ?? ride?.dropoffAddress}</Line>
      <Line name={tr("Trip price")}>{ride?.price ? liveMoney(ride.price) : null}</Line>
      <Line name={tr("Payment method")}>{method ? trx(method) : null}</Line>
      <Line name={tr("Refunded")} id="line-refunded">{details ? refundedText(details) : null}</Line>
    </>
  );
}

/** The payouts of a weekly run; when the server does not know them, only their number and the total. */
function PayoutLines({ item, payouts }: { item: ApprovalRequest; payouts: ApprovalDetails["payouts"] }) {
  if (!item.run && !payouts) return null;
  const whole = payouts?.complete ? payouts.items : [];
  const total = payouts?.total.length ? payouts.total : item.run?.total ?? [];
  return (
    <div className="ap-detail wide">
      <dt>{tr("Payouts")}</dt>
      <dd>
        <ul className="ap-payouts">
          {whole.map((one) => <li key={one.payoutId}><span>{one.driverFirstName ?? shortId(one.driverId)}<small>{tr("{0} trips", [one.rides])}</small></span><b>{liveMoney(one.amount)}</b></li>)}
          <li><span>{tr("Total")}{whole.length === 0 && item.run ? <small>{payoutsText(item.run.count)}</small> : null}</span><b>{total.map(liveMoney).join(" + ")}</b></li>
        </ul>
      </dd>
    </div>
  );
}
