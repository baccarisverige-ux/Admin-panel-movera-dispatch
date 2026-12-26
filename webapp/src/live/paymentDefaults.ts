import { tr, trx } from "../i18n/index.ts";
import { PAYMENT_METHOD_LABEL } from "../config/countrySettings.ts";
import type { LiveClient } from "./session.ts";

/**
 * Payment screens D-1 (P2b foundations), admin area c92: the rider's default payment method per profile, read only on
 * the rider page under Work e-mail. GET /admin/riders/:riderId/payment-defaults (riders.read) answers
 * { riderId, personal: method | null, business: method | null } (methods only, no card id). The row says
 * "Default payment: Personal <method> · Business <method>" with the panel's payment-method labels.
 * An older server (no such route), a 403 or any other error hides the row, so the rider page never waits or breaks.
 */
export type PaymentDefaults = { personal: string | null; business: string | null };
export type PaymentDefaultsRow = { label: string; value: string };

export const paymentDefaultsPath = (riderId: string) => `/admin/riders/${encodeURIComponent(riderId)}/payment-defaults`;

/** The server's answer as is; anything else is nothing (no row). */
export function paymentDefaultsOf(raw: unknown): PaymentDefaults | null {
  if (raw === null || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const ok = (v: unknown) => v === null || typeof v === "string";
  if (!("personal" in r) || !("business" in r) || !ok(r["personal"]) || !ok(r["business"])) return null;
  return { personal: r["personal"] as string | null, business: r["business"] as string | null };
}

/** One read; null on any error (route missing on an older server, 403 for this role, network). */
export async function loadPaymentDefaults(client: LiveClient, riderId: string): Promise<PaymentDefaults | null> {
  try {
    return paymentDefaultsOf(await client.json(paymentDefaultsPath(riderId)));
  } catch {
    return null;
  }
}

/** A known method by its panel label; one this panel does not know yet as the server sends it; none → None. */
export function methodText(method: string | null): string {
  if (method === null) return tr("None");
  const label = (PAYMENT_METHOD_LABEL as Record<string, string>)[method];
  return label ? trx(label) : method;
}

/** "Default payment": "Personal <method> · Business <method>". */
export function paymentDefaultsRow(d: PaymentDefaults): PaymentDefaultsRow {
  return { label: tr("Default payment"), value: `${tr("Personal")} ${methodText(d.personal)} · ${tr("Business")} ${methodText(d.business)}` };
}
