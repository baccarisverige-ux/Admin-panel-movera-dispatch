import assert from "node:assert/strict";
import test from "node:test";
import contract from "../../../contracts/contract.json" with { type: "json" };
import fixture from "../../../contracts/fixtures/airport_pickup.json" with { type: "json" };
import { AIRLINE_TONES, TONE_COLOURS, airlineTerminals, airportBody, airportPath, airportProblem, driverLabel, newPointId, parseAirport } from "./airportPickup.ts";

/** AIRPORT-TERMINAL (contract v0.18.224): the admin's airport pickup points and airlines. */

const seed = (id: string) => parseAirport({ ...(fixture.airports.find((a) => a.airportId === id) as object), version: 0 })!;

test("contract v0.18.224 carries airportPickup with the screen's tones", () => {
  const ap = (contract as unknown as { airportPickup: { since: string; tones: string[] } }).airportPickup;
  assert.equal(ap.since, "0.18.224");
  assert.deepEqual([...AIRLINE_TONES], ap.tones);
  assert.equal(TONE_COLOURS.blue.fill, "#3D72EE");
  assert.equal(TONE_COLOURS.lightGrey.text, "#000000");
});

test("paths and the seeds (unconfirmed, disabled; Arlanda 3 choices)", () => {
  assert.equal(airportPath("CDG"), "/admin/airports/CDG");
  const arn = seed("ARN");
  assert.deepEqual(arn.points.map((p) => p.label), ["Terminals 2 & 3", "Terminal 4", "Terminal 5"]);
  assert.equal(arn.enabled, false);
  assert.ok(arn.points.every((p) => !p.confirmed));
  assert.equal(seed("CDG").points.length, 9);
});

test("the body is the whole document in wheel order with the read version", () => {
  const cdg = { ...seed("CDG"), enabled: true };
  const body = airportBody(cdg);
  assert.equal(body.expectedVersion, 0);
  assert.equal(body.enabled, true);
  assert.deepEqual(body.points.map((p) => p.sortOrder), [1, 2, 3, 4, 5, 6, 7, 8, 9]);
  assert.equal(airlineTerminals(cdg, cdg.airlines[0]!), "Terminals 2F, 2E");
  assert.equal(driverLabel(cdg, cdg.points[6]!), "CDG · Terminal 2F");
});

test("a broken draft is refused before it is sent", () => {
  const cdg = seed("CDG");
  assert.equal(airportProblem(cdg), null);
  assert.match(airportProblem({ ...cdg, points: [] })!.text, /At least one/);
  assert.match(airportProblem({ ...cdg, points: [...cdg.points, cdg.points[0]!] })!.text, /twice/);
  assert.match(airportProblem({ ...cdg, airlines: [{ ...cdg.airlines[0]!, pointIds: ["gone"] }] })!.text, /not there/);
  assert.match(airportProblem({ ...cdg, airlines: [{ ...cdg.airlines[0]!, initials: "af" }] })!.text, /capital/);
  assert.throws(() => airportBody({ ...cdg, points: [] }));
});

test("a new point id is made from its name and never taken", () => {
  assert.equal(newPointId("CDG", "Terminal 2H", []), "cdg_terminal_2h");
  assert.equal(newPointId("CDG", "Terminal 2H", ["cdg_terminal_2h"]), "cdg_terminal_2h_2");
  assert.equal(parseAirport({ airportId: "x" }), null);
});
