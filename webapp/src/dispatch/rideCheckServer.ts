import type { RideCheckRules } from "./rules/model.ts";

/**
 * Job 32 (contract v0.18.233, onTrip.rideCheck.settings): a server from before it accepts more than 5 000 m but then
 * reads 500, and it does not read the four row switches. So the admin asks the server which contract it runs before it
 * sends any of these, and sends nothing when the answer is older or not known.
 */
export const RIDE_CHECK_SINCE = "0.18.233";
export const OLDER_SERVER_MAX_FAR_METERS = 5000;
export const RIDE_CHECK_SERVER_OLD = "Ride check: the server must be updated before you can save more than 5 000 m or change these switches. Nothing was saved.";

const SWITCHES = ["farCheckOn", "stopCheckOn", "routeCheckOn", "longerCheckOn"] as const;

/** True when `version` ("0.18.233") is at least `min`; missing or malformed = false. */
export function contractAtLeast(version: unknown, min: string): boolean {
  if (typeof version !== "string" || !/^\d+\.\d+\.\d+$/.test(version)) return false;
  const a = version.split(".").map(Number);
  const b = min.split(".").map(Number);
  for (let i = 0; i < 3; i += 1) if (a[i] !== b[i]) return a[i]! > b[i]!;
  return true;
}

/** The contract version of the server (GET /healthz, outside /api/v1); null when it does not say. */
export async function readServerContract(baseUrl: string, fetchImpl: typeof fetch = (input, init) => fetch(input, init)): Promise<string | null> {
  try {
    const response = await fetchImpl(`${baseUrl.replace(/\/$/, "")}/healthz`, { signal: AbortSignal.timeout(10_000) });
    if (!response.ok) return null;
    const contract = ((await response.json()) as { contract?: unknown } | null)?.contract;
    return typeof contract === "string" ? contract : null;
  } catch {
    return null;
  }
}

/** Whether this change holds something only a server on v0.18.233 reads right. */
export function needsRideCheckServer(before: RideCheckRules, after: RideCheckRules): boolean {
  if (after.endFarMeters !== before.endFarMeters && after.endFarMeters > OLDER_SERVER_MAX_FAR_METERS) return true;
  return SWITCHES.some((key) => after[key] !== before[key]);
}
