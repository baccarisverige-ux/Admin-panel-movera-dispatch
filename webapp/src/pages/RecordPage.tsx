import { Link, useParams } from "react-router";
import { NotFoundRecord } from "../ui/NotFoundRecord";
import { recordPageState } from "../ui/recordState";
import { formatZoneMoney, marketOfZone } from "../markets/markets";
import { useRecords } from "../api/hooks";
import { INCIDENT_BY_ID_LIST } from "../live/incidents";
import { PAYOUT_BY_ID_LIST } from "../live/payoutById";
import { isLiveData } from "../live/realData";
import { statusLabel } from "../domain/labels";
import { StatusDot } from "../ui/kit";
import { trn, tr } from "../i18n";

type Kind = "payouts" | "incidents";

/** Detail address of a payout or an incident (linked from drivers, riders and alerts). */
export function RecordPage({ kind, label, list, back }: { kind: Kind; label: string; list: string; back: string }) {
  const params = useParams();
  const id = params.id ?? "";
  // B1.26b: live, an incident address reads that one case (GET /admin/incidents/{id}), so a case past the first page opens.
  // v0.18.312: a payout address reads that one payout (GET /admin/payouts/{payoutId}) in the same way.
  const records = useRecords(isLiveData() ? `${kind === "incidents" ? INCIDENT_BY_ID_LIST : PAYOUT_BY_ID_LIST}${id}` : kind, null);
  const row = records.data?.find((item) => item.id === id);

  // Launch fix 2026-11-20: a failed read of a wrong link shows "not found", not "Loading" for ever.
  const state = recordPageState(Boolean(row), records);
  if (state === "loading") return <p className="state-line">{trn("Loading {0}.", label.toLowerCase())}</p>;

  if (!row) {
    return <NotFoundRecord kind={label} id={id} list={list} back={back} />;
  }

  const tone = row.status === "blocked" || row.status === "failed" || row.status?.includes("cancel") ? "red" : row.status === "queued" ? "amber" : "green";
  // The payouts list is one country's: the link names the payout's own (`?country=`, as the other links to a list do).
  const country = marketOfZone(row.zoneId)?.id;
  const open = kind === "payouts" ? `/payouts?payout=${encodeURIComponent(row.id)}${country ? `&country=${country}` : ""}` : `/incidents?case=${encodeURIComponent(row.id)}`;

  return (
    <div className="page-heading">
      <div>
        <h2>
          {label} {id}
        </h2>
        <article className="panel" data-testid="record-detail">
          <p>
            <StatusDot tone={tone}>{statusLabel(row.status)}</StatusDot>
          </p>
          {kind === "payouts" ? (
            <>
              <p>{row.name} · {formatZoneMoney(row.fareOre ?? 0, row.zoneId)} · {row.zoneId}</p>
              <p>{trn("Driver {0}.", row.driverId ? <Link to={`/drivers/${row.driverId}`}>{row.driverId}</Link> : tr("none"))}</p>
            </>
          ) : (
            <>
              <p>{trn("Rider {0} · {1}", row.name, row.zoneId)}</p>
              <p>{trn("Driver {0}.", row.driverId ? <Link to={`/drivers/${row.driverId}`}>{row.driverId}</Link> : tr("none"))}</p>
            </>
          )}
          <p>
            <Link to={open}>{kind === "payouts" ? tr("Open in Payouts") : tr("Open the case")}</Link>
          </p>
        </article>
        <Link to={list}>{tr("Back")}</Link>
      </div>
    </div>
  );
}
