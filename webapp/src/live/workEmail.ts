import { tr } from "../i18n/index.ts";
import type { LiveClient } from "./session.ts";

/**
 * Payment screens D-5 (owner pictures 9a–9g), admin area c92: a Business rider's work e-mail for ride receipts, read
 * only on the rider page. GET /admin/riders/:riderId/business-receipt-email (riders.read) answers
 * { riderId, status: "none" | "verified", email, verifiedAt, sensitiveMasked? }. The address is shown exactly as the
 * server sends it: masked for an admin without riders.viewSensitive, full otherwise; this page never unmasks it.
 * An older server (no such route), a 403 or any other error hides the row, so the rider page never waits or breaks.
 */
export type WorkEmail = { status: "none" | "verified"; email: string | null; verifiedAt: string | null };
export type WorkEmailRow = { label: string; value: string | null; badge: string; verified: boolean };

export const workEmailPath = (riderId: string) => `/admin/riders/${encodeURIComponent(riderId)}/business-receipt-email`;

/** The server's answer as is; anything else is nothing (no row). */
export function workEmailOf(raw: unknown): WorkEmail | null {
  if (raw === null || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  if (r["status"] !== "none" && r["status"] !== "verified") return null;
  const email = r["email"] ?? null;
  const verifiedAt = r["verifiedAt"] ?? null;
  if ((email !== null && typeof email !== "string") || (verifiedAt !== null && typeof verifiedAt !== "string")) return null;
  return { status: r["status"], email, verifiedAt };
}

/** One read; null on any error (route missing on an older server, 403 for this role, network). */
export async function loadWorkEmail(client: LiveClient, riderId: string): Promise<WorkEmail | null> {
  try {
    return workEmailOf(await client.json(workEmailPath(riderId)));
  } catch {
    return null;
  }
}

/** "Work e-mail": the address as sent + Verified, or Not verified (nothing verified yet). */
export function workEmailRow(w: WorkEmail): WorkEmailRow {
  const verified = w.status === "verified" && w.email !== null;
  return { label: tr("Work e-mail"), value: verified ? w.email : null, badge: verified ? tr("Verified") : tr("Not verified"), verified };
}
