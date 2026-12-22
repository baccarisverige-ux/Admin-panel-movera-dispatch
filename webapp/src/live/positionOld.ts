import type { MessageKey } from "../i18n/index.ts";
import { formatDistance } from "./tripLive.ts";

/**
 * Contract 0.18.251 (TripFinish.positionOld { ageSeconds, distanceMeters }, admin view only, optional): when the trip
 * ended, the driver's last position was older than 120 s, so it counted as no position: the trip was not ended early
 * and the booked price stayed. The trip page says why in one line (words: ANSWERS.md 22:57). Absent: no line.
 */
export type PositionOld = { ageSeconds: number; distanceMeters: number };
export const POSITION_OLD_WORDS = "The price stayed as booked: the car's last position was {age} old, {distance} from the drop-off." as const satisfies MessageKey;

const whole = (v: unknown): v is number => Number.isInteger(v) && (v as number) >= 0;

export function positionOldOf(finish: unknown): PositionOld | null {
  const raw = (finish as { positionOld?: unknown } | null | undefined)?.positionOld;
  if (typeof raw !== "object" || raw === null) return null;
  const { ageSeconds, distanceMeters } = raw as Record<string, unknown>;
  return whole(ageSeconds) && whole(distanceMeters) ? { ageSeconds, distanceMeters } : null;
}

/** "6 min", "1 h", "2 h 1 min": whole minutes (the age is always above 120 s). */
export function positionAgeText(seconds: number): string {
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes} min`;
  const rest = minutes % 60;
  return rest ? `${Math.floor(minutes / 60)} h ${rest} min` : `${Math.floor(minutes / 60)} h`;
}

export function positionOldLine(p: PositionOld, locale: string, t: (key: typeof POSITION_OLD_WORDS, vars: Record<string, string>) => string): string {
  return t(POSITION_OLD_WORDS, { age: positionAgeText(p.ageSeconds), distance: formatDistance(p.distanceMeters, locale) });
}
