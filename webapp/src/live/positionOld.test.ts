import assert from "node:assert/strict";
import test from "node:test";
import { en } from "../i18n/en.ts";
import { fr } from "../i18n/fr.ts";
import { sv } from "../i18n/sv.ts";
import { POSITION_OLD_WORDS, positionAgeText, positionOldLine, positionOldOf } from "./positionOld.ts";

/**
 * Contract 0.18.251 (a2a5e797, TripFinish.positionOld { ageSeconds, distanceMeters }, admin view, optional): the driver's
 * last position was older than 120 s at the end, so the trip was not ended early and the booked price stayed. The trip
 * page shows one line when the field is there, nothing when it is not (words: ANSWERS.md 22:57).
 */
const fill = (key: string, vars: Record<string, string>) => key.replace(/\{(\w+)\}/g, (_, k: string) => vars[k] ?? "");

test("the line is shown when positionOld is there", () => {
  const p = positionOldOf({ endedEarly: false, positionOld: { ageSeconds: 380, distanceMeters: 2450 } });
  assert.deepEqual(p, { ageSeconds: 380, distanceMeters: 2450 });
  assert.equal(positionOldLine(p!, "en", fill), "The price stayed as booked: the car's last position was 6 min old, 2.4 km from the drop-off.");
  assert.equal(positionOldLine({ ageSeconds: 4000, distanceMeters: 640 }, "sv", fill), "The price stayed as booked: the car's last position was 1 h 6 min old, 600 m from the drop-off.");
});

test("absent, or not readable: no line", () => {
  for (const finish of [undefined, null, {}, { endedEarly: true }, { positionOld: null }, { positionOld: { ageSeconds: 300 } }, { positionOld: { ageSeconds: -1, distanceMeters: 10 } }, { positionOld: { ageSeconds: "300", distanceMeters: 10 } }]) {
    assert.equal(positionOldOf(finish), null, JSON.stringify(finish));
  }
});

test("age in whole minutes (always above 120 s), hours from 60 min", () => {
  assert.deepEqual([121, 179, 3599, 3600, 7260].map(positionAgeText), ["2 min", "2 min", "59 min", "1 h", "2 h 1 min"]);
});

test("the words of 22:57 in en, sv and fr", () => {
  assert.equal((en as Record<string, string>)[POSITION_OLD_WORDS], "The price stayed as booked: the car's last position was {age} old, {distance} from the drop-off.");
  assert.equal((sv as Record<string, string>)[POSITION_OLD_WORDS], "Priset blev som bokat: bilens senaste position var {age} gammal, {distance} från avlämningen.");
  assert.equal((fr as Record<string, string>)[POSITION_OLD_WORDS], "Le prix est resté celui de la réservation : la dernière position de la voiture datait de {age}, à {distance} de l'arrivée.");
});
