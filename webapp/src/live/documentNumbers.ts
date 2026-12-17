import contract from "../../../contracts/contract.json" with { type: "json" };
import { ApiError } from "../api/httpClient.ts";
import type { MessageKey } from "../i18n/index.ts";

/**
 * v0.18.226 (contract.json#documentNumbers, P1d, owner 2026-12-16 / 2026-12-17): the numbers an invoice prints are
 * confirmed when a document is approved. A licence document (taxi_traffic_permit, vtc_register_certificate) needs the
 * licence number typed by the admin; a company registration needs the tick "matches the document" for the org number the
 * company typed (the value comes only from GET /admin/document-numbers) and the address; a car registration needs the
 * plate TYPED (the stored plate is never shown); the VAT document (SE tax_settings, FR company_registration) needs the
 * VAT answer ja / nej and, for ja, the number. Which type takes what: contract.json#documentNumbers.fields. An older
 * server (no such route) keeps today's dialog.
 */

export type NumberField = "licenceNumber" | "orgNumber" | "plate" | "vat" | "address";
export type NumberCheck = {
  documentId: string;
  documentType: string;
  documentStatus: string;
  field: NumberField;
  state: "confirmed" | "not_confirmed" | "approved_before" | "missing" | "recorded";
  value?: string;
  confirmedAt?: string;
  fleetId?: string;
  vehicleId?: string;
};
/** loading → wait; off → an older server without the routes (today's dialog); failed → Approve of these types is blocked. */
export type ChecksState = { kind: "loading" } | { kind: "off" } | { kind: "failed"; error: unknown } | { kind: "ready"; items: NumberCheck[] };
/** What the admin typed / chose in the Approve dialog. vat: "unset" until ja / nej is chosen. */
export type NumbersInput = { licenceNumber: string; ticked: boolean; plate: string; vat: "unset" | "yes" | "no"; vatNumber: string; address: string };
export const EMPTY_NUMBERS: NumbersInput = { licenceNumber: "", ticked: false, plate: "", vat: "unset", vatNumber: "", address: "" };

const FIELD_MAP = (contract as unknown as { documentNumbers: { fields: Record<string, Record<string, NumberField[]> | string> } }).documentNumbers.fields;
const ORDER: NumberField[] = ["licenceNumber", "orgNumber", "plate", "address", "vat"];

/** Every field a type can take in any country (contract.json#documentNumbers.fields), in the dialog's order. */
export function fieldsOfType(type: string): NumberField[] {
  const by = FIELD_MAP[type];
  if (by === undefined || typeof by === "string") return [];
  const all = new Set(Object.values(by).flat());
  return ORDER.filter((field) => all.has(field));
}

/** The first number field of a type (the row line and the to-do list), or null. */
export function numberFieldFor(type: string): NumberField | null {
  return fieldsOfType(type)[0] ?? null;
}

/**
 * The fields the Approve dialog asks for this document: the contract map's, narrowed by the server's checks — the VAT
 * answer and the address only when the server lists them for this document (its country and its company; an older
 * server lists none, so nothing new is asked). The licence number, the org tick and the plate are asked whenever the
 * checks answer (the tick then needs its value).
 */
export function fieldsFor(type: string, checks: ChecksState, documentId?: string): NumberField[] {
  if (checks.kind === "off") return [];
  const all = fieldsOfType(type);
  if (checks.kind !== "ready") return all;
  const listed = new Set(checks.items.filter((c) => (documentId ? c.documentId === documentId : c.documentType === type)).map((c) => c.field));
  return all.filter((field) => (field === "vat" || field === "address" ? listed.has(field) : true));
}

/** An older server answers 404 operation_not_enabled for a route it does not serve. */
export function checksFromError(error: unknown): ChecksState {
  if (error instanceof ApiError && error.status === 404 && error.reason === "operation_not_enabled") return { kind: "off" };
  return { kind: "failed", error };
}

/** The check of one document and field (by id), else the first of its type. */
export function checkFor(checks: ChecksState, type: string, documentId?: string, field?: NumberField): NumberCheck | undefined {
  if (checks.kind !== "ready") return undefined;
  const fits = (c: NumberCheck) => field === undefined || c.field === field;
  return (documentId ? checks.items.find((c) => c.documentId === documentId && fits(c)) : undefined) ?? checks.items.find((c) => c.documentType === type && fits(c));
}

/** Every check of one document, in the dialog's order (the row's lines). */
export function checksOf(checks: ChecksState, documentId: string | undefined): NumberCheck[] {
  if (checks.kind !== "ready" || !documentId) return [];
  return checks.items.filter((c) => c.documentId === documentId).sort((a, b) => ORDER.indexOf(a.field) - ORDER.indexOf(b.field));
}

const filled = (text: string) => text.trim() !== "";

