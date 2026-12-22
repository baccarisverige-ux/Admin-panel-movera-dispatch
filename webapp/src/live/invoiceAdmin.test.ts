import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { en } from "../i18n/en.ts";
import { fr } from "../i18n/fr.ts";
import { sv } from "../i18n/sv.ts";
import test from "node:test";
import { LINE_TYPES, exemptMissing, sellerApproveLock, fileNameOf, invoiceLineLabel, panelState, sellerBody, sellerFormOf, settingsBody, settingsIssue, unsetParts, type InvoiceSettings } from "./invoiceAdmin.ts";

/**
 * v0.18.226 P1b admin step (contract.json#sellerDetails, #sellerDetails.invoice): the rules behind Settings › Invoices,
 * the fleet's company (seller) details and the trip's invoice panel.
 */
const contract = JSON.parse(readFileSync(new URL("../../../contracts/contract.json", import.meta.url), "utf8"));
const blank = (): InvoiceSettings => ({ country: "SE", version: 3, vatRatePct: null, lineRules: {}, exemptText: null, onBehalfOn: false, onBehalfText: null, invoiceRetentionYears: null, platformRetentionYears: null });

test("the line types are the contract's 22, in its order", () => {
  assert.deepEqual(LINE_TYPES, contract.sellerDetails.invoice.lineTypes);
  assert.equal(LINE_TYPES.length, 22);
});

test("unset: every line and then the VAT rate a country_rate line needs; complete = empty", () => {
  assert.equal(unsetParts(blank()).length, 21);
  // Job 21: a long ride line exists only in a zone that is On, and On needs its rule first (Dispatch › Long ride). So a
  // country with the other 21 rules set can still make invoices, and the panel must not say it cannot.
  assert.deepEqual(unsetParts({ lineRules: Object.fromEntries(LINE_TYPES.filter((t) => t !== "delay").map((t) => [t, { rule: "no_vat" as const }])), vatRatePct: null }), []);
  const all = Object.fromEntries(LINE_TYPES.map((t) => [t, { rule: "country_rate" as const }]));
  assert.deepEqual(unsetParts({ lineRules: all, vatRatePct: null }), ["vatRatePct"]);
  assert.deepEqual(unsetParts({ lineRules: all, vatRatePct: 6 }), []);
  assert.deepEqual(unsetParts({ lineRules: Object.fromEntries(LINE_TYPES.map((t) => [t, { rule: "no_vat" as const }])), vatRatePct: null }), []);
});

test("the screen refuses before any call: on-behalf ON without all three texts, half-written exempt text, bad rates and years", () => {
  assert.equal(settingsIssue(blank()), null);
  assert.match(settingsIssue({ ...blank(), onBehalfOn: true })!, /issued-by-Movera/);
  assert.match(settingsIssue({ ...blank(), onBehalfOn: true, onBehalfText: { sv: "a", fr: "b", en: " " } })!, /issued-by-Movera/);
  assert.equal(settingsIssue({ ...blank(), onBehalfOn: true, onBehalfText: { sv: "a", fr: "b", en: "c" } }), null);
  assert.match(settingsIssue({ ...blank(), exemptText: { sv: "x", fr: "", en: "" } })!, /VAT-exempt/);
  assert.equal(settingsIssue({ ...blank(), exemptText: { sv: "", fr: "", en: "" } }), null);
  assert.ok(settingsIssue({ ...blank(), vatRatePct: 0 }));
  assert.ok(settingsIssue({ ...blank(), vatRatePct: 100 }));
  assert.ok(settingsIssue({ ...blank(), lineRules: { tip: { rule: "other_rate" } } }));
  assert.ok(settingsIssue({ ...blank(), invoiceRetentionYears: 0 }));
  assert.equal(settingsIssue({ ...blank(), vatRatePct: 6, invoiceRetentionYears: 7, lineRules: { tip: { rule: "other_rate", pct: 12 } } }), null);
});

test("the PUT body: version, reason, empty texts as null, a pct only with other_rate", () => {
  const body = settingsBody({ ...blank(), vatRatePct: 6, lineRules: { base: { rule: "country_rate", pct: 9 }, tip: { rule: "other_rate", pct: 12 } }, exemptText: { sv: "", fr: "", en: "" } }, "  Accountant  ");
  assert.equal(body.expectedVersion, 3);
  assert.equal(body.reason, "Accountant");
  assert.equal(body.exemptText, null);
  assert.deepEqual(body.lineRules, { base: { rule: "country_rate" }, tip: { rule: "other_rate", pct: 12 } });
  assert.equal(body.onBehalfOn, false);
});

test("the trip panel: made / can be made / refused with words; never a number shown in advance", () => {
  assert.deepEqual(panelState({ exists: true, number: "MV-000001", creditNotes: 0, invoiceable: true }), { kind: "exists" });
  assert.deepEqual(panelState({ exists: false, creditNotes: 0, invoiceable: true }), { kind: "create" });
  const refused = panelState({ exists: false, creditNotes: 0, invoiceable: false, reason: "invoice_vat_rules_missing", details: ["base"] });
  assert.equal(refused.kind, "blocked");
  assert.ok(refused.kind === "blocked" && refused.text.includes("Settings › Invoices") && refused.details[0] === "base");
  const unknown = panelState({ exists: false, creditNotes: 0, invoiceable: false, reason: "something_new" });
  assert.ok(unknown.kind === "blocked" && unknown.text.startsWith("This trip gets no invoice"));
});

