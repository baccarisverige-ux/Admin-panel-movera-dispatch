import { useEffect, useSyncExternalStore } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { tr } from "../i18n";
import { useLiveSessionMaybe } from "../live/LiveSessionContext";
import { listQueryOf, setListQuery, subscribeLists } from "../live/liveLists";

/**
 * M13: the totals of the Payments page add up the payments read so far. Said under them while the server has more, or
 * while a status is picked; gone when every payment is loaded. Live builds only (the demo has every payment).
 */
export function LoadedTotals({ count }: { count: number }) {
  const live = useLiveSessionMaybe();
  const query = useSyncExternalStore(subscribeLists, () => listQueryOf("payments"), () => listQueryOf("payments"));
  if (!live || (!query.hasMore && !query.status)) return null;
  return <p className="fn-help" data-testid="payments-loaded-note">{tr("Totals of the {0} payments loaded, not of all payments.", [count])}</p>;
}

/**
 * The Dashboard counts failed payments from the same list, so the status picked on Payments ends when the admin leaves
 * the payment pages. A payment opened from the list, and back, keeps it.
 */
export function usePaymentsFilterEnd(): void {
  const queryClient = useQueryClient();
  useEffect(() => () => {
    if (/^\/payments(\/|$)/.test(globalThis.location.pathname) || !listQueryOf("payments").status) return;
    setListQuery("payments", { status: "", pages: 1 });
    void queryClient.invalidateQueries({ queryKey: ["records", "payments"] });
  }, [queryClient]);
}
