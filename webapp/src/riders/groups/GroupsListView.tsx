import { Lock, Plus, RefreshCw, Users } from "lucide-react";
import { currentLanguage, tr, trx } from "../../i18n/core.ts";
import { canEditGroup, maxText, ruleSummary } from "./groupRules.ts";
import type { GroupSettings, RiderGroup } from "./api/riderGroups.ts";

/**
 * v0.18.210 (contract.json#riderGroups): the Groups list as drawn, with no data loading (GroupsTab.tsx loads; the test
 * draws it with react-dom/server). Built-ins (the server's) first and read-only; writes only with riders.promotions.
 */

const whenText = (iso: string) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : new Intl.DateTimeFormat(currentLanguage(), { dateStyle: "short", timeStyle: "short", timeZone: "Europe/Stockholm" }).format(d);
};

export type GroupsListProps = {
  groups: readonly RiderGroup[];
  can: (permission: string) => boolean;
  settings: GroupSettings | null;
  onNew?: () => void;
  onEdit?: (group: RiderGroup) => void;
  onRecount?: (group: RiderGroup) => void;
  onArchive?: (group: RiderGroup) => void;
  onNightly?: (on: boolean) => void;
  busy?: boolean;
  /** A money rule's amount as the admin reads it (the country's currency, from minor units); default: the raw number. */
  money?: (minor: number) => string;
};

/** The list as drawn (no data loading): rendered by GroupsTab and by groupsTab.test.ts. */
export function GroupsListView({ groups, can, settings, onNew, onEdit, onRecount, onArchive, onNightly, busy = false, money }: GroupsListProps) {
  const writer = can("riders.promotions");
  return (
    <div className="db-view" data-testid="rider-groups">
      {writer ? (
        <div className="db-new">
          <button data-command="admin.server.riderGroupCreate" type="button" className="db-new-tile area" disabled={busy} onClick={onNew}>
            <span className="db-new-icon"><Users size={20} aria-hidden="true" /></span>
            <span><b>{tr("New rider group")}</b><small>{tr("Riders who match every rule. Promotions pick a group later.")}</small></span>
            <Plus size={18} aria-hidden="true" />
          </button>
        </div>
      ) : <p className="state-line" data-testid="groups-read-only">{tr("You can see the groups. Changing them needs the Promotions permission.")}</p>}
      <section className="dash-card" aria-labelledby="rider-groups-title">
        <div className="card-head"><h3 id="rider-groups-title">{tr("Rider groups")}</h3></div>
        <table className="data-table" data-testid="groups-table">
          <thead>
            <tr><th>{tr("Name")}</th><th>{tr("Rules")}</th><th>{tr("Riders now")}</th><th>{tr("Max riders")}</th><th>{tr("Waiting")}</th><th>{tr("Last counted")}</th><th /></tr>
          </thead>
          <tbody>
            {groups.map((group) => (
              <tr key={group.groupId} data-group={group.groupId} data-built-in={group.builtIn ? "true" : "false"}>
                <td>
                  <b>{group.builtIn ? trx(group.name) : group.name}</b>
                  {group.builtIn ? <span className="db-state ended" data-testid="built-in"><Lock size={11} aria-hidden="true" /> {tr("Built-in")}</span> : null}
                  {group.hint ? <small className="muted"> {trx(group.hint)}</small> : null}
                </td>
                <td>{group.rules.map((rule, i) => <div key={i}>{ruleSummary(rule, undefined, money)}</div>)}</td>
                <td data-cell="members">{group.members}</td>
                <td data-cell="max">{maxText(group.maxRiders)}</td>
                <td data-cell="waiting">{group.maxRiders === null ? "–" : group.waiting}</td>
                <td>{group.lastCountedAt ? <time dateTime={group.lastCountedAt}>{whenText(group.lastCountedAt)}</time> : tr("Not counted yet")}{group.recount.state !== "idle" ? <small className="muted"> · {tr("Counting…")}</small> : null}</td>
                <td className="cat-actions">
                  {writer && group.status === "active" ? <button data-command="admin.server.riderGroupRecount" type="button" className="dash-btn small ghost" disabled={busy} onClick={() => onRecount?.(group)}><RefreshCw size={12} aria-hidden="true" /> {tr("Recount now")}</button> : null}
                  {canEditGroup(group, can) ? <button data-command="admin.server.riderGroupEdit" type="button" className="dash-btn small" disabled={busy} onClick={() => onEdit?.(group)}>{tr("Edit")}</button> : null}
                  {canEditGroup(group, can) ? <button data-command="admin.server.riderGroupArchive" type="button" className="dash-btn small ghost" disabled={busy} onClick={() => onArchive?.(group)}>{tr("Archive")}</button> : null}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
      {settings ? (
        <section className="dash-card" aria-labelledby="rider-groups-recount">
          <div className="card-head"><h3 id="rider-groups-recount">{tr("Nightly recount")}</h3></div>
          <p className="state-line">{settings.nightlyRecountOn ? tr("On: every night at {h}:00, a little at a time.", { h: String(settings.recountHourLocal).padStart(2, "0") }) : tr("Off. Counts change only with Recount now.")}</p>
          {writer ? <button data-command="admin.server.riderGroupSettings" type="button" className="dash-btn small" disabled={busy} onClick={() => onNightly?.(!settings.nightlyRecountOn)}>{settings.nightlyRecountOn ? tr("Turn off") : tr("Turn on")}</button> : null}
        </section>
      ) : null}
    </div>
  );
}

