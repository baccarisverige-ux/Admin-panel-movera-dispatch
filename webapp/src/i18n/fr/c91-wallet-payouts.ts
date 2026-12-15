/** French dictionary, area c91-wallet-payouts: driver page "Weekly payouts" and "Add or take money" (DRIVER-WALLET-PAYOUT-DETAILS, owner 2026-12-14). Add new keys at the end of this file. Merged in ../fr.ts in this order. */
import type { enC91WalletPayouts } from "../en/c91-wallet-payouts.ts";

export const frC91WalletPayouts: Record<keyof typeof enC91WalletPayouts, string> = {
  "Weekly payouts": "Versements hebdomadaires",
  "Rides and tips": "Courses et pourboires",
  "Add or take money": "Ajouter ou retirer de l'argent",
  "Goes into the driver's next payout and shows in his wallet under Other, with your reason.": "Entre dans le prochain versement du chauffeur et s'affiche dans son portefeuille sous Autres, avec votre motif.",
  "Add or take": "Ajouter ou retirer",
  "Add money (+)": "Ajouter de l'argent (+)",
  "Take money (−)": "Retirer de l'argent (−)",
  "Trip (optional)": "Course (facultatif)",
  "Dispute": "Litige",
  "Correction": "Correction",
  "Saved. It is in the driver's next payout.": "Enregistré. C'est dans le prochain versement du chauffeur.",
  "Type an amount above 0.": "Saisissez un montant supérieur à 0.",
  "Write a reason (3 to 300 characters).": "Écrivez un motif (3 à 300 caractères).",
  // Fable 2 D/E: debt column, the next payout before its run.
  "Debt": "Dette",
  "Carried to next payout": "Reportée au prochain versement",
  "From last week": "De la semaine dernière",
  "Next payout": "Prochain versement",
  "Not run yet": "Pas encore effectué",
  "Saved, not in a payout yet: it goes into the next payout run.": "Enregistré, pas encore dans un versement : il sera inclus au prochain calcul des versements.",
};
