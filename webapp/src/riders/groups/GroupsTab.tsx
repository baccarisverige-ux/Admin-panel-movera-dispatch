import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { tr } from "../../i18n/core.ts";
import { useLiveSession } from "../../live/LiveSessionContext";
import { ErrorLine } from "../../live/ui";
import { ConfirmInfo } from "../../ui/ConfirmInfo";
import { GroupForm } from "./GroupForm";
import { GroupsListView } from "./GroupsListView";
import {
  archivePath, groupErrorText, groupsListPath, parseGroup, parseGroupList, recountPath, settingsPath,
  type GroupSettings, type RiderGroup,
} from "./api/riderGroups.ts";

/**
 * v0.18.210 (contract.json#riderGroups; Lane C job 1 step A-3, mockups riders-groups-new-v4.png and
 * riders-groups-filters.png): Riders > Promotions > Groups. The list (name, rules, riders now, max, waiting, last
 * counted; the built-ins New / Loyal / Inactive first and read-only, as the server sends them), New group, Edit,
 * Archive (warning + confirm), Recount now and the nightly switch (ships OFF). Registered as a tab of
 * riders/promotions/RidersPromotionsPage.tsx with one line once job 1 A-3 has merged.
 */

const KEY = ["live", "riderGroups"] as const;

/** The live tab: loads the server's groups for the country and sends the buttons' requests. */
export function GroupsTab({ country }: { country: string }) {
  const { client, can } = useLiveSession();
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
    return <GroupForm country={country} group={editing === "new" ? null : editing} onClose={(text) => { setEditing(null); if (text) setNotice(text); void queryClient.invalidateQueries({ queryKey: [...KEY] }); }} />;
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
          <p>{tr("No promotion uses this group. It leaves the list and its riders are no longer counted. It is kept in the history.")}</p>
          <ConfirmInfo
            what={tr("No promotion uses this group. It leaves the list and its riders are no longer counted. It is kept in the history.")}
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
        onNew={() => setEditing("new")}
        onEdit={(group) => setEditing(group)}
        onArchive={(group) => setConfirm(group)}
        onRecount={(group) => void run(async () => parseGroup(await client.post(recountPath(group.groupId))), tr("Recount asked. The numbers change when it is done."))}
        onNightly={(on) => void run(() => client.put(settingsPath, { expectedVersion: settings.data?.version ?? 1, nightlyRecountOn: on }), on ? tr("Nightly recount on.") : tr("Nightly recount off."))}
      />
    </>
  );
}
