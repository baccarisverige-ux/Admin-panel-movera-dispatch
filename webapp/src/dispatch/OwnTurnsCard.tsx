import { Car } from "lucide-react";
import { Card, Switch } from "./fields";
import type { ZoneDispatch } from "./rules";
import { OWN_TURNS_HELP, OWN_TURNS_TITLE, ownTurnsOf } from "./rules/ownTurns";
import { tr } from "../i18n";

type Props = { zone: ZoneDispatch; onChange: (next: ZoneDispatch) => void; disabled: boolean };

/**
 * The turns (contract.json#ownTurns.adminSwitch): Dispatch › Rides "Directions for the driver", per zone, starts on.
 * Only admins who edit dispatch change it (disabled = read-only otherwise). Saving Off writes { on: false }.
 */
export function OwnTurnsCard({ zone, onChange, disabled }: Props) {
  const on = ownTurnsOf(zone);
  return (
    <Card title={tr(OWN_TURNS_TITLE)} tone="green" icon={<Car size={18} />} help={tr(OWN_TURNS_HELP)} off={!on} aside={<Switch label={tr(OWN_TURNS_TITLE)} on={on} disabled={disabled} onChange={(next) => onChange({ ...zone, ownTurns: { on: next } })} />}>
      {null}
    </Card>
  );
}
