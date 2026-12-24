/**
 * Job 33 "Verify your identity" (server note docs/contract-notes/identity-check.md), the pure parts (node --test):
 * GET /admin/identity/settings (settings.read), PUT /admin/identity/settings/{country} { enabled } (settings.publish),
 * GET /admin/identity/reviews (documents.approve): the checks that wait for a person, oldest first. Staff answer with
 * today's call POST /admin/drivers/{driverId}/documents/info_session/check. A server without these routes answers 404:
 * the panel says so and shows nothing else.
 */
import { ApiError } from "../api/httpClient.ts";
import type { LiveClient } from "./session.ts";

/** IdentitySetting: one country's switch. providerConnected: the server can reach a company that does the scan. */
export type IdentitySetting = { country: string; enabled: boolean; providerConnected: boolean; updatedAt: string | null; updatedBy: string | null };
/** IdentityReview: one check that waits for a person. Only the driver's id: no name, no picture. */
export type IdentityReview = { sessionId: string; driverId: string; country: string; reason: string; at: string };
export type IdentityReviewPage = { items: IdentityReview[]; nextCursor: string | null };

export const IDENTITY_SETTINGS_PATH = "/admin/identity/settings";
export const IDENTITY_REVIEWS_PATH = "/admin/identity/reviews";
export const IDENTITY_PAGE = 50;
/** The document type the check belongs to. */
export const IDENTITY_DOCUMENT = "info_session";
/** The start of every query key that holds waiting checks. */
export const IDENTITY_REVIEWS_KEY = ["live", "identity-reviews"] as const;

export const REVIEW_REASONS = ["scan_ready", "three_failures", "no_attestation"] as const;
const REASON_TEXT: Readonly<Record<string, string>> = {
  scan_ready: "Scan ready",
  three_failures: "Three failed tries",
  no_attestation: "The phone could not prove the app is real",
};
/** The reason in words (translate with trx); a reason this panel does not know shows as its code. */
export const reviewReasonText = (reason: string): string => REASON_TEXT[reason] ?? reason;

/** What the switch may do now: it is turned on only with a provider; it can always be turned off. */
export function switchState(setting: IdentitySetting): { canSwitch: boolean; note: "no_provider" | "on_without_provider" | null } {
  if (setting.providerConnected) return { canSwitch: true, note: null };
  return setting.enabled ? { canSwitch: true, note: "on_without_provider" } : { canSwitch: false, note: "no_provider" };
}

/** The setting of one country, or null when the server sent none for it (never an invented OFF). */
export const settingFor = (items: readonly IdentitySetting[], country: string): IdentitySetting | null => items.find((item) => item.country === country) ?? null;

function listOf<T>(answer: { items?: unknown } | null | undefined): T[] {
  if (!Array.isArray(answer?.items)) throw new Error("The server's answer has no list.");
  return answer.items as T[];
}

export async function readSettings(client: LiveClient): Promise<IdentitySetting[]> {
  return listOf<IdentitySetting>(await client.json<{ items: IdentitySetting[] }>(IDENTITY_SETTINGS_PATH));
}

export const saveSetting = (client: LiveClient, country: string, enabled: boolean): Promise<IdentitySetting> =>
  client.put<IdentitySetting>(`${IDENTITY_SETTINGS_PATH}/${encodeURIComponent(country)}`, { enabled });

/** older_server: it has no such route. off: the check is on in no country the admin covers. error: anything else. */
export function failureKind(error: unknown): "older_server" | "off" | "error" {
  if (!(error instanceof ApiError)) return "error";
  if (error.status === 404 && error.reason !== "country_not_found") return "older_server";
  if (error.status === 403 && error.reason === "identity_check_off") return "off";
  return "error";
}

/** Page job find 4d: the most pages driverReview reads looking for one driver (a broken cursor cannot loop forever). */
export const IDENTITY_MAX_PAGES = 50;

export async function readReviews(client: LiveClient, cursor: string | null): Promise<IdentityReviewPage> {
  const params = new URLSearchParams({ limit: String(IDENTITY_PAGE) });
  if (cursor) params.set("cursor", cursor);
  const page = await client.json<IdentityReviewPage>(`${IDENTITY_REVIEWS_PATH}?${params.toString()}`);
  return { items: listOf<IdentityReview>(page), nextCursor: page.nextCursor ?? null };
}

/** The waiting check of one driver, looked for page by page; null when there is none, the check is off or the server is older. */
export async function driverReview(client: LiveClient, driverId: string): Promise<IdentityReview | null> {
  try {
    let cursor: string | null = null;
    // Page job find 4d: at most IDENTITY_MAX_PAGES pages, so a cursor that never ends cannot load forever. Stopping
    // there without the driver is not "none waiting": it throws, and the page says it could not read it.
    for (let index = 0; index < IDENTITY_MAX_PAGES; index += 1) {
      const page: IdentityReviewPage = await readReviews(client, cursor);
      const found = page.items.find((item) => item.driverId === driverId);
      if (found) return found;
      cursor = page.nextCursor;
      if (!cursor) return null;
    }
    throw new Error(`identity checks: stopped after ${IDENTITY_MAX_PAGES} pages without the end of the list`);
  } catch (error) {
    if (failureKind(error) === "error") throw error;
    return null;
  }
}

/** The body of today's mark on the document. */
export const checkBody = (decision: "approved" | "rejected", note: string): { decision: "approved" | "rejected"; note?: string } => {
  const text = note.trim();
  return { decision, ...(text ? { note: text } : {}) };
};

/** A check that did not pass: Approve warns first, so nobody approves it by mistake. */
export const didNotPass = (reason: string): boolean => reason === "three_failures" || reason === "no_attestation";

/** The menu item: hidden while the check is off, on an older server and until the first answer; a failed read keeps it (the page says what failed). */
export const menuShows = ({ answered, error }: { answered: boolean; error: unknown }): boolean => (error ? failureKind(error) === "error" : answered);
