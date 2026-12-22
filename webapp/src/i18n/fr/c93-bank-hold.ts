/** French dictionary, area c93-bank-hold: driver page bank change pause, Payments › Card pause hours, Mark as paid confirm (contract v0.18.226 contract.json#payoutHold.bankChange; Fable fix plan step 12, owner Q4 2026-12-16). Add new keys at the end of this file. Merged in ../fr.ts in this order. */
import type { enC93BankHold } from "../en/c93-bank-hold.ts";

export const frC93BankHold: Record<keyof typeof enC93BankHold, string> = {
  "Bank account changed": "Compte bancaire modifié",
  "Payouts paused until {0}: bank account changed from •••• {1} to •••• {2}.": "Versements suspendus jusqu'au {0} : compte bancaire changé de •••• {1} à •••• {2}.",
  "Payouts paused until {0}: first bank account •••• {1} on an active payout account.": "Versements suspendus jusqu'au {0} : premier compte bancaire •••• {1} sur un compte de versement actif.",
  "Release early": "Lever plus tôt",
  "Released. The driver is paid at the next payout run.": "Levé. Le chauffeur est payé au prochain versement.",
  "No bank change pause is running for this driver any more. The page was reloaded.": "Plus aucune suspension après changement de banque pour ce chauffeur. La page a été rechargée.",
  "Pause after a bank change": "Suspension après changement de banque",
  "When a driver's bank account for payouts changes, all his payouts wait this many hours, and he is told by app, SMS and e-mail. 0 = off.": "Quand le compte bancaire de versement d'un chauffeur change, tous ses versements attendent ce nombre d'heures et il est prévenu par l'app, SMS et e-mail. 0 = désactivé.",
  "Saved. It applies to the next bank change; a running pause keeps its end.": "Enregistré. Cela s'applique au prochain changement de banque ; une suspension en cours garde sa fin.",
  "This driver changed bank account (from •••• {0} to •••• {1}). Payouts are paused until {2}. Mark this payout paid anyway?": "Ce chauffeur a changé de compte bancaire (de •••• {0} à •••• {1}). Les versements sont suspendus jusqu'au {2}. Marquer ce versement payé quand même ?",
  "This driver added a bank account (•••• {0}). Payouts are paused until {1}. Mark this payout paid anyway?": "Ce chauffeur a ajouté un compte bancaire (•••• {0}). Les versements sont suspendus jusqu'au {1}. Marquer ce versement payé quand même ?",
  "SMS": "SMS",
  "sent": "envoyé",
  "failed": "échec",
  "waiting": "en attente",
  "no e-mail on file": "pas d'e-mail enregistré",
  "Release a bank change pause early": "Lever plus tôt une suspension après changement de banque",
  "Change the pause after a bank change": "Modifier la suspension après changement de banque",
  "Mark paid anyway": "Marquer payé quand même",
  "Stripe payouts: being set to manual (paused)…": "Versements Stripe : passage en manuel (suspendus)…",
  "Stripe payouts: manual (paused) while the pause runs.": "Versements Stripe : manuels (suspendus) pendant la suspension.",
  "Stripe payouts: still manual; the usual schedule is being set back.": "Versements Stripe : encore manuels ; le calendrier habituel est en cours de rétablissement.",
  "No longer in fleet {0}, with money earned there": "N'est plus dans la flotte {0}, avec de l'argent gagné dans cette flotte",
  "Releasing sends ALL waiting money to the driver, also the part earned in the fleet.": "Le déblocage envoie TOUT l'argent en attente au chauffeur, y compris la part gagnée dans la flotte.",
};
