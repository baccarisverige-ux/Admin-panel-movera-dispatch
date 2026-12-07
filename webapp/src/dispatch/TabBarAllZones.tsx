import { useState } from "react";
import { tr } from "../i18n";
import { useLiveSessionMaybe } from "../live/LiveSessionContext";
import { setTabBarAllZones, type AllZonesResult } from "../live/tabBarAllZones";
import { ConfirmInfo } from "../ui/ConfirmInfo";
import { Modal } from "../ui/Modal";

/**
 * v0.18.207 (owner 2026-12-07 "On all zone"): "Turn off in all zones" / "Turn on in all zones" for the native iOS tab
 * bar, each with a confirm dialog and a required reason (kept as the publish note of every version it makes).
 */
export function TabBarAllZones({ disabled }: { disabled: boolean }) {
  const live = useLiveSessionMaybe();
  const [ask, setAsk] = useState<boolean | null>(null);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<AllZonesResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  if (!live) return <p className="op-help">{tr("Turning it on or off in all zones works only on the live server.")}</p>;
  async function run(nativeIos: boolean) {
    if (!live || !reason.trim()) return;
    setBusy(true);
    setError(null);
    try {
      setResult(await setTabBarAllZones(live.client, nativeIos, reason));
      setAsk(null);
    } catch (e) {
      setError((e as Error).message || tr("Could not save. Try again."));
    } finally {
      setBusy(false);
    }
  }
  const open = (on: boolean) => { setReason(""); setError(null); setAsk(on); };
  return (
    <div data-testid="tab-bar-all-zones">
      <button type="button" data-command="admin.config.publish" className="dash-btn" disabled={disabled || busy} onClick={() => open(false)}>{tr("Turn off in all zones")}</button>{" "}
      <button type="button" data-command="admin.config.publish" className="dash-btn" disabled={disabled || busy} onClick={() => open(true)}>{tr("Turn on in all zones")}</button>
      {result ? (
        <div className="op-help" data-testid="tab-bar-all-zones-result">
          <p>{tr("{0} zones changed.", [String(result.changed.length)])}</p>
          {result.failed.length ? <p className="pl-warn">{tr("Not changed:")} {result.failed.map((f) => `${f.id} (${f.why})`).join("; ")}</p> : null}
        </div>
      ) : null}
      <Modal open={ask !== null} title={ask ? tr("Turn on in all zones") : tr("Turn off in all zones")} onClose={() => !busy && setAsk(null)}>
        <p>{ask ? tr("iPhones with iOS 26 or later in every zone get Apple's bar at their next app start.") : tr("Every rider in every zone gets the classic bar at their next app start.")}</p>
        <p className="dx-calm">{tr("Writes every country standard and every zone with its own settings. Zones with other unpublished changes are skipped and named.")}</p>
        <ConfirmInfo command="admin.config.publish" what={ask ? tr("Turn on in all zones") : tr("Turn off in all zones")} where={tr("Writes every country standard and every zone with its own settings. Zones with other unpublished changes are skipped and named.")} />
        <label>
          {tr("Reason")}
          {/* info-skip: the reason for the audit line, not a setting */}
          <textarea value={reason} maxLength={500} onChange={(e) => setReason(e.target.value)} />
        </label>
        {error ? <p className="pl-warn">{error}</p> : null}
        <button type="button" data-command="admin.config.publish" className="dash-btn publish" disabled={busy || !reason.trim()} onClick={() => ask !== null && void run(ask)}>{busy ? tr("Please wait") : tr("Confirm")}</button>{" "}
        <button type="button" data-command="admin.modal.close" className="dash-btn" disabled={busy} onClick={() => setAsk(null)}>{tr("Cancel")}</button>
      </Modal>
    </div>
  );
}
