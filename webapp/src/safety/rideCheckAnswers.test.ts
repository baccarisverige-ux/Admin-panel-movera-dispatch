import assert from "node:assert/strict";
import test from "node:test";
import { createSeed, type LiveRideCheck } from "../api/seed.ts";
import { incidentRecord } from "../live/incidents.ts";
import { rideCheckRecords } from "../live/rideChecks.ts";
import { otherReports } from "./rideCheckDetails.ts";
import type { RideCheckRow } from "../live/types.ts";
import { caseOf, emptyIncidentOps, liveAnswerLabel } from "./cases.ts";
import { emptySafety } from "./ops.ts";
import { alertTitle, answerLabel, EMPTY_FILTER, filterChecks, followText, isAlert, outcomeOf, worrying } from "./rideCheck.ts";

/**
 * Contract v0.18.285 (safety.rideCheck.details): what the rider or driver answered in Ride check (reasonCode, answers,
 * note) is shown in the log and the case. The server's answer (ok / need_help) decides the alert, never the reason.
 */
const row = (patch: Partial<RideCheckRow>): RideCheckRow => ({ tripId: "T1", zoneId: "Z001", checkId: "c1", side: "rider", trigger: "long_stop", origin: "app", shownAt: "2026-12-01T10:00:00Z", answer: "ok", answeredAt: "2026-12-01T10:00:20Z", ...patch });
const one = (...rows: RideCheckRow[]) => rideCheckRecords(rows, () => undefined)[0]!;
const live = (patch: Partial<LiveRideCheck>): LiveRideCheck => ({ checkId: "c1", trigger: "long_stop", by: "rider", answer: "need_help", ...patch });

test("a row's reason, follow-up answers and own words are in the log", () => {
  const check = one(row({ reasonCode: "something_else", answers: [{ questionId: "can_continue", optionId: "no" }, { questionId: "who_needs_help", optionId: "the_driver" }], note: "The door does not close" }));
  assert.equal(answerLabel("rider", check.rider), "Something else");
  assert.deepEqual(check.rider!.follow!.map(followText), ["Can you continue the trip? No", "Who needs help? The driver"]);
  assert.equal(check.rider!.text, "The door does not close");
  assert.equal(outcomeOf(check), "reason");
  assert.equal(check.status, "reason");
  assert.equal(filterChecks([check], { ...EMPTY_FILTER, answer: "reason" }, () => 0, () => "").length, 1);
});

test("every reason of the contract has its own words, the rider's and the driver's", () => {
  const said = (side: "rider" | "driver", codes: string[]) => codes.map((reasonCode) => answerLabel(side, one(row({ side, reasonCode }))[side]));
  assert.deepEqual(said("rider", ["accident", "someone_hurt", "feel_unsafe", "wrong_place", "asked_to_leave", "car_broke_down", "asked_to_stop", "asked_for_route", "something_else"]), [
    "There was an accident", "Someone is hurt or feels ill", "I feel unsafe", "I was left at the wrong place", "The driver asked me to leave the car", "The car broke down", "I asked the driver to stop", "I asked for this route", "Something else",
  ]);
  assert.deepEqual(said("driver", ["accident", "someone_hurt", "feel_unsafe", "car_problem", "rider_asked_stop", "traffic", "rider_stop_here", "rider_changed_destination", "road_closed", "rider_other_route", "something_else"]), [
    "Accident or collision", "Someone is hurt or feels ill", "I feel unsafe", "Car problem", "The rider asked for a stop", "Traffic or road works", "The rider asked to stop here", "The rider changed destination", "Road closed or no access", "The rider asked for another route", "Something else",
  ]);
});

test("the server's answer decides the alert: help with a calm reason is red, a report is not", () => {
  const help = one(row({ answer: "need_help", reasonCode: "car_broke_down", note: "private words" }));
  assert.equal(isAlert(help), true);
  assert.equal(outcomeOf(help), "help");
  assert.equal(alertTitle(help), "The car broke down (rider)", "the reason, never the own words");
  const report = one(row({ reasonCode: "feel_unsafe" }));
  assert.equal(isAlert(report), false);
  assert.equal(outcomeOf(report), "reason");
});

