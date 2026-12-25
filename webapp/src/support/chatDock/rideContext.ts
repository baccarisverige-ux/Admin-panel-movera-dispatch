import { ApiError } from "../../api/httpClient.ts";
import type { ClaimState } from "../../live/cleaningClaims.ts";
import type { LiveMoney, TripPlace } from "../../live/types.ts";

/**
 * GET /admin/tickets/{ticketId}/context (contract v0.18.306, contract.json#ticketContext): the ride beside a ticket. Every
 * part says itself whether it was read: present, none, or not_readable with why. Only `ride` is used here.
 */
export type PartState = { state: "present" | "none" | "not_readable"; why?: "failed" | "no_right" | "not_kept" };
export type RideContext = PartState & {
  safetyCases?: PartState & { items?: { incidentId: string; kind: string; status: string; at: string; raisedBy: "rider" | "driver" | "system" }[] };
  rideChecks?: PartState & { items?: { checkId: string; at: string; answer: "ok" | "need_help" | "no_answer" | "waiting"; side: "rider" | "driver" }[] };
  refunds?: PartState & { items?: { refundId: string; amount: LiveMoney; status: string; at: string }[] };
  cleaningClaim?: PartState & { claimId?: string; claimState?: ClaimState; askedAmount?: LiveMoney; approvedAmount?: LiveMoney; at?: string };
  reviews?: PartState & { items?: { from: "rider" | "driver"; stars: number; comment?: string; hidden: boolean; at: string }[] };
  earlierDrivers?: PartState & { items?: { driverId: string; firstName?: string; erased?: boolean; tookAt?: string; leftAt?: string; leftReason?: string }[] };
  routeChanges?: PartState & { items?: { changeId: string; status: "pending" | "accepted" | "refused" | "expired" | "withdrawn"; askedAt: string; dropoff: TripPlace; stops: TripPlace[]; difference?: LiveMoney }[] };
  driven?: PartState & { km?: number; minutes?: number };
};
export type PartSays = "show" | "none" | "loading" | "failed" | "no_right" | "not_kept" | "not_yet";

/** What one part says. An older server has no such read (404), or not that part: not available yet, never "none". */
export function partSays(part: PartState | undefined, error: unknown, loading: boolean): PartSays {
  if (loading) return "loading";
  if (error) return error instanceof ApiError && error.status === 404 ? "not_yet" : error instanceof ApiError && error.status === 403 ? "no_right" : "failed";
  if (!part) return "not_yet";
  if (part.state === "present") return "show";
  return part.state === "none" ? "none" : part.why ?? "failed";
}
