import type { MessageKey } from "../i18n/index.ts";
import { FARE_LINE_LABEL } from "./format.ts";

/**
 * v0.18.226 P1b admin step (contract.json#sellerDetails, #sellerDetails.invoice): the plain rules of the three invoice
 * screens — Settings › Invoices (GET/PUT /admin/invoice-settings/{country}), the fleet's seller details
 * (PUT /admin/fleets/{fleetId}/seller-details) and the trip's invoice panel (GET /admin/trips/{tripId}/invoice/status,
 * invoice, invoice.pdf, credit-notes/{id}.pdf). No React here, so node --test checks it.
 */
type Text3 = { sv: string; fr: string; en: string };
export type LineRuleKind = "country_rate" | "other_rate" | "no_vat" | "not_on_invoice";
export type LineRule = { rule: LineRuleKind; pct?: number };
export type InvoiceSettings = {
  country: string;
  version: number;
  vatRatePct: number | null;
  lineRules: Record<string, LineRule>;
  exemptText: Text3 | null;
  onBehalfOn: boolean;
  onBehalfText: Text3 | null;
  invoiceRetentionYears: number | null;
  platformRetentionYears: number | null;
  updatedAt?: string;
};
export type InvoiceStatus = {
  exists: boolean;
  number?: string;
  issuedAt?: string;
  creditNotes: number;
  invoiceable: boolean;
  reason?: string;
  details?: string[];
};
export type SellerHistoryItem = { at: string; by: "admin"; adminId?: string; reason?: string; before: Record<string, unknown>; after: Record<string, unknown>; erased?: boolean };

/**
 * contract.json#sellerDetails.invoice.lineTypes: the 22 line types, in the contract's order (written out so the first
 * page load does not carry the contract's sellerDetails texts; invoiceAdmin.test.ts checks it equals the contract).
 */
export const LINE_TYPES: readonly string[] = [
  "base", "distance", "time", "fixed_route", "surge", "minimum_adjust", "maximum_adjust", "stops", "extras", "airport", "reservation_fee",
  "waiting", "stop_waiting", "rider_raise", "app_fee", "pickup_fee", "rounding", "outstanding_fee", "tip", "cancel", "no_show", "delay",
];
/** The countries the server keeps invoice settings for (the route's country enum). */
export const INVOICE_COUNTRIES: readonly string[] = ["SE", "FR"];
/**
 * Fable fix A1: each invoice line type in plain words — the panel's existing fare-line labels (live/format.ts
 * FARE_LINE_LABEL, 18 types) and four dictionary keys for the types that are not fare lines.
 */
const NOT_FARE_LINES: Readonly<Record<string, MessageKey>> = { tip: "Tip", cancel: "Cancellation fee", no_show: "No-show fee", delay: "Long ride" };
export function invoiceLineLabel(type: string): MessageKey | null {
  return NOT_FARE_LINES[type] ?? (FARE_LINE_LABEL as Readonly<Record<string, MessageKey>>)[type] ?? null;
}

export const RULE_KINDS: readonly LineRuleKind[] = ["country_rate", "other_rate", "no_vat", "not_on_invoice"];
export const RULE_LABEL: Readonly<Record<LineRuleKind, MessageKey>> = {
  country_rate: "The country's VAT rate",
  other_rate: "Another VAT rate",
  no_vat: "No VAT",
  not_on_invoice: "Not on the invoice",
};

const filled = (text: Text3 | null | undefined) => Boolean(text && text.sv.trim() && text.fr.trim() && text.en.trim());

/**
 * What is still unset in a country, by the server's own rule (src/finance/invoices.ts prepareInvoice): a line type of
 * the ride without a rule, and the VAT rate when a line uses it. The VAT-exempt sentence is needed only for a seller not
 * registered for VAT (exemptMissing); "delay" (long ride, job 21) is not counted: its line exists only in a zone that is
 * On, and On is locked until its rule is set (dispatch/longRideLive.ts); the keeping years are not needed to make an invoice. Empty = invoices can be made.
 */
