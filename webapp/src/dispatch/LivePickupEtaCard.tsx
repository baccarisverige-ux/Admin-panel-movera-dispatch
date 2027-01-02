import { Timer } from "lucide-react";
import { Card, Num, Row, Switch } from "./fields";
import type { ZoneDispatch } from "./rules";
import { LIVE_ETA_HELP, LIVE_ETA_LABEL, LIVE_ETA_FLICKER_TEXT, LIVE_ETA_RANGES, livePickupEtaOf, livePickupEtaProblems, livePickupEtaWarningArgs, type LiveEtaField } from "./rules/livePickupEta";
import { tr, trx } from "../i18n";

type Props = { zone: ZoneDispatch; onChange: (next: ZoneDispatch) => void; disabled: boolean };

/**
 * v0.18.204 (contract.json#livePickupEta.admin; Fable live ETA step 3): Dispatch › Rides "Live pickup time", next to
 * Live traffic. Only admins who edit dispatch change it (disabled = read-only otherwise). A value out of range, or
 * stale not above poll, is shown on its field and stops the save (zoneIssues); stale < poll + 10 s only warns.
 */
export function LivePickupEtaCard({ zone, onChange, disabled }: Props) {
  const s = livePickupEtaOf(zone);
  const problems = livePickupEtaProblems(zone);
  const warning = livePickupEtaWarningArgs(zone);
  const set = (part: Partial<typeof s>) => onChange({ ...zone, livePickupEta: { ...s, ...part } });
  const off = disabled || !s.on;
  const error = (field: LiveEtaField) => {
    const problem = problems.find((p) => p.field === field);
    return (
      <>
        {problem ? <small className="dx-field-error" role="alert" data-testid={`live-eta-error-${field}`}>{trx(problem.key, problem.args.map((a, i) => (i === 0 ? trx(LIVE_ETA_LABEL[field]).toLowerCase() : String(a))))}</small> : null}
      </>
    );
  };
  return (
    <Card title={tr("Live pickup time")} info="dispatch.zone.livePickupEta" tone="green" icon={<Timer size={18} />} help={tr(LIVE_ETA_HELP)} off={!s.on} aside={<Switch label={tr("Live pickup time")} on={s.on} disabled={disabled} onChange={(on) => set({ on })} />}>
      <Row info="dispatch.zone.livePickupEtaPoll" label={tr("Ask again every")}><Num whole label={tr("Ask again every")} value={s.pollAfterSeconds} unit="s" min={LIVE_ETA_RANGES.pollAfterSeconds[0]} max={LIVE_ETA_RANGES.pollAfterSeconds[1]} disabled={off} onChange={(pollAfterSeconds) => set({ pollAfterSeconds })} />{error("pollAfterSeconds")}</Row>
      <Row info="dispatch.zone.livePickupEtaStale" label={tr("Stop the pulse after")}><Num whole label={tr("Stop the pulse after")} value={s.staleAfterSeconds} unit="s" min={LIVE_ETA_RANGES.staleAfterSeconds[0]} max={LIVE_ETA_RANGES.staleAfterSeconds[1]} disabled={off} onChange={(staleAfterSeconds) => set({ staleAfterSeconds })} />{error("staleAfterSeconds")}</Row>
      <Row info="dispatch.zone.livePickupEtaFreshFix" label={tr("Newest car position at most")}><Num whole label={tr("Newest car position at most")} value={s.freshFixSeconds} unit="s" min={LIVE_ETA_RANGES.freshFixSeconds[0]} max={LIVE_ETA_RANGES.freshFixSeconds[1]} disabled={off} onChange={(freshFixSeconds) => set({ freshFixSeconds })} />{error("freshFixSeconds")}</Row>
      {warning ? <small className="as-help warn" role="status" data-testid="live-eta-warning">{trx(LIVE_ETA_FLICKER_TEXT, warning.map(String))}</small> : null}
    </Card>
  );
}
