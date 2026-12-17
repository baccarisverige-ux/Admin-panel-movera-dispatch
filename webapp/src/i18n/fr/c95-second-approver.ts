/** French dictionary, area c95-second-approver: second approver for admin refunds (setting, approvals queue, 202 text, single-admin code) (contract v0.18.226 contract.json#adminApproval; fix plan 13b, owner Q5 + P1 4a). Add new keys at the end of this file. Merged in ../fr.ts in this order. */
import type { enC95SecondApprover } from "../en/c95-second-approver.ts";

export const frC95SecondApprover: Record<keyof typeof enC95SecondApprover, string> = {
  "Second approver for refunds": "Second approbateur pour les remboursements",
  "A second admin must approve admin refunds over the maximum. Default ON; 2 000 kr and 180 EUR; a currency without a maximum always needs the second approver. Only a super admin changes it, with a reason and their two-step code; every change is in the audit.": "Un second administrateur doit approuver les remboursements au-dessus du maximum. Par défaut ACTIVÉ ; 2 000 kr et 180 EUR ; une devise sans maximum demande toujours le second approbateur. Seul un super administrateur le modifie, avec une raison et son code en deux étapes ; chaque modification est dans le journal d'audit.",
  "no maximum (always held)": "pas de maximum (toujours en attente)",
  "Second approver on": "Second approbateur activé",
  "Maximum in {0}": "Maximum en {0}",
  "A maximum must be a number above 0.": "Un maximum doit être un nombre supérieur à 0.",
  "A second admin must approve your own request.": "Un autre administrateur doit approuver votre propre demande.",
  "Set up two-step sign-in to approve amounts over the limit.": "Configurez la connexion en deux étapes pour approuver des montants au-dessus de la limite.",
  "This amount is over the limit. Enter your two-step sign-in code to approve it yourself.": "Ce montant dépasse la limite. Saisissez votre code de connexion en deux étapes pour l'approuver vous-même.",
  "This request is already approved.": "Cette demande est déjà approuvée.",
  "This request is already rejected.": "Cette demande est déjà refusée.",
  "This request expired.": "Cette demande a expiré.",
  "My requests that were not approved": "Mes demandes non approuvées",
  "Nothing waits.": "Rien n'attend.",
  "Trip refund": "Remboursement de course",
  "Refund paid by hand": "Remboursement payé à la main",
  "Fee card refund": "Remboursement de frais sur carte",
  "Over the limit: waiting for a second admin.": "Au-dessus de la limite : en attente d'un second administrateur.",
  "Your two-step code (only admin)": "Votre code en deux étapes (seul administrateur)",
  "Approve it myself": "L'approuver moi-même",
  "Change the second approver for refunds": "Modifier le second approbateur des remboursements",
  "Approve a request": "Approuver une demande",
  "Reject a request": "Refuser une demande",
};
