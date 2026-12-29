/**
 * Pure helpers of the live people area: names, document rows, query strings, error texts and the Agent-like object
 * the shell reads. No React, no fetch: src/live/format.test.ts covers them.
 */
import type { Agent } from "../auth/permissions.ts";
import type { MarketId } from "../markets/markets.ts";
import { ApiError } from "../api/httpClient.ts";
import { CURRENCIES, formatMoney, type CurrencyCode, type Money } from "../domain/money.ts";
import { currentLanguage, tr, trx, type MessageKey } from "../i18n/index.ts";
import { CODE_WORDS, REFUSAL_WORDS } from "./refusalWords.ts";
import { DOCUMENT_TYPES, ONBOARDING_COUNTRIES, REQUIRED_DOCUMENTS } from "./onboardingContract.ts";
import { STEPS_CONTRACT, type StepProblemCode } from "../pricing/commissionSteps.ts";
import type { AdminMe, DocumentStatus, DocumentSummary, Driver, Vehicle } from "./types.ts";
import { isNewFile } from "./newFile.ts";
import { approvalErrorText } from "./secondApproval.ts"; // v0.18.226 P1 step 4 (adminApproval)

/** "Anna Berg", or the first name alone; the id when the server sent no name. */
export function fullName(first: string | undefined, last: string | undefined, fallback = ""): string {
  const name = [first, last].filter((part) => part && part.trim()).join(" ").trim();
  return name || fallback;
}

type LocalName = { en: string; sv: string; fr: string };
type CountryTypes = { names: Map<string, LocalName>; kinds: Map<string, string> };
const COUNTRY_TYPES = new Map<string, CountryTypes>();

/**
 * Contract v0.17.0 (owner item 14): the admin's own document types and new names of a country, read with its onboarding
 * settings, so a type the contract does not know (custom_…) shows its name and kind everywhere in the panel.
 */
export function registerCountryTypes(country: string, doc: { customTypes?: Array<{ id?: string; kind: string; name: LocalName }>; texts?: Record<string, { name?: LocalName }> }): void {
  const entry: CountryTypes = { names: new Map(), kinds: new Map() };
  for (const custom of doc.customTypes ?? []) if (custom.id) { entry.names.set(custom.id, custom.name); entry.kinds.set(custom.id, custom.kind); }
  for (const [type, text] of Object.entries(doc.texts ?? {})) if (text.name) entry.names.set(type, text.name);
  COUNTRY_TYPES.set(country, entry);
}

function registered(type: string, country?: string): { name?: LocalName; kind?: string } {
  const own = country ? COUNTRY_TYPES.get(country) : undefined;
  if (own?.names.has(type) || own?.kinds.has(type)) return { name: own.names.get(type), kind: own.kinds.get(type) };
  if (!type.startsWith("custom_")) return {};
  for (const entry of COUNTRY_TYPES.values()) if (entry.kinds.has(type)) return { name: entry.names.get(type), kind: entry.kinds.get(type) };
  return {};
}

/** The document type's name in the panel's language (contract.json#driverOnboarding.documents.types, or the country's own); the id when unknown. */
export function documentTypeName(type: string, language: string = currentLanguage(), country?: string): string {
  const lang = language === "sv" || language === "fr" ? language : "en";
  // v0.18.3 (R5): the admin's text of that country, else the contract's name in that country, else the type's name.
  const name = registered(type, country).name ?? (country ? DOCUMENT_TYPES[type]?.nameByCountry?.[country] : undefined) ?? DOCUMENT_TYPES[type]?.name;
  if (!name) return type;
  return name[lang] || name.en;
}

/** Whether a type takes an uploaded file (vs the terms acceptance or an admin check). */
export function documentHasFile(type: string): boolean {
  return (registered(type).kind ?? DOCUMENT_TYPES[type]?.kind ?? "file") === "file";
}

/** An admin_check type (the info session, or the admin's own): Movera marks it held (POST …/documents/{type}/check). */
export function isAdminCheck(type: string): boolean {
  return (registered(type).kind ?? DOCUMENT_TYPES[type]?.kind) === "admin_check";
}

/**
 * One document type on a page. v0.18.5 (owner G2-D1 "Keep old until new approved (Recommended)"): `document` is the
 * approved (or current) one; `renewal` is a newer upload waiting for review (or rejected) that renews it.
 */
export type DocumentRow = { type: string; status: DocumentStatus; document: DocumentSummary | null; required: boolean; renewal: DocumentSummary | null };

/** The documents without the renewals (DocumentSummary.renewalOf), so a renewal never hides the approved one. */
export function mainDocuments<T extends { renewalOf?: string | undefined }>(documents: readonly T[] | undefined): T[] {
  return (documents ?? []).filter((document) => !document.renewalOf);
}

/** The renewal waiting for (or refused at) review for this document, if any. */
export function renewalFor<T extends { renewalOf?: string | undefined }>(documents: readonly T[] | undefined, documentId: string | undefined): T | null {
  if (!documentId) return null;
  return (documents ?? []).find((document) => document.renewalOf === documentId) ?? null;
}

/** True when a renewal of this account waits for an admin (the review queue shows the account). */
export function hasRenewalWaiting(documents: readonly { renewalOf?: string | undefined; status: string }[] | undefined): boolean {
  return (documents ?? []).some((document) => Boolean(document.renewalOf) && document.status === "in_review");
}

