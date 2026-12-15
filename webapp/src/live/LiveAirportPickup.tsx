import { useEffect, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ZoneCanvas } from "../pages/ZoneCanvas";
import { useZoneUi, type ZoneFocus, type ZoneLayers } from "../zones/bookStore";
import { circleRing } from "../zones/studioTools";
import { tr, trn, type MessageKey } from "../i18n";
import type { ServerZone } from "../zones/live";
import { useLiveSessionMaybe } from "./LiveSessionContext";
import { AIRLINE_TONES, TONE_COLOURS, airlineTerminals, airportBody, airportPath, airportProblem, driverLabel, newPointId, parseAirport, type AirlineTone, type AirportAirline, type AirportPickup, type AirportPoint } from "./airportPickup.ts";

/**
 * AIRPORT-TERMINAL (contract v0.18.224, owner 2026-12-14): Zones › airport zone › Airport pickup points. The admin
 * places the allowed pickup points (terminals) on the map, names them, orders the rider's wheel, lists the airlines
 * with their terminals, and turns the airport on for the rider app. Save sends the whole airport (version-checked).
 * Seeded points and airlines are unconfirmed until checked on site.
 */
export function LiveAirportPickup({ zone, disabled }: { zone: ServerZone; disabled: boolean }) {
  const live = useLiveSessionMaybe();
  const queryClient = useQueryClient();
  const key = ["live", "airport-pickup", zone.zoneId];
  const read = useQuery({
    queryKey: key,
    queryFn: async () => parseAirport(await live!.client.json<unknown>(airportPath(zone.zoneId))),
    enabled: Boolean(live?.admin) && zone.kind === "airport",
    retry: false,
  });
  const [draft, setDraft] = useState<AirportPickup | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const [state, setState] = useState<"idle" | "saving" | "saved" | "failed" | "conflict">("idle");
  useEffect(() => {
    if (read.data) setDraft(read.data);
  }, [read.data]);
  if (!live || zone.kind !== "airport") return null;
  const change = (patch: Partial<AirportPickup>) => {
    setDraft((current) => (current ? { ...current, ...patch } : current));
    setState("idle");
  };
  const problem = draft ? airportProblem(draft) : null;
  async function save() {
    if (!draft) return;
    setState("saving");
    try {
      const saved = parseAirport(await live!.client.put(airportPath(zone.zoneId), airportBody(draft)));
      if (saved) setDraft(saved);
      await queryClient.invalidateQueries({ queryKey: key });
      setState("saved");
    } catch (error) {
      setState((error as { status?: number })?.status === 409 ? "conflict" : "failed");
    }
  }
  return (
    <section className="zd-stack" aria-label={tr("Airport pickup points")}>
      <h3>{tr("Airport pickup points")}</h3>
      <p className="fine">{tr("The rider picks a terminal (or an airline) and the pickup pin snaps to one of these points. The driver sees the terminal on the trip.")}</p>
      {read.isLoading ? <p className="state-line">{tr("Loading.")}</p> : null}
      {read.isError ? <p className="state-line">{tr("Could not load the airport.")}</p> : null}
      {draft ? (
        <AirportEditor draft={draft} disabled={disabled} picked={picked} onPick={setPicked} onChange={change} />
      ) : null}
      {draft ? (
        <div className="cat-actions">
          <button data-command="admin.zone.save" type="button" className="dash-btn small" disabled={disabled || problem !== null || state === "saving"} onClick={() => void save()}>{tr("Save airport")}</button>
          {problem ? <span className="fine">{tr(problem.text as MessageKey, problem.vars)}</span> : null}
          {state === "saved" ? <span className="fine">{tr("Saved.")}</span> : null}
          {state === "failed" ? <span className="fine">{tr("Could not save. Try again.")}</span> : null}
          {state === "conflict" ? <span className="fine">{tr("Someone else changed this airport. Reload it.")}</span> : null}
        </div>
      ) : null}
    </section>
  );
}