/** True while Approve of `type` must stay disabled (the other blocks of the dialog stay its own). */
export function approveBlocked(type: string, checks: ChecksState, input: NumbersInput, documentId?: string): boolean {
  if (fieldsOfType(type).length === 0 || checks.kind === "off") return false;
  if (checks.kind !== "ready") return true;
  return fieldsFor(type, checks, documentId).some((field) => {
    if (field === "licenceNumber") return !filled(input.licenceNumber);
    if (field === "orgNumber") return !input.ticked || !filled(checkFor(checks, type, documentId, "orgNumber")?.value ?? "");
    if (field === "plate") return !filled(input.plate);
    if (field === "address") return !filled(input.address);
    return input.vat === "unset" || (input.vat === "yes" && !filled(input.vatNumber));
  });
}

export type NumbersBody = { licenceNumber?: string; confirm?: { orgNumber: string }; plate?: string; address?: string; vat?: { registered: boolean; number?: string } };

/** The extra body of POST /admin/documents/{id}/review on Approve (contract.json#documentNumbers): only the fields asked. */
export function numbersBody(type: string, checks: ChecksState, input: NumbersInput, documentId?: string): NumbersBody {
  if (checks.kind !== "ready") return {};
  const body: NumbersBody = {};
  for (const field of fieldsFor(type, checks, documentId)) {
    if (field === "licenceNumber") body.licenceNumber = input.licenceNumber;
    else if (field === "orgNumber") {
      const value = checkFor(checks, type, documentId, "orgNumber")?.value;
      if (input.ticked && value) body.confirm = { orgNumber: value };
    } else if (field === "plate") body.plate = input.plate;
    else if (field === "address") body.address = input.address;
    else if (input.vat !== "unset") body.vat = input.vat === "yes" ? { registered: true, number: input.vatNumber } : { registered: false };
  }
  return body;
}

/** The licence number to prefill (the company's stored one), else empty. */
export function prefillLicence(checks: ChecksState, type: string): string {
  const c = checkFor(checks, type, undefined, "licenceNumber");
  return c && c.state === "confirmed" && c.value ? c.value : "";
}

/** A new decision's start: the stored licence number and the stored company address prefilled (editable); the tick off; the plate, the VAT answer and the VAT number never prefilled. */
export function startInput(checks: ChecksState, type: string, documentId: string | undefined, storedAddress: string | undefined): NumbersInput {
  const fields = fieldsFor(type, checks, documentId);
  return {
    ...EMPTY_NUMBERS,
    ...(fields.includes("licenceNumber") ? { licenceNumber: prefillLicence(checks, type) } : {}),
    ...(fields.includes("address") && storedAddress?.trim() ? { address: storedAddress } : {}),
  };
}

export type NumberChip = { text: MessageKey; tone: "neutral" | "red"; addLicence?: true; hint?: MessageKey; sellerEdit?: true };

/**
 * The small line of one check on a document row: approved_before shows nothing; a stale tick and a missing licence
 * number on an approved paper are red; the VAT answer / address: recorded = neutral, missing = red on an approved paper
 * (recorded on the fleet page's company details, P1b's edit) and a neutral hint before (filled in at Approve).
 */
export function numberChipFor(check: NumberCheck | undefined): NumberChip | null {
  if (!check) return null;
  const approved = check.documentStatus === "approved";
  if (check.field === "vat" || check.field === "address") {
    const recorded: MessageKey = check.field === "vat" ? "VAT answer recorded" : "Address recorded";
    const missing: MessageKey = check.field === "vat" ? "VAT answer missing" : "Address missing";
    if (check.state === "recorded") return { text: recorded, tone: "neutral" };
    return approved ? { text: missing, tone: "red", hint: "Record it under Company details (seller) on the fleet page.", sellerEdit: true } : { text: missing, tone: "neutral", hint: "Filled in when the document is approved." };
  }
  if (check.state === "confirmed") return { text: "Number checked", tone: "neutral" };
  if (check.state === "not_confirmed") return { text: check.field === "plate" ? "Plate changed" : "Org number changed", tone: "red" };
  if (check.state === "missing" && check.field === "licenceNumber" && approved) return { text: "Licence number missing", tone: "red", addLicence: true };
  return null;
}

/** The reason of the licence number edit: 3 to 300 characters after trim (the server's rule). */
export function reasonValid(reason: string): boolean {
  const n = reason.trim().length;
  return n >= 3 && n <= 300;
}

/** The server's reasons of contract.json#documentNumbers, and the seller-details refusals it passes on (errorText has a text for each). */
export const NUMBER_ERROR_REASONS = [
  "licence_number_required",
  "invalid_licence_number",
  "org_number_confirm_required",
  "plate_required",
  "vat_required",
  "address_required",
  "field_not_for_type",
  "org_number_changed",
  "plate_mismatch",
  "org_number_missing",
  "plate_missing",
  "no_company",
  "vehicle_not_found",
  "invalid_vat_number",
  "vat_org_mismatch",
  "vat_number_required",
  "vat_number_without_registration",
  "fleet_address_required",
] as const;

/** A 409 that means the shown org number is old: the dialog reads the checks again and unticks (a wrong plate keeps its text). */
export function isStaleValue(error: unknown): boolean {
  return error instanceof ApiError && error.reason === "org_number_changed";
}
