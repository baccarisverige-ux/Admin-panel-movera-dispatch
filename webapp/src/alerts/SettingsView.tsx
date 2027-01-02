import { useState } from "react";
import { Link } from "react-router";
import { AlertOctagon, BellRing, History, Layers, MapPin, Moon, MousePointerClick, Users } from "lucide-react";
import { isLiveData } from "../live/realData";
import { can, ROLE_LABELS, type Role } from "../auth/permissions";
import { useSession } from "../auth/SessionContext";
import { CommandButton } from "../ui/CommandButton";
import { Card, Check, Choice, Num, Row, Switch } from "../dispatch/fields";
import { PutBackScope, usePutBackMemory } from "../pricing/usePutBack";
import { FieldErrorScope, useFieldErrors } from "../ui/fieldErrors";
import type { MarketId } from "../markets/markets";
import { useAlertsData } from "./AlertsContext";
import { ALERTS_KEY, GROUPS, KINDS, LEVELS, settingsIssues, ZONE_LIMITS, zoneLimits, type AlertSettings, type KindDef, type KindSettings, type Level, type Limits, type ZoneLimits } from "./engine";
import { tr, trn, trx, trSentences } from "../i18n";
import { SettingInfo } from "../ui/SettingInfo";

const ROLES = Object.keys(ROLE_LABELS) as Role[];

const LEGACY: { id: keyof AlertSettings["legacy"]; label: string; help: string }[] = [
  { id: "dashboardCounts", get label() { return tr("Dashboard counts alerts on its own"); }, get help() { return tr("Off: the Dashboard strip shows the same numbers as Alerts."); } },
  { id: "dashboardSound", get label() { return tr("Dashboard plays its own alert sound"); }, get help() { return tr("Off: only the bell plays a sound, so nothing sounds twice."); } },
  { id: "inbox", get label() { return tr("Inbox button in the top bar"); }, get help() { return tr("Off: the bell replaces it. Its items (documents, rides without a driver) are alerts now."); } },
  { id: "dispatchAlerts", get label() { return tr("Dispatch → Live counts alerts on its own"); }, get help() { return tr("Off: Dispatch shows the dispatch alerts from Alerts, so taking one there takes it here too."); } },
];

function LimitField({ box, label, value, unit, money, onChange, disabled }: { box: string; label: string; value: number | null; unit: string; money?: MarketId; onChange: (next: number | null) => void; disabled: boolean }) {
  return (
    <span className="al-limit">
      {/* info-skip: one limit box; the limits group's i explains it */}
      <Check label={label} on={value !== null} disabled={disabled} onChange={(on) => onChange(on ? 0 : null)} />
      {/* info-skip: one limit box; the limits group's i explains it */}
      {value !== null ? <Num box={box} label={tr("{0} limit", [label])} value={value} unit={unit} money={money} min={-365} max={100000} step={unit === "stars" ? 0.1 : 1} disabled={disabled} onChange={onChange} /> : null}
    </span>
  );
}

