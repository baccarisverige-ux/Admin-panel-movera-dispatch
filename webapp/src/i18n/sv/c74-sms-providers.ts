/** Swedish dictionary, area c74-sms-providers: SMS company order, Infobip first and 46elks as backup (contract v0.18.184 contract.json#smsProviders; owner 2026-11-26 "Infobip + 46elks en secours (Recommandé)"). Add new keys at the end of this file. Merged in ../sv.ts in this order. */
import type { enC74SmsProviders } from "../en/c74-sms-providers.ts";

export const svC74SmsProviders: Record<keyof typeof enC74SmsProviders, string> = {
  "SMS company order": "Ordning för sms-företag",
  "{0} only": "Endast {0}",
  "{0}, then {1} (backup)": "{0}, sedan {1} (reserv)",
  "SMS company order: {0} → {1}": "Ordning för sms-företag: {0} → {1}",
};
