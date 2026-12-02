/** Swedish dictionary, area c81-sentry (contract v0.18.196 contract.json#sentry). Merged in ../sv.ts in this order. */
import type { enC81Sentry } from "../en/c81-sentry.ts";

export const svC81Sentry: Record<keyof typeof enC81Sentry, string> = {
  "Sentry": "Sentry",
  "Sentry is not configured": "Sentry är inte konfigurerat",
  "Send to Sentry": "Skicka till Sentry",
  "Occurrences": "Förekomster",
  "Users": "Användare",
  "No issues": "Inga problem",
  "Crashes, native crashes and app hangs that Sentry caught for this app, last seen first. Sentry gets only an internal user id and the role, never a name, phone, e-mail or address.": "Krascher, inbyggda krascher och frysningar som Sentry fångade för den här appen, senast sedda först. Sentry får bara ett internt användar-id och rollen, aldrig namn, telefon, e-post eller adress.",
  "Name and phone are shown only to the owner and support; every view is logged.": "Namn och telefon visas bara för ägaren och support; varje visning loggas.",
  "Off: this app sends nothing to Sentry.": "Av: den här appen skickar inget till Sentry.",
  "Could not load Sentry. Try again.": "Kunde inte läsa Sentry. Försök igen.",
  "Latest events": "Senaste händelserna",
  "Stack": "Stack",
  "Steps before": "Steg innan",
  "Sentry: turn sending on or off per app": "Sentry: slå på eller av sändning per app",
};
