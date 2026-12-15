/**
 * AIRPORT-TERMINAL (contract v0.18.224, contract.json#airportPickup, owner 2026-12-14): an airport's terminal pickup
 * points and airlines. Zones › airport zone › "Airport pickup points": GET/PUT /admin/airports/{airportId} (the
 * airport zone's IATA code). Seeded points and airlines are UNCONFIRMED until the admin checks them on site.
 */

export const AIRLINE_TONES = ["black", "blue", "lightBlue", "darkBlue", "grey", "nearBlack", "lightGrey", "white"] as const;
export type AirlineTone = (typeof AIRLINE_TONES)[number];

/** The initials circle colours, the rider app's screen colours only (no logos). */
export const TONE_COLOURS: Record<AirlineTone, { fill: string; text: string; border?: string }> = {
  black: { fill: "#000000", text: "#FFFFFF" },
  blue: { fill: "#3D72EE", text: "#FFFFFF" },
  lightBlue: { fill: "#6E97F2", text: "#FFFFFF" },
  darkBlue: { fill: "#2A5BD7", text: "#FFFFFF" },
  grey: { fill: "#6B7280", text: "#FFFFFF" },
  nearBlack: { fill: "#1D252C", text: "#FFFFFF" },
  lightGrey: { fill: "#F1F3F5", text: "#000000" },
  white: { fill: "#FFFFFF", text: "#000000", border: "#E5E7EB" },
};

export type AirportPoint = { pointId: string; label: string; lat: number; lng: number; walkNote?: string; sortOrder: number; confirmed: boolean };
export type AirportAirline = { airlineId: string; name: string; initials: string; tone: AirlineTone; pointIds: string[]; popular: boolean; confirmed: boolean };
export type AirportPickup = {
  airportId: string; code: string; name: string; city?: string; center: { lat: number; lng: number }; radiusMeters: number;
  enabled: boolean; points: AirportPoint[]; airlines: AirportAirline[]; version: number; updatedAt?: string;
};

export const airportPath = (airportId: string) => `/admin/airports/${encodeURIComponent(airportId)}`;
export const AIRPORTS_PATH = "/admin/airports";

const ID = /^[a-z0-9_]{1,40}$/;
const num = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

function parsePoint(raw: unknown): AirportPoint | null {
  const p = raw as Record<string, unknown> | null;
  if (!p || typeof p.pointId !== "string" || typeof p.label !== "string" || !num(p.lat) || !num(p.lng)) return null;
  return { pointId: p.pointId, label: p.label, lat: p.lat, lng: p.lng, walkNote: typeof p.walkNote === "string" ? p.walkNote : "", sortOrder: num(p.sortOrder) ? p.sortOrder : 0, confirmed: p.confirmed === true };
}

function parseAirline(raw: unknown): AirportAirline | null {
  const a = raw as Record<string, unknown> | null;
  if (!a || typeof a.airlineId !== "string" || typeof a.name !== "string" || typeof a.initials !== "string" || !Array.isArray(a.pointIds)) return null;
  const tone = AIRLINE_TONES.includes(a.tone as AirlineTone) ? (a.tone as AirlineTone) : "grey";
  return { airlineId: a.airlineId, name: a.name, initials: a.initials, tone, pointIds: a.pointIds.filter((x): x is string => typeof x === "string"), popular: a.popular === true, confirmed: a.confirmed === true };
}

/** A server AirportPickup, or null for a wrong shape. */
export function parseAirport(raw: unknown): AirportPickup | null {
  const a = raw as Record<string, unknown> | null;
  if (!a || typeof a.airportId !== "string" || typeof a.code !== "string" || typeof a.name !== "string") return null;
  const center = a.center as Record<string, unknown> | undefined;
  if (!center || !num(center.lat) || !num(center.lng) || !Array.isArray(a.points)) return null;
  const points = a.points.map(parsePoint);
  const airlines = (Array.isArray(a.airlines) ? a.airlines : []).map(parseAirline);
  if (points.some((p) => p === null) || airlines.some((l) => l === null)) return null;
  return {
    airportId: a.airportId, code: a.code, name: a.name, city: typeof a.city === "string" ? a.city : "", center: { lat: center.lat, lng: center.lng },
    radiusMeters: num(a.radiusMeters) ? a.radiusMeters : 2000, enabled: a.enabled === true,
    points: (points as AirportPoint[]).sort((x, y) => x.sortOrder - y.sortOrder), airlines: airlines as AirportAirline[],
    version: num(a.version) ? a.version : 0, updatedAt: typeof a.updatedAt === "string" ? a.updatedAt : undefined,
  };
}

