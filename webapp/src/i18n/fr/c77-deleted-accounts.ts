/** French dictionary, area c77-deleted-accounts: People › Deleted accounts and the Support mark of the account_deletion follow-up ticket (contract v0.18.188 contract.json#deletionFollowUp; owner 2026-11-29 "safe way", "add a section in admin for drivers' and riders' deleted account history"). Add new keys at the end of this file. Merged in ../fr.ts in this order. */
import type { enC77DeletedAccounts } from "../en/c77-deleted-accounts.ts";

export const frC77DeletedAccounts: Record<keyof typeof enC77DeletedAccounts, string> = {
  "Deleted accounts": "Comptes supprimés",
  "Every account deletion of drivers and riders. The phone number is never shown; after the erase only the anonymised id and the dates.": "Toutes les suppressions de comptes des chauffeurs et des passagers. Le numéro de téléphone n'est jamais affiché ; après l'effacement, seuls l'identifiant anonymisé et les dates restent.",
  "Follow-up only: the deletion cannot be blocked or undone from here.": "Suivi uniquement : la suppression ne peut être ni bloquée ni annulée d'ici.",
  "Started by": "Lancée par",
  "Kept by law": "Conservé par la loi",
  "Follow-up ticket": "Ticket de suivi",
  "Personal data erased on {0}": "Données personnelles effacées le {0}",
  "Closed, pending erase ({0} days left)": "Fermé, effacement en attente ({0} jours restants)",
  "An admin": "Un admin",
  "The driver in the app": "Le chauffeur dans l'app",
  "The rider in the app": "Le passager dans l'app",
  "Trips: {0}": "Courses : {0}",
  "Earnings: {0}": "Gains : {0}",
  "Wallet: {0}": "Portefeuille : {0}",
  "Debts: {0}": "Dettes : {0}",
  "Open {0} days": "Ouvert depuis {0} jours",
  "Open {0} h": "Ouvert depuis {0} h",
  "Account deleted": "Compte supprimé",
  "No deleted accounts.": "Aucun compte supprimé.",
  "Live data only: sign in to the Movera server to see the deleted accounts.": "Données réelles uniquement : connectez-vous au serveur Movera pour voir les comptes supprimés.",
};
