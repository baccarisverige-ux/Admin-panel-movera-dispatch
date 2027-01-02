import { ScanFace } from "lucide-react";
import { BIOMETRIC_ASK_AGAIN, BIOMETRIC_MAX_AGE, type BiometricSignIn } from "../config/biometricSignIn";
import { tr, trn } from "../i18n";
import { SettingInfo } from "../ui/SettingInfo";
import { NumberField } from "./NumberField";
import { CommandButton } from "../ui/CommandButton";

type Props = { value: BiometricSignIn; saved: BiometricSignIn; canEdit: boolean; onStandard: boolean; country?: string; onChange: (value: BiometricSignIn) => void };

/**
 * Contract v0.18.189 (contract.json#biometricSignIn; owner 2026-11-29 "Build now", "SMS only the first time to sign in"):
 * Pricing › Tips & limits › "Face ID sign-in" — on/off for one country and the days a phone may go without an SMS
 * sign-in (CountryRules.biometricSignIn), on the country Standard only; read-only on a zone. Default on, no limit.
 * v0.18.195 (owner 2026-12-02): + the Face ID question screen on/off (askScreen, default on) and the one-time push to
 * existing accounts on/off (invitePush, default off) with "Send now" (POST /admin/biometric-invite/send, audited).
 */
export function BiometricSignInCard({ value, saved, canEdit, onStandard, country, onChange }: Props) {
  const editable = canEdit && onStandard;
  const limited = value.maxAgeDays !== null;
  return (
    <div className="fee-card" data-testid="biometric-sign-in">
      <div>
        <strong>{trn("{0} Face ID sign-in", <ScanFace size={14} aria-hidden="true" />)}</strong>
        <small>{tr("On: after one SMS sign-in, riders and drivers can sign in with Face ID, Touch ID or the phone's fingerprint, with no new SMS. Off: every sign-in needs an SMS code and the phones that use it are asked for SMS at their next sign-in. Nothing biometric leaves the phone.")}</small>
        {!onStandard ? <small className="dx-note">{tr("Set for the whole country: choose the country Standard at the top to change it.")}</small> : null}
      </div>
      <label className="mini-switch big">
        <input type="checkbox" aria-label={tr("Face ID sign-in")} data-testid="biometric-sign-in-on" checked={value.enabled} disabled={!editable} onChange={(event) => onChange({ ...value, enabled: event.target.checked })} />
        <span aria-hidden="true"><i /></span>
        {value.enabled ? tr("On") : tr("Off")}<SettingInfo id="tips.biometricSignIn.enabled" label={tr("Face ID sign-in")} />
      </label>
      <label className="mini-switch">
        <input type="checkbox" aria-label={tr("Ask for SMS again after some days")} data-testid="biometric-sign-in-limit" checked={limited} disabled={!editable} onChange={(event) => onChange({ ...value, maxAgeDays: event.target.checked ? 30 : null })} />
        <span aria-hidden="true"><i /></span>
        {limited ? tr("Ask for SMS again after some days") : tr("No limit: SMS only the first time")}<SettingInfo id="tips.biometricSignIn.maxAgeDays" label={tr("Ask for SMS again after some days")} />
      </label>
      {limited ? (
        <div data-testid="biometric-sign-in-days">
          <NumberField whole info="tips.biometricSignIn.maxAgeDays" label={tr("Days without SMS, at most")} was={saved.maxAgeDays} value={value.maxAgeDays ?? 30} step={1} min={BIOMETRIC_MAX_AGE.min} max={BIOMETRIC_MAX_AGE.max} disabled={!editable} changed={value.maxAgeDays !== saved.maxAgeDays} onChange={(days) => onChange({ ...value, maxAgeDays: Math.round(days) })} />
        </div>
      ) : null}
      <label className="mini-switch">
        <input type="checkbox" aria-label={tr("Face ID question screen")} data-testid="biometric-ask-screen" checked={value.askScreen} disabled={!editable} onChange={(event) => onChange({ ...value, askScreen: event.target.checked })} />
        <span aria-hidden="true"><i /></span>
        {tr("Face ID question screen")}<SettingInfo id="tips.biometricSignIn.askScreen" label={tr("Face ID question screen")} />
      </label>
      <label className="mini-switch">
        <input type="checkbox" aria-label={tr("Start Face ID automatically")} data-testid="biometric-auto-scan" checked={value.autoScan} disabled={!editable} onChange={(event) => onChange({ ...value, autoScan: event.target.checked })} />
        <span aria-hidden="true"><i /></span>
        {tr("Start Face ID automatically")}<SettingInfo id="tips.biometricSignIn.autoScan" label={tr("Start Face ID automatically")} />
      </label>
      <label className="mini-switch">
        <input type="checkbox" aria-label={tr("Keep Face ID after logging out")} data-testid="biometric-keep-after-sign-out" checked={value.keepAfterSignOut} disabled={!editable} onChange={(event) => onChange({ ...value, keepAfterSignOut: event.target.checked })} />
        <span aria-hidden="true"><i /></span>
        {tr("Keep Face ID after logging out")}<SettingInfo id="tips.biometricSignIn.keepAfterSignOut" label={tr("Keep Face ID after logging out")} />
      </label>
      {value.askScreen ? (
        <div data-testid="biometric-ask-again-days">
          <NumberField whole info="tips.biometricSignIn.askAgainDays" label={tr("Ask again after (days)")} was={saved.askAgainDays} value={value.askAgainDays} step={1} min={BIOMETRIC_ASK_AGAIN.min} max={BIOMETRIC_ASK_AGAIN.max} disabled={!editable} changed={value.askAgainDays !== saved.askAgainDays} onChange={(days) => onChange({ ...value, askAgainDays: Math.round(days) })} />
        </div>
      ) : null}
      <label className="mini-switch">
        <input type="checkbox" aria-label={tr("Face ID push to existing accounts")} data-testid="biometric-invite-push" checked={value.invitePush} disabled={!editable} onChange={(event) => onChange({ ...value, invitePush: event.target.checked })} />
        <span aria-hidden="true"><i /></span>
        {tr("Face ID push to existing accounts")}<SettingInfo id="tips.biometricSignIn.invitePush" label={tr("Face ID push to existing accounts")} />
      </label>
      {onStandard && country ? (
        <CommandButton
          command="admin.settings.biometricInviteSend"
          className="dash-btn small ghost"
          targetId={country}
          confirmTarget={false}
          value={{ country }}
          summary={tr("Send the Face ID push now ({0})", [country])}
          details={[tr("Sent once to each rider and driver whose phone can use Face ID and who has not turned it on or said no. Never between 21:00 and 08:00: nothing is sent by itself later, so press Send now again in the daytime to reach the people skipped.")]}
          disabled={!saved.invitePush || !saved.enabled}
          title={!saved.enabled ? tr("Turn Face ID sign-in on and save first.") : saved.invitePush ? undefined : tr("Turn the Face ID push on and save first.")}
        >
          {tr("Send now")}
        </CommandButton>
      ) : null}
    </div>
  );
}
