import { ApiError } from "../../api/httpClient.ts";
import type { ClaimState } from "../../live/cleaningClaims.ts";
import type { LiveMoney, TripPlace } from "../../live/types.ts";

/**
 * GET /admin/tickets/{ticketId}/context (contract v0.18.306, contract.json#ticketContext): the ride beside a ticket. Every
 * part says itself whether it was read: present, none, or not_readable with why.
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
type Rated = PartState & { average?: number; count?: number };
type Person = PartState & {
  firstName?: string; erased?: boolean; rating?: Rated; memberSince?: string; rides?: number;
  cancellations?: PartState & { cancelled?: number; noShows?: number; cancelPct?: number };
  earlierTickets?: PartState & { count?: number; lastAt?: string };
};
export type RiderContext = Person & {
  riderId?: string; account?: PartState & { level?: "active" | "warning" | "paused" | "banned" | "blocked"; reason?: string; until?: string };
  payment?: PartState & { savedCard?: boolean; lastUsed?: string }; credit?: PartState & { amounts?: LiveMoney[] }; unpaid?: PartState & { amounts?: LiveMoney[] };
};
export type DriverContext = Person & {
  driverId?: string; account?: PartState & { status?: string; since?: string; note?: string }; acceptancePct?: number; cancellationPct?: number;
  car?: PartState & { plate?: string; make?: string; model?: string; color?: string; year?: number };
  papers?: PartState & { summary?: "all_valid" | "ends_soon" | "missing" | "in_review"; endsOn?: string; items?: { type: string; status: string; expiresOn?: string }[] };
};
export type TicketContext = { ride: RideContext; rider: RiderContext; driver: DriverContext };

/** GET /admin/tickets/{ticketId}/context/reports: read only when Reports, Warnings or Rating is opened. */
export type ReportKind = "ride_dispute" | "safety_ticket" | "safety_case" | "need_help" | "low_rating" | "block" | "cleaning_claim";
export type WarningKind = "warning" | "pause" | "ban" | "blocked" | "low_rating";
export type PersonReports = PartState & {
  reports?: PartState & { count?: number; outsideZones?: boolean; /** This admin is not shown the safety kinds; it does not say that there is one. */ safetyHidden?: boolean; items?: { kind: ReportKind; at: string; from: "rider" | "driver"; fromFirstName?: string; fromErased?: boolean; tripId: string; stars?: number; words?: string; outcome: "open" | "ended" | "not_kept"; hidden?: boolean; ref: { type: string; id: string } }[] };
  warnings?: PartState & { count?: number; items?: { kind: WarningKind; at: string; until?: string; reason?: string }[] };
  rating?: Rated & { spread?: Record<"5" | "4" | "3" | "2" | "1", number>; reviews?: { stars: number; words: string; at: string; tripId: string; firstName?: string; erased?: boolean }[] };
};
export type TicketReports = { rider: PersonReports; driver: PersonReports };
export type PartSays = "show" | "none" | "loading" | "failed" | "no_right" | "not_kept" | "not_yet" | "role";

/** What one part says. An older server has no such read (404), or not that part: not available yet, never "none". */
export function partSays(part: PartState | undefined, error: unknown, loading: boolean): PartSays {
  if (loading) return "loading";
  if (error) return error instanceof ApiError && error.status === 404 ? "not_yet" : error instanceof ApiError && error.status === 403 ? "no_right" : "failed";
  if (!part) return "not_yet";
  if (part.state === "present") return "show";
  return part.state === "none" ? "none" : part.why ?? "failed";
}

/** A part inside a person: when the whole person was not readable, that is what each part says. */
export const inside = <T extends PartState>(whole: PartState | undefined, part: T | undefined): T | undefined =>
  whole && whole.state !== "present" ? (whole as T) : part;
