import { useEffect, useState, useSyncExternalStore } from "react";
import { tr, uiLocale } from "../i18n";
import { liveMoney, shortDateTime } from "./format";
import { dropHeld, heldMoneyRequests, lookAgain, moneyOwner, resendHeld, subscribeHeld, type HeldRequest } from "./moneyKey";
import { ErrorLine } from "./ui";
import { pendingOf } from "./secondApproval";
import { trx } from "../i18n";

/**
 * L's NO on 7aa14640 ("WRONG AMOUNT"): a money press stopped because an earlier request of the same command got no answer
 * waits here. Never a silent send of another amount: "Send the earlier one again" sends the first request as it was and
 * says its amount. "Drop it" comes only when the server may have forgotten the request (owner 2 Jan 2027).
 */
let snapshot: HeldRequest[] = [];
let snapshotKey = "";
function read(): HeldRequest[] {
  const now = heldMoneyRequests();
  const key = JSON.stringify(now);
  if (key !== snapshotKey) { snapshotKey = key; snapshot = now; }
  return snapshot;
}

/** One box per admin: what was sent or refused is not shown to the next admin of this tab. */
export function HeldMoneyBox() {
  const owner = useSyncExternalStore(subscribeHeld, moneyOwner, moneyOwner);
  return <OwnHeldMoney key={owner} />;
}

function OwnHeldMoney() {
  const held = useSyncExternalStore(subscribeHeld, read, read);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const timer = window.setInterval(lookAgain, 15_000);
    return () => window.clearInterval(timer);
  }, []);
  if (held.length === 0 && !notice && !error) return null;
  return (
    <section className="fd-banner held-money" data-testid="held-money" aria-live="polite">
      {held.map((item) => (
        <div key={item.intent} data-testid="held-money-item">
          <h4>{tr("A payment got no answer")}</h4>
          {/* Supervisor's NO on 2e842038: WHAT it was (the action and its ride / rider / driver), then the amount and time. */}
          <p data-testid="held-money-what"><strong>{trx(item.action)}</strong>{item.targetKey ? <> · {trx(item.targetKey, [item.targetId ?? ""])}</> : null}</p>
          <p>{tr("Earlier request: {0}, at {1}. It may have gone through. Check the record before you choose.", [item.amount ? liveMoney(item.amount) : tr("no amount"), item.at === null ? "—" : shortDateTime(new Date(item.at).toISOString(), uiLocale())])}</p>
          {/* Only the tab that pressed has the whole request; after a reload and in another tab there is nothing to send. */}
          {item.canSend ? <div className="op-inline">
            <button type="button" className="dash-btn small" data-command="admin.server.moneyResendHeld" disabled={busy} onClick={() => {
              setBusy(true); setError(null); setNotice("");
              void resendHeld(item.intent).then(
                (done) => setNotice(pendingOf(done.answer) ? tr("Sent: over the limit, it waits for a second admin.") : done.amount ? tr("Sent: {0}.", [liveMoney(done.amount)]) : tr("Sent.")),
                (caught: unknown) => setError(caught),
              ).finally(() => setBusy(false));
            }}>{tr("Send the earlier one again")}</button>
          </div> : null}
          {item.canDrop ? <div className="op-inline">
            <button type="button" className="secondary-btn small" data-command="admin.server.moneyDropHeld" disabled={busy} onClick={() => {
              dropHeld(item.intent); setError(null); setNotice(tr("Dropped here only: this does not take back money that may already have moved. Check the record before you press again."));
            }}>{tr("Drop it")}</button>
          </div> : null}
        </div>
      ))}
      {notice ? <p role="status">{notice}</p> : null}
      <ErrorLine error={error} />
    </section>
  );
}

