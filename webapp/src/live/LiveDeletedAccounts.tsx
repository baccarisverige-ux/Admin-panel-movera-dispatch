import { useState } from "react";
import { useInfiniteQuery } from "@tanstack/react-query";
import { Link } from "react-router";
import { tr, uiLocale } from "../i18n";
import { useLiveSession } from "./LiveSessionContext";
import { errorText } from "./format";
import { deletedCsvName, deletedName, deletedQuery, deletedStatusText, keptText, readDeletedAccounts, startedByText, type DeletedFilters, type DeletedKind } from "./deletedAccounts";
import { DateText, ErrorLine, LoadMore } from "./ui";

const COUNTRIES = ["", "SE", "FR", "TN"] as const;
const shortDate = (iso: string) => new Date(iso).toLocaleDateString(uiLocale(), { dateStyle: "medium" });

/**
 * contract v0.18.188 (contract.json#deletionFollowUp.history; owner 2026-11-29 "add a section in admin for drivers' and
 * riders' deleted account history"): People › Deleted accounts, tabs Drivers / Riders (each only with its read
 * permission), filters date range / country / zone, CSV, the follow-up ticket link. Follow-up only: no delete or undo.
 */
export function LiveDeletedAccounts() {
  const { client, can } = useLiveSession();
  const tabs = ([["driver", "drivers.read"], ["rider", "riders.read"]] as const).filter(([, p]) => can(p)).map(([k]) => k);
  const [kind, setKind] = useState<DeletedKind>(tabs[0] ?? "driver");
  const [form, setForm] = useState<Omit<DeletedFilters, "kind">>({});
  const filters: DeletedFilters = { kind, ...form };
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const list = useInfiniteQuery({
    queryKey: ["live", "deleted-accounts", filters],
    queryFn: ({ pageParam }) => readDeletedAccounts(client, filters, pageParam),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor,
    enabled: tabs.includes(kind),
  });
  const items = list.data?.pages.flatMap((p) => p.items) ?? [];
  const set = (patch: Partial<typeof form>) => setForm((f) => ({ ...f, ...patch }));

  async function download() {
    setBusy(true);
    setMessage("");
    try {
      const { blob } = await client.blob(`/admin/deleted-accounts.csv?${deletedQuery(filters)}`);
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = deletedCsvName(kind, new Date().toISOString().slice(0, 10));
      link.click();
      URL.revokeObjectURL(url);
    } catch (error) {
      setMessage(errorText(error));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="panel fn-panel" aria-label={tr("Deleted accounts")} data-testid="live-deleted-accounts">
      <p className="op-help">{tr("Every account deletion of drivers and riders. The phone number is never shown; after the erase only the anonymised id and the dates.")}</p>
      <p className="op-help">{tr("Follow-up only: the deletion cannot be blocked or undone from here.")}</p>
      <div className="dash-tabs small" role="tablist" aria-label={tr("Deleted accounts")}>
        {tabs.map((k) => (
          <button key={k} type="button" role="tab" aria-selected={k === kind} className={k === kind ? "active" : undefined} data-command="admin.server.deletedAccounts" onClick={() => setKind(k)}>
            {k === "driver" ? tr("Drivers") : tr("Riders")}
          </button>
        ))}
      </div>
      <div className="pl-filters">
        <label className="field"><span>{tr("From")}</span><input type="date" value={form.from ?? ""} onChange={(e) => set({ from: e.target.value || undefined })} /></label>
        <label className="field"><span>{tr("To")}</span><input type="date" value={form.to ?? ""} onChange={(e) => set({ to: e.target.value || undefined })} /></label>
        <label className="field"><span>{tr("Country")}</span>
          <select value={form.country ?? ""} onChange={(e) => set({ country: e.target.value || undefined })}>{COUNTRIES.map((c) => <option key={c} value={c}>{c || "—"}</option>)}</select>
        </label>
        <label className="field"><span>{tr("Zone")}</span><input value={form.zoneId ?? ""} onChange={(e) => set({ zoneId: e.target.value.trim() || undefined })} /></label>
        <button type="button" className="primary-btn" data-command="admin.server.deletedAccounts" disabled={busy} onClick={() => void download()}>{busy ? tr("Downloading…") : tr("Download CSV")}</button>
      </div>
      {message ? <p role="alert">{message}</p> : null}
      {list.isLoading ? <p className="state-line">{tr("Loading.")}</p> : list.error ? <ErrorLine error={list.error} onRetry={() => void list.refetch()} /> : items.length === 0 ? <p className="dx-calm">{tr("No deleted accounts.")}</p> : (
        <table className="data-table" data-testid="live-deleted-list">
          <thead><tr><th scope="col">{tr("Account")}</th><th scope="col">{tr("Asked")}</th><th scope="col">{tr("Started by")}</th><th scope="col">{tr("Status")}</th><th scope="col">{tr("Country")}</th><th scope="col">{tr("Kept by law")}</th><th scope="col">{tr("Follow-up ticket")}</th></tr></thead>
          <tbody>
            {items.map((row) => (
              <tr key={row.accountId} data-deleted={row.accountId}>
                <td>{deletedName(row)}</td>
                <td><DateText value={row.requestedAt} /></td>
                <td>{startedByText(row)}</td>
                <td>{deletedStatusText(row, shortDate)}</td>
                <td>{row.country ?? "—"}</td>
                <td>{keptText(row)}</td>
                <td>{row.ticketId ? <Link to={`/tickets/${row.ticketId}`}>{row.ticketId}</Link> : "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {list.hasNextPage ? <LoadMore hasMore loading={list.isFetchingNextPage} onClick={() => void list.fetchNextPage()} /> : null}
    </section>
  );
}