/**
 * One row per required type (in the contract's order), with status "missing" when nothing was uploaded, then any
 * uploaded document of a type that is not required. The latest document of a type wins when the server sent several;
 * a renewal never replaces the document it renews (it is the row's `renewal`).
 */
export function documentRows(required: readonly string[] | undefined, documents: readonly DocumentSummary[] | undefined): DocumentRow[] {
  const main = mainDocuments(documents);
  const byType = new Map<string, DocumentSummary>();
  for (const document of main) byType.set(document.type, document);
  const rows: DocumentRow[] = [];
  const seen = new Set<string>();
  const row = (type: string, document: DocumentSummary | null, isRequired: boolean): DocumentRow => ({ type, status: document?.status ?? "missing", document, required: isRequired, renewal: renewalFor(documents, document?.documentId) });
  for (const type of required ?? []) {
    if (seen.has(type)) continue;
    seen.add(type);
    rows.push(row(type, byType.get(type) ?? null, true));
  }
  for (const document of main) {
    if (seen.has(document.type)) continue;
    seen.add(document.type);
    rows.push(row(document.type, byType.get(document.type) ?? document, false));
  }
  return rows;
}

/** The person's required documents: the server's list, else the contract's for the country. */
export function requiredFor(driver: Pick<Driver, "requiredDocuments" | "requiredFleetDocuments" | "accountType" | "country">): { person: string[]; company: string[] } {
  const country = driver.country ? REQUIRED_DOCUMENTS[driver.country] : undefined;
  const person = driver.requiredDocuments ?? [...(country?.driver ?? [])];
  const company = driver.accountType === "fleet" ? driver.requiredFleetDocuments ?? [...(country?.fleet ?? [])] : [];
  return { person, company };
}

/**
 * The person's and the company's uploads for the two tables of a fleet account: a company type goes to the company
 * table (unless the person needs it too, like national_id in France), everything else to the person's.
 */
export function splitDocuments(documents: readonly DocumentSummary[], required: { person: readonly string[]; company: readonly string[] }): { person: DocumentSummary[]; company: DocumentSummary[] } {
  const company = new Set(required.company);
  const person = new Set(required.person);
  return {
    person: documents.filter((document) => !company.has(document.type) || person.has(document.type)),
    company: documents.filter((document) => company.has(document.type)),
  };
}

export function requiredForVehicle(vehicle: Pick<Vehicle, "requiredDocuments">, country?: string): string[] {
  if (vehicle.requiredDocuments) return vehicle.requiredDocuments;
  return [...((country && REQUIRED_DOCUMENTS[country]?.vehicle) ?? [])];
}

/** "3/5": approved documents over the required ones (person and, for a fleet account, company). */
export function documentCounts(driver: Pick<Driver, "documents" | "requiredDocuments" | "requiredFleetDocuments" | "accountType" | "country">): { approved: number; required: number } {
  const lists = requiredFor(driver);
  const required = [...new Set([...lists.person, ...lists.company])];
  const approved = required.filter((type) => driver.documents.some((document) => document.type === type && document.status === "approved")).length;
  return { approved, required: required.length };
}

/** "Stockholm län, SE" from the contract's cities; the ids when unknown. */
export function placeLabel(country: string | undefined, cityId: string | undefined): string {
  const city = country ? ONBOARDING_COUNTRIES[country]?.cities.find((item) => item.cityId === cityId) : undefined;
  const cityName = city?.name ?? cityId ?? "";
  return [cityName, country].filter(Boolean).join(", ");
}

/** A query string from the given filters, leaving out empty values; "" when nothing is set. */
export function listQuery(params: Record<string, string | number | null | undefined>): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === null || value === undefined || value === "") continue;
    search.set(key, String(value));
  }
  const text = search.toString();
  return text ? `?${text}` : "";
}

const CATEGORY_NAMES: Record<string, MessageKey> = { economy: "Movera", comfort: "Comfort", premium: "Premium", priority: "Priority", xl: "XL", electric: "Electric", pet: "Pet" };
const RULE_PROBLEMS: Record<string, MessageKey> = {
  category_off: "the category is turned off",
  year_too_old: "the car is too old",
  too_few_seats: "too few seats",
  fuel_not_allowed: "fuel not allowed",
  fuel_required: "the fuel is missing",
  extra_needs_ride: "an extra needs a ride category too",
};

/** v0.18.3 (R2): Vehicle.ruleProblems / 409 vehicle_rules_not_met details ("<category>:<problem>") in the panel's language. */
export function ruleProblemText(detail: string): string {
  const [category = "", problem = ""] = detail.includes(":") ? detail.split(":", 2) : ["", detail];
  const what = RULE_PROBLEMS[problem] ? tr(RULE_PROBLEMS[problem]) : problem;
  if (!category) return what;
  const name = category === "car" ? tr("Car") : category === "child_seat" ? tr("Child seat") : (CATEGORY_NAMES[category] ? tr(CATEGORY_NAMES[category]) : category);
  return `${name}: ${what}`;
}

/** The server's refusal in words: details ["holder:<first name>"] names who has it, ["holder"] has no name, ["ended"] = closed without me. */
export function heldRefusalText(failure: ApiError): string {
  const holder = failure.details.find((one) => one === "holder" || one.startsWith("holder:"));
  if (holder) return holder.length > "holder:".length ? tr("{0} is on it", [adminLabel(holder.slice("holder:".length))]) : tr("Another admin works on this ticket.");
  return tr(failure.details.includes("ended") ? "Ticket: closed" : "You cannot see this.");
}

