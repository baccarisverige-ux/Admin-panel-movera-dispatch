import assert from "node:assert/strict";
import test from "node:test";
import { ApiError } from "../api/httpClient.ts";
import { registerDictionary, setLanguage } from "../i18n/core.ts";
import { fr } from "../i18n/fr.ts";
import { sv } from "../i18n/sv.ts";
import { errorText } from "./format.ts";

/**
 * Contract v0.18.109 (server BQ-FLEETCUR, owner 2026-11-15 "a fleet = one country = one currency"): the admin's Accept on a
 * fleet invitation (LiveFleetPanel) gets 409 conflict `fleet_other_country` when the driver works in another country. The
 * dialog shows errorText(error): a clear text in en / sv / fr, never the server's English message.
 */
const refused = () => new ApiError(409, "A driver can join only a fleet of his own country.", { code: "conflict", reason: "fleet_other_country" });

test("fleet invitation accept: 409 fleet_other_country has its own text in en / sv / fr", () => {
  setLanguage("en");
  assert.equal(errorText(refused()), "This driver works in another country. A fleet works in one country only.");
  registerDictionary("sv", sv);
  registerDictionary("fr", fr);
  try {
    setLanguage("sv");
    assert.equal(errorText(refused()), "Föraren arbetar i ett annat land. Ett åkeri arbetar bara i ett land.");
    setLanguage("fr");
    assert.equal(errorText(refused()), "Ce chauffeur travaille dans un autre pays. Une flotte travaille dans un seul pays.");
  } finally {
    setLanguage("en");
  }
});

test("fleet invitation accept: already_in_fleet keeps its own text", () => {
  setLanguage("en");
  assert.equal(errorText(new ApiError(409, "In a fleet", { code: "conflict", reason: "already_in_fleet" })), "The driver is already in a fleet.");
});

/**
 * L-INVITE-GONE-HINT (server 2109321a): Accept on an invitation that closed because the driver joined another fleet after it
 * was sent gets 409 conflict `joined_other_fleet_since`. Words (Fable 3) plus "cancel the old invitation first", en / sv / fr.
 */
const joinedSince = () =>
  new ApiError(409, "This invitation can no longer be accepted.", { code: "conflict", reason: "joined_other_fleet_since" });

test("fleet invitation accept: 409 joined_other_fleet_since has its own text in en / sv / fr", () => {
  setLanguage("en");
  assert.equal(
    errorText(joinedSince()),
    "This invitation can no longer be accepted: the driver joined another fleet after it was sent. Cancel the old invitation first, then the fleet's owner must invite the driver again.",
  );
  registerDictionary("sv", sv);
  registerDictionary("fr", fr);
  try {
    setLanguage("sv");
    assert.equal(
      errorText(joinedSince()),
      "Den här inbjudan kan inte längre accepteras: föraren gick med i en annan flotta efter att den skickades. Avbryt den gamla inbjudan först, sedan måste flottans ägare bjuda in föraren igen.",
    );
    setLanguage("fr");
    assert.equal(
      errorText(joinedSince()),
      "Cette invitation ne peut plus être acceptée : le chauffeur a rejoint une autre flotte après son envoi. Annulez d'abord l'ancienne invitation, puis le propriétaire de la flotte doit inviter de nouveau le chauffeur.",
    );
  } finally {
    setLanguage("en");
  }
});

/**
 * L-INVITE-GONE-HINT (words: Rules plan/following-a-plan/words-same-ride-and-closed-invitation-fable-3.md part 2, first
 * line): an invitation closed because the driver joined another fleet (cannotAccept joined_other_fleet_since, admins only)
 * says so instead of "not signed up yet". Without the field the list stays as before.
 */
test("fleet invitation: cannotAccept joined_other_fleet_since has its own line in en / sv / fr, and only then", async () => {
  const { readFileSync } = await import("node:fs");
  const { en } = await import("../i18n/en.ts");
  const line = "Closed for this driver: the driver joined another fleet after this invitation. Send a new invitation.";
  assert.equal((en as Record<string, string>)[line], line);
  assert.equal((sv as Record<string, string>)[line], "Stängd för den här föraren: föraren gick med i en annan flotta efter den här inbjudan. Skicka en ny inbjudan.");
  assert.equal((fr as Record<string, string>)[line], "Fermée pour ce chauffeur : il a rejoint une autre flotte après cette invitation. Envoyez une nouvelle invitation.");
  const panel = readFileSync(new URL("./LiveFleetPanel.tsx", import.meta.url), "utf8");
  const who = panel.slice(panel.indexOf("function InvitationWho"), panel.indexOf("\n}\n", panel.indexOf("function InvitationWho")));
  assert.match(who, /closedForDriver\(invitation\)/);
  assert.match(who, new RegExp(`tr\\("${line.replace(/[.:]/g, "\\$&")}"\\)`));
  assert.match(who, /tr\("not signed up yet"\)/, "without the field the old line stays");
  const types = readFileSync(new URL("./types.ts", import.meta.url), "utf8");
  assert.match(types, /cannotAccept\?: string;/);
});

/** L-INVITE-GONE-HINT (Rules ANSWERS-B 14:00 "YES"): on such an invitation the Accept hint does not show; without the field nothing changes. */
test("fleet invitation: the Accept hint is hidden only when cannotAccept is joined_other_fleet_since", async () => {
  const { readFileSync } = await import("node:fs");
  const panel = readFileSync(new URL("./LiveFleetPanel.tsx", import.meta.url), "utf8");
  const hint = 'tr("Accept is possible once that number has signed up.")';
  assert.match(panel, /const closedForDriver = \(invitation: FleetInvitation\) => invitation\.cannotAccept === "joined_other_fleet_since";/);
  assert.ok(panel.includes(`title={invitation.driverId || closedForDriver(invitation) ? undefined : ${hint}}`), "title hidden");
  assert.ok(panel.includes(`{invitation.driverId || closedForDriver(invitation) ? null : <span className="live-muted">{${hint}}</span>}`), "line hidden");
});
