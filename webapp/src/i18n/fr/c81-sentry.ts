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
  "Could not load Sentry. Try again.": "Impossible de charger Sentry. Réessayez.",
  "Latest events": "Derniers événements",
  "Stack": "Pile d’appels",
  "Steps before": "Étapes avant",
  "Sentry: turn sending on or off per app": "Sentry : activer ou désactiver l’envoi par app",
  "Issue": "Problème",
  "Name and phone shown": "Nom et téléphone affichés",
  "View log": "Journal des consultations",
  "Keep the view log (days)": "Conserver le journal (jours)",
  "Off: the app stops sending to Sentry the next time it starts or is opened again.": "Désactivé : l’app arrête d’envoyer à Sentry au prochain démarrage ou retour dans l’app.",
  // v0.18.201 (contract.json#sentryTest.texts): the test event and "Send network errors".
  "Send test event": "Envoyer un événement test",
  "Waiting for the test event…": "En attente de l’événement test…",
  "Test event arrived": "L’événement test est arrivé",
  "No test event yet. The app must be open with Sentry on and its DSN set.": "Pas encore d’événement test. L’app doit être ouverte avec Sentry activé et son DSN défini.",
  "Turn Sentry on for the app first.": "Activez d’abord Sentry pour l’app.",
  "Send network errors": "Envoyer les erreurs réseau",
  // v0.18.204 (contract.json#sentryTest.texts.adminSentryNetErrorsHelp): under "Send network errors" (super only).
  "Each open app may send up to 10 events an hour. During an outage this can use a lot of your Sentry quota. Turn it on to investigate a problem, then turn it off.": "Chaque application ouverte peut envoyer jusqu'à 10 événements par heure. Pendant une panne, cela peut consommer une grande partie de votre quota Sentry. Activez-le pour examiner un problème, puis désactivez-le.",
  "Sentry: send a test event (owner only)": "Sentry : envoyer un événement test (propriétaire seulement)",
};
