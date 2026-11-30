import { ArrowLeft } from "lucide-react";
import { useNavigate } from "react-router";
import { tr } from "../i18n";
import { isLiveData } from "../live/realData";
import { LiveDeletedAccounts } from "../live/LiveDeletedAccounts";

/**
 * v0.18.188 (contract.json#deletionFollowUp.history; owner 2026-11-29, area c77): People › Deleted accounts. Live data
 * only: the demo build has no deletions, so it says so (no fake rows).
 */
export function DeletedAccountsPage() {
  const navigate = useNavigate();
  return (
    <div className="dx-page fn-page">
      <header className="dx-head">
        <button data-command="admin.server.deletedAccounts" type="button" className="dash-btn ghost dx-back" onClick={() => (globalThis.history.length > 1 ? navigate(-1) : navigate("/"))}><ArrowLeft size={16} aria-hidden="true" /> {tr("Back")}</button>
        <div className="dx-head-text"><h2>{tr("Deleted accounts")}</h2></div>
      </header>
      {isLiveData() ? <LiveDeletedAccounts /> : <p className="dx-calm" role="note" data-testid="deleted-accounts-demo">{tr("Live data only: sign in to the Movera server to see the deleted accounts.")}</p>}
    </div>
  );
}
