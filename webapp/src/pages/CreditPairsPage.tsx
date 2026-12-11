import { ArrowLeft } from "lucide-react";
import { useNavigate } from "react-router";
import { tr } from "../i18n";
import { isLiveData } from "../live/realData";
import { LiveCreditPairs } from "../live/LiveCreditPairs";

/**
 * v0.18.209 owner D6 (contract.json#moveraCredit.pairs): Admin › Finance › Rider–driver pairs (finance.read). Live data
 * only: the demo build has no such list, so it says so (no fake numbers, architecture rule "no new demo code in live builds").
 */
export function CreditPairsPage() {
  const navigate = useNavigate();
  return (
    <div className="dx-page fn-page di-page">
      <header className="dx-head">
        <button data-command="admin.server.creditPairs" type="button" className="dash-btn ghost dx-back" onClick={() => (globalThis.history.length > 1 ? navigate(-1) : navigate("/"))}><ArrowLeft size={16} aria-hidden="true" /> {tr("Back")}</button>
        <div className="dx-head-text">
          <h2>{tr("Rider–driver pairs")}</h2>
          <p>{tr("A rider and a driver who finish many trips together in one payout week. Account ids, counts and money only.")}</p>
        </div>
      </header>
      {isLiveData() ? <LiveCreditPairs /> : <p className="dx-calm" role="note" data-testid="credit-pairs-demo">{tr("Live data only: sign in to the Movera server to see the rider–driver pairs.")}</p>}
    </div>
  );
}
