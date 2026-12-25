import { Star } from "lucide-react";
import { Card, Row } from "./fields";
import { topRatedRowOf, type TopRatedRow } from "./topRatedRow";
import { tr } from "../i18n";

type Props = { value: unknown; onChange: (next: TopRatedRow) => void; disabled: boolean };

/** Dispatch › Safety of a zone: the rider document's topRatedRow { on } (contract v0.18.257). */
export function TopRatedRowCard({ value, onChange, disabled }: Props) {
  return (
    <Card title={tr("Top-rated drivers row")} tone="blue" icon={<Star size={18} />} help={tr("The row about top-rated drivers under the cars on Choose a ride in the rider app, and the page it opens.")}>
      <Row info="dispatch.topRatedRow.on" label={tr("Show the top-rated drivers row")} help={tr("Off: riders see neither the row nor its page. Usual value: on.")} on={topRatedRowOf(value).on} disabled={disabled} onToggle={(on) => onChange({ on })} />
    </Card>
  );
}
