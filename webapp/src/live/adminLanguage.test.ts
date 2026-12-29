import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { alertsFromServer, type FoundAlert } from "../alerts/engine.ts";
import { fr } from "../i18n/fr.ts";
import { sv } from "../i18n/sv.ts";
import { cardAlertTitle } from "./transferRefused.ts";

/**
 * L-ADMIN-LANGUAGE (list in Rules REPORT-H2, 2026-12-23; leading 03:35 "build them all"): alerts that still showed the
 * server's English. Card alerts are known by their key, desk alerts by their template; a missing first name by the
 * server's own fallback word "Rider" / "Driver" (detector.ts name()). Also L-FR-CARD-STATE-COLON.
 */
const alert = (patch: Partial<FoundAlert>): FoundAlert => ({ alertId: "a1", kind: "payment_failed", level: "important", title: "x", titleT: { t: "x", a: [] }, detail: "", since: "2026-12-22T10:00:00Z", state: "open", ...patch }) as FoundAlert;
const shown = (a: FoundAlert) => alertsFromServer([a], [])[0]!;

async function inEach(check: (language: "en" | "sv" | "fr") => void) {
  const { registerDictionary, setLanguage } = await import("../i18n/core.ts");
  registerDictionary("sv", sv);
  registerDictionary("fr", fr);
  try {
    for (const language of ["en", "sv", "fr"] as const) {
      setLanguage(language);
      check(language);
    }
  } finally {
    setLanguage("en");
  }
}

const CARD = {
  "small_card_parts:R1:SEK:2026-12-23": {
    en: "A rider often leaves a card part too small to charge",
    sv: "En resenär lämnar ofta en kortdel som är för liten att dra",
    fr: "Un passager laisse souvent une part carte trop petite pour être débitée",
  },
  "refund_paid_twice:RF1": {
    en: "A refund was paid twice: the card took it after all",
    sv: "En återbetalning gjordes två gånger: kortåterbetalningen gick igenom ändå",
    fr: "Un remboursement a été versé deux fois\u00a0: le remboursement sur la carte a finalement abouti",
  },
} as const;

test("small_card_parts and refund_paid_twice read in the admin's language, on Payments and on Alerts", async () => {
  await inEach((language) => {
    for (const [key, words] of Object.entries(CARD)) {
      assert.equal(cardAlertTitle({ alertKey: key, title: "The server's English" }), words[language], `Payments ${key} ${language}`);
      assert.equal(shown(alert({ causeKey: `card:${key}`, title: "The server's English", titleT: { t: "The server's English", a: [] } })).title, words[language], `Alerts ${key} ${language}`);
    }
  });
});

test("google_routes_prices: the price-share alert reads in the admin's language", async () => {
  const t = "Google price calls used their daily share ({0} calls): prices are estimated until midnight Pacific time";
  const want = {
    en: "Google price calls used their daily share (900 calls): prices are estimated until midnight Pacific time",
    sv: "Googles prisanrop har använt sin dagliga andel (900 anrop): priser uppskattas till midnatt Stillahavstid",
    fr: "Les appels de prix Google ont utilisé leur part du jour (900 appels)\u00a0: les prix sont estimés jusqu'à minuit, heure du Pacifique",
  };
  await inEach((language) => {
    assert.equal(shown(alert({ kind: "system_health", title: "x", titleT: { t, a: [900] } })).title, want[language], language);
  });
});

test("a missing first name (the server's \"Rider\" / \"Driver\") reads in the admin's language; a real name stays", async () => {
  const want = {
    en: ["Rider has waited 16 min", "Driver has a 3.9 rating"],
    sv: ["Resenären har väntat 16 min", "Föraren har betyget 3.9"],
    fr: ["Le passager attend depuis 16 min", "Le chauffeur a une note de 3.9"],
  };
  await inEach((language) => {
    const wait = shown(alert({ kind: "long_wait", titleT: { t: "{0} has waited {1} min", a: ["Rider", 16] } })).title;
    const rating = shown(alert({ kind: "low_rating", titleT: { t: "{0} has a {1} rating", a: ["Driver", "3.9"] } })).title;
    assert.deepEqual([wait, rating], want[language], language);
    assert.ok(shown(alert({ kind: "long_wait", titleT: { t: "{0} has waited {1} min", a: ["Sara", 16] } })).title.startsWith("Sara"), language);
  });
});

