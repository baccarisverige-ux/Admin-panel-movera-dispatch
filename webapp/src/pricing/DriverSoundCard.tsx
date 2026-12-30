import { Volume2 } from "lucide-react";
import { DRIVER_SOUND_BATTERY, DRIVER_SOUND_VOICES, DRIVER_SOUND_VOICE_LABEL, batteryInOrder, type DriverSound, type DriverSoundVoice } from "../config/driverSound";
import { tr, trn } from "../i18n";
import { SettingInfo } from "../ui/SettingInfo";
import { Toggle } from "./ChatSettingsCard";
import { NumberField } from "./NumberField";

/**
 * Contract v0.18.346 (contract.json#driverSound; SOUND-VOICE-ACCESSIBILITY, owner 2026-12-30, answers Q1-Q9): Admin ›
 * Pricing › Tips & limits per country › Driver sounds (CountryRules.driverSound), next to the Chat card and saved with it
 * (Save tips & limits, published with country_rules). Start values only: the driver app uses them until the driver changes
 * the switch on the phone. The volume is shown in % (stored 0 to 1). Under "Announce device issues": the 3 low battery
 * levels in % (owner Q5+: orange banner at the first two, red at the third; red < second < first).
 */
type BatteryLevel = (typeof DRIVER_SOUND_BATTERY)[number];
const [FIRST, SECOND, CRITICAL] = DRIVER_SOUND_BATTERY;
type Props = { shown: DriverSound; saved: DriverSound; canEdit: boolean; onChange: (driverSound: DriverSound) => void };

export function DriverSoundCard({ shown, saved, canEdit, onChange }: Props) {
  const set = (patch: Partial<DriverSound>) => onChange({ ...shown, ...patch });
  const off = !canEdit;
  /** One battery level box: whole %, inside its range, marked while the 3 levels are out of order. */
  const level = ({ key, label, min, max, testId }: BatteryLevel) => ({
    id: testId, label: tr(label), value: shown[key], unit: "%", step: 1, min, max, disabled: off, changed: shown[key] !== saved[key], invalid: !batteryInOrder(shown),
    onChange: (value: number) => set({ [key]: Math.min(max, Math.max(min, Math.round(value))) }),
  });
  return (
    <div id="extras-driver-sound" className="cx-anchor">
      <div className="fee-card" data-testid="driver-sound-settings">
        <div>
          <strong>{trn("{0} Driver sounds", <Volume2 size={14} aria-hidden="true" />)}</strong>
          <small>{tr("Start values of the driver app's Sound & voice and Accessibility settings in this country. A driver who changes a setting on the phone keeps their own choice.")}</small>
        </div>
        <label className="check-row">{tr("Driver voice")}{" "}
          <select aria-label={tr("Driver voice")} data-testid="driver-sound-voice" value={shown.voiceId} disabled={off} onChange={(event) => set({ voiceId: event.target.value as DriverSoundVoice })}>
            {DRIVER_SOUND_VOICES.map((voice) => <option key={voice} value={voice}>{tr(DRIVER_SOUND_VOICE_LABEL[voice])}</option>)}
          </select><SettingInfo id="tips.driverSound.voiceId" label={tr("Driver voice")} />
        </label>
        <small className="dx-note">{tr("10 voices made on the phone from its own voice. Free; no text leaves the phone.")}</small>
        <label className="field"><span>{tr("Volume of Movera sounds")}</span><NumberField info="tips.driverSound.volume" label={tr("Volume of Movera sounds")} value={Math.round(shown.volume * 100)} unit="%" step={5} min={0} max={100} disabled={off} changed={shown.volume !== saved.volume} onChange={(value) => set({ volume: Math.min(100, Math.max(0, Math.round(value))) / 100 })} /></label>
        <small className="dx-note">{tr("Inside the phone's own volume. Recommended: 70 %.")}</small>
        <Toggle info="tips.driverSound.tripEvents" label={tr("Announce trip events")} testId="driver-sound-trip-events" on={shown.tripEvents} disabled={off} onChange={(tripEvents) => set({ tripEvents })} />
        <Toggle info="tips.driverSound.deviceIssues" label={tr("Announce device issues")} testId="driver-sound-device-issues" on={shown.deviceIssues} disabled={off} onChange={(deviceIssues) => set({ deviceIssues })} />
        <label className="field"><span>{tr(FIRST.label)}</span><NumberField info="tips.driverSound.batteryWarnFirst" {...level(FIRST)} /></label>
        <label className="field"><span>{tr(SECOND.label)}</span><NumberField info="tips.driverSound.batteryWarnSecond" {...level(SECOND)} /></label>
        <label className="field"><span>{tr(CRITICAL.label)}</span><NumberField info="tips.driverSound.batteryWarnCritical" {...level(CRITICAL)} /></label>
        <small className="dx-note">{tr("A banner at the top of the driver app, spoken too while device issues are announced: orange at the first two levels, red at the last. Each level must be below the one before.")}</small>
        <Toggle info="tips.driverSound.navigationVoice" label={tr("Voice navigation")} testId="driver-sound-navigation-voice" on={shown.navigationVoice} disabled={off} onChange={(navigationVoice) => set({ navigationVoice })} />
        <Toggle info="tips.driverSound.navigationLower" label={tr("Navigation 30% lower")} testId="driver-sound-navigation-lower" on={shown.navigationLower} disabled={off} onChange={(navigationLower) => set({ navigationLower })} />
        <Toggle info="tips.driverSound.alwaysPlayRequests" label={tr("Always play trip requests")} testId="driver-sound-always-play" on={shown.alwaysPlayRequests} disabled={off} onChange={(alwaysPlayRequests) => set({ alwaysPlayRequests })} />
        <Toggle info="tips.driverSound.vibrate" label={tr("Vibration for requests")} testId="driver-sound-vibrate" on={shown.vibrate} disabled={off} onChange={(vibrate) => set({ vibrate })} />
        <Toggle info="tips.driverSound.flash" label={tr("Screen flash for requests")} testId="driver-sound-flash" on={shown.flash} disabled={off} onChange={(flash) => set({ flash })} />
        <Toggle info="tips.driverSound.torch" label={tr("Phone light flashes too")} testId="driver-sound-torch" on={shown.torch} disabled={off || !shown.flash} onChange={(torch) => set({ torch })} />
        <small className="dx-note">{tr("The phone light is used only while screen flash is on.")}</small>
      </div>
    </div>
  );
}
