import { useEffect, useState, useSyncExternalStore } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { tr, uiLocale } from "../i18n";
import { liveMoney, shortDateTime } from "./format";
import { dropHeld, heldMoneyRequests, lookAgain, moneyOwner, resendHeld, settleHeld, subscribeHeld, subscribeRecord, type HeldRequest } from "./moneyKey";
import { useKept } from "./keptSentence";
import { ErrorLine } from "./ui";
import { useLiveSession } from "./LiveSessionContext";
import { pendingOf } from "./secondApproval";
import { trx } from "../i18n";

/**
 * L's NO on 7aa14640 ("WRONG AMOUNT"): a money press stopped because an earlier request of the same command got no answer
 * waits here. Never a silent send of another amount: "Send the earlier one again" sends the first request as it was and
 * says its amount. "Drop it" first asks the server what became of it (owner 2 Jan 2027, "Ask server first"); only a request
 * the server may have forgotten is let go by hand.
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
  const live = useLiveSession();
  const queries = useQueryClient();
  const [notice, setNotice] = useState("");
  const [caught, setError] = useState<unknown>(null);
  const error = useKept(caught);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const timer = window.setInterval(lookAgain, 15_000);
    return () => window.clearInterval(timer);
  }, []);
  // The money may have moved without this page knowing: the record reads again, and every open page once it is known.
  useEffect(() => { const off = subscribeRecord((id) => void queries.invalidateQueries(id === null ? undefined : { predicate: (query) => query.queryKey.includes(id) })); return () => { off(); }; }, [queries]);
  const sentText = (answer: unknown, amount: HeldRequest["amount"]) => (pendingOf(answer) ? tr("Sent: over the limit, it waits for a second admin.") : amount ? tr("Sent: {0}.", [liveMoney(amount)]) : tr("Sent."));
  const run = (work: Promise<string>) => {
    setBusy(true); setError(null); setNotice("");
    void work.then(setNotice, (failure: unknown) => setError(failure)).finally(() => setBusy(false));
  };
  if (held.length === 0 && !notice && !error) return null;
  return (
    <section className="fd-banner held-money" data-testid="held-money" aria-live="polite">
      {held.map((item) => (
        <div key={item.key} data-testid="held-money-item">
          <h4>{tr("A payment got no answer")}</h4>
          {/* Supervisor's NO on 2e842038: WHAT it was (the action and its ride / rider / driver), then the amount and time. */}
          <p data-testid="held-money-what"><strong>{trx(item.action)}</strong>{item.targetKey ? <> · {trx(item.targetKey, [item.targetId ?? ""])}</> : null}</p>
          <p>{tr("Earlier request: {0}, at {1}. It may have gone through. Check the record before you choose.", [item.amount ? liveMoney(item.amount) : tr("no amount"), item.at === null ? "—" : shortDateTime(new Date(item.at).toISOString(), uiLocale())])}</p>
          {/* Only the tab that pressed has the whole request; after a reload and in another tab there is nothing to send. */}
          <div className="op-inline">
            {item.canSend ? <button type="button" className="dash-btn small" data-command="admin.server.moneyResendHeld" disabled={busy} onClick={() => run(resendHeld(item.intent, live.client).then((done) => sentText(done.answer, done.amount)))}>{tr("Send the earlier one again")}</button> : null}
            <button type="button" className="secondary-btn small" data-command="admin.server.moneyDropHeld" disabled={busy} onClick={() => {
              if (!item.canDrop) return run(settleHeld(live.client, item.key).then((done) => (done.outcome === "ran" ? sentText(done.answer, done.amount) : "")));
              dropHeld(item.intent); setError(null); setNotice(tr("Dropped here only: this does not take back money that may already have moved. Check the record before you press again."));
            }}>{tr("Drop it")}</button>
          </div>
        </div>
      ))}
      {notice ? <p role="status">{notice}</p> : null}
      <ErrorLine error={error} />
    </section>
  );
}