export function unsetParts(settings: Pick<InvoiceSettings, "lineRules" | "vatRatePct">): string[] {
  const missing = LINE_TYPES.filter((type) => type !== "delay" && !settings.lineRules[type]);
  const needsRate = Object.values(settings.lineRules).some((rule) => rule.rule === "country_rate");
  return needsRate && settings.vatRatePct === null ? [...missing, "vatRatePct"] : missing;
}

/** The reason the screen refuses to save (before any call), or null. */
/** True when a seller not registered for VAT gets no invoice in this country (no exempt sentence). */
export const exemptMissing = (settings: Pick<InvoiceSettings, "exemptText">) => !filled(settings.exemptText);

export function settingsIssue(draft: InvoiceSettings): MessageKey | null {
  if (draft.vatRatePct !== null && !(draft.vatRatePct > 0 && draft.vatRatePct < 100)) return "The VAT rate is more than 0 and less than 100 %.";
  for (const rule of Object.values(draft.lineRules)) {
    if (rule.rule === "other_rate" && !(typeof rule.pct === "number" && rule.pct > 0 && rule.pct < 100)) return "Another VAT rate needs a rate more than 0 and less than 100 %.";
  }
  if (draft.onBehalfOn && !filled(draft.onBehalfText)) return "Write the issued-by-Movera sentence in Swedish, French and English before you turn it on.";
  const started = (t: Text3 | null) => Boolean(t && (t.sv.trim() || t.fr.trim() || t.en.trim()));
  if (started(draft.exemptText) && !filled(draft.exemptText)) return "Write the VAT-exempt sentence in all three languages, or leave all three empty.";
  for (const years of [draft.invoiceRetentionYears, draft.platformRetentionYears]) {
    if (years !== null && !(Number.isInteger(years) && years >= 1 && years <= 30)) return "Keep invoices 1 to 30 years.";
  }
  return null;
}

/** The PUT body: the edited settings, the version seen and the reason. */
export function settingsBody(draft: InvoiceSettings, reason: string) {
  const text = (t: Text3 | null) => (t && filled(t) ? { sv: t.sv.trim(), fr: t.fr.trim(), en: t.en.trim() } : null);
  return {
    expectedVersion: draft.version,
    vatRatePct: draft.vatRatePct,
    lineRules: Object.fromEntries(Object.entries(draft.lineRules).map(([type, rule]) => [type, rule.rule === "other_rate" ? { rule: rule.rule, pct: rule.pct } : { rule: rule.rule }])),
    exemptText: text(draft.exemptText),
    onBehalfOn: draft.onBehalfOn,
    onBehalfText: text(draft.onBehalfText),
    invoiceRetentionYears: draft.invoiceRetentionYears,
    platformRetentionYears: draft.platformRetentionYears,
    reason: reason.trim(),
  };
}

/** The trip panel's state from GET /admin/trips/{tripId}/invoice/status. */
export type InvoicePanelState = { kind: "exists" } | { kind: "create" } | { kind: "blocked"; text: MessageKey; details: string[] };

export const REASON_TEXT: Readonly<Record<string, MessageKey>> = {
  no_invoice_for_trip: "This trip gets no invoice: the rider was not picked up, the price is 0, the seller is not a fleet, or no line is left on the invoice.",
  invoice_vat_rules_missing: "The invoice settings of this country are not complete. Settings › Invoices.",
  invoice_seller_vat_unknown: "The seller's VAT answer on the ride's day is not known. Fill it in on the fleet's company details.",
  invoice_seller_details_missing: "The seller's address is missing. Fill it in on the fleet's company details.",
  // B17 (ANSWERS-B 17:45): also in the first minute while the card is still being charged.
  receipt_not_ready: "The card is not charged yet. Try again in a few minutes.",
};

