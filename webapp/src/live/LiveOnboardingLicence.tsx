import { Link, useSearchParams } from "react-router";
import { useQuery } from "@tanstack/react-query";
import { tr, trn } from "../i18n";
import { DataTable } from "../ui/DataTable";
import { useLiveSessionMaybe } from "./LiveSessionContext";
import { Status } from "./ui";
import { documentCounts } from "./format";
import type { LiveAccountFacts } from "../api/seed";
import { licenceFilterRows, licenceTagged, licenceTodoState, type LicenceTodo, type LicenceTodoItem } from "./onboardingLicence";

/**
 * v0.18.226 (contract.json#documentNumbers.todo; owner 2026-12-16 "Ok do it so"): inside the Onboarding list, the red tag
 * "Licence number missing" and the filter button (?filter=licence; the steps view ignores it). All of it lives here so
 * LiveOnboarding.tsx carries only a few lines. The to-do query sits under ["live", "documentNumbers"], so saving a number
 * (PATCH) or approving a permit re-reads it and the row leaves the list.
 */
export type LicenceState = { todo: LicenceTodo; filterOn: boolean; toggle: () => void };

export function useLicenceTodo(country: string, steps: boolean): LicenceState {
  const live = useLiveSessionMaybe();
  const [params, setParams] = useSearchParams();
  const query = useQuery({
    queryKey: ["live", "documentNumbers", "todo", "licence_number_missing", country],
    queryFn: () => live!.client.json<{ items: LicenceTodoItem[]; total: number }>(`/admin/document-numbers/todo?kind=licence_number_missing&country=${encodeURIComponent(country)}`),
    enabled: Boolean(live),
    retry: false,
  });
  const todo = licenceTodoState(query.data, query.error);
  const filterOn = !steps && todo.kind === "ready" && params.get("filter") === "licence";
  const toggle = () => setParams(() => {
    const out = new URLSearchParams(globalThis.location.search);
    if (out.get("filter") === "licence") out.delete("filter");
    else out.set("filter", "licence");
    return out;
  }, { replace: true });
  return { todo, filterOn, toggle };
}

/** The header button: shown only with a good answer and at least one company (or while the filter is on). */
export function LicenceFilterButton({ state }: { state: LicenceState }) {
  if (state.todo.kind !== "ready" || (state.todo.total === 0 && !state.filterOn)) return null;
  return (
    <button data-command="admin.onboarding.view" type="button" className={state.filterOn ? "dash-btn small" : "dash-btn small ghost"} aria-pressed={state.filterOn} data-testid="licence-filter" onClick={state.toggle}>
      {tr("Licence number missing")} <span className="chip bad">{state.todo.total}</span>
    </button>
  );
}

export function LicenceTag({ state, driverId }: { state: LicenceState; driverId: string }) {
  if (!licenceTagged(state.todo, driverId)) return null;
  return <span className="live-number-line" data-testid="licence-tag"> <span className="chip bad">{tr("Licence number missing")}</span></span>;
}

type Account = { id: string; name: string; facts: LiveAccountFacts };

/** The filter view: one row per to-do item; a loaded account opens the panel, a not-loaded one links to its documents. */
export function LicenceFilterTable<A extends Account>({ state, accounts, onSelect }: { state: LicenceState; accounts: readonly A[]; onSelect: (id: string) => void }) {
  const view = licenceFilterRows(state.todo, accounts);
  return (
    <div data-testid="licence-filter-view">
      <DataTable
        head={[tr("Name"), tr("Account"), tr("Status"), tr("Documents"), tr("Activation")]}
        rowIds={view.rows.map((row) => row.item.driverId)}
        onRow={(index) => { const row = view.rows[index]; if (row?.account) onSelect(row.account.id); }}
        rows={view.rows.map(({ item, account }) => {
          const counts = account ? documentCounts({ ...account.facts, documents: account.facts.documents }) : null;
          return [
            account
              ? <button key="name" data-command="admin.onboarding.view" type="button" className="link-button" data-driver-id={item.driverId} onClick={() => onSelect(account.id)}>{item.fleetName ?? account.name}</button>
              : <span key="name" data-driver-id={item.driverId}>{item.fleetName ?? item.driverId} · <Link to={`/drivers/${encodeURIComponent(item.driverId)}?tab=documents`}>{tr("Open documents")}</Link></span>,
            tr("Fleet owner"),
            account ? <Status key="status" code={account.facts.accountStatus} /> : "—",
            counts ? trn("{0} of {1} approved", counts.approved, counts.required) : "—",
            <span key="tag" className="live-number-line"><span className="chip bad">{tr("Licence number missing")}</span></span>,
          ];
        })}
      />
      {view.more ? <p className="state-line" data-testid="licence-filter-more">{tr("{0} of {1} shown", [view.shown, view.total])}</p> : null}
    </div>
  );
}
