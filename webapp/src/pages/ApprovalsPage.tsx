import { tr } from "../i18n";
import { LiveApprovals } from "../live/LiveApprovals";
import { isLiveData } from "../live/realData";

/** Overview › Approvals (owner 25 Dec). Live data only: the demo build has no server queue, so it says so. */
export function ApprovalsPage() {
  return (
    <div className="dx-page fn-page">
      <h1 className="ap-title">{tr("Approvals")}</h1>
      {isLiveData() ? <LiveApprovals /> : <p className="dx-calm" role="note">{tr("Live data only: sign in to the Movera server to see the approvals.")}</p>}
    </div>
  );
}
