import { PutBackScope, usePutBackMemory } from "../pricing/usePutBack";
import { useState } from "react";
import { useNavigate } from "react-router";
import { ArrowLeft, CalendarDays, Flame, MapPin, Pencil, Plus, Radar, Target, Trash2 } from "lucide-react";
import { BonusAreaMap } from "../drivers/BonusAreaMap";
import type { Market } from "../markets/markets";
import { addLocalDays, localDay } from "../dashboard/time";
import { CommandButton } from "../ui/CommandButton";
import { Choice, Num, Switch } from "./fields";
import { FieldErrorScope, useFieldErrors } from "../ui/fieldErrors";
import { giveBonusPrefill } from "./prefill";
import { MovedCard, offersLink } from "./MovedCard";
import { DISPATCH_KEY, modeLabel, type DispatchBook, type DispatchEvent, type EventText } from "./rules";
import { COORDINATE_DECIMALS, readNumber } from "../pricing/numberInput";
import { PointMap } from "./PointMap";
import { eventIssue } from "../live/dispatchTools";
import { isLiveData } from "../live/realData";
import { currentLanguage, tr, trn, trx, trSentences } from "../i18n";
import { SettingInfo } from "../ui/SettingInfo";

type Props = {
  book: DispatchBook;
  market: Market;
  canEdit: boolean;
  canBonus: boolean;
  onNotice: (text: string) => void;
};

function eventState(event: DispatchEvent, now: number): "on" | "soon" | "done" | "off" {
  if (!event.on) return "off";
  const from = Date.parse(event.from);
  const until = Date.parse(event.until);
  if (until < now) return "done";
  if (from <= now) return "on";
  return "soon";
}

const STATE_TEXT = { on: "Running now", soon: "Coming", done: "Done", off: "Off" } as const;

const EMPTY_TEXT: EventText = { sv: "", fr: "", en: "" };
const LANGS = [{ id: "sv", label: "Svenska" }, { id: "fr", label: "Français" }, { id: "en", label: "English" }] as const;

/** A new event defaults to tomorrow evening, "tomorrow" being the market's local day. */
function blankEvent(country: Market["id"], id: string, timeZone: string, now = Date.now()): DispatchEvent {
  const day = addLocalDays(localDay(now, timeZone), 1);
  return { id, country, name: "", ring: [], from: `${day}T20:00`, until: `${day}T23:30`, on: true, mode: "radar", radarDrivers: 10, pickupNote: "", driverMessage: "", location: null, details: { title: { ...EMPTY_TEXT }, description: { ...EMPTY_TEXT }, pickupNote: { ...EMPTY_TEXT } } };
}

/** The event's details with every text present (older demo events have none). */
function detailsOf(event: DispatchEvent): NonNullable<DispatchEvent["details"]> {
  return event.details ?? { title: { ...EMPTY_TEXT }, description: { ...EMPTY_TEXT }, pickupNote: { ...EMPTY_TEXT } };
}

/** One text in sv / fr / en (G4-F6: drivers read it in their language). */
function TextTriple({ label, value, multiline = false, max, onChange, info }: { label: string; value: EventText; multiline?: boolean; max: number; onChange: (next: EventText) => void; info?: string }) {
  return (
    <fieldset className="dx-text-triple" aria-label={label}>
      <legend>{label}{info ? <SettingInfo id={info} label={label} /> : null}</legend>
      {LANGS.map((lang) => (
        <label key={lang.id} className="field">
          <small>{lang.label}</small>
          {/* info-skip: one language of the text; the legend's i explains it */}
          {multiline
            ? /* info-skip: one language of the text; the legend's i explains it */ <textarea aria-label={`${label} (${lang.id})`} rows={2} maxLength={max} value={value[lang.id]} onChange={(event) => onChange({ ...value, [lang.id]: event.target.value })} />
            : /* info-skip: one language of the text; the legend's i explains it */ <input aria-label={`${label} (${lang.id})`} maxLength={max} value={value[lang.id]} onChange={(event) => onChange({ ...value, [lang.id]: event.target.value })} />}
        </label>
      ))}
    </fieldset>
  );
}

