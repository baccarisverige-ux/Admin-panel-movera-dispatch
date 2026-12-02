/** French dictionary, area c81-sentry (contract v0.18.196 contract.json#sentry). Merged in ../fr.ts in this order. */
import type { enC81Sentry } from "../en/c81-sentry.ts";

export const frC81Sentry: Record<keyof typeof enC81Sentry, string> = {
  "Sentry": "Sentry",
  "Sentry is not configured": "Sentry n’est pas configuré",
  "Send to Sentry": "Envoyer à Sentry",
  "Occurrences": "Occurrences",
  "Users": "Utilisateurs",
  "No issues": "Aucun problème",
  "Crashes, native crashes and app hangs that Sentry caught for this app, last seen first. Sentry gets only an internal user id and the role, never a name, phone, e-mail or address.": "Plantages, plantages natifs et blocages que Sentry a détectés pour cette app, les plus récents d’abord. Sentry ne reçoit qu’un identifiant interne et le rôle, jamais un nom, un téléphone, un e-mail ou une adresse.",
  "Name and phone are shown only to the owner and support; every view is logged.": "Le nom et le téléphone ne sont montrés qu’au propriétaire et au support ; chaque consultation est enregistrée.",
  "Off: this app sends nothing to Sentry.": "Désactivé : cette app n’envoie rien à Sentry.",
  "Could not load Sentry. Try again.": "Impossible de charger Sentry. Réessayez.",
  "Latest events": "Derniers événements",
  "Stack": "Pile d’appels",
  "Steps before": "Étapes avant",
  "Sentry: turn sending on or off per app": "Sentry : activer ou désactiver l’envoi par app",
};