/** A problem as an English text key with {0}.. values (the screen translates it). */
export type AirportProblem = { text: string; vars: string[] };
const P = (text: string, ...vars: string[]): AirportProblem => ({ text, vars });

/** What is wrong with a draft before it is sent (the server checks the same); null = fine. */
export function airportProblem(a: Pick<AirportPickup, "points" | "airlines">): AirportProblem | null {
  if (a.points.length < 1) return P("At least one pickup point.");
  if (a.points.length > 30) return P("At most 30 pickup points.");
  const ids = new Set<string>();
  for (const p of a.points) {
    if (!ID.test(p.pointId)) return P("Point id {0}: small letters, digits and _ only.", p.pointId);
    if (ids.has(p.pointId)) return P("Point id {0} is used twice.", p.pointId);
    if (!p.label.trim() || p.label.length > 40) return P("Point {0} needs a name (1-40 letters).", p.pointId);
    if (Math.abs(p.lat) > 90 || Math.abs(p.lng) > 180) return P("Point {0} is not on the map.", p.label);
    ids.add(p.pointId);
  }
  const lines = new Set<string>();
  for (const l of a.airlines) {
    if (!ID.test(l.airlineId)) return P("Airline id {0}: small letters, digits and _ only.", l.airlineId);
    if (lines.has(l.airlineId)) return P("Airline {0} is listed twice.", l.name);
    if (!/^[A-Z]{1,3}$/.test(l.initials)) return P("Airline {0}: initials are 1-3 capital letters.", l.name);
    if (l.pointIds.length < 1) return P("Airline {0} needs a terminal.", l.name);
    const missing = l.pointIds.find((x) => !ids.has(x));
    if (missing) return P("Airline {0} names a terminal that is not there ({1}).", l.name, missing);
    lines.add(l.airlineId);
  }
  return null;
}

/** The PUT body: the whole document with the version it was read at (409 when someone saved in between). */
export function airportBody(a: AirportPickup) {
  const problem = airportProblem(a);
  if (problem) throw new Error(problem.text);
  return {
    expectedVersion: a.version, name: a.name, ...(a.city ? { city: a.city } : {}), center: a.center, radiusMeters: a.radiusMeters, enabled: a.enabled,
    points: a.points.map((p, i) => ({ pointId: p.pointId, label: p.label.trim(), lat: p.lat, lng: p.lng, ...(p.walkNote ? { walkNote: p.walkNote } : {}), sortOrder: i + 1, confirmed: p.confirmed })),
    airlines: a.airlines.map((l) => ({ ...l, name: l.name.trim() })),
  };
}

/** A new point id from its label ("Terminal 2F" -> "cdg_terminal_2f"), unique in the airport. */
export function newPointId(code: string, label: string, taken: string[]): string {
  const base = `${code.toLowerCase()}_${label.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "")}`.slice(0, 36) || `${code.toLowerCase()}_p`;
  let id = base;
  for (let n = 2; taken.includes(id); n += 1) id = `${base}_${n}`;
  return id;
}

/** "Terminal 2D", or "Terminals 2F, 2E" (the rider app's row text). */
export function airlineTerminals(a: AirportPickup, l: AirportAirline): string {
  const labels = l.pointIds.map((id) => a.points.find((p) => p.pointId === id)?.label).filter((x): x is string => Boolean(x));
  if (labels.length === 1) return labels[0]!;
  return `Terminals ${labels.map((x) => x.replace(/^Terminals? /, "")).join(", ")}`;
}

/** The label the driver sees: "CDG · Terminal 2F". */
export const driverLabel = (a: AirportPickup, p: AirportPoint) => `${a.code} · ${p.label}`;
