import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { registerDictionary, setLanguage, tr } from "../i18n/core.ts";
import { fr } from "../i18n/fr.ts";
import { sv } from "../i18n/sv.ts";
import { createLiveAdminApi } from "./liveAdminApi.ts";
import { noShowReversedText } from "./noShowReversed.ts";
import type { LiveClient } from "./session.ts";

const SEK = (amountMinor: number) => ({ amountMinor, currency: "SEK" });
const TAKEN = "No-show reversed. The fee is gone and the driver's share is taken back.";
const KEPT = "No-show reversed. The fee is gone; the driver keeps their share.";
const NEUTRAL = "No-show undone";
/** Approved by the owner, 26 December 2026. */
const NO_SHARE = "The driver got no share of a fee on this trip, so nothing is taken back.";

/** Presses Confirm on a no-show whose fee gave the driver `share` (null = no fee); the server answers `taken`. */
async function message(share: number | null, tick: boolean, taken: boolean) {
  const cancellation = { actor: "driver", reasonCode: "no_show", at: "2026-10-26T07:28:00Z", ...(share === null ? { fee: null } : { fee: SEK(8500), feeStatus: "paid", feeKind: "no_show", driverShare: SEK(share) }) };
  const trip = { tripId: "T1", status: "no_show", version: 6, fare: SEK(0), cancellation };
  const reversed = { ...trip, version: 7, cancellation: { ...cancellation, reversal: { at: "2026-10-26T10:00:00Z", by: "A1", reason: "Other door", driverShareTakenBack: taken } } };
  const client = {
    baseUrl: "https://api.example.test",
    state: () => ({ accessToken: "a" }),
    admin: () => ({ adminId: "A1" }),
    subscribe: () => () => undefined,
    json: async (_path: string, init?: { method?: string }) => (init?.method === "POST" ? reversed : trip),
    post: async () => reversed,
  } as unknown as LiveClient;
  const result = await createLiveAdminApi(client).command({ before: "no_show", after: "reversed", action: "admin.trip.reverseNoShow", targetId: "T1", reason: "Other door", value: { takeBackDriverShare: tick } });
  return result.message;
}

test("reverse no-show: the message says what the server did with the driver's share, not what was ticked", async () => {
  assert.equal(await message(6800, true, true), TAKEN);
  assert.equal(await message(6800, false, false), KEPT);
  assert.equal(await message(null, true, false), NO_SHARE);
  assert.equal(await message(0, true, false), NO_SHARE);
  assert.equal(await message(null, false, false), NO_SHARE);
});

test("reverse no-show without a share: the words exist in sv and fr", () => {
  registerDictionary("sv", sv);
  registerDictionary("fr", fr);
  try {
    setLanguage("sv");
    assert.equal(tr(NEUTRAL), "Utebliven ångrad");
    assert.equal(tr(NO_SHARE), "Föraren fick ingen andel av någon avgift för resan, så inget tas tillbaka.");
    setLanguage("fr");
    assert.equal(tr(NEUTRAL), "Absence annulée");
    assert.equal(tr(NO_SHARE), "Le chauffeur n’a reçu aucune part de frais pour cette course\u00a0: rien n’est repris.");
  } finally {
    setLanguage("en");
  }
});

test("reverse no-show with the admin's own code reads the same answer; an answer without a cancellation claims nothing", () => {
  const button = readFileSync(new URL("../trips/ReverseNoShow.tsx", import.meta.url), "utf8");
  assert.match(button, /doneText=\{\(answer\) => trx\(noShowReversedText\(answer, takeBack\)\)\}/);
  assert.doesNotMatch(button, /No-show reversed/);
  for (const answer of [undefined, null, {}, { cancellation: undefined }]) assert.equal(noShowReversedText(answer, false), NEUTRAL);
});
