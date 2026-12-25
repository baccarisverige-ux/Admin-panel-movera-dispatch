import type { Answer, ChoiceId, FollowUp, Person, QuestionId, RideCheck } from "./rideCheck.ts";
import { answerKind, choiceLabel } from "./rideCheck.ts";

/**
 * Contract v0.18.285 (contract.json#safety.rideCheck.details): what the person answered on the Ride check card, as the
 * server sends it on GET /admin/ride-checks rows and Incident.rideCheck. Codes and ids are the apps' own; one this
 * panel does not know is shown as it is.
 */
export type RideCheckDetails = { reasonCode?: string; answers?: { questionId: string; optionId: string }[]; note?: string };

const REASONS: Record<string, ChoiceId> = {
  accident: "accident", someone_hurt: "hurt", feel_unsafe: "unsafe", something_else: "other",
  // The rider app.
  wrong_place: "wrong_place", asked_to_leave: "asked_leave", car_broke_down: "broke_down", asked_to_stop: "rider_stop", asked_for_route: "rider_route",
  // The driver app.
  car_problem: "car", rider_asked_stop: "rider_stop", traffic: "traffic", rider_stop_here: "rider_here", rider_changed_destination: "rider_dest", road_closed: "road_closed", rider_other_route: "rider_route",
};
const QUESTION_IDS: Record<string, QuestionId> = { anyone_hurt: "anyone_hurt", car_safe_place: "car_safe", other_person_ok: "other_ok", who_needs_help: "who_help", in_danger: "in_danger", can_continue: "can_continue" };
const OPTIONS: Record<string, string> = { yes: "Yes", no: "No", not_sure: "Not sure", me: "Me", the_driver: "The driver", someone_else: "Someone else" };

function known<T>(map: Record<string, T>, id: string): T | undefined {
  return Object.hasOwn(map, id) ? map[id] : undefined;
}

/** The reason in the words of the person's own app; an unknown code as it is; null without a reason. */
export function reasonLabel(who: Person, code: string | undefined): string | null {
  if (!code) return null;
  const choice = known(REASONS, code);
  return choice ? choiceLabel(who, choice) : code;
}

export function followsOf(details: RideCheckDetails, at: string): FollowUp[] {
  return (details.answers ?? []).map((item) => ({ q: known(QUESTION_IDS, item.questionId) ?? item.questionId, a: known(OPTIONS, item.optionId) ?? item.optionId, at }));
}

/** The panel's answer of one side. `help`: the server's answer is need_help; it decides the alert, not the reason. */
export function answerWith(details: RideCheckDetails, help: boolean, at: string): Answer {
  const { reasonCode, note } = details;
  const follow = followsOf(details, at);
  const extra = { ...(follow.length ? { follow } : {}), ...(note ? { text: note } : {}) };
  if (!reasonCode) return { at, choice: help ? "unsafe" : "ok", ...extra };
  const choice = known(REASONS, reasonCode);
  return { at, choice: choice ?? "other", alert: help, ...(choice ? {} : { code: reasonCode }), ...extra };
}

/** What else was reported on the trip, next to a case's own answer: a trip has one open case, a second report is only in the Ride checks list. */
export function otherReports(checks: readonly RideCheck[], tripId: string, own: { by: Person; checkId: string }): { who: Person; answer: Answer }[] {
  return checks.filter((check) => check.tripId === tripId).flatMap((check) => (["driver", "rider"] as const).flatMap((who) => {
    const answer = check[who];
    const kind = answerKind(answer);
    if (!answer || kind === "ok" || (who === own.by && check.id === `${tripId}~${own.checkId}`)) return [];
    return [{ who, answer }];
  })).sort((a, b) => a.answer.at.localeCompare(b.answer.at));
}