test("L-FR-CARD-STATE-COLON: the card box writes its label and colon through the dictionary (fr: a space before ':')", () => {
  const box = readFileSync(new URL("./LiveCardPaymentState.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(box, /\{trx\(line\.label\)\}:/);
  assert.match(box, /"\{0\}: \{1\}"/);
});

test("app_crash: the app and the crash kind read in the admin's language; the app's own message stays", async () => {
  const t = "New crash in the {0} app ({1}): {2}";
  const want = {
    en: ["New crash in the driver app (Freeze): Null check", "New crash in the rider app (Native crash): Null check"],
    sv: ["Ny krasch i förare-appen (Frysning): Null check", "Ny krasch i resenär-appen (Systemkrasch): Null check"],
    fr: ["Nouveau plantage dans l\u2019appli chauffeur (Blocage)\u00a0: Null check", "Nouveau plantage dans l\u2019appli passager (Plantage système)\u00a0: Null check"],
  };
  await inEach((language) => {
    const title = (app: string, kind: string) => shown(alert({ kind: "app_crash", titleT: { t, a: [app, kind, "Null check"] } })).title;
    assert.deepEqual([title("driver", "freeze"), title("rider", "native_crash")], want[language], language);
    assert.match(title("web", "new_kind"), /\(new_kind\)/, `an unknown kind stays as sent (${language})`);
  });
});

/**
 * L-NONAME-MARK (server claude/acct2-f-noname-mark ee84b311): the server lists the place of a missing first name in
 * Text.x. With x, only a marked "Rider" / "Driver" is translated: a saved first name "Rider" stays as it is. Without x
 * (an older server) the exact word is still read as a missing name.
 */
test("with x, only the marked place is a missing name; a saved name \"Rider\" stays; without x the exact word still counts", async () => {
  const t = "{0} has waited {1} min";
  const want = { en: ["Rider has waited 16 min", "Rider has waited 16 min", "Rider has waited 16 min"], sv: ["Resenären har väntat 16 min", "Rider har väntat 16 min", "Resenären har väntat 16 min"], fr: ["Le passager attend depuis 16 min", "Rider attend depuis 16 min", "Le passager attend depuis 16 min"] };
  await inEach((language) => {
    const title = (x?: number[]) => shown(alert({ kind: "long_wait", titleT: { t, a: ["Rider", 16], ...(x ? { x } : {}) } })).title;
    assert.deepEqual([title([0]), title([1]), title()], want[language], language);
  });
  await inEach((language) => {
    // A doc_expiring title marks its document name (x [1]); a saved name "Driver" at 0 stays, a missing one is marked too.
    const doc = (x: number[]) => shown(alert({ kind: "doc_expiring", titleT: { t: "{0}: {1} has expired", a: ["Driver", "Insurance"], x } })).title;
    assert.equal(doc([1]).startsWith("Driver"), true, `saved name stays (${language})`);
    assert.equal(doc([0, 1]).startsWith(language === "sv" ? "Föraren" : language === "fr" ? "Le chauffeur" : "Driver"), true, `marked (${language})`);
  });
});

/**
 * L-ADMIN-LANGUAGE refusals (open list in Rules REPORT-H2, leading 05:43): an admin set-up link that is used or expired
 * (server src/admin/auth.ts:197-198) and a busy server (src/http/shed.ts:122) read in the panel's own existing words,
 * never the server's English.
 */
test("a used or expired set-up link and a busy server read in the panel's own words", async () => {
  const { errorText } = await import("./format.ts");
  const { ApiError } = await import("../api/httpClient.ts");
  const LINK = "This link is not valid any more. Ask for a new one.";
  const BUSY = "The server could not do this right now. Try again in a moment.";
  const refusals = [
    [new ApiError(410, "This link was already used. Ask for a new one.", { code: "otp_expired", reason: "setup_link_used", requestId: "r1", serverMessage: true }), LINK],
    [new ApiError(410, "This link expired. Ask for a new one.", { code: "otp_expired", reason: "setup_link_expired", requestId: "r2", serverMessage: true }), LINK],
    [new ApiError(503, "The server is busy. Try again in a moment.", { code: "unavailable", reason: "server_busy", requestId: "r3", serverMessage: true, retryable: true }), BUSY],
  ] as const;
  const words = { en: (key: string) => key, sv: (key: string) => (sv as Record<string, string>)[key], fr: (key: string) => (fr as Record<string, string>)[key] };
  await inEach((language) => {
    for (const [error, key] of refusals) assert.equal(errorText(error), words[language](key), `${error.reason} (${language})`);
  });
});

/** "Still to trace" (Rules REPORT-H2): two money refusals an admin meets have existing words. */
test("a gone failed card refund and card payments down read in the panel's own words", async () => {
  const { errorText } = await import("./format.ts");
  const { ApiError } = await import("../api/httpClient.ts");
  const refusals = [
    [new ApiError(404, "No such failed card refund.", { code: "not_found", reason: "card_refund_failure_not_found", requestId: "r4", serverMessage: true }), "This refund was not found."],
    [new ApiError(503, "Card payment is not available now.", { code: "unavailable", reason: "payments_unavailable", requestId: "r5", serverMessage: true, retryable: true }), "The server could not do this right now. Try again in a moment."],
  ] as const;
  const words = { en: (key: string) => key, sv: (key: string) => (sv as Record<string, string>)[key], fr: (key: string) => (fr as Record<string, string>)[key] };
  await inEach((language) => {
    for (const [error, key] of refusals) assert.equal(errorText(error), words[language](key), `${error.reason} (${language})`);
  });
});

/** Question 45 (yes, 2026-12-23): the support desk's refusals (server src/support/desk.ts:352-419) in the panel's words. */
test("the support desk's refusals read in the panel's own words", async () => {
  const { errorText } = await import("./format.ts");
  const { ApiError } = await import("../api/httpClient.ts");
  const want = {
    ticket_not_open: ["This ticket is not open.", "Ärendet är inte öppet.", "Cette demande n’est pas ouverte."],
    ticket_claimed: ["Another admin works on this ticket.", "En annan administratör arbetar med det här ärendet.", "Un autre administrateur s’occupe de cette demande."],
    // Every desk action, reply and Finish (server src/support/tickets.ts:393); Leave says more (below).
    ticket_not_yours: ["Another admin works on this ticket.", "En annan administratör arbetar med det här ärendet.", "Un autre administrateur s’occupe de cette demande."],
    ticket_not_solved: ["This ticket is not solved.", "Ärendet är inte löst.", "Cette demande n’est pas résolue."],
    ticket_without_trip: ["This ticket has no trip.", "Ärendet har ingen resa.", "Cette demande n’a pas de course."],
    ticket_closed: ["This ticket is closed.", "Ärendet är stängt.", "Cette demande est fermée."],
  } as const;
  await inEach((language) => {
    const at = { en: 0, sv: 1, fr: 2 }[language];
    for (const [reason, words] of Object.entries(want)) {
      const error = new ApiError(409, "English from the server.", { code: reason === "ticket_claimed" || reason === "ticket_not_yours" ? "conflict" : "invalid_transition", reason, requestId: "r6", serverMessage: true });
      assert.equal(errorText(error), words[at], `${reason} (${language})`);
    }
  });
});

test("Leave refused with ticket_not_yours says only the admin who works on it can leave it (server desk.ts:363)", async () => {
  const { errorText } = await import("./format.ts");
  const { ApiError } = await import("../api/httpClient.ts");
  const { deskRefusal } = await import("./supportDesk.ts");
  const refused = new ApiError(409, "Only the admin who works on this ticket can leave it.", { code: "conflict", reason: "ticket_not_yours", requestId: "r7", serverMessage: true });
  const want = { en: "Only the admin who works on this ticket can leave it.", sv: "Bara administratören som arbetar med ärendet kan lämna det.", fr: "Seul l’administrateur qui s’occupe de cette demande peut la quitter." };
  await inEach((language) => {
    assert.equal(errorText(deskRefusal("leave", refused)), want[language], language);
    assert.equal(errorText(deskRefusal("solve", refused)), errorText(refused), `other actions keep the common words (${language})`);
  });
  // Every desk action runs in the chat window's dock; the Support list has none of its own.
  assert.match(readFileSync(new URL("../support/chatDock/ChatDock.tsx", import.meta.url), "utf8"), /deskRefusal\(/);
  assert.doesNotMatch(readFileSync(new URL("./LiveSupport.tsx", import.meta.url), "utf8"), /deskCall\(/);
});

/** Session A yes (06:14): taximeter_needs_credit (server src/finance/taximeterSetting.ts:14) reads the card's existing words. */
test("the taximeter line refused for want of the Movera credit reads the panel's own words", async () => {
  const { errorText } = await import("./format.ts");
  const { ApiError } = await import("../api/httpClient.ts");
  const refused = new ApiError(400, "Switch the Movera credit on before the taximeter line.", { code: "invalid_request", reason: "taximeter_needs_credit", requestId: "r8", serverMessage: true });
  const want = { en: "Turn the Movera discount credit on first.", sv: "Slå på Moveras rabattkredit först.", fr: "Activez d'abord le crédit de remise Movera." };
  await inEach((language) => assert.equal(errorText(refused), want[language], language));
});

/** Question 47 (yes, 2026-12-23): 13 refusals an admin meets (Rules REPORT-H2 table), in the panel's own words. Rows 12-13 are money. */
test("the 13 refusals of question 47 read in the panel's own words", async () => {
  const { errorText } = await import("./format.ts");
  const { ApiError } = await import("../api/httpClient.ts");
  const rows = [
    ["zone_not_found", "not_found", 404, "This zone was not found.", "Zonen hittades inte.", "Cette zone est introuvable."],
    ["make_not_found", "not_found", 404, "This car make was not found.", "Bilmärket hittades inte.", "Cette marque de voiture est introuvable."],
    ["model_not_found", "not_found", 404, "This car model was not found.", "Bilmodellen hittades inte.", "Ce modèle de voiture est introuvable."],
    ["fleet_account", "conflict", 409, "A fleet account cannot join another fleet.", "Ett flottkonto kan inte gå med i en annan flotta.", "Un compte flotte ne peut pas rejoindre une autre flotte."],
    ["fleet_not_approved", "invalid_transition", 409, "The fleet is not approved yet.", "Flottan är inte godkänd än.", "La flotte n’est pas encore approuvée."],
    ["fleet_owner", "invalid_transition", 409, "The owner cannot leave their own fleet.", "Ägaren kan inte lämna sin egen flotta.", "Le propriétaire ne peut pas quitter sa propre flotte."],
    ["not_movera_ticket", "invalid_transition", 409, "Only a Movera ticket can be closed without an answer.", "Bara ett Movera-ärende kan stängas utan svar.", "Seule une demande Movera peut être fermée sans réponse."],
    ["restore_expired", "invalid_transition", 409, "It was deleted more than 30 days ago and can no longer be restored.", "Den togs bort för mer än 30 dagar sedan och kan inte längre återställas.", "Supprimé il y a plus de 30 jours, il ne peut plus être restauré."],
    ["queue_area_not_found", "not_found", 404, "This airport has no queue area yet.", "Flygplatsen har inget köområde än.", "Cet aéroport n’a pas encore de zone de file d’attente."],
    ["invite_push_off", "conflict", 409, "The Face ID push is off for this country.", "Face ID-push är av för det här landet.", "Le push Face ID est désactivé pour ce pays."],
    ["country_unknown", "not_found", 404, "There are no invoices in this country.", "Det finns inga fakturor i det här landet.", "Il n’y a pas de factures dans ce pays."],
    ["no_card_refund", "conflict", 409, "There is no card refund of this amount left to change.", "Det finns ingen kortåterbetalning på det här beloppet kvar att ändra.", "Il ne reste aucun remboursement carte de ce montant à modifier."],
    ["no_stripe_payment", "invalid_transition", 409, "This fee was not paid by card, so there is no card payment to refund.", "Avgiften betalades inte med kort, så det finns ingen kortbetalning att återbetala.", "Ces frais n’ont pas été payés par carte : il n’y a pas de paiement carte à rembourser."],
  ] as const;
  await inEach((language) => {
    const at = { en: 3, sv: 4, fr: 5 }[language];
    for (const row of rows) {
      const error = new ApiError(row[2], "English from the server.", { code: row[1], reason: row[0], requestId: "r9", serverMessage: true });
      // French: the panel writes a no-break space before ":" (i18n/core.ts), as everywhere.
      assert.equal(errorText(error), language === "fr" ? String(row[at]).replace(" :", "\u00a0:") : row[at], `${row[0]} (${language})`);
    }
  });
});