/** The text a screen shows for a failed call: plain for the known cases, with the request id for the unexpected ones. */
export function errorText(error: unknown): string {
  if (!(error instanceof ApiError)) return error instanceof Error && error.message ? trx(error.message) : tr("Something failed.");
  // v0.18.5 (G1-B2): e.g. Content › Legal of a country with none of the admin's zones, or a trip of another zone.
  if (error.status === 403 && error.reason === "zone_out_of_scope") return tr("This is outside your zones.");
  // v0.18.226 P1 step 4 (contract.json#adminApproval.errorTexts): over the limit says what to do, never "Your role…".
  const approval = approvalErrorText(error); if (approval) return approval;
  // A conversation a colleague has (server support/access.ts), e.g. "New message" to that person: who has it.
  if (error.reason === "ticket_held_by_other") return heldRefusalText(error);
  // L-ADMIN-ENGLISH-REFUSAL: the reason's own words, also under a 403 (they say more than "Your role…").
  const words = error.reason ? (REFUSAL_WORDS as Partial<Record<string, MessageKey>>)[error.reason] : undefined;
  if (words) return tr(words);
  if (error.status === 403) return tr("Your role cannot do that.");
  if (error.status === 401) return tr("Sign in again.");
  // R4 + R5: a review refused because the driver sent a new file (live/newFile.ts); nobody else changed the record.
  if (isNewFile(error)) return tr("The driver sent a new file after you opened this one. Open the new file, then approve.");
  if (error.status === 409 && error.code === "version_mismatch") return tr("Someone else changed this record. It was reloaded; check it and try again.");
  // v0.18.3 (R2): approving a car that breaks the country's car rules.
  if (error.reason === "vehicle_rules_not_met") return tr("The car does not meet the country's car rules: {0}.", [error.details.map(ruleProblemText).join(", ") || "—"]);
  // J5b (contract v0.18.86, contract.json#commissionSteps.validation): the problem's text at the step it names.
  if (error.reason === "commission_steps_invalid") return commissionStepsErrorText(error.details);
  // v0.18.226 step 2G (contract.json#sellerDetails.approval): a new company approval needs the address and the VAT answer.
  if (error.reason === "fleet_address_missing") return tr("No address: the company cannot be approved.");
  if (error.reason === "fleet_vat_missing") return tr("No VAT answer: the company cannot be approved.");
  // v0.18.3 (R9): the issue date of a document cannot be in the future.
  if (error.reason === "issued_in_future") return tr("The issue date cannot be in the future.");
  // v0.18.0 (owner 2026-10-29, live audit): car details, the car's driver, categories and the bank review.
  if (error.reason === "category_not_allowed") return tr("The car does not fit that category: {0}.", [error.details.join(", ") || "—"]);
  // v0.18.19 Book later (live test MED 7): the server's reasons in the panel's language.
  if (error.reason === "driver_not_available") return tr("The driver cannot take a ride now (offline or no position). For a ride hours ahead you can still give it.");
  if (error.reason === "driver_on_trip") return tr("The driver is on a trip now.");
  // v0.18.149 (contract.json#adminSessions): a driver on a trip is signed out only after the trip ends.
  if (error.reason === "sign_out_on_trip") return tr("The driver is on a trip. Sign the driver out after the trip ends.");
  if (error.reason === "session_not_found") return tr("This phone is already signed out. The list was reloaded.");
  // v0.18.26 (owner 2026-11-04 "Yes, respect it"): his Ride preferences switch this ride type off.
  if (error.reason === "category_switched_off") return tr("This driver switched this ride type off in their ride preferences.");
  if (error.reason === "no_show_too_early") return tr("A booked ride can be marked a no-show only after its pickup time and the waiting time.");
  if (error.reason === "no_free_driver") return tr("None of these drivers can take the ride now.");
  if (error.reason === "currency_mismatch") return tr("The amount must be in the ride's currency.");
  // v0.18.82 S5 J6a (contract.json#moneyBase.adminFare): the adjust field is the driver's pay, limited per country.
  if (error.reason === "fare_is_driver_pay") return tr("Type the driver's pay. The rider's price cannot be changed.");
  if (error.reason === "driver_pay_above_max") return tr("The change to the driver's pay is above this country's limit (Pricing › Tips & limits).");
  if (error.reason === "driver_pay_below_zero") return tr("The driver's pay cannot go below 0.");
  // v0.18.209 (contract.json#moveraCredit.weeklyCap.error, .pairs.report): the weekly limit and the pair report's period.
  if (error.reason === "invalid_credit_cap") return tr("The server refused the weekly limit: it must be in the country's currency and inside the allowed range.");
  if (error.reason === "invalid_period") return tr("The period is not valid: From must be before To, and at most 26 weeks.");
  if (error.reason === "plate_taken") return tr("Another car already has this plate.");
  if (error.reason === "driver_not_in_fleet") return tr("That driver is not in the car's fleet.");
  if (error.reason === "vehicle_not_approved") return tr("The car is not approved yet.");
  if (error.reason === "vehicle_documents_not_approved") return tr("The car's documents are not approved yet.");
  if (error.reason === "vehicle_in_use") return tr("The car is in use by another driver.");
  if (error.reason === "driver_online") return tr("The driver is online. Try again when the driver is offline.");
  if (error.reason === "no_vehicle") return tr("The driver has no car, so no category can be set.");
  if (error.reason === "bank_not_uploaded") return tr("The driver has not uploaded bank details yet.");
  // The check of a driver's bank (live/bankCheck.ts).
  if (error.reason === "bank_statement_not_clear") return tr("The bank statement is not marked clear yet.");
  if (error.reason === "bank_details_missing") return tr("Missing bank details");
  if (error.reason === "bank_changed") return tr("The driver changed the bank or the statement. Check again.");
  if (error.reason === "bank_already_decided") return tr("This bank is already approved or rejected.");
  if (error.reason === "bank_storage_unavailable") return tr("The bank details cannot be read on the server now.");
  if (error.reason === "bank_not_approved") return tr("The bank is not approved. This payout cannot be paid yet.");
  // v0.18.76 G30 (owner Q6, contract.json#emailVerified.texts.approvalRefused): the country needs a verified e-mail before approval.
  if (error.reason === "email_not_verified") return tr("The driver's e-mail is not verified yet.");
  // v0.18.159 (contract.json#fleetNeedsCar.refusal): a fleet with no car is never approved while the country's setting is on.
  if (error.reason === "fleet_has_no_car") return tr("Approve is locked until the owner adds at least 1 car.");
  // v0.18.5 (owner G2-D5.7 "Reason always (Recommended)"): every rejection or block says why.
  if (error.reason === "note_required") return tr("Write why: the driver sees the reason.");
  // v0.18.5 (owner G2-D5.8): an end date more than 15 years ahead (contract documentExpiry.texts.expiry_too_far).
  if (error.reason === "expiry_too_far") return tr("Check the end date");
  // v0.18.5 (owner G2-D5.3): a car is approved with at least one ride category given by the admin.
  if (error.reason === "categories_required") return tr("Give the car at least one ride category.");
  // v0.17.0 (owner item 1): approving a document that expires needs its date.
  if (error.status === 400 && error.reason === "expiry_required") return tr("This document expires: type the expiry date from the document (after today).");
  if (error.status === 400 && error.reason === "expiry_in_past") return tr("The expiry date must be after today.");
  // v0.18.226 (contract.json#documentNumbers): the licence number typed and the "matches the document" tick at Approve.
  if (error.reason === "licence_number_required") return tr("Type the licence number from the document to approve it.");
  if (error.reason === "invalid_licence_number") return tr("The licence number is not valid: 1 to 30 letters, digits, spaces or hyphens.");
  if (error.reason === "org_number_confirm_required") return tr("Tick that the org number matches the document.");
  if (error.reason === "org_number_changed") return tr("The org number changed since the page was loaded. Check it again.");
  // P1d-2 (owner 2026-12-17): the typed plate, the VAT answer and the address at Approve; P1b's seller-details refusals passed on.
  if (error.reason === "plate_required") return tr("Type the plate from the document to approve it.");
  if (error.reason === "plate_mismatch") return tr("The plate typed is not the car's plate. Check the document and the car's details.");
  if (error.reason === "vat_required") return tr("Answer whether the company is VAT registered, as on the document.");
  if (error.reason === "address_required") return tr("Type the company address from the document.");
  if (error.reason === "field_not_for_type") return tr("This document does not take that number. Reload the page and try again.");
  if (error.reason === "invalid_vat_number") return tr("The VAT number is not valid.");
  if (error.reason === "vat_org_mismatch") return tr("The VAT number does not belong to this company's org number.");
  if (error.reason === "vat_number_required") return tr("Enter the VAT number.");
  if (error.reason === "vat_number_without_registration") return tr("A company that is not VAT registered has no VAT number.");
  if (error.reason === "fleet_address_required") return tr("Enter the company address.");
  if (error.reason === "org_number_missing") return tr("The company has no org number stored. Have it added first.");
  if (error.reason === "plate_missing") return tr("The car has no plate stored. Have it added first.");
  if (error.reason === "no_company") return tr("This account has no company yet, so the licence number cannot be stored. Approve the company first.");
  if (error.reason === "vehicle_not_found") return tr("The car was not found.");
  // v0.18.8 (G6): Reverse no-show and Waive the fee.
  if (error.reason === "not_a_no_show") return tr("This trip is not a no-show.");
  if (error.reason === "fee_on_running_trip") return tr("The fee is part of a ride going on now. Try again when that ride has ended.");
  // S5 J9 (v0.18.84 debtModel; fee_on_running_trip above stays for an older server, Rule 21).
  if (error.reason === "driver_owes_movera") return tr("This driver owes Movera {0} (limit {1}), so they get no cash trips. Give the ride to another driver.", [detailMoney(error.details, "owed"), detailMoney(error.details, "limit")]);
  if (error.reason === "rider_debt_above_max") return tr("The rider owes {0} from earlier trips (max {1}): trips paid in the car are paused until it is paid.", [detailMoney(error.details, "debt"), detailMoney(error.details, "max")]);
  if (error.reason === "owed_changed") return tr("What the driver owes changed. It was reloaded; check it and try again.");
  if (error.reason === "paid_above_owed") return tr("That is more than the driver owes Movera.");
  if (error.reason === "owes_limit_needs_amount") return tr("Set an amount above 0 to switch the driver owes-limit on.");
  // v0.18.139 driverPayRequest.setting: the monthly pay request's three refusals.
  if (error.reason === "pay_request_needs_link") return tr("Set the payment link to switch the monthly pay request on.");
  if (error.reason === "pay_request_needs_amount") return tr("Set the smallest amount to ask for to switch the monthly pay request on.");
  if (error.reason === "pay_request_invalid") return tr("The monthly pay request is not valid: the day must be 1 to 28 and the payment link must start with https://.");
  if (error.reason === "pin_not_now") return tr("The PIN can only be checked while the driver is at the pickup.");
  if (error.reason === "pin_blocked") return tr("Too many wrong codes: the PIN is blocked until an admin unlocks it.");
  if (error.reason === "reason_required") return tr("Write a reason.");
  // Rule 0 (auditor 2026-12-22; words Fable 3): refusals that were shown in the server's English.
  if (error.reason === "payout_goes_to_company") return tr("This driver drives for a fleet: the payout goes to the fleet, not to the driver.");
  if (error.reason === "refund_too_large") return tr("That is more than is left to refund on this ride.");
  // Fable security H1 (contract.json#cardPayments.transferRefused): a payout Stripe pays by card transfer, not refused.
  // Fable H1 re-check (contract.json#cardPayments.errorTexts.card_job_running): nothing was closed; press again later.
  if (error.status === 409 && error.reason === "card_job_running") return tr("Card payouts are being sent right now. Try again in a minute.");
  // Fleet stop (server #444): a driver who left a fleet with money earned there.
  if (error.reason === "nothing_for_company") return tr("Nothing in this period was earned in the fleet: it was earned before the driver joined or after the driver left. It is the driver's own money and is paid when the pause is released.");
  if (error.reason === "holds_own_money") return tr("This payout also holds money the driver earned outside the fleet, before joining or after leaving. That part is the driver's own, so the payout cannot be closed as paid to the fleet.");
  if (error.status === 409 && error.reason === "paid_by_card_transfer") return tr("This payout is paid by card transfer and cannot be marked paid by hand.");
  // Driver payouts (Fable 2 follow-up D): the same type, amount, reason and trip is already waiting for the next payout.
  if (error.status === 409 && error.reason === "duplicate_adjustment") return tr("This adjustment is already saved and waiting for the next payout (same type, amount, reason and trip). Nothing new was saved.");
  // v0.18.29 A2 (fix job 0) (contract.json#walletCredit): Add money to wallet.
  if (error.reason === "wallet_credit_too_large") return tr("That is more than one credit may be in this country (Trip settings).");
  if (error.reason === "wallet_currency_mismatch") return tr("The amount must be in the rider's currency.");
  if (error.reason === "rider_country_unknown") return tr("The rider's country is not known yet: money can be added after the first ride.");
  if (error.status === 409 && error.reason === "on_trip") return tr("The driver is on a trip. Try again when the trip has ended.");
  if (error.status === 409 && error.reason === "invitation_expired") return tr("This invitation has expired.");
  if (error.status === 409 && error.reason === "invitation_closed") return tr("This invitation was already answered or withdrawn.");
  if (error.status === 409 && error.reason === "driver_not_signed_up") return tr("That number has no account yet. Accept is possible once it signs up.");
  if (error.status === 409 && error.reason === "already_in_fleet") return tr("The driver is already in a fleet.");
  // v0.18.109 (BQ-FLEETCUR, owner 2026-11-15): a fleet works in one country; accepting a driver of another country is refused.
  if (error.status === 409 && error.reason === "fleet_other_country") return tr("This driver works in another country. A fleet works in one country only.");
  // L-INVITE-GONE-HINT (server 2109321a): the driver joined another fleet after the invitation was sent.
  if (error.status === 409 && error.reason === "joined_other_fleet_since") return tr("This invitation can no longer be accepted: the driver joined another fleet after it was sent. Cancel the old invitation first, then the fleet's owner must invite the driver again.");
  // Server #465: an invitation saved unlinked because the driver could not join when it was sent (admins only).
  if (error.status === 409 && error.reason === "invitation_not_linked") return tr("This invitation can no longer be accepted: it was sent when the driver could not join this fleet. Cancel the old invitation first, then the fleet's owner must invite the driver again.");
  if (error.status === 404 && error.reason === "invitation_not_found") return tr("This invitation is no longer on the fleet.");
  if (error.status === 429) return error.retryAfterSeconds ? tr("Too many attempts. Wait {0} s.", [error.retryAfterSeconds]) : tr("Too many attempts. Wait.");
  if (error.status === 0) return trx(error.message);
  // A refusal nobody wrote words for, in a Swedish or French panel: one sentence of the panel first, then the server's own
  // English one, as sent: it often holds the amount or the rule (Fable 1, Fable 3 and the auditor, 2026-12-22).
  if (error.serverMessage && currentLanguage() !== "en") {
    const sentence = tr(CODE_WORDS[error.code] ?? "Something failed.");
    const said = error.message.trim() ? `${sentence} "${error.message.trim()}"` : sentence;
    return error.requestId ? `${said} (${tr("request {0}", [error.requestId])})` : said;
  }
  const unexpected = error.status >= 500 || error.code === "internal" || error.code === "unavailable";
  if (unexpected && error.requestId) return `${trx(error.message)} (${tr("request {0}", [error.requestId])})`;
  return trx(error.message);
}

