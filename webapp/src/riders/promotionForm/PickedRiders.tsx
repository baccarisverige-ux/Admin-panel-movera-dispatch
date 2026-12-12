import { useState } from "react";
import { tr } from "../../i18n";
import { Field } from "./fields.tsx";
import type { Problem } from "./model.ts";

/** Step 2 Who, "Picked riders": tick riders from the country's rider list (find by name). Riders ticked show first. */
export function PickedRiders({ riders, picked, disabled, problem, onChange }: { riders: readonly { id: string; name: string }[]; picked: readonly string[]; disabled?: boolean; problem?: Problem; onChange: (ids: string[]) => void }) {
  const [query, setQuery] = useState("");
  const needle = query.trim().toLowerCase();
  const known = new Set(riders.map((r) => r.id));
  // A rider picked earlier who is not in the list read now (another page of riders) stays picked and is shown by id.
  const rows = [...picked.filter((id) => !known.has(id)).map((id) => ({ id, name: id })), ...riders];
  const shown = rows.filter((r) => !needle || r.name.toLowerCase().includes(needle) || r.id.toLowerCase().includes(needle)).sort((a, b) => Number(picked.includes(b.id)) - Number(picked.includes(a.id))).slice(0, 60);
  const flip = (id: string) => onChange(picked.includes(id) ? picked.filter((x) => x !== id) : [...picked, id]);
  return (
    <div className="pf-picked">
      <Field label={tr("{0} picked riders", [picked.length])} problem={problem}>
        <input type="search" value={query} placeholder={tr("Find by name or code")} aria-label={tr("Find riders")} onChange={(e) => setQuery(e.target.value)} />
      </Field>
      <ul className="pf-picked-list" aria-label={tr("Riders to choose")}>
        {shown.map((r) => (
          <li key={r.id}>
            <label><input type="checkbox" checked={picked.includes(r.id)} disabled={disabled} onChange={() => flip(r.id)} /> {r.name}</label>
          </li>
        ))}
        {shown.length === 0 ? <li className="pf-hint">{tr("No rider found.")}</li> : null}
      </ul>
    </div>
  );
}