export function SettingsView() {
  const data = useAlertsData();
  const { agent } = useSession();
  const canManage = Boolean(agent && can(agent.role, "alerts.manage"));
  const [draft, setDraft] = useState<AlertSettings | null>(null);
  const [notice, setNotice] = useState("");
  const settings = draft ?? data.book.settings;
  const issues = settingsIssues(settings);
  const dirty = Boolean(draft) && JSON.stringify(draft) !== JSON.stringify(data.book.settings);
  // A box whose text was refused keeps Save waiting and leaves nothing half typed in the draft, as on Pricing.
  const fieldErrors = useFieldErrors();
  const memory = usePutBackMemory("alerts", !dirty);
  const [round, setRound] = useState(0);
  const problem = issues[0] ?? (fieldErrors.first ? trSentences(fieldErrors.first) : null);
  const mine = data.book.personal[agent?.id ?? ""]?.quiet ?? { on: false, from: "22:00", to: "07:00" };
  const [quiet, setQuiet] = useState(mine);
  const setKind = (id: string, patch: Partial<KindSettings>) => setDraft({ ...settings, kinds: { ...settings.kinds, [id]: { ...settings.kinds[id], ...patch } } });
  const disabled = !canManage;
  // v0.18.20 (owner A1): on live the server reads the per-zone limits from these settings (Zone limits card).
  const live = isLiveData();
  const setZone = (zoneId: string, key: keyof ZoneLimits, value: number) => setDraft({ ...settings, zones: { ...(settings.zones ?? {}), [zoneId]: { ...zoneLimits(settings, zoneId), [key]: value } } });
  const unit = (def: KindDef) => (def.unit === "money" ? ({ SE: "kr", FR: "€", TN: "DT" } as const)[data.market.id] : def.unit ?? "");

  return (
    <div className="al-settings">
      {!canManage ? <p className="dx-readonly" role="status">{tr("You can look at the settings. Only Super admin and Operations can change them. Your own quiet hours are at the bottom.")}</p> : null}
      {dirty || problem ? (
        <section className={problem ? "dx-publish" : "dx-publish has-changes"} aria-label={tr("Save settings")}>
          <div className="dx-publish-text"><b>{problem ? tr("Fix the settings first") : tr("Settings changed, not saved")}</b><small>{problem ?? tr("Save to use them for everyone.")}</small></div>
          <div className="dx-publish-actions">
            <button data-command="admin.alerts.view" type="button" className="dash-btn small ghost" onClick={() => { setDraft(null); setRound((current) => current + 1); }}>{tr("Discard")}</button>
            <CommandButton command="admin.alerts.settings" className="dash-btn small publish" targetId="alert settings" summary={tr("Saves the alert settings for every admin.")} confirmTarget={false} scope="all" before={`rev ${data.book.draftRev}`} after={`rev ${data.book.draftRev + 1}`} expectedSliceRev={data.book.draftRev} sliceKey={ALERTS_KEY} value={{ ...data.book, draftRev: data.book.draftRev + 1, settings }} disabled={disabled || Boolean(problem)} onDone={() => { setDraft(null); setNotice(tr("Alert settings saved.")); }}>{tr("Save settings")}</CommandButton>
          </div>
        </section>
      ) : null}
      {notice ? <p className="pricing-notice" role="status">{trSentences(notice)}</p> : null}

      {/* A new round after Discard: a refused text goes with the changes. */}
      <FieldErrorScope key={round} value={fieldErrors.report}><PutBackScope value={memory}>
      {GROUPS.map((group) => (
        <Card key={group.id} title={tr("{0} alerts", [trx(group.label)])} tone={group.id === "safety" ? "red" : group.id === "dispatch" ? "purple" : group.id === "drivers" ? "blue" : group.id === "money" ? "green" : group.id === "riders" ? "pink" : "orange"} icon={<Layers size={18} />} help={tr("Switch each one on or off, set its level and who gets it.")}>
          {KINDS.filter((def) => def.group === group.id).map((def) => {
            const item = settings.kinds[def.id];
            const limits = item.limits;
            const setLimit = (key: keyof Limits, value: number | null) => setKind(def.id, { limits: { ...limits, [key]: value } });
            return (
              <div key={def.id} className={item.on ? "al-kind" : "al-kind off"}>
                <Row info="alerts.settings.kind" label={trx(def.label)} help={trx(def.help)} on={item.on} disabled={disabled} onToggle={(on) => setKind(def.id, { on })}>
                  {def.mode === "fixed" ? <Choice label={tr("{0} level", [trx(def.label)])} value={item.level} disabled={disabled} onChange={(level: Level) => setKind(def.id, { level })} options={LEVELS} /> : null}
                </Row>
                {item.on && def.mode === "limits" ? (
                  <div className="al-limits" role="group" aria-label={tr("{0} limits", [trx(def.label)])}>
                    <small>{def.direction === "up" ? tr("From") : tr("At or below")}:</small><SettingInfo id="alerts.settings.limits" label={tr("{0} limits", [trx(def.label)])} />
                    {def.fromDispatch ? <span className="al-from-dispatch">{live ? tr("Important: per zone in Zone limits below") : trn("Important: per zone in {0}", <Link to="/dispatch?tab=alerts">{tr("Dispatch → Alerts")}</Link>)}</span> : <LimitField box={`${def.id}.info`} label={tr("Info")} value={limits.info} unit={unit(def)} money={def.unit === "money" ? data.market.id : undefined} disabled={disabled} onChange={(value) => setLimit("info", value)} />}
                    {!def.fromDispatch ? <LimitField box={`${def.id}.important`} label={tr("Important")} value={limits.important} unit={unit(def)} money={def.unit === "money" ? data.market.id : undefined} disabled={disabled} onChange={(value) => setLimit("important", value)} /> : null}
                    <LimitField box={`${def.id}.critical`} label={tr("Critical")} value={limits.critical} unit={unit(def)} money={def.unit === "money" ? data.market.id : undefined} disabled={disabled} onChange={(value) => setLimit("critical", value)} />
                  </div>
                ) : null}
                {item.on && def.fromDispatch && def.mode === "fixed" ? <p className="al-from-dispatch">{live ? tr("The limit is set per zone in Zone limits below.") : trn("The limit is set per zone in {0}.", <Link to="/dispatch?tab=alerts">{tr("Dispatch → Alerts")}</Link>)}</p> : null}
                {item.on ? (
                  <details className="al-who">
                    <summary>{trn("{0} Who gets it: {1}{2}", <Users size={12} aria-hidden="true" />, item.who === "all" ? tr("every admin") : item.who.map((role) => ROLE_LABELS[role]).join(", "), item.escalate.on ? tr(" · then {0} after {1} min", [trx(ROLE_LABELS[item.escalate.to]), item.escalate.afterMin]) : "")}</summary>
                    <div className="al-who-body">
                      <Choice info="alerts.settings.who" label={tr("{0} who", [trx(def.label)])} value={item.who === "all" ? "all" : "some"} disabled={disabled} onChange={(value) => setKind(def.id, { who: value === "all" ? "all" : ["ops"] })} options={[{ id: "all", label: tr("Every admin") }, { id: "some", label: tr("Only some roles") }]} />
                      {item.who !== "all" ? (
                        <span className="zn-chips">
                          {ROLES.filter((role) => role !== "super").map((role) => {
                            const list = item.who === "all" ? [] : item.who;
                            return /* info-at: alerts.settings.who */ <Check key={role} label={trx(ROLE_LABELS[role])} on={list.includes(role)} disabled={disabled} onChange={(on) => setKind(def.id, { who: on ? [...list, role] : list.filter((entry) => entry !== role) })} />;
                          })}
                        </span>
                      ) : null}
                      <span className="al-escalate">
                        <Switch info="alerts.settings.passOn" label={tr("{0} pass on", [trx(def.label)])} on={item.escalate.on} disabled={disabled} onChange={(on) => setKind(def.id, { escalate: { ...item.escalate, on } })} />
                        <span>{tr("If nobody takes it within")}</span>
                        {/* info-at: alerts.settings.passOn */}
                        <Num label={tr("{0} pass on after", [trx(def.label)])} value={item.escalate.afterMin} unit="min" min={1} max={240} disabled={disabled || !item.escalate.on} onChange={(afterMin) => setKind(def.id, { escalate: { ...item.escalate, afterMin } })} />
                        <span>{tr("also show it to")}</span>
                        {/* info-at: alerts.settings.passOn */}
                        <select aria-label={tr("{0} pass on to", [trx(def.label)])} value={item.escalate.to} disabled={disabled || !item.escalate.on} onChange={(event) => setKind(def.id, { escalate: { ...item.escalate, to: event.target.value as Role } })}>
                          {ROLES.filter((role) => role !== "super").map((role) => <option key={role} value={role}>{trx(ROLE_LABELS[role])}</option>)}
                        </select>
                      </span>
                    </div>
                  </details>
                ) : null}
              </div>
            );
          })}
        </Card>
      ))}

      {live ? (
        <Card title={tr("Zone limits")} tone="purple" icon={<MapPin size={18} />} help={tr("Per zone. The server checks every alert all the time, also when no admin panel is open.")}>
          {data.zones.map((zone) => {
            const limits = zoneLimits(settings, zone.id);
            return (
              <div key={zone.id} className="al-zone-limits" role="group" aria-label={tr("{0} limits", [zone.name])}>
                <b>{zone.name}</b>
                {ZONE_LIMITS.map((item) => (
                  <Num key={item.id} whole={!item.id.endsWith("Min")} info={`alerts.settings.zoneLimit.${item.id}`} before={item.label} label={`${trx(item.label)} · ${zone.name}`} value={limits[item.id]} unit={item.id.endsWith("Min") ? "min" : ""} min={item.min} max={item.max} disabled={disabled} onChange={(value) => setZone(zone.id, item.id, value)} />
                ))}
              </div>
            );
          })}
          <p className="dx-note">{ZONE_LIMITS.map((item) => `${trx(item.label)}: ${trx(item.help)}`).join(" ")}</p>
        </Card>
      ) : null}

      </PutBackScope></FieldErrorScope>

      <Card title={tr("How admins are told")} tone="orange" icon={<BellRing size={18} />} help={tr("Every alert shows in the panel and the bell. Pick what else each level does.")}>
        {LEVELS.map((level) => {
          const channel = settings.channels[level.id];
          const set = (patch: Partial<typeof channel>) => setDraft({ ...settings, channels: { ...settings.channels, [level.id]: { ...channel, ...patch } } });
          return (
            <Row key={level.id} info={`alerts.settings.channels.${level.id}`} label={trx(level.label)}>
              <span className="dx-channels" role="group" aria-label={tr("{0} channels", [trx(level.label)])}>
                <Check label={tr("Panel")} on disabled onChange={() => undefined} />
                <Check label={tr("Sound")} on={channel.sound} disabled={disabled} onChange={(sound) => set({ sound })} />
                <Check label={tr("Browser notification")} on={channel.browser} disabled={disabled} onChange={(browser) => set({ browser })} />
                <Check label={tr("Email")} on={channel.email} disabled={disabled} onChange={(email) => set({ email })} />
                <Check label="SMS" on={channel.sms} disabled={disabled} onChange={(sms) => set({ sms })} />
              </span>
            </Row>
          );
        })}
        <p className="dx-note">{tr("Email and SMS are sent by the backend to the admins who get that alert.")}</p>
      </Card>

      <Card title={tr("Extra buttons on alerts")} tone="blue" icon={<MousePointerClick size={18} />} help={tr("Take it and Solved are always there. Switch on more if your team needs them.")}>
        <Row info="alerts.settings.snooze" label={tr("Snooze")} help={tr("Remind me again in 10 min to 4 hours.")} on={settings.extras.snooze} disabled={disabled} onToggle={(snooze) => setDraft({ ...settings, extras: { ...settings.extras, snooze } })} />
        <Row info="alerts.settings.passToAnotherAdmin" label={tr("Pass to another admin")} help={tr("The other admin becomes the one working on it.")} on={settings.extras.pass} disabled={disabled} onToggle={(pass) => setDraft({ ...settings, extras: { ...settings.extras, pass } })} />
        <Row info="alerts.settings.muteThisKindFor1Hour" label={tr("Mute this kind for 1 hour")} help={tr("For example during planned work.")} on={settings.extras.mute} disabled={disabled} onToggle={(mute) => setDraft({ ...settings, extras: { ...settings.extras, mute } })} />
        <Row info="alerts.settings.openThePageToFixIt" label={tr("Open the page to fix it")} help={tr("A button that goes straight to the driver, ride, payment or zone.")} on={settings.extras.fixLink} disabled={disabled} onToggle={(fixLink) => setDraft({ ...settings, extras: { ...settings.extras, fixLink } })} />
      </Card>

      <Card title={tr("Older alert parts")} tone="pink" icon={<History size={18} />} help={tr("Parts of the panel that showed alerts before this section. Off by default, so every number and sound comes from Alerts.")}>
        {LEGACY.map((item) => (
          <Row key={item.id} info={`alerts.settings.legacy.${item.id}`} label={trx(item.label)} help={trx(item.help)} on={settings.legacy[item.id]} disabled={disabled} onToggle={(on) => setDraft({ ...settings, legacy: { ...settings.legacy, [item.id]: on } })} />
        ))}
        <p className="dx-note">{trn("{0} An SOS always has one owner. Taking it here, in the bell or in Incidents is the same action, so two admins can never take the same SOS.", <AlertOctagon size={13} aria-hidden="true" />)}</p>
      </Card>

      <Card title={tr("My quiet hours")} tone="green" icon={<Moon size={18} />} help={tr("Only for you: no sound and no browser notification in these hours. Alerts still show in the panel.")}>
        <Row info="alerts.settings.quietHours" label={tr("Quiet hours")} on={quiet.on} onToggle={(on) => setQuiet({ ...quiet, on })}>
          <input type="time" aria-label={tr("Quiet from")} value={quiet.from} onChange={(event) => setQuiet({ ...quiet, from: event.target.value })} />
          <span>{tr("to")}</span>
          <input type="time" aria-label={tr("Quiet to")} value={quiet.to} onChange={(event) => setQuiet({ ...quiet, to: event.target.value })} />
        </Row>
        <div className="dx-modal-actions">
          <CommandButton command="admin.alerts.quiet" className="dash-btn small" targetId={agent?.id ?? "me"} confirmTarget={false} scope="all" before={mine.on ? `${mine.from}-${mine.to}` : "off"} after={quiet.on ? `${quiet.from}-${quiet.to}` : "off"} expectedSliceRev={data.book.draftRev} sliceKey={ALERTS_KEY} value={{ ...data.book, draftRev: data.book.draftRev + 1, personal: { ...data.book.personal, [agent?.id ?? "me"]: { quiet } } }} disabled={JSON.stringify(quiet) === JSON.stringify(mine) || quiet.from === quiet.to} onDone={() => setNotice(tr("Your quiet hours are saved."))}>{tr("Save my quiet hours")}</CommandButton>
        </div>
      </Card>
    </div>
  );
}