/** The sign-in screen's message: one text for every wrong credential, the wait for a lock, the server's text otherwise. */
export function signInErrorText(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.status === 401) return tr("Wrong e-mail or password.");
    if (error.status === 429) return error.retryAfterSeconds ? tr("Too many attempts. Wait {0} s.", [error.retryAfterSeconds]) : tr("Too many attempts. Wait.");
  }
  return errorText(error);
}

const MARKETS: readonly MarketId[] = ["SE", "FR", "TN"];

/**
 * v0.18.18 (owner 2026-11-03 "Real name from Team"): the name the admin shows for an admin: the first name set in
 * Team, else "Admin". An e-mail is never shown as a name.
 */
export function adminLabel(name: string | null | undefined): string {
  const clean = (name ?? "").trim();
  return clean && !clean.includes("@") ? clean : tr("Admin");
}

/** The Agent the shell, the menu and the language picker read, built from the server's AdminMe (adminId = id). */
export function agentFromAdmin(admin: AdminMe): Agent {
  const countries = admin.scope.countries?.filter((code): code is MarketId => (MARKETS as readonly string[]).includes(code));
  const language = admin.language === "en" || admin.language === "fr" || admin.language === "sv" ? admin.language : undefined;
  return {
    id: admin.adminId,
    email: admin.email,
    name: adminLabel(admin.firstName),
    password: "",
    code: "",
    role: admin.role,
    active: true,
    presence: "online",
    scope: {
      zones: admin.scope.zones === "all" ? "all" : [...admin.scope.zones],
      market: "SE-STO",
      ...(countries && countries.length ? { countries } : {}),
      ...(admin.scope.fleetPartnerId ? { fleetPartnerId: admin.scope.fleetPartnerId } : {}),
    },
    ...(language ? { language } : {}),
  };
}