export function panelState(status: InvoiceStatus): InvoicePanelState {
  if (status.exists) return { kind: "exists" };
  if (status.invoiceable) return { kind: "create" };
  return { kind: "blocked", text: REASON_TEXT[status.reason ?? ""] ?? REASON_TEXT["no_invoice_for_trip"]!, details: status.details ?? [] };
}

/** The download's file name from Content-Disposition (the number only), else the fallback. */
export function fileNameOf(disposition: string | null | undefined, fallback: string): string {
  const match = /filename="?([^";]+)"?/i.exec(disposition ?? "");
  const name = (match?.[1] ?? "").replace(/[^A-Za-z0-9_.-]/g, "_");
  return name || fallback;
}

/** contract.json#sellerDetails: the fields of the fleet's seller details form. */
export type SellerForm = { address: string; vat: "yes" | "no" | "unknown"; vatNumber: string; vatRegisteredFrom: string; reason: string };
export type SellerFleet = { version: number; address?: string; vatRegistered?: boolean; vatNumber?: string; vatRegisteredFrom?: string };

export function sellerFormOf(fleet: SellerFleet): SellerForm {
  return {
    address: fleet.address ?? "",
    vat: fleet.vatRegistered === true ? "yes" : fleet.vatRegistered === false ? "no" : "unknown",
    vatNumber: fleet.vatNumber ?? "",
    vatRegisteredFrom: fleet.vatRegisteredFrom ?? "",
    reason: "",
  };
}

/** The PUT body with only what changed (the server keeps the rest), or the reason it cannot be sent. */
export function sellerBody(fleet: SellerFleet, form: SellerForm): { body: Record<string, unknown> } | { problem: MessageKey } {
  if (!form.reason.trim()) return { problem: "Write a reason." };
  const body: Record<string, unknown> = { expectedVersion: fleet.version, reason: form.reason.trim().slice(0, 500) };
  const address = form.address.trim().replace(/\s+/g, " ");
  if (address !== (fleet.address ?? "")) {
    if (!address) return { problem: "Enter the company address." };
    body["address"] = address;
  }
  const before = sellerFormOf(fleet);
  if (form.vat === "yes") {
    if (!form.vatNumber.trim()) return { problem: "Enter the VAT number." };
    if (before.vat !== "yes" || form.vatNumber.trim() !== before.vatNumber) {
      body["vatRegistered"] = true;
      body["vatNumber"] = form.vatNumber.trim();
    }
  } else if (form.vat === "no" && before.vat !== "no") body["vatRegistered"] = false;
  else if (form.vat === "unknown" && before.vat !== "unknown") return { problem: "A VAT answer cannot be taken back here; correct it to Yes or No." };
  if (form.vatRegisteredFrom && form.vatRegisteredFrom !== before.vatRegisteredFrom) {
    if (form.vat === "unknown") return { problem: "Give the VAT answer first." };
    body["vatRegisteredFrom"] = form.vatRegisteredFrom;
  }
  return Object.keys(body).length > 2 ? { body } : { problem: "Nothing changed." };
}

/**
 * v0.18.226 step 2G (contract.json#sellerDetails.approval, owner 2026-12-17): a NEW company approval needs the address
 * and the VAT answer, recorded by the admin from the company's documents. The words that lock Approve (address first);
 * empty = Approve may be pressed. The server's 409 fleet_address_missing / fleet_vat_missing stays the lock.
 */
export function sellerApproveLock(fleet: { addressMissing?: boolean; vatUnknown?: boolean }): MessageKey[] {
  // The server's flags only (Fleet.addressMissing / Fleet.vatUnknown), the same rule its approval check uses.
  const lines: MessageKey[] = [];
  if (fleet.addressMissing) lines.push("No address: the company cannot be approved.");
  if (fleet.vatUnknown) lines.push("No VAT answer: the company cannot be approved.");
  return lines;
}
