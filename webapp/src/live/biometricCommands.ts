import { tr } from "../i18n/core.ts";
import type { CommandInput, CommandResult } from "../api/create.ts";
import { ApiError } from "../api/httpClient.ts";
import type { LiveClient } from "./session.ts";

/**
 * Contract v0.18.195 Face ID admin commands, moved word for word out of liveAdminApi.ts (Rule 25: that file stays
 * under 1,500 lines). Undefined when [input] is not one of them.
 */
export async function biometricCommand(
  client: LiveClient,
  input: CommandInput,
  { done, explained, notConnected: NOT_CONNECTED }: { done: (message: string) => CommandResult; explained: (error: unknown) => never; notConnected: string },
): Promise<CommandResult | undefined> {
  // v0.18.189 (contract.json#biometricSignIn.admin): revoke one Face ID phone ({ deviceId }) or every one ({ all: true })
  // of a rider / driver, with the admin's reason (live/LiveBiometricDevices.tsx).
  if (input.action === "admin.rider.biometricRevoke" || input.action === "admin.driver.biometricRevoke") {
    const { deviceId, all } = (input.value ?? {}) as { deviceId?: unknown; all?: unknown };
    const reason = (input.reason ?? "").trim();
    if (!reason) throw new ApiError(400, tr("Write a reason."), { code: "invalid_request", reason: "reason_required", retryable: false });
    const one = typeof deviceId === "string" && deviceId ? deviceId : undefined;
    if (!one && all !== true) throw new ApiError(400, NOT_CONNECTED, { code: "invalid_request", reason: "device_or_all", retryable: false });
    const list = input.action === "admin.rider.biometricRevoke" ? "riders" : "drivers";
    await client.post(`/admin/${list}/${encodeURIComponent(input.targetId)}/biometric-devices/revoke`, { ...(one ? { deviceId: one } : { all: true }), reason: reason.slice(0, 500) }).catch(explained);
    return done("Saved.");
  }
  // v0.18.195 (contract.json#biometricSignIn.invitePush): "Send now" for one country (409 invite_push_off when off).
  if (input.action === "admin.settings.biometricInviteSend") {
    const { country } = (input.value ?? {}) as { country?: unknown };
    if (typeof country !== "string" || !/^[A-Z]{2}$/.test(country)) throw new ApiError(400, NOT_CONNECTED, { code: "invalid_request", reason: "country_required", retryable: false });
    const res = await client.post<{ sent: number; quietHours: number; already: number }>("/admin/biometric-invite/send", { country }).catch(explained);
    return done(tr("Face ID push: {0} sent, {1} skipped for quiet hours (press Send now again in the daytime), {2} already sent or not wanted.", [res?.sent ?? 0, res?.quietHours ?? 0, res?.already ?? 0]));
  }
  return undefined;
}
