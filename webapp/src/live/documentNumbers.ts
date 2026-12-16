import { ApiError } from "../api/httpClient.ts";
import type { MessageKey } from "../i18n/index.ts";

/**
 * v0.18.226 (contract.json#documentNumbers, P1d, owner 2026-12-16): the numbers an invoice prints are confirmed when a
 * document is approved. A licence document (taxi_traffic_permit, vtc_register_certificate) needs the licence number typed
 * by the admin; a company registration needs the tick "matches the document" for the org number the company typed; a car
 * registration the same for the plate. The value shown comes only from GET /admin/document-numbers (never a cached
 * fleet or car), and the server refuses an approval without it. An older server (no such route) keeps today's dialog.
 */

export type NumberField = "licenceNumber" | "orgNumber" | "plate";
export type NumberCheck = {
  documentId: string;
  documentType: string;
  documentStatus: string;
  field: NumberField;
  state: "confirmed" | "not_confirmed" | "approved_before" | "missing";
  value?: string;
  confirmedAt?: string;
  fleetId?: string;
  vehicleId?: string;
};
/** loading → wait; off → an older server without the routes (today's dialog); failed → Approve of these types is blocked. */
export type ChecksState = { kind: "loading" } | { kind: "off" } | { kind: "failed"; error: unknown } | { kind: "ready"; items: NumberCheck[] };
export type NumbersInput = { licenceNumber: string; ticked: boolean };

const FIELD_OF: Record<string, NumberField> = {
  taxi_traffic_permit: "licenceNumber",
  vtc_register_certificate: "licenceNumber",
  company_registration: "orgNumber",
  vehicle_registration: "plate",
};

/** The number a document type needs at Approve, or null. */
export function numberFieldFor(type: string): NumberField | null {
  return FIELD_OF[type] ?? null;
}

/** An older server answers 404 operation_not_enabled for a route it does not serve. */
export function checksFromError(error: unknown): ChecksState {
  if (error instanceof ApiError && error.status === 404 && error.reason === "operation_not_enabled") return { kind: "off" };
  return { kind: "failed", error };
}

/** The check of one document (by id), else the first of its type. */
export function checkFor(checks: ChecksState, type: string, documentId?: string): NumberCheck | undefined {
  if (checks.kind !== "ready") return undefined;
  return (documentId ? checks.items.find((c) => c.documentId === documentId) : undefined) ?? checks.items.find((c) => c.documentType === type);
}

/** True while Approve of `type` must stay disabled (the other blocks of the dialog stay its own). */
export function approveBlocked(type: string, checks: ChecksState, input: NumbersInput, documentId?: string): boolean {
  const field = numberFieldFor(type);
  if (field === null || checks.kind === "off") return false;
  if (checks.kind !== "ready") return true;
  if (field === "licenceNumber") return input.licenceNumber.trim() === "";
  const value = checkFor(checks, type, documentId)?.value ?? "";
  return !input.ticked || value.trim() === "";
}

/** The extra body of POST /admin/documents/{id}/review on Approve: the typed licence number, or the value ticked. */
export function numbersBody(type: string, checks: ChecksState, input: NumbersInput, documentId?: string): { licenceNumber?: string; confirm?: { orgNumber?: string; plate?: string } } {
  const field = numberFieldFor(type);
  if (field === null || checks.kind !== "ready") return {};
  if (field === "licenceNumber") return { licenceNumber: input.licenceNumber };
  const value = checkFor(checks, type, documentId)?.value;
  if (!input.ticked || !value) return {};
  return field === "orgNumber" ? { confirm: { orgNumber: value } } : { confirm: { plate: value } };
}

/** The licence number to prefill (the company's stored one), else empty. */
export function prefillLicence(checks: ChecksState, type: string): string {
  const c = checkFor(checks, type);
  return c && c.field === "licenceNumber" && c.state === "confirmed" && c.value ? c.value : "";
}

export type NumberChip = { text: MessageKey; tone: "neutral" | "red"; addLicence?: true };

/** The small line on a document row: approved_before shows nothing; a stale tick and a missing licence number are red. */
export function numberChipFor(check: NumberCheck | undefined): NumberChip | null {
  if (!check) return null;
  if (check.state === "confirmed") return { text: "Number checked", tone: "neutral" };
  if (check.state === "not_confirmed") return { text: check.field === "plate" ? "Plate changed" : "Org number changed", tone: "red" };
  if (check.state === "missing" && check.field === "licenceNumber" && check.documentStatus === "approved") return { text: "Licence number missing", tone: "red", addLicence: true };
  return null;
}

/** The reason of the licence number edit: 3 to 300 characters after trim (the server's rule). */
export function reasonValid(reason: string): boolean {
  const n = reason.trim().length;
  return n >= 3 && n <= 300;
}

export const TODO_KINDS = ["licence_number_missing", "org_number_not_confirmed", "plate_not_confirmed"] as const;
export type TodoKind = (typeof TODO_KINDS)[number];
export type TodoItem = { kind: TodoKind; documentId: string; documentType: string; driverId: string; fleetId?: string; fleetName?: string; vehicleId?: string; country?: string };
const TODO_LABEL: Record<TodoKind, MessageKey> = { licence_number_missing: "Licence number missing", org_number_not_confirmed: "Org number changed", plate_not_confirmed: "Plate changed" };
export function todoKindLabel(kind: TodoKind): MessageKey {
  return TODO_LABEL[kind];
}

/** The server's reasons of contract.json#documentNumbers (errorText has a text for each). */
export const NUMBER_ERROR_REASONS = [
  "licence_number_required",
  "invalid_licence_number",
  "org_number_confirm_required",
  "plate_confirm_required",
  "org_number_changed",
  "plate_changed",
  "org_number_missing",
  "plate_missing",
  "no_company",
  "vehicle_not_found",
] as const;

/** A 409 that means the shown value is old: the dialog reads the checks again and unticks. */
export function isStaleValue(error: unknown): boolean {
  return error instanceof ApiError && (error.reason === "org_number_changed" || error.reason === "plate_changed");
}
