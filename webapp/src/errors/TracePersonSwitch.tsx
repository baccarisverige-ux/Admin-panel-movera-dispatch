import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { tr } from "../i18n";
import { useLiveSessionMaybe } from "../live/LiveSessionContext";
import { demoTraces } from "./demoTraces";
import { traceSwitchPath, type TraceApp, type TracePersonSwitch } from "./traces";

/**
 * Contract v0.18.193 (contract.json#diagnosticTrace.admin; Rule 0 setting): "Trace this person" on the driver and rider
 * pages. On = for the settings' default hours (24 h unless changed); the app then sends its last events every few minutes
 * and when it goes to the background. Live: GET/PUT/DELETE /admin/traces/switches/{actor}/{subjectId} (settings.publish).
 */
export function TracePersonSwitch({ actor, subjectId }: { actor: TraceApp; subjectId: string }) {
  const live = useLiveSessionMaybe();
  const queryClient = useQueryClient();
  const [failed, setFailed] = useState(false);
  const key = ["traceSwitch", live ? "live" : "demo", actor, subjectId];
  const state = useQuery({
    queryKey: key,
    queryFn: async (): Promise<TracePersonSwitch> => (live ? live.client.json<TracePersonSwitch>(traceSwitchPath(actor, subjectId)) : demoTraces.switchOf(actor, subjectId)),
  });
  const change = useMutation({
    mutationFn: async (on: boolean): Promise<TracePersonSwitch> =>
      live
        ? live.client.json<TracePersonSwitch>(traceSwitchPath(actor, subjectId), on ? { method: "PUT", body: "{}", idempotencyKey: crypto.randomUUID() } : { method: "DELETE", idempotencyKey: crypto.randomUUID() })
        : on
          ? demoTraces.switchOn(actor, subjectId)
          : demoTraces.switchOff(actor, subjectId),
    onMutate: () => setFailed(false),
    onError: () => setFailed(true),
    onSuccess: (next) => queryClient.setQueryData(key, next),
  });
  const value = state.data;
  return (
    <section className="panel trace-person" aria-label={tr("Trace this person")} data-testid="trace-person-switch">
      <label className="bt-switch">
        <input
          type="checkbox"
          role="switch"
          data-command="admin.traces.switch"
          checked={value?.on ?? false}
          disabled={!value || change.isPending}
          onChange={(e) => change.mutate(e.target.checked)}
        />
        <strong>{tr("Trace this person")}</strong>
      </label>
      {value?.on && value.until ? <small>{tr("On until {0}", [new Date(value.until).toLocaleString(undefined, { dateStyle: "short", timeStyle: "short" })])}</small> : null}
      <p className="dx-calm">{tr("While on, this person's app sends its last events every few minutes and when it goes to the background. Nothing changes in the app.")}</p>
      {failed ? <p role="alert" className="dx-warn">{tr("Could not save. Try again.")}</p> : null}
    </section>
  );
}
