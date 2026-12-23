import { ArrowLeft } from "lucide-react";
import { useNavigate } from "react-router";
import { tr } from "../i18n";
import { isLiveData } from "../live/realData";
import { LiveCleaningClaims } from "../live/LiveCleaningClaims";

/**
 * Contract 0.18.259 (contract.json#cleaningClaims.admin; owner decisions 185-188): Admin › Finance › Cleaning fees. Live
 * data only (no demo claims).
 */
export function CleaningClaimsPage() {
  const navigate = useNavigate();
  return (
    <div className="dx-page fn-page cc-page">
      <header className="dx-head">
        <button data-command="admin.server.cleaningClaims" type="button" className="dash-btn ghost dx-back" onClick={() => (globalThis.history.length > 1 ? navigate(-1) : navigate("/"))}><ArrowLeft size={16} aria-hidden="true" /> {tr("Back")}</button>
        <div className="dx-head-text">
          <h2>{tr("Cleaning fees")}</h2>
          <p>{tr("Drivers ask for a cleaning fee with photos. Approve an amount or refuse. All of it is paid out like the driver's other earnings: to the driver, or to the company for a company member.")}</p>
          {/* Q94 (Rules ANSWERS:578): until the cleaning_fee step is there, no cleaning fee is paid by hand to a company member. */}
          <p className="fine" data-testid="cleaning-claims-no-hand-pay">{tr("Do not pay a cleaning fee by hand to a company member: the step for it is not there yet.")}</p>
        </div>
      </header>
      {isLiveData() ? <LiveCleaningClaims /> : <p className="dx-calm" role="note" data-testid="cleaning-claims-demo">{tr("Live data only: sign in to the Movera server to see the claims.")}</p>}
    </div>
  );
}
