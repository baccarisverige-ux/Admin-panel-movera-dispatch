import { useQuery } from "@tanstack/react-query";
import { useLiveSession } from "./LiveSessionContext";
import { loadWorkEmail, workEmailRow } from "./workEmail";

/**
 * Payment screens D-5: the "Work e-mail" row on the rider page (one <div> of the profile list). Read only; loads on its
 * own and shows nothing until (and unless) the server answers, so the page never waits for it.
 */
export function LiveWorkEmailRow({ riderId }: { riderId: string }) {
  const { client } = useLiveSession();
  const q = useQuery({ queryKey: ["live", "rider-work-email", riderId], queryFn: () => loadWorkEmail(client, riderId), retry: false, staleTime: 60_000 });
  if (!q.data) return null;
  const row = workEmailRow(q.data);
  return (
    <div data-testid="rider-work-email">
      <dt>{row.label}</dt>
      <dd>
        {row.value !== null ? <span data-testid="rider-work-email-value">{row.value}</span> : null}
        <span className={`email-badge ${row.verified ? "ok" : "muted"}`} data-verified={row.verified ? "yes" : "no"}>{row.badge}</span>
      </dd>
    </div>
  );
}