/** Whether the signed-in admin holds a permission: the server's expanded list, never the panel's role tables. */
export function adminCan(admin: Pick<AdminMe, "permissions"> | null | undefined, permission: string): boolean {
  return Boolean(admin?.permissions.includes(permission));
}

/** The server base of the live mode: "" (same origin) for VITE_ADMIN_API=http, else the URL without its trailing slash. */
export function liveBaseUrl(value: string | undefined): string {
  if (!value || value === "http") return "";
  return value.replace(/\/$/, "");
}

/** A YYYY-MM-DD or ISO timestamp as a date in the panel's language; "" when missing. */
/** A timestamp with its time of day ("25 Oct 2026, 08:01"), for timelines. */
export function shortDateTime(value: string, locale: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short", hourCycle: "h23" }).format(date);
}

export function shortDate(value: string | undefined, locale: string): string {
  if (!value) return "";
  const date = new Date(value.length === 10 ? `${value}T00:00:00Z` : value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeZone: value.length === 10 ? "UTC" : undefined }).format(date);
}

/** True when the document can be shown in the browser (jpeg, png, pdf); HEIC is offered as a download instead. */
export function viewableMediaType(mediaType: string): "image" | "pdf" | "download" {
  if (mediaType.startsWith("image/heic") || mediaType.startsWith("image/heif")) return "download";
  if (mediaType.startsWith("image/")) return "image";
  if (mediaType === "application/pdf") return "pdf";
  return "download";
}