export function EventsView({ book, market, canEdit, canBonus, onNotice }: Props) {
  const navigate = useNavigate();
  const [editing, setEditingRaw] = useState<DispatchEvent | null>(null);
  const memory = usePutBackMemory("event", editing === null);
  const fieldErrors = useFieldErrors();
  // The latitude and longitude as typed, so one can be typed before the other (the pin needs both).
  // `given`: the saved pin or the one put on the map, which is never asked again, whatever its decimals.
  const [typed, setTyped] = useState<{ lat: string; lng: string; given: readonly [number, number] | null }>({ lat: "", lng: "", given: null });
  const setEditing = (next: DispatchEvent | null) => {
    if (next && next.id !== editing?.id) setTyped({ lat: next.location ? String(next.location[0]) : "", lng: next.location ? String(next.location[1]) : "", given: next.location ?? null });
    setEditingRaw(next);
  };
  const [now] = useState(() => Date.now());
  const events = book.events.filter((event) => event.country === market.id);

  const live = isLiveData();

  if (editing) {
    const exists = book.events.some((event) => event.id === editing.id);
    const details = detailsOf(editing);
    const setDetails = (patch: Partial<typeof details>) => setEditing({ ...editing, details: { ...details, ...patch } });
    // v0.18.6 (G4-F6): on live an event needs its pin, its times and its texts in sv / fr / en; the area is optional.
    const error = live ? eventIssue(editing) : !editing.name.trim() ? "Give the event a name." : editing.ring.length < 3 ? "Draw the event area on the map." : !(Date.parse(editing.until) > Date.parse(editing.from)) ? "The end must be after the start." : null;
    const point = (lat: string, lng: string) => {
      setTyped({ ...typed, lat, lng });
      const a = lat === String(typed.given?.[0]) ? Number(lat) : readNumber(lat, COORDINATE_DECIMALS);
      const b = lng === String(typed.given?.[1]) ? Number(lng) : readNumber(lng, COORDINATE_DECIMALS);
      setEditing({ ...editing, location: Number.isFinite(a) && Number.isFinite(b) && Math.abs(a) <= 90 && Math.abs(b) <= 180 ? [a, b] : null });
    };
    const setPoint = (lat: number, lng: number) => {
      setTyped({ lat: String(lat), lng: String(lng), given: [lat, lng] });
      setEditing({ ...editing, location: [lat, lng] });
    };
    const next: DispatchBook = { ...book, draftRev: book.draftRev + 1, events: exists ? book.events.map((event) => (event.id === editing.id ? editing : event)) : [...book.events, editing] };
    return (
      <section className="dash-card dx-event-edit" aria-label={tr("Event")}>
        <div className="card-head">
          <button data-command="admin.dispatch.view" type="button" className="dash-btn small ghost" onClick={() => setEditing(null)}>{trn("{0} Back to events", <ArrowLeft size={14} aria-hidden="true" />)}</button>
          <h3>{exists ? tr("Change {0}", [editing.name]) : tr("New event")}</h3>
        </div>
        <div className="dx-event-grid">
          <div className="dx-event-fields">
            <label className="field">{trn("Event name{0}", <input aria-label={tr("Event name")} maxLength={80} value={editing.name} onChange={(event) => setEditing({ ...editing, name: event.target.value })} placeholder={tr("For example Football final")} />)}<SettingInfo id="dispatch.events.name" label={tr("Event name")} /></label>
            <div className="dx-modal-row">
              <label className="field">{trn("Starts{0}", <input type="datetime-local" aria-label={tr("Event starts")} value={editing.from} onChange={(event) => setEditing({ ...editing, from: event.target.value })} />)}<SettingInfo id="dispatch.events.times" label={tr("Event starts")} /></label>
              <label className="field">{trn("Ends{0}", <input type="datetime-local" aria-label={tr("Event ends")} value={editing.until} onChange={(event) => setEditing({ ...editing, until: event.target.value })} />)}<SettingInfo id="dispatch.events.times" label={tr("Event ends")} /></label>
            </div>
            <p className="dx-note">{tr("Times are local time in {0} ({1}).", [trx(market.name), market.timeZone])}</p>
            <div className="dx-modal-row">
              <label className="field">{trn("Latitude{0}", <input type="text" aria-label={tr("Event latitude")} value={typed.lat} onChange={(event) => point(event.target.value, typed.lng)} />)}<SettingInfo id="dispatch.events.point" label={tr("Event latitude")} /></label>
              <label className="field">{trn("Longitude{0}", <input type="text" aria-label={tr("Event longitude")} value={typed.lng} onChange={(event) => point(typed.lat, event.target.value)} />)}<SettingInfo id="dispatch.events.point" label={tr("Event longitude")} /></label>
            </div>
            <TextTriple info="dispatch.events.title" label={tr("Title for drivers")} value={details.title} max={80} onChange={(title) => setDetails({ title })} />
            <TextTriple info="dispatch.events.description" label={tr("Description for drivers")} value={details.description} max={1000} multiline onChange={(description) => setDetails({ description })} />
            <TextTriple info="dispatch.events.pickupNoteDrivers" label={tr("Pickup note (optional)")} value={details.pickupNote} max={300} onChange={(pickupNote) => setDetails({ pickupNote })} />
            <p className="dx-note">{tr("Drivers see a small event icon at the pin on their map; a tap shows the title, the time, the place, the description and the pickup note. Events change no dispatch rules.")}</p>
            {live ? null : <>
              <div className="field">{trn("Dispatch in the area{0}", <Choice info="dispatch.events.mode" label={tr("Event mode")} value={editing.mode} onChange={(mode) => setEditing({ ...editing, mode })} options={[{ id: "radar", label: tr("Radar") }, { id: "exclusive", label: tr("Exclusive") }]} />)}</div>
              {editing.mode === "radar" ? <label className="field">{trn("Drivers who see each request{0}", <FieldErrorScope value={fieldErrors.report}><PutBackScope value={memory}><Num whole info="dispatch.events.radarDrivers" label={tr("Event radar drivers")} value={editing.radarDrivers} unit="drivers" min={1} max={30} onChange={(radarDrivers) => setEditing({ ...editing, radarDrivers })} /></PutBackScope></FieldErrorScope>)}</label> : null}
              <label className="field">{trn("Pickup point for riders{0}", <input aria-label={tr("Event pickup note")} maxLength={100} value={editing.pickupNote} onChange={(event) => setEditing({ ...editing, pickupNote: event.target.value })} placeholder={tr("For example North gate, lane P2")} />)}<SettingInfo id="dispatch.events.pickupPoint" label={tr("Event pickup note")} /></label>
              <label className="field">{trn("Message to drivers before the event{0}", <textarea aria-label={tr("Event driver message")} rows={2} maxLength={140} value={editing.driverMessage} onChange={(event) => setEditing({ ...editing, driverMessage: event.target.value })} placeholder={tr("For example Concert ends at 22:30. Wait at the north gate.")} />)}<SettingInfo id="dispatch.events.driverMessage" label={tr("Event driver message")} /></label>
            </>}
            <div className="dx-row"><span className="dx-row-text"><b>{tr("Event is on")}</b></span><Switch info="dispatch.events.on" label={tr("Event")} on={editing.on} onChange={(on) => setEditing({ ...editing, on })} /></div>
            {error ? <p className="dx-issues" role="alert">{trSentences(error)}</p> : null}
            <div className="dx-modal-actions">
              <CommandButton command="admin.dispatch.event" className="dash-btn" targetId={editing.name.trim() || "event"} confirmTarget={false} scope="all" before={exists ? "event" : "none"} after={editing.on ? "on" : "off"} expectedSliceRev={book.draftRev} sliceKey={DISPATCH_KEY} value={next} disabled={!canEdit || Boolean(error) || fieldErrors.count > 0} onDone={() => { onNotice(tr("Event {0} saved.", [editing.name])); setEditing(null); }}>{tr("Save event")}</CommandButton>
              {/* G10 builds driver bonuses on live; the shortcut is demo-only until then. */}
              {live ? null : <button data-command="admin.dispatch.view" type="button" className="dash-btn ghost" disabled={!canBonus || editing.ring.length < 3} title={tr("Opens the driver bonus builder with the same area and time")} onClick={() => {
                giveBonusPrefill({ name: editing.name || "Event bonus", ring: editing.ring, from: editing.from, until: editing.until, note: editing.driverMessage });
                navigate(`/drivers?view=bonuses&country=${market.id}&prefill=event`);
              }}>{trn("{0} Also make a driver bonus", <Flame size={14} aria-hidden="true" />)}</button>}
            </div>
          </div>
          <div className="dx-event-map">
            <PointMap market={market} point={editing.location ?? null} ring={editing.ring} onPick={([lat, lng]) => setPoint(lat, lng)} />
            <p className="dx-note">{tr("Area (optional): draw it below.")}</p>
            <BonusAreaMap country={market.id} areas={editing.ring.length ? [{ id: "event", name: editing.name || "Event area", ring: editing.ring }] : []} onChange={(areas) => setEditing({ ...editing, ring: areas[areas.length - 1]?.ring ?? [] })} />
          </div>
        </div>
      </section>
    );
  }

  return (
    <div className="dx-events">
      <section className="dash-card" aria-labelledby="dx-events-title">
        <div className="card-head">
          <h3 id="dx-events-title">{trn("{0} Events in {1}", <CalendarDays size={16} aria-hidden="true" />, trx(market.name))}</h3>
          <button data-command="admin.dispatch.edit" type="button" className="dash-btn small" disabled={!canEdit} onClick={() => setEditing(blankEvent(market.id, `EV-${Date.now().toString(36)}`, market.timeZone))}>{trn("{0} New event", <Plus size={14} aria-hidden="true" />)}</button>
        </div>
        <p className="dx-modal-help">{live ? tr("A concert or a match: put the pin on the exact place, set the time and write what drivers should know. Drivers see a small event icon there on their map.") : tr("A concert or a match: draw the area and set the time. During the event, these dispatch rules apply in that area.")}</p>
        {events.length === 0 ? <p className="dx-calm">{trn("No event yet in {0}.", trx(market.name))}</p> : (
          <ul className="dx-event-list" aria-label={tr("Events")}>
            {events.map((event) => {
              const state = eventState(event, now);
              const toggled: DispatchBook = { ...book, draftRev: book.draftRev + 1, events: book.events.map((item) => (item.id === event.id ? { ...item, on: !item.on } : item)) };
              const removed: DispatchBook = { ...book, draftRev: book.draftRev + 1, events: book.events.filter((item) => item.id !== event.id) };
              return (
                <li key={event.id} className={`dx-event ${state}`}>
                  <span className="dx-event-icon" aria-hidden="true">{event.mode === "radar" ? <Radar size={18} /> : <Target size={18} />}</span>
                  <span className="dx-event-main">
                    <b>{event.name}</b>
                    <small>{event.from.replace("T", " ")} – {event.until.slice(0, 10) === event.from.slice(0, 10) ? event.until.slice(11) : event.until.replace("T", " ")}{live ? "" : ` · ${modeLabel(event.mode)}${event.mode === "radar" ? tr(", {0} drivers", [event.radarDrivers]) : ""}`}</small>
                    {event.details?.title[currentLanguage()] ? <small>{event.details.title[currentLanguage()]}</small> : null}
                    {event.location ? <small><MapPin size={11} aria-hidden="true" /> {event.location[0].toFixed(5)}, {event.location[1].toFixed(5)}</small> : null}
                    {event.details?.pickupNote[currentLanguage()] ? <small>{tr("Pickup: {0}", [event.details.pickupNote[currentLanguage()]])}</small> : !live && event.pickupNote ? <small><MapPin size={11} aria-hidden="true" /> {event.pickupNote}</small> : null}
                    {!live && event.driverMessage ? <small className="dx-quote">“{event.driverMessage}”</small> : null}
                  </span>
                  <span className={`dx-state ${state}`}>{trx(STATE_TEXT[state])}</span>
                  <span className="dx-event-actions">
                    <CommandButton command="admin.dispatch.event" className={event.on ? "surge-toggle on" : "surge-toggle"} targetId={event.name} confirmTarget={false} scope="all" before={event.on ? "on" : "off"} after={event.on ? "off" : "on"} expectedSliceRev={book.draftRev} sliceKey={DISPATCH_KEY} value={toggled} disabled={!canEdit} aria-label={`${event.name} ${event.on ? tr("on") : tr("off")}`} onDone={() => onNotice(tr("Event {0} switched {1}.", [event.name, event.on ? tr("off") : tr("on")]))}>
                      {event.on ? tr("On") : tr("Off")} <span className="switch" aria-hidden="true"><i /></span>
                    </CommandButton>
                    <button data-command="admin.dispatch.edit" type="button" className="dash-btn small ghost" disabled={!canEdit} onClick={() => setEditing(event)}>{trn("{0} Edit", <Pencil size={13} aria-hidden="true" />)}</button>
                    <CommandButton command="admin.dispatch.event" className="icon-ghost" targetId={event.name} confirmTarget={false} scope="all" before="event" after="removed" expectedSliceRev={book.draftRev} sliceKey={DISPATCH_KEY} value={removed} disabled={!canEdit} aria-label={tr("Remove {0}", [event.name])} onDone={() => onNotice(tr("Event {0} removed.", [event.name]))}>
                      <Trash2 size={14} aria-hidden="true" />
                    </CommandButton>
                  </span>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <MovedCard what="Driver groups" testId="dx-moved-groups" links={[{ label: "Radar rules", to: offersLink("radar", undefined, "Driver groups") }]} />
    </div>
  );
}
