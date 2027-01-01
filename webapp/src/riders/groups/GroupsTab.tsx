import { ApiError } from "../../api/httpClient";
import { isLiveData } from "../../live/realData";
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { tr } from "../../i18n/core.ts";
import { currentLanguage } from "../../i18n/core.ts";
import { ErrorLine } from "../../live/ui";
import { ConfirmInfo } from "../../ui/ConfirmInfo";
import { GroupForm } from "./GroupForm";
import { GroupsListView } from "./GroupsListView";
import type { DemoZone, GroupsHttp } from "./api/riderGroupsDemo.ts";
import "../../styles/riderGroups.css";
import {
  archivePath, groupErrorText, groupsListPath, parseGroup, parseGroupList, recountPath, settingsPath,
  type GroupSettings, type RiderGroup,
} from "./api/riderGroups.ts";

/**
 * v0.18.210 (contract.json#riderGroups; Lane C job 1 step A-3, mockups riders-groups-new-v4.png and
 * riders-groups-filters.png): Riders > Promotions > Groups. The list (name, rules, riders now, max, waiting, last
 * counted; the built-ins New / Loyal / Inactive first and read-only, as the server sends them), New group, Edit,
 * Archive (warning + confirm), Recount now and the nightly switch (ships OFF). A tab of
 * riders/promotions/RidersPromotionsPage.tsx; `http` is the live client or riderGroupsDemo() in the demo build.
 */

const KEY = ["live", "riderGroups"] as const;
const CURRENCY: Record<string, { code: string; exponent: number }> = { SE: { code: "SEK", exponent: 2 }, FR: { code: "EUR", exponent: 2 }, TN: { code: "TND", exponent: 3 } };
/** A money rule's minor units as kronor / euros / dinars of the country. */
const moneyOf = (country: string) => (minor: number) => {
  const c = CURRENCY[country] ?? { code: "", exponent: 2 };
  return `${(minor / 10 ** c.exponent).toLocaleString(currentLanguage())} ${c.code}`.trim();
};

/**
 * The question before Archive. Live: its first sentence, "No promotion uses this group.", is not said when the list names
 * an active promotion (then that one is named) or when the server has just refused because of one.
 */
function archiveText(group: RiderGroup, error: unknown): string {
  const text = tr("No promotion uses this group. It leaves the list and its riders are no longer counted. It is kept in the history.");
  if (!isLiveData()) return text;
  const rest = text.slice(text.indexOf(".") + 1).trim();
  const names = group.usedBy.filter((item) => item.active).map((item) => item.name);
  if (names.length) return `${tr("Used by an active promotion:")} ${names.join(", ")}. ${rest}`;
  return error instanceof ApiError && error.reason === "group_in_use" ? rest : text;
}

/** The tab: loads the groups for the country and sends the buttons' requests (live: the server; demo: in memory). */
export function GroupsTab({ country, http, can, demoZones }: { country: string; http: GroupsHttp; can: (permission: string) => boolean; demoZones?: readonly DemoZone[] }) {
  const client = http;
  const queryClient = useQueryClient();
  const list = useQuery({ queryKey: [...KEY, "list", country], queryFn: async () => parseGroupList(await client.json(groupsListPath(country))) });
  const settings = useQuery({ queryKey: [...KEY, "settings"], queryFn: async () => (await client.json(settingsPath)) as GroupSettings });
  const [editing, setEditing] = useState<RiderGroup | "new" | null>(null);
  const [confirm, setConfirm] = useState<RiderGroup | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState<unknown>(null);

  async function run(call: () => Promise<unknown>, done: string) {
    setBusy(true);
    setError(null);
    try {
      await call();
      setNotice(done);
      setConfirm(null);
      await queryClient.invalidateQueries({ queryKey: [...KEY] });
    } catch (failure) {
      setError(failure);
    } finally {
      setBusy(false);
    }
  }

  if (editing) {
    return <GroupForm country={country} http={http} {...(demoZones ? { demoZones } : {})} group={editing === "new" ? null : editing} onClose={(text) => { setEditing(null); if (text) setNotice(text); void queryClient.invalidateQueries({ queryKey: [...KEY] }); }} />;
  }
  if (list.isLoading) return <p className="state-line">{tr("Loading.")}</p>;
  if (list.error) return <ErrorLine error={list.error} onRetry={() => void list.refetch()} />;
  return (
    <>
      {notice ? <p className="pricing-notice" role="status">{notice}</p> : null}
      {error ? <p className="state-line live-error" role="alert">{groupErrorText(error)}</p> : null}
      {confirm ? (
        <div className="dash-card" role="alertdialog" aria-labelledby="archive-group-title">
          <h3 id="archive-group-title">{tr("Archive {name}?", { name: confirm.name })}</h3>
          <p>{archiveText(confirm, error)}</p>
          <ConfirmInfo
            what={archiveText(confirm, error)}
            where={confirm.country ?? tr("Every country")}
            who={tr("Only admins see groups. No rider sees a change.")}
            money={tr("No money moves.")}
            undo={tr("It cannot be brought back: make a new group with the same rules.")}
            command="admin.server.riderGroupArchive"
          />
          <div className="cat-actions">
            <button data-command="admin.server.dialogCancel" type="button" className="dash-btn small ghost" onClick={() => setConfirm(null)}>{tr("Cancel")}</button>
            <button data-command="admin.server.dialogConfirm" type="button" className="dash-btn small danger" disabled={busy} onClick={() => void run(() => client.del(archivePath(confirm.groupId, confirm.version)), tr("Group archived."))}>{tr("Archive")}</button>
          </div>
        </div>
      ) : null}
      <GroupsListView
        groups={list.data ?? []}
        can={can}
        settings={settings.data ?? null}
        busy={busy}
        money={moneyOf(country)}
        onNew={() => setEditing("new")}
        onEdit={(group) => setEditing(group)}
        onArchive={(group) => { setError(null); setConfirm(group); }}
        onRecount={(group) => void run(async () => parseGroup(await client.post(recountPath(group.groupId))), tr("Recount asked. The numbers change when it is done."))}
        onNightly={(on) => void run(() => client.put(settingsPath, { expectedVersion: settings.data?.version ?? 1, nightlyRecountOn: on }), on ? tr("Nightly recount on.") : tr("Nightly recount off."))}
      />
    </>
  );
}