/** Money from the server in the currency's own format ("520,00 kr"); an unknown currency as "520.00 XYZ". */
/** S5 J9: the money in a refusal's details ("owed:180000 TND" → "180,000 DT"); "—" when it is not there. */
export function detailMoney(details: readonly string[], key: string): string {
  const found = details.map((line) => /^([a-z_]+):(-?\d+) ([A-Z]{3})$/.exec(line)).find((match) => match?.[1] === key);
  return found ? liveMoney({ amountMinor: Number(found[2]), currency: found[3]! }) : "—";
}

export function liveMoney(value: { amountMinor: number; currency: string } | null | undefined): string {
  if (!value) return "—";
  if (value.currency in CURRENCIES) return formatMoney(value as Money);
  return `${(value.amountMinor / 100).toFixed(2)} ${value.currency}`;
}

/**
 * The amount an admin types ("120,50" or "120.50") in minor units of the currency; null when it is not a number with at
 * most the currency's decimals.
 */
export function parseMinor(text: string, currency: string): number | null {
  const exponent = currency in CURRENCIES ? CURRENCIES[currency as CurrencyCode].exponent : 2;
  const clean = text.trim().replace(/\s/g, "").replace(",", ".");
  if (!/^\d+(\.\d+)?$/.test(clean)) return null;
  const [whole, frac = ""] = clean.split(".");
  if (frac.length > exponent) return null;
  return Number(whole) * 10 ** exponent + Number(frac.padEnd(exponent, "0") || "0");
}

/** The trip's timeline from the projection's own timestamps, oldest first. */
export function tripTimeline(trip: { createdAt: string; scheduledAt?: string; acceptedAt?: string; updatedAt: string; cancellation?: { at: string } }): { label: "Created" | "Scheduled for" | "Driver accepted" | "Cancelled" | "Last change"; at: string }[] {
  const rows: { label: "Created" | "Scheduled for" | "Driver accepted" | "Cancelled" | "Last change"; at: string }[] = [{ label: "Created", at: trip.createdAt }];
  if (trip.scheduledAt) rows.push({ label: "Scheduled for", at: trip.scheduledAt });
  if (trip.acceptedAt) rows.push({ label: "Driver accepted", at: trip.acceptedAt });
  if (trip.cancellation) rows.push({ label: "Cancelled", at: trip.cancellation.at });
  if (!trip.cancellation || trip.cancellation.at !== trip.updatedAt) rows.push({ label: "Last change", at: trip.updatedAt });
  return rows.sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
}

