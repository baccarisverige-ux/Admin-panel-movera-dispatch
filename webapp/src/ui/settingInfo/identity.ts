import type { SettingInfoText } from "../SettingInfo.ts";

/** Job 33: the English "i" text of Settings › Virtual session (identity check) (config/IdentityCheckPanel.tsx), from the server rules (src/identity). */
const t = (what: string, where: string, range: string, deflt: string, example: string, extremes: string): SettingInfoText => ({ what, where, range, default: deflt, example, extremes });

export const IDENTITY_INFO: Readonly<Record<string, SettingInfoText>> = {
  "settings.identityCheck.enabled": t(
    "Whether a new driver does the virtual session as a live face scan in the driver app. The scan never approves anyone: a person at Movera approves or rejects.",
    "Drivers of the country picked at the top whose virtual session is not approved yet, in a driver app that can scan. Admins who approve papers see the waiting checks in Identity checks.",
    "ON or OFF. ON needs an identity provider connected to the server.",
    "OFF in every country.",
    "Sweden ON: a new driver turns their head as asked; the check then waits in the list until an admin decides.",
    "OFF: drivers see today's page and an admin marks the session as held. ON: every scan, three failed tries or an app that cannot prove it is real waits for a person.",
  ),
};