test("download names: the number from Content-Disposition, cleaned; else the fallback", () => {
  assert.equal(fileNameOf('attachment; filename="MV-000001.pdf"', "x.pdf"), "MV-000001.pdf");
  assert.equal(fileNameOf("attachment; filename=../a b.pdf", "x.pdf"), ".._a_b.pdf");
  assert.equal(fileNameOf(null, "x.pdf"), "x.pdf");
});

test("seller details: only what changed is sent, with the version and a reason; contradictions never sent", () => {
  const fleet = { version: 4, address: "Storgatan 1, Stockholm", vatRegistered: true, vatNumber: "SE556036079301", vatRegisteredFrom: "2026-01-01" };
  const form = sellerFormOf(fleet);
  assert.deepEqual(sellerBody(fleet, form), { problem: "Write a reason." });
  assert.deepEqual(sellerBody(fleet, { ...form, reason: "x" }), { problem: "Nothing changed." });
  assert.deepEqual(sellerBody(fleet, { ...form, reason: "Certificate", vatRegisteredFrom: "2025-06-01" }), { body: { expectedVersion: 4, reason: "Certificate", vatRegisteredFrom: "2025-06-01" } });
  assert.deepEqual(sellerBody(fleet, { ...form, reason: "Letter", vat: "no" }), { body: { expectedVersion: 4, reason: "Letter", vatRegistered: false } });
  assert.deepEqual(sellerBody(fleet, { ...form, reason: "x", address: " " }), { problem: "Enter the company address." });
  assert.deepEqual(sellerBody(fleet, { ...form, reason: "x", vat: "unknown" }), { problem: "A VAT answer cannot be taken back here; correct it to Yes or No." });
  const empty = { version: 1 };
  assert.deepEqual(sellerBody(empty, { ...sellerFormOf(empty), reason: "Call", address: "Ny  gatan 2,  Solna", vat: "yes", vatNumber: "SE556036079301" }), { body: { expectedVersion: 1, reason: "Call", address: "Ny gatan 2, Solna", vatRegistered: true, vatNumber: "SE556036079301" } });
  assert.deepEqual(sellerBody(empty, { ...sellerFormOf(empty), reason: "Call", vat: "yes" }), { problem: "Enter the VAT number." });
});

test("Fable fix A1: every one of the 21 line types has a plain name in English, Swedish and French", () => {
  for (const type of LINE_TYPES) {
    const key = invoiceLineLabel(type);
    assert.ok(key, `${type} has no label`);
    const dictionaries: ReadonlyArray<[string, Readonly<Record<string, string>>]> = [["en", en], ["sv", sv], ["fr", fr]];
    for (const [lang, dict] of dictionaries) {
      const word: string | undefined = dict[key!];
      assert.ok(word && word.trim() && word !== type, `${type} has no ${lang} text`);
    }
  }
  assert.equal(invoiceLineLabel("tip"), "Tip");
  assert.equal(invoiceLineLabel("cancel"), "Cancellation fee");
});

test("Fable fix A3: the server's rule — line rules + the VAT rate make invoices possible; the exempt sentence only for sellers not registered", () => {
  const all = Object.fromEntries(LINE_TYPES.map((t) => [t, { rule: "country_rate" as const }]));
  const saved = { ...blank(), vatRatePct: 6, lineRules: all };
  assert.deepEqual(unsetParts(saved), []);
  assert.equal(exemptMissing(saved), true);
  assert.equal(exemptMissing({ exemptText: { sv: "a", fr: "b", en: "c" } }), false);
});

test("step 2G: Approve is locked while the address or the VAT answer is missing (address first), with plain words", () => {
  assert.deepEqual(sellerApproveLock({ addressMissing: true, vatUnknown: true }), ["No address: the company cannot be approved.", "No VAT answer: the company cannot be approved."]);
  assert.deepEqual(sellerApproveLock({ vatUnknown: true }), ["No VAT answer: the company cannot be approved."]);
  assert.deepEqual(sellerApproveLock({ addressMissing: true }), ["No address: the company cannot be approved."]);
  // An older server sends neither flag: nothing locked here (its own rules decide).
  assert.deepEqual(sellerApproveLock({}), []);
  for (const dict of [en, sv, fr]) {
    for (const key of ["No address: the company cannot be approved.", "No VAT answer: the company cannot be approved."]) assert.ok((dict as Record<string, string>)[key], key);
  }
  assert.equal((sv as Record<string, string>)["No VAT answer: the company cannot be approved."], "Inget momssvar: företaget kan inte godkännas.");
});

// B17 (ANSWERS-B 17:45): the invoice status answers receipt_not_ready, soon also in the first minute while the card is
// still being charged. The trip page says that, not "This trip gets no invoice…". Every other reason stays as today.
test("B17: receipt_not_ready on the trip page says the card is not charged yet, in en/sv/fr", () => {
  const SAY = "The card is not charged yet. Try again in a few minutes.";
  const state = panelState({ exists: false, creditNotes: 0, invoiceable: false, reason: "receipt_not_ready" });
  assert.ok(state.kind === "blocked" && state.text === SAY);
  assert.equal((sv as Record<string, string>)[SAY], "Kortet är inte debiterat än. Försök igen om några minuter.");
  assert.equal((fr as Record<string, string>)[SAY], "La carte n'est pas encore débitée. Réessayez dans quelques minutes.");
  const other = panelState({ exists: false, creditNotes: 0, invoiceable: false, reason: "no_invoice_for_trip" });
  assert.ok(other.kind === "blocked" && other.text.startsWith("This trip gets no invoice"), "the other reasons stay");
});