/** contract.json#fareLines codes in the admin's words (sv/fr/en through the dictionary). */
export const FARE_LINE_LABEL = {
  base: "Base fare",
  distance: "Distance",
  time: "Time",
  stops: "Extra stops",
  waiting: "Waiting at pickup",
  pickup_fee: "Pickup fee",
  surge: "Surge",
  discount: "Discount",
  cancel_fee: "Cancel fee",
  app_fee: "App fee",
  minimum_adjust: "Raised to the minimum",
  maximum_adjust: "Lowered to the maximum",
  stop_waiting: "Waiting at stops",
  extras: "Extras",
  airport: "Airport fee",
  reservation_fee: "Reservation fee",
  fixed_route: "Fixed route price",
  rounding: "Rounding",
  outstanding_fee: "Unpaid fee from an earlier trip",
  rider_raise: "Rider raised the price",
  pickup_pay: "Driver pickup pay · paid by Movera",
  driver_bonus: "Money added for the driver (paid by Movera)",
} as const;

export function fareLineLabel(code: string): string {
  const label = (FARE_LINE_LABEL as Record<string, (typeof FARE_LINE_LABEL)[keyof typeof FARE_LINE_LABEL]>)[code];
  return label ? tr(label) : code;
}

const ROW_HEALTH: Record<string, string> = { approved: "valid", in_review: "review", expired: "invalid", rejected: "invalid", missing: "invalid" };

/**
 * The health of one live document row: an approved document whose end date is within the warning days is "expiring"
 * (owner G2 R10: the driver page's expiring list comes from the server's dates, not the demo).
 */
export function liveRowHealth(row: { status: string; document: { expiresAt?: string } | null }, nowMs: number, warnDays: number): string {
  const base = ROW_HEALTH[row.status] ?? "invalid";
  const end = row.document?.expiresAt ? Date.parse(row.document.expiresAt) : NaN;
  if (base !== "valid" || !Number.isFinite(end)) return base;
  if (end < nowMs) return "invalid";
  return end - nowMs <= warnDays * 86_400_000 ? "expiring" : "valid";
}

/* ---------------------------------------------------------------- audit lines written by the server itself (v0.18.4) */

/** Server-written audit actions with a readable name (G3-R1: contract.json#driverHome.setOffline.auditAction). */
/** Page audit 2026-11-01: the server's audit actions as words (fr/sv/en), never the raw key. */
const AUDIT_ACTIONS: Record<string, MessageKey> = {
  "driver.auto_offline": "Set offline automatically",
  "bank_details.approve": "Bank approved", "bank_details.reject": "Bank refused", "bank_details.view": "Full bank number shown", "bank_details.reveal": "Full bank number shown", "bank_details.save_refused": "Bank save refused",
  "category.archive": "Car type archived", "category.create": "Car type added", "category.edit": "Car type changed", "category.restore": "Car type restored",
  "config.draft": "Settings draft saved", "config.publish": "Settings published", "config.use_standard": "Zone set back to the standard",
  "content.publish": "Texts published", "content.rollback": "Texts rolled back", "legal.publish": "Legal text published",
  "dispatch.control": "Pause a zone or switch its mode",
  "dispatch.event.create": "Event added", "dispatch.event.delete": "Event removed", "dispatch.event.update": "Event changed",
  "dispatch.group.create": "Driver group added", "dispatch.group.delete": "Driver group removed", "dispatch.group.update": "Driver group changed",
  "dispatch.preset.create": "Preset added", "dispatch.preset.delete": "Preset removed", "dispatch.preset.update": "Preset changed",
  "dispatch.radar_rule.create": "Radar rule added", "dispatch.radar_rule.delete": "Radar rule removed", "dispatch.radar_rule.update": "Radar rule changed",
  "dispatch.radar_zone.create": "Radar zone added", "dispatch.radar_zone.delete": "Radar zone removed", "dispatch.radar_zone.update": "Radar zone changed",
  "document.check": "Document checked", "document.file": "Document opened", "document.review": "Document reviewed",
  "driver.categories": "Driver car types changed", "driver.status": "Driver status changed", "rider.status": "Rider status changed",
  "fleet.code": "Fleet code changed", "fleet.remove_driver": "Driver removed from fleet", "fleet.review": "Fleet reviewed",
  "incident.open": "Incident opened", "incident.resolve": "Incident solved",
  "payout.create": "Payout made", "payout.paid": "Payout marked paid", "refund.paid": "Refund paid", "refund.given_back": "Failed card refund marked as given back",
  "rating.hide": "Review hidden", "rating.restore": "Review shown again",
  "support.reply": "Support answered", "ticket.reply": "Ticket answered",
  "surge.end": "Surge ended", "surge.schedule": "Surge planned",
  "trip.adjust": "Trip adjusted (driver pay, waiting or fee)", "trip.assign": "Driver assigned", "trip.cancel": "Trip cancelled", "trip.complete": "Trip completed",
  "trip.driver_bonus": "Driver bonus added to trip", "trip.no_show": "No-show recorded", "trip.pin_unlock": "Pickup PIN unlocked",
  "trip.flag": "Trip flagged", "trip.unflag": "Flag removed", "trip.note": "Note added", "trip.case": "Case opened",
  "trip.reveal_contact": "Phone number shown", "trip.receipt_resend": "Receipt sent again", "trip.driver_pay": "Driver pay changed",
  "trip.radar_group": "Trip sent to a driver group", "trip.radar_zone_stop": "Radar zone stopped for trip", "trip.reassign": "Driver changed",
  "trip.refund": "Trip refunded", "trip.reverse_no_show": "No-show undone",
  "vehicle.link_driver": "Vehicle linked to driver", "vehicle.review": "Vehicle reviewed", "vehicle.update": "Vehicle changed",
  "zone.create": "Zone added", "zone.update": "Zone changed",
};

