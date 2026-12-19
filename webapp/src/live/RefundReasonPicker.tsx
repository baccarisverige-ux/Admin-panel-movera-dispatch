import { tr } from "../i18n";
import { HELP, LABEL, REFUND_REASONS, type RefundReasonCode } from "./refundReasons";

/**
 * v0.18.226 P1 step 5 (contract.json#finish.refund.reasons; owner Q8 2026-12-16): the admin picks who carries a trip
 * refund. Only "Driver's fault" takes the driver's share (from the next payouts; the driver sees it); Movera's fault and
 * goodwill: Movera pays. Never preselected: the choice is always a person's. A trip without a driver offers no
 * "Driver's fault".
 */
export function RefundReasonPicker({ value, onChange, hasDriver, disabled = false, name = "refund-reason" }: { value: RefundReasonCode | null; onChange: (code: RefundReasonCode) => void; hasDriver: boolean; disabled?: boolean; name?: string }) {
  const codes = REFUND_REASONS.filter((code) => hasDriver || code !== "driver_fault");
  return (
    <fieldset className="check-group" data-testid="refund-reason" disabled={disabled} style={{ border: 0, padding: 0, margin: 0, minWidth: 0, display: "grid", gap: 4 }}>
      <legend style={{ fontWeight: 600, fontSize: "0.9em", padding: 0, marginBottom: 4 }}>{tr("Who carries this refund?")}</legend>
      {codes.map((code) => (
        <label key={code} className="check-row" style={{ display: "flex", alignItems: "center", gap: 8, width: "auto" }}>
          <input type="radio" style={{ width: "auto", margin: 0, flex: "none" }} name={name} value={code} checked={value === code} onChange={() => onChange(code)} /> {LABEL[code]()}
        </label>
      ))}
      {value ? <p className="op-help" data-testid="refund-reason-help">{HELP[value]()}</p> : null}
      {!hasDriver ? <p className="op-help">{tr("No driver on this trip: Movera pays.")}</p> : null}
    </fieldset>
  );
}
