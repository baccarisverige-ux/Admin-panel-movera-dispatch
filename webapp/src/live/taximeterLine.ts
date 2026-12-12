/**
 * v0.18.209 (contract.json#moveraCredit.taximeter, .payoutParts, .receiptNumber; owner 2026-12-11; Fable build order D):
 *  - the country setting CountryRules.moveraCredit.taximeterLine { enabled } "Taximeter line (full fare as fixed price)":
 *    Sweden keys the FULL fare in the taximeter as a fixed price and splits the payment rider + "faktura/kredit Movera".
 *    Country standard only, default OFF, needs the Movera credit ON (the server answers 400 taximeter_needs_credit);
 *  - the payout's Movera parts (Payout.moveraParts: trip, date and time, receipt number, signed amount) and their CSV,
 *    built here from the server's rows only (no new server route; contract moveraCredit.payoutParts.csv).
 * Pure parts, so node --test covers them.
 */
import contract from "../../../contracts/contract.json" with { type: "json" };
import type { Doc } from "./configDocs.ts";
import type { LiveMoney } from "./types.ts";
import { moveraCreditOn } from "./moveraCredit.ts";
import { csvCell } from "../reports/csv.ts";
import { CURRENCIES, isCurrency } from "../domain/money.ts";

type Words = Record<"sv" | "en" | "fr", string>;
const C = contract as unknown as {
  moveraCredit: {
    taximeter: { setting: { key: string }; texts: { adminSetting: Words; adminSettingHelp: Words } };
    payoutParts: { texts: { title: Words; csv: Words } };
    receiptNumber: { pattern: string; texts: { label: Words } };
  };
  configDefaults: { moveraCredit: { taximeterLine: { enabled: boolean } } };
};

/** The settings key (contract.json#moveraCredit.taximeter.setting.key). */
export const TAXIMETER_LINE_KEY = C.moveraCredit.taximeter.setting.key;
/** The contract's own English label and help; the dictionaries carry its sv and fr. */
export const TAXIMETER_LINE_TEXT = C.moveraCredit.taximeter.texts.adminSetting.en;
export const TAXIMETER_LINE_HELP = C.moveraCredit.taximeter.texts.adminSettingHelp.en;
export const MOVERA_PARTS_TITLE = C.moveraCredit.payoutParts.texts.title.en;
export const MOVERA_PARTS_CSV = C.moveraCredit.payoutParts.texts.csv.en;
export const RECEIPT_NUMBER_TEXT = C.moveraCredit.receiptNumber.texts.label.en;
const DEFAULT_ON = C.configDefaults.moveraCredit.taximeterLine.enabled;
const RECEIPT = new RegExp(C.moveraCredit.receiptNumber.pattern);

const blockOf = (doc: Doc | null | undefined): Record<string, unknown> => {
  const block = doc?.["moveraCredit"];
  return block && typeof block === "object" && !Array.isArray(block) ? { ...(block as Record<string, unknown>) } : {};
};

/** The stored switch (anything but a real boolean reads as the contract default, OFF). */
export function taximeterLineStored(doc: Doc | null | undefined): boolean {
  const line = blockOf(doc)["taximeterLine"] as { enabled?: unknown } | undefined;
  return typeof line?.enabled === "boolean" ? line.enabled : DEFAULT_ON;
}

/** What the server applies: the line is read only with the Movera credit ON. */
export function taximeterLineOn(doc: Doc | null | undefined): boolean {
  return moveraCreditOn(doc) && taximeterLineStored(doc);
}

/**
 * The country document with only the taximeter line changed (every other key as stored). Turning it ON while the
 * Movera credit is OFF is refused here, before anything is sent ("needs_credit"; the server would answer 400
 * taximeter_needs_credit). Turning it OFF is always allowed.
 */
export function withTaximeterLine(doc: Doc, enabled: boolean): { doc: Doc } | { problem: "needs_credit" } {
  if (enabled && !moveraCreditOn(doc)) return { problem: "needs_credit" };
  return { doc: { ...doc, moveraCredit: { ...blockOf(doc), enabled: moveraCreditOn(doc), taximeterLine: { enabled } } } };
}

/* ---------------------------------------------------------------- the payout's Movera parts */

export type MoveraPart = { tripId: string; endedAt: string; receiptNumber?: string; amount: LiveMoney };

/** Payout.moveraParts as sent; a row that is not a part is left out; [] when absent (a payout without credits). */
export function moveraPartsOf(payout: { moveraParts?: unknown } | null | undefined): MoveraPart[] {
  const rows = Array.isArray(payout?.moveraParts) ? (payout.moveraParts as unknown[]) : [];
  return rows.flatMap((row): MoveraPart[] => {
    const r = row as { tripId?: unknown; endedAt?: unknown; receiptNumber?: unknown; amount?: { amountMinor?: unknown; currency?: unknown } };
    if (typeof r?.tripId !== "string" || typeof r.endedAt !== "string" || typeof r.amount?.amountMinor !== "number" || typeof r.amount.currency !== "string") return [];
    return [{ tripId: r.tripId, endedAt: r.endedAt, ...(typeof r.receiptNumber === "string" && RECEIPT.test(r.receiptNumber) ? { receiptNumber: r.receiptNumber } : {}), amount: { amountMinor: r.amount.amountMinor, currency: r.amount.currency } }];
  });
}

/** The amount in major units with the currency's own decimals ("30.00", "-15.00", "12.500"). */
function major(money: LiveMoney): string {
  const exponent = isCurrency(money.currency) ? CURRENCIES[money.currency].exponent : 2;
  const abs = Math.abs(money.amountMinor);
  const step = 10 ** exponent;
  return `${money.amountMinor < 0 ? "-" : ""}${Math.floor(abs / step)}${exponent ? `.${String(abs % step).padStart(exponent, "0")}` : ""}`;
}

/** The CSV header (contract moveraCredit.payoutParts.csv: columns are machine names, not shown words). */
export const MOVERA_PARTS_HEAD = ["payoutId", "tripId", "endedAt", "receiptNumber", "amount", "currency"] as const;

/**
 * contract.json#moveraCredit.payoutParts.csv: UTF-8 with BOM, ';' separated, one line per row as the server sent it,
 * the amount in major units, every text cell through the formula guard.
 */
export function moveraPartsCsv(payoutId: string, parts: readonly MoveraPart[]): string {
  const lines = parts.map((part) => [csvCell(payoutId), csvCell(part.tripId), csvCell(part.endedAt), csvCell(part.receiptNumber ?? ""), major(part.amount), csvCell(part.amount.currency)].join(";"));
  return `\uFEFF${[MOVERA_PARTS_HEAD.join(";"), ...lines].join("\r\n")}\r\n`;
}

/** movera-payout-<payoutId>-movera-parts.csv (the id cleaned to letters, digits, - and _). */
export function moveraPartsFileName(payoutId: string): string {
  return `movera-payout-${payoutId.replace(/[^A-Za-z0-9_-]/g, "_")}-movera-parts.csv`;
}
