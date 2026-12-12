import { tr } from "../../i18n";

/** a3v: the codes of this country's promotions with their uses; pause is a senior action (fixture rows until b2). */
export type VoucherRow = { code: string; promotion: string; used: number; total: number; paused: boolean };

export function VoucherList({ rows, canPause, onPause }: { rows: readonly VoucherRow[]; canPause: boolean; onPause: (code: string) => void }) {
  return (
    <div className="pf-scroll"><table className="pf-review">
      <thead><tr><th>{tr("Code")}</th><th>{tr("Promotion")}</th><th>{tr("Uses")}</th><th>{tr("Status")}</th><th /></tr></thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.code}>
            <td><code>{r.code}</code></td><td>{r.promotion}</td><td>{`${r.used} / ${r.total}`}</td><td>{r.paused ? tr("Paused") : tr("Running")}</td>
            <td><button data-command="admin.riders.promoStop" type="button" className="pf-button" disabled={!canPause || r.paused} onClick={() => onPause(r.code)}>{tr("Pause")}</button></td>
          </tr>
        ))}
      </tbody>
    </table></div>
  );
}