test("codes and ids this panel does not know are shown as they are", () => {
  const check = one(row({ reasonCode: "flat_tyre", answers: [{ questionId: "how_many", optionId: "two" }, { questionId: "constructor", optionId: "constructor" }] }));
  assert.equal(answerLabel("rider", check.rider), "flat_tyre");
  assert.deepEqual(check.rider!.follow!.map(followText), ["how_many two", "constructor constructor"]);
  assert.equal(answerLabel("rider", one(row({ reasonCode: "constructor" })).rider), "constructor");
  assert.equal(liveAnswerLabel(live({ answer: "reported", reasonCode: "flat_tyre" })), "Reported: flat_tyre");
});

test("a worrying answer from the apps is marked, a calm one is not", () => {
  const check = one(row({ answer: "need_help", reasonCode: "accident", answers: [{ questionId: "anyone_hurt", optionId: "not_sure" }, { questionId: "car_safe_place", optionId: "yes" }, { questionId: "other_person_ok", optionId: "no" }, { questionId: "in_danger", optionId: "yes" }] }));
  assert.deepEqual(check.rider!.follow!.map(worrying), [true, false, true, true]);
});

test("an answer without details, and an older server, read as before", () => {
  assert.deepEqual(one(row({})).rider, { at: "2026-12-01T10:00:20Z", choice: "ok" });
  assert.equal(outcomeOf(one(row({ answer: "need_help" }))), "help");
  assert.equal(liveAnswerLabel(live({})), "I need help");
  assert.equal(liveAnswerLabel(live({ answer: "no_answer", lateAnswer: "ok" })), "No answer in 2 minutes · Late answer: I'm OK");
});

test("a reported case says what was reported, never No answer", () => {
  assert.equal(liveAnswerLabel(live({ answer: "reported", reasonCode: "asked_to_leave" })), "Reported: The driver asked me to leave the car");
  assert.equal(liveAnswerLabel(live({ answer: "reported", reasonCode: "car_broke_down", lateAnswer: "ok" })), "Reported: The car broke down");
  assert.equal(liveAnswerLabel(live({ answer: "reported" })), "Reported");
  assert.equal(liveAnswerLabel(live({ reasonCode: "accident" })), "I need help · There was an accident");
  assert.equal(liveAnswerLabel(live({ by: "driver", answer: "no_answer", lateAnswer: "ok", reasonCode: "traffic" })), "No answer in 2 minutes · Late answer: Traffic or road works");
  assert.doesNotMatch(liveAnswerLabel(live({ answer: "reported", reasonCode: "something_else", note: "private words" })), /private/);
});

test("a reported case is in the cases list like the others, without the alarm", () => {
  const rideCheck = live({ answer: "reported", reasonCode: "wrong_place", answers: [], note: "By the wrong gate" });
  const record = incidentRecord({ incidentId: "i9", kind: "ride_check", severity: "critical", status: "open", version: 1, raisedBy: "rider", zoneId: "Z001", alarm: false, openedAt: "2026-12-01T10:00:20Z", updatedAt: "2026-12-01T10:00:20Z", rideCheck } as never);
  const item = caseOf(record, emptySafety(), emptyIncidentOps(), Date.parse("2026-12-01T10:01:00Z"));
  assert.equal(item.kind, "ride_check");
  assert.equal(item.state, "new");
  assert.equal(item.rideCheck?.note, "By the wrong gate");
  assert.equal((record as { alarm?: boolean }).alarm, false);
});

test("a case with two reports names what the others reported on the trip, never its own answer or an I'm OK", () => {
  const checks = rideCheckRecords([
    row({ reasonCode: "wrong_place" }), row({ side: "driver", reasonCode: "traffic", note: "private words" }),
    row({ checkId: "c2", side: "driver", answer: "need_help" }), row({ checkId: "c3", side: "rider" }), row({ checkId: "c4", side: "rider", answer: "no_answer" }),
  ], () => undefined);
  const others = otherReports(checks, "T1", { by: "rider", checkId: "c1" });
  assert.deepEqual(others.map((item) => [item.who, answerLabel(item.who, item.answer)]), [["driver", "Traffic or road works"], ["driver", "I feel unsafe"]]);
  assert.deepEqual(otherReports(checks, "T2", { by: "rider", checkId: "c1" }), []);
});

test("the demo has a check with a reason, one with follow-up answers and one with own words", () => {
  const answers = createSeed().rideChecks.flatMap((check) => [check.driver, check.rider]);
  assert.ok(answers.some((answer) => answer?.text));
  assert.ok(answers.some((answer) => answer?.follow?.length));
});
