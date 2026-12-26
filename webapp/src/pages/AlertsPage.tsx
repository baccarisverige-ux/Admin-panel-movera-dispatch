import { useNavigate, useSearchParams } from "react-router";
import { ArrowLeft, Archive, Bell, History, Settings2, Wand2 } from "lucide-react";
import { useAlertsData } from "../alerts/AlertsContext";
import { HistoryView } from "../alerts/HistoryView";
import { OpenView } from "../alerts/OpenView";
import { RulesView } from "../alerts/RulesView";
import { SettingsView } from "../alerts/SettingsView";
import { tr, trn, trx } from "../i18n";

const VIEWS = [
  { id: "open", get label() { return tr("Open alerts"); }, icon: Bell },
  { id: "old", get label() { return tr("Old"); }, icon: Archive },
  { id: "history", get label() { return tr("History & numbers"); }, icon: History },
  { id: "settings", get label() { return tr("Settings"); }, icon: Settings2 },
  { id: "rules", get label() { return tr("Your rules"); }, icon: Wand2 },
] as const;

type View = (typeof VIEWS)[number]["id"];

export function AlertsPage() {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const data = useAlertsData();
  const viewIn = (search: URLSearchParams): View => VIEWS.find((item) => item.id === search.get("view"))?.id ?? "open";
  const view = viewIn(params);

  function go(next: View) {
    const copy = new URLSearchParams(params);
    if (next === "open") copy.delete("view");
    else copy.set("view", next);
    setParams(copy, { replace: true });
  }

  return (
    <div className="dx-page al-page">
      <header className="dx-head">
        {/* Back reads the address, not the drawn page: a second quick press comes before the page is drawn again. */}
        <button data-command="admin.alerts.view" type="button" className="dash-btn ghost dx-back" aria-label={tr("Go back")} onClick={() => (viewIn(new URLSearchParams(window.location.search)) !== "open" ? go("open") : window.history.length > 1 ? navigate(-1) : navigate("/"))}>{trn("{0} Back", <ArrowLeft size={16} aria-hidden="true" />)}</button>
        <div className="dx-head-text">
          <h2>{trn("Alerts in {0}", trx(data.market.name))}</h2>
          <p>{tr("Everything that needs an admin now, in one place. Take it, solve it, and everyone sees who did.")}</p>
        </div>
      </header>
      <div className="dash-tabs dx-views" role="tablist" aria-label={tr("Alerts sections")}>
        {VIEWS.map((item) => {
          const Icon = item.icon;
          return (
            <button data-command="admin.alerts.view" key={item.id} type="button" role="tab" aria-selected={view === item.id} className={view === item.id ? "active" : undefined} onClick={() => go(item.id)}>
              <Icon size={15} aria-hidden="true" /> {trx(item.label)}{item.id === "open" && data.active.length ? <span className="tab-count">{data.active.length}</span> : null}{item.id === "old" && data.old.length ? <span className="tab-count">{data.old.length}</span> : null}
            </button>
          );
        })}
      </div>
      {data.loading ? <p className="state-line">{tr("Loading alerts.")}</p> : null}
      {view === "open" ? <OpenView /> : null}
      {view === "old" ? <><p className="state-line">{tr("SOS and safety cases never close by themselves. 24 h after the trip ended they move here; close them in Incidents.")}</p><OpenView old /></> : null}
      {view === "history" ? <HistoryView /> : null}
      {view === "settings" ? <SettingsView key={data.market.id} /> : null}
      {view === "rules" ? <RulesView key={data.market.id} /> : null}
    </div>
  );
}
