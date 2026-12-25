import { useQuery } from "@tanstack/react-query";
import { useLiveRefetch } from "../api/hooks";
import { APPROVALS_KEY, readWaiting } from "./approvals";
import { useLiveSessionMaybe } from "./LiveSessionContext";

/** The waiting requests: one read, shared by the Approvals page and the number in the menu. */
export function useWaiting() {
  const session = useLiveSessionMaybe();
  const refetchInterval = useLiveRefetch("approvals", 60_000);
  return useQuery({ queryKey: [...APPROVALS_KEY, "waiting"], enabled: Boolean(session), retry: false, refetchInterval, queryFn: () => readWaiting(session!.client) });
}

/** The red number of the menu line: none at zero, none while it is not known. */
export function ApprovalsCount() {
  const count = useWaiting().data?.length ?? 0;
  return count > 0 ? <b className="nav-count" data-testid="menu-count">{count}</b> : null;
}
