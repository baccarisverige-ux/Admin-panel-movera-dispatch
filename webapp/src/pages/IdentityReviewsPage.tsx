import { ArrowLeft } from "lucide-react";
import { useNavigate } from "react-router";
import { tr } from "../i18n";
import { LiveIdentityReviews } from "../live/LiveIdentityReviews";
import { isLiveData } from "../live/realData";

/** Job 33: Fleet & Drivers › Identity checks (documents.approve). Live data only: the demo has no scans, so it says so. */
export function IdentityReviewsPage() {
  const navigate = useNavigate();
  return (
    <div className="dx-page fn-page">
      <header className="dx-head">
        <button data-command="admin.server.identityReviews" type="button" className="dash-btn ghost dx-back" onClick={() => (globalThis.history.length > 1 ? navigate(-1) : navigate("/"))}><ArrowLeft size={16} aria-hidden="true" /> {tr("Back")}</button>
        <div className="dx-head-text">
          <h2>{tr("Identity checks to look at")}</h2>
          <p>{tr("Drivers whose virtual session waits for a person, oldest first. Open a driver to approve or reject.")}</p>
        </div>
      </header>
      {isLiveData() ? <LiveIdentityReviews /> : <p className="dx-calm" role="note" data-testid="identity-reviews-demo">{tr("Live data only: sign in to the Movera server to see the identity checks.")}</p>}
    </div>
  );
}
