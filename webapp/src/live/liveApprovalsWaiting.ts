import { useQuery } from "@tanstack/react-query";
import { ApiError } from "../api/httpClient";
import { useLiveSessionMaybe } from "./LiveSessionContext";
import { loadAllPendingApprovals, type ApprovalItem } from "./secondApproval";

/**
 * The requests that wait for a second admin, as the server has them (contract.json#adminApproval). `known` only after a
 * read that worked: a page says "nothing waits" on nothing else. `off` is the demo, which has no server.
 */
export type WaitingApprovals =
  | { state: "off" }
  | { state: "no_right" }
  | { state: "loading" }
  | { state: "failed"; error: unknown }
  | { state: "known"; items: ApprovalItem[] };

export function useWaitingApprovals(): WaitingApprovals {
  const session = useLiveSessionMaybe();
  const allowed = session?.can("approval.decide") ?? false;
  // Under the key of the queue in Payments › Rules: a decision there makes this read again.
  const read = useQuery({ queryKey: ["live", "approvals-queue", "waiting"], enabled: Boolean(session) && allowed, staleTime: 0, queryFn: () => loadAllPendingApprovals(session!.client) });
  if (!session) return { state: "off" };
  if (!allowed || (read.error instanceof ApiError && read.error.status === 403)) return { state: "no_right" };
  if (read.isError) return { state: "failed", error: read.error };
  return read.data ? { state: "known", items: read.data } : { state: "loading" };
}
