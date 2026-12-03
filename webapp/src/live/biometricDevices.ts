import { tr } from "../i18n/core.ts";

/** Contract v0.18.189 (contract.json#biometricSignIn.admin): the Face ID devices card's pure parts (live/LiveBiometricDevices.tsx). */
export type AdminBiometricDevice = { deviceId: string; platform: "ios" | "android"; kind: "face" | "fingerprint" | "iris" | "unknown"; createdAt: string; lastUsedAt: string | null; lastSmsAt: string };

export const BIOMETRIC_PERMISSIONS = {
  rider: { read: "riders.read", revoke: "riders.block", command: "admin.rider.biometricRevoke", list: "riders" },
  driver: { read: "drivers.read", revoke: "drivers.activate", command: "admin.driver.biometricRevoke", list: "drivers" },
} as const;

export const BIOMETRIC_COMMANDS = ["admin.rider.biometricRevoke", "admin.driver.biometricRevoke"] as const;

export function biometricDevicesPath(kind: "rider" | "driver", id: string): string {
  return `/admin/${BIOMETRIC_PERMISSIONS[kind].list}/${encodeURIComponent(id)}/biometric-devices`;
}

/** "iPhone · Face ID", "Android · fingerprint". */
export function biometricLine(device: AdminBiometricDevice): string {
  const phone = device.platform === "ios" ? "iPhone" : "Android";
  const method = device.kind === "face" ? (device.platform === "ios" ? "Face ID" : tr("face unlock")) : device.kind === "fingerprint" ? (device.platform === "ios" ? "Touch ID" : tr("fingerprint")) : tr("biometrics");
  return `${phone} · ${method}`;
}

/** What the confirm step says will happen (contract.json#biometricSignIn.adminRevoke + smsAskedWhen + adminRevokeHolds, v0.18.195). */
export function biometricRevokeDetails(): string[] {
  return [
    tr("The phone can no longer sign in with Face ID. At its next sign-in the person types an SMS code and can turn Face ID on again."),
    tr("The person stays signed in until the session ends, but that phone cannot turn Face ID on again until an SMS sign-in. Your reason is kept in the audit and is not shown to them."),
  ];
}
