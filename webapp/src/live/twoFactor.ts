import qrcode from "qrcode-generator";
import { tr } from "../i18n/index.ts";
import { ApiError } from "../api/httpClient.ts";
import type { LiveClient } from "./session.ts";

/**
 * v0.18.226 (contract.json#adminTwoFactor; fix plan 13a, owner Q6): admin two-step sign-in with an authenticator app.
 * The SERVER decides everything (is it set up, is it required, is the code right); the panel only asks for the code,
 * shows the set-up (QR + secret + first code, then the 10 recovery codes ONCE) and the super admin's switch and reset.
 */
export type TotpState = { enrolled: boolean; enrolledAt?: string; recoveryCodesLeft: number; required: boolean };
export type TwoFactorSetting = { required: boolean; updatedAt?: string; updatedBy?: string };
export type EnrolStart = { secret: string; otpauthUrl: string; expiresAt: string };

export function totpStateOf(body: unknown): TotpState | null {
  const b = (body ?? {}) as Record<string, unknown>;
  if (typeof b.enrolled !== "boolean" || typeof b.recoveryCodesLeft !== "number" || typeof b.required !== "boolean") return null;
  return { enrolled: b.enrolled, ...(typeof b.enrolledAt === "string" ? { enrolledAt: b.enrolledAt } : {}), recoveryCodesLeft: b.recoveryCodesLeft, required: b.required };
}
export function twoFactorSettingOf(body: unknown): TwoFactorSetting | null {
  const b = (body ?? {}) as Record<string, unknown>;
  if (typeof b.required !== "boolean") return null;
  return { required: b.required, ...(typeof b.updatedAt === "string" ? { updatedAt: b.updatedAt } : {}), ...(typeof b.updatedBy === "string" ? { updatedBy: b.updatedBy } : {}) };
}
export function enrolStartOf(body: unknown): EnrolStart | null {
  const b = (body ?? {}) as Record<string, unknown>;
  if (typeof b.secret !== "string" || !/^[A-Z2-7]+$/.test(b.secret) || typeof b.otpauthUrl !== "string" || !b.otpauthUrl.startsWith("otpauth://totp/") || typeof b.expiresAt !== "string") return null;
  return { secret: b.secret, otpauthUrl: b.otpauthUrl, expiresAt: b.expiresAt };
}
/** The enrol token of a 401 totp_enrol_required (details ["enrolToken:<token>"]), else null. Kept in memory only. */
export function enrolTokenOf(error: unknown): string | null {
  if (!(error instanceof ApiError) || error.reason !== "totp_enrol_required") return null;
  const raw = error.details.find((d) => d.startsWith("enrolToken:"));
  return raw ? raw.slice("enrolToken:".length) : null;
}
/** A 6-digit code as typed (spaces dropped), or null. */
export function codeOf(raw: string): string | null {
  const clean = raw.replace(/\s+/g, "");
  return /^[0-9]{6}$/.test(clean) ? clean : null;
}
/** The secret in groups of 4 for typing by hand. */
export const secretGroups = (secret: string) => (secret.match(/.{1,4}/g) ?? []).join(" ");

/** The QR code of the otpauth link as one SVG path (no network: drawn in the browser). */
export function qrSvgPath(text: string, size: number): string {
  const qr = qrcode(0, "M");
  qr.addData(text);
  qr.make();
  const count = qr.getModuleCount();
  const cell = size / count;
  let d = "";
  for (let row = 0; row < count; row += 1) for (let col = 0; col < count; col += 1) if (qr.isDark(row, col)) d += `M${(col * cell).toFixed(2)} ${(row * cell).toFixed(2)}h${cell.toFixed(2)}v${cell.toFixed(2)}h-${cell.toFixed(2)}z`;
  return d;
}

/** The text of a two-step sign-in error (contract adminTwoFactor.errorTexts), else null. */
export function twoFactorErrorText(error: unknown): string | null {
  if (!(error instanceof ApiError)) return null;
  switch (error.reason) {
    case "totp_required": return tr("Enter the 6-digit code from your authenticator app.");
    case "invalid_totp_code": return tr("That code is not right. Wait for a new code and try again.");
    case "invalid_recovery_code": return tr("That recovery code is not right or was already used.");
    case "totp_enrol_required": return tr("Set up two-step sign-in to continue.");
    case "totp_enrol_expired": return tr("The set-up took too long. Sign in again.");
    case "totp_already_enrolled": return tr("Two-step sign-in is already set up for this account.");
    case "totp_unavailable": return tr("Two-step sign-in is not available on this server yet.");
    case "totp_not_enrolled": return tr("Set up two-step sign-in for your own account first.");
    case "totp_reset_self": return tr("Use a recovery code for your own account.");
    case "reason_required": return tr("Write a reason.");
    case "password_required": return tr("Enter your password to set up two-step sign-in.");
    default: return null;
  }
}

export async function loadTotpState(client: LiveClient): Promise<TotpState | null> {
  return totpStateOf(await client.json("/admin/auth/totp"));
}
export async function loadTwoFactorSetting(client: LiveClient): Promise<TwoFactorSetting | null> {
  return twoFactorSettingOf(await client.json("/admin/security/two-factor"));
}
/** Fable F3: setting up through a session sends the admin's password (the server checks it). */
export async function enrolStart(client: LiveClient, password: string): Promise<EnrolStart | null> {
  return enrolStartOf(await client.post("/admin/auth/totp/enrol", { password }));
}
export async function enrolConfirm(client: LiveClient, code: string): Promise<string[]> {
  const body = (await client.post("/admin/auth/totp/enrol/confirm", { code })) as { recoveryCodes?: unknown };
  return Array.isArray(body?.recoveryCodes) ? body.recoveryCodes.filter((c): c is string => typeof c === "string") : [];
}
/** Fable F5: turning it OFF also takes a recovery code (they need no server key); ON needs the app's code. */
export function switchCodeOf(raw: string, required: boolean): { totpCode: string } | { recoveryCode: string } | null {
  const code = codeOf(raw);
  if (code) return { totpCode: code };
  const recovery = raw.trim();
  return !required && recovery.replace(/[^A-Za-z0-9]/g, "").length === 10 ? { recoveryCode: recovery } : null;
}
export async function saveTwoFactorSetting(client: LiveClient, required: boolean, code: string, reason: string): Promise<TwoFactorSetting | null> {
  const why = reason.trim();
  if (!required && why.length < 3) throw new Error(tr("Write a reason."));
  const proof = switchCodeOf(code, required);
  if (!proof) throw new Error(tr("Enter the 6-digit code from your authenticator app."));
  return twoFactorSettingOf(await client.put("/admin/security/two-factor", { required, ...proof, ...(why ? { reason: why.slice(0, 300) } : {}) }));
}
export async function resetTotp(client: LiveClient, adminId: string, code: string, reason: string): Promise<void> {
  const why = reason.trim();
  if (why.length < 3) throw new Error(tr("Write a reason."));
  await client.post(`/admin/agents/${encodeURIComponent(adminId)}/totp/reset`, { totpCode: code, reason: why.slice(0, 300) });
}