/** Words for the fields of an audit detail; other fields are split into plain words. */
const AUDIT_FIELDS: Record<string, MessageKey> = {
  note: "Note", total: "Total", status: "Status", reason: "Reason", sentTo: "Sent to", amountMinor: "Amount", name: "Name",
  version: "Version", zoneId: "Zone", driverId: "Driver", riderId: "Rider", tripId: "Trip", minutes: "Minutes", country: "Country",
};

/**
 * Page audit 2026-11-01: an audit "before/after" that is JSON reads as "Note: …, Total: 200" instead of raw JSON.
 * Text that is not a JSON object is returned as it is.
 */
export function auditValueText(raw: string): string {
  const text = (raw ?? "").trim();
  if (!text.startsWith("{")) return raw;
  let value: unknown;
  try { value = JSON.parse(text); } catch { return raw; }
  if (!value || typeof value !== "object" || Array.isArray(value)) return raw;
  const parts = Object.entries(value as Record<string, unknown>).filter(([, item]) => item !== null && item !== undefined && item !== "").map(([key, item]) => {
    const label = AUDIT_FIELDS[key] ? tr(AUDIT_FIELDS[key]) : key.replace(/_/g, " ").replace(/([a-z])([A-Z])/g, (_, a: string, b: string) => `${a} ${b}`).toLowerCase();
    const shown = typeof item === "object" ? (Array.isArray(item) ? item.map(String).join(", ") : Object.keys(item as object).length + "") : String(item);
    return `${label}: ${shown}`;
  });
  return parts.length ? parts.join(" · ") : "—";
}

/** The audit action in the panel's language; actions without a text keep their command name. */
export function auditActionText(action: string): string {
  const key = AUDIT_ACTIONS[action];
  if (key) return tr(key);
  // A change that waits for a second admin is logged as "<action>.requested".
  const asked = action.endsWith(".requested") ? AUDIT_ACTIONS[action.slice(0, -".requested".length)] : undefined;
  return asked ? tr("{0} (waiting for a second admin)", [tr(asked)]) : action;
}

/** G7 live fix 3: the audit row's result in words ("committed" read as a code in the SV panel). */
export function auditResultText(result: string): string {
  if (result === "committed") return tr("Done");
  if (result === "pending_approval") return tr("Waiting for approval");
  return result;
}

/** A long server id shortened for a table cell ("trp_01JXYZ…~srv_…" → "trp_01…ABC123"); short ids stay as they are. */
export function shortId(id: string): string {
  const head = (id ?? "").split("~")[0];
  return head.length <= 12 ? head : `${head.slice(0, 4)}…${head.slice(-6)}`;
}

/** "system" (no admin, admin_id null on the server) reads as Movera itself. */
export function auditActorText(actorId: string): string {
  return !actorId || actorId === "system" ? tr("Movera (automatic)") : actorId;
}

/**
 * G7 live fix 2/3: who did it, by the admin's name from the team list. Without a name (or a "name" that is an e-mail
 * address) it reads "Admin" and a short id; an e-mail address is never shown.
 */
export function auditActorName(actorId: string, agents: readonly { id: string; name: string }[]): string {
  if (!actorId || actorId === "system") return auditActorText(actorId);
  const name = agents.find((item) => item.id === actorId)?.name?.trim();
  // v0.18.18: "Admin" is the placeholder for an admin without a first name, not a name.
  if (name && !name.includes("@") && name !== tr("Admin")) return name;
  return actorId.includes("@") ? tr("Admin") : tr("Admin {0}", [shortId(actorId)]);
}

/**
 * J5b: 400 commission_steps_invalid details ["step:<index from 0>", "problem:<code>"] ("step:" left out for not_a_list
 * and too_many_steps) → the contract's text in the panel's language, with the step counted from 1.
 */
export function commissionStepsErrorText(details: readonly string[]): string {
  const value = (prefix: string) => details.find((item) => item.startsWith(prefix))?.slice(prefix.length);
  const problem = value("problem:") as StepProblemCode | undefined;
  const english = problem && STEPS_CONTRACT.texts.errors[problem] ? STEPS_CONTRACT.texts.errors[problem].en : null;
  if (!english) return tr("Something failed.");
  const text = tr(english as MessageKey, { max: STEPS_CONTRACT.validation.maxSteps });
  const step = Number(value("step:"));
  return value("step:") !== undefined && Number.isInteger(step) ? `${tr("Commission steps")} (${step + 1}): ${text}` : text;
}