function AirportEditor({ draft, disabled, picked, onPick, onChange }: { draft: AirportPickup; disabled: boolean; picked: string | null; onPick: (id: string | null) => void; onChange: (patch: Partial<AirportPickup>) => void }) {
  const ui = useZoneUi();
  const [focus] = useState<ZoneFocus | null>({ lat: draft.center.lat, lng: draft.center.lng, nonce: 1 });
  const zones = useMemo(() => ui.book.draft.filter((z) => !z.archived && z.kind === "airport"), [ui.book.draft]);
  const layers: ZoneLayers = { drivers: false, trips: false, requests: false, demandHour: false, demand7d: false, pickups: false, queue: false, boosts: false, events: false, gaps: false, before: false, districts: false, satellite: false };
  const setPoint = (id: string, patch: Partial<AirportPoint>) => onChange({ points: draft.points.map((p) => (p.pointId === id ? { ...p, ...patch } : p)) });
  const move = (index: number, by: number) => {
    const next = [...draft.points];
    const [item] = next.splice(index, 1);
    next.splice(Math.max(0, Math.min(next.length, index + by)), 0, item!);
    onChange({ points: next });
  };
  const addPoint = () => {
    const label = tr("Terminal {0}", [draft.points.length + 1]);
    const point: AirportPoint = { pointId: newPointId(draft.code, String(label), draft.points.map((p) => p.pointId)), label: String(label), lat: draft.center.lat, lng: draft.center.lng, walkNote: "", sortOrder: draft.points.length + 1, confirmed: false };
    onChange({ points: [...draft.points, point] });
    onPick(point.pointId);
  };
  const setAirline = (id: string, patch: Partial<AirportAirline>) => onChange({ airlines: draft.airlines.map((l) => (l.airlineId === id ? { ...l, ...patch } : l)) });
  const addAirline = () => {
    const taken = draft.airlines.map((l) => l.airlineId);
    let n = draft.airlines.length + 1;
    while (taken.includes(`airline_${n}`)) n += 1;
    onChange({ airlines: [...draft.airlines, { airlineId: `airline_${n}`, name: tr("New airline"), initials: "NA", tone: "grey", pointIds: [draft.points[0]?.pointId ?? ""], popular: false, confirmed: false }] });
  };
  return (
    <>
      <label className={draft.enabled ? "zd-toggle on" : "zd-toggle"}>
        <input type="checkbox" aria-label={tr("Airport screen on in the rider app")} checked={draft.enabled} disabled={disabled} onChange={(event) => onChange({ enabled: event.target.checked })} />
        <span className="zd-switch" aria-hidden="true"><i /></span>
        <span><b>{tr("Airport screen on in the rider app")}</b><small>{tr("Off: riders book this airport like any other place.")}</small></span>
      </label>
      {draft.points.some((p) => !p.confirmed) || draft.airlines.some((l) => !l.confirmed) ? (
        <p className="fine" role="note">{tr("Some points or airlines are not confirmed yet. Check each one on site, then tick Confirmed.")}</p>
      ) : null}
      <div className="zn-map-wrap db-map-wrap">
        <ZoneCanvas
          zones={zones}
          selectedId=""
          mode={picked && !disabled ? "point" : "render"}
          layers={layers}
          focus={focus}
          selectionNonce={0}
          viewKey={draft.airportId}
          overlays={{ areas: draft.points.map((p) => ({ ring: circleRing(p.lat, p.lng, p.pointId === picked ? 0.04 : 0.02, 16), name: p.label })) }}
          onDrawn={(points, intent) => {
            const at = points[0];
            if (intent === "point" && at && picked) setPoint(picked, { lat: at[0], lng: at[1] });
          }}
          onEdited={() => undefined}
          onCancel={() => onPick(null)}
        />
        <p className="zn-map-notice" role="status" aria-live="polite">{picked ? tr("Tap the map where riders are picked up at this terminal.") : tr("Pick a point below, then tap the map to place it.")}</p>
      </div>
      <table className="dash-table" aria-label={tr("Pickup points")}>
        <thead><tr><th>{tr("Order")}</th><th>{tr("Name")}</th><th>{tr("Walk note")}</th><th>{tr("Place")}</th><th>{tr("Driver sees")}</th><th>{tr("Confirmed")}</th></tr></thead>
        <tbody>
          {draft.points.map((p, index) => (
            <tr key={p.pointId} className={p.pointId === picked ? "selected" : undefined}>
              <td>
                <button data-command="admin.zone.editPoints" type="button" className="icon-ghost" disabled={disabled || index === 0} aria-label={tr("Move up")} onClick={() => move(index, -1)}>↑</button>
                <button data-command="admin.zone.editPoints" type="button" className="icon-ghost" disabled={disabled || index === draft.points.length - 1} aria-label={tr("Move down")} onClick={() => move(index, 1)}>↓</button>
              </td>
              <td><input aria-label={tr("Point name")} value={p.label} maxLength={40} disabled={disabled} onChange={(event) => setPoint(p.pointId, { label: event.target.value })} /></td>
              <td><input aria-label={tr("Walk note")} value={p.walkNote ?? ""} maxLength={120} disabled={disabled} onChange={(event) => setPoint(p.pointId, { walkNote: event.target.value })} /></td>
              <td>
                <small>{p.lat.toFixed(5)}, {p.lng.toFixed(5)}</small>{" "}
                <button data-command="admin.zone.editPoints" type="button" className="dash-btn small ghost" disabled={disabled} onClick={() => onPick(p.pointId === picked ? null : p.pointId)}>{p.pointId === picked ? tr("Done") : tr("Place on map")}</button>
              </td>
              <td><small>{driverLabel(draft, p)}</small></td>
              <td><input type="checkbox" aria-label={tr("Confirmed")} checked={p.confirmed} disabled={disabled} onChange={(event) => setPoint(p.pointId, { confirmed: event.target.checked })} /></td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="cat-actions">
        <button data-command="admin.zone.editPoints" type="button" className="dash-btn small ghost" disabled={disabled || draft.points.length >= 30} onClick={addPoint}>{tr("Add pickup point")}</button>
      </div>
      <h4>{trn("Airlines ({0})", draft.airlines.length)}</h4>
      <table className="dash-table" aria-label={tr("Airlines")}>
        <thead><tr><th>{tr("Circle")}</th><th>{tr("Name")}</th><th>{tr("Initials")}</th><th>{tr("Colour")}</th><th>{tr("Terminals")}</th><th>{tr("Popular")}</th><th>{tr("Confirmed")}</th></tr></thead>
        <tbody>
          {draft.airlines.map((l) => {
            const tone = TONE_COLOURS[l.tone];
            return (
              <tr key={l.airlineId}>
                <td><span aria-hidden="true" style={{ display: "inline-flex", width: 30, height: 30, borderRadius: 15, alignItems: "center", justifyContent: "center", background: tone.fill, color: tone.text, border: tone.border ? `1px solid ${tone.border}` : undefined, fontSize: 11, fontWeight: 600 }}>{l.initials}</span></td>
                <td><input aria-label={tr("Airline name")} value={l.name} maxLength={60} disabled={disabled} onChange={(event) => setAirline(l.airlineId, { name: event.target.value })} /><br /><small>{airlineTerminals(draft, l)}</small></td>
                <td><input aria-label={tr("Initials")} value={l.initials} maxLength={3} size={3} disabled={disabled} onChange={(event) => setAirline(l.airlineId, { initials: event.target.value.toUpperCase() })} /></td>
                <td>
                  <select aria-label={tr("Colour")} value={l.tone} disabled={disabled} onChange={(event) => setAirline(l.airlineId, { tone: event.target.value as AirlineTone })}>
                    {AIRLINE_TONES.map((t) => <option key={t} value={t}>{t}</option>)}
                  </select>
                </td>
                <td>
                  {draft.points.map((p) => (
                    <label key={p.pointId} className="fine" style={{ display: "block" }}>
                      <input type="checkbox" aria-label={tr("{0} at {1}", [l.name, p.label])} checked={l.pointIds.includes(p.pointId)} disabled={disabled} onChange={(event) => setAirline(l.airlineId, { pointIds: event.target.checked ? [...l.pointIds, p.pointId] : l.pointIds.filter((x) => x !== p.pointId) })} /> {p.label}
                    </label>
                  ))}
                </td>
                <td><input type="checkbox" aria-label={tr("Popular")} checked={l.popular} disabled={disabled} onChange={(event) => setAirline(l.airlineId, { popular: event.target.checked })} /></td>
                <td><input type="checkbox" aria-label={tr("Confirmed")} checked={l.confirmed} disabled={disabled} onChange={(event) => setAirline(l.airlineId, { confirmed: event.target.checked })} /></td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <div className="cat-actions">
        <button data-command="admin.zone.editPoints" type="button" className="dash-btn small ghost" disabled={disabled} onClick={addAirline}>{tr("Add airline")}</button>
      </div>
    </>
  );
}
