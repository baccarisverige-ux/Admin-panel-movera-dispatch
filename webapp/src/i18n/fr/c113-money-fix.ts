/** French dictionary, area c113-money-fix: the money check of 2026-12-29 (contract v0.18.343). The first group (payout below 0) is PROPOSED: the owner has not approved it yet. The round 2 group (of which settled against debt and the money alerts) is APPROVED by the owner on 2026-12-29 (typed, passed on by the boss). Add new keys at the end of this file. Merged in ../fr.ts in this order. */
export const frC113MoneyFix = {
  // Payouts, a payout below 0 (no Mark as paid) and the refusal payout_below_zero
  "This driver owes Movera on this payout. Use \"Driver paid Movera\" with the amount received.": "Ce chauffeur doit de l’argent à Movera sur ce versement. Utilisez « Le chauffeur a payé Movera » avec le montant reçu.",
  // v0.18.343 round 2: of which settled against debt; the money alerts cash_short, fee_waived, payout_missed. APPROVED by the owner 2026-12-29.
  "Of which settled against debt: {0}": "Dont réglé sur la dette : {0}",
  "A cash count below the amount owed was refused": "Un montant en espèces inférieur au dû a été refusé",
  "A driver sent a pay-in-car cash count below what the rider owes. Nothing was booked; the app asked again. Check the ride. Stays until you mark it done.": "Un chauffeur a envoyé un montant en espèces inférieur à ce que le client doit. Rien n’a été enregistré ; l’app a redemandé. Vérifiez la course. Reste affiché jusqu’à ce que vous le marquiez comme traité.",
  "A rider fee was waived at the wallet floor": "Des frais client ont été annulés au plancher du portefeuille",
  "Part or all of a cancel or no-show fee was not written to the rider's wallet because it is at its lowest allowed balance. Movera carries that part. Stays until you mark it done.": "Tout ou partie de frais d’annulation ou d’absence n’a pas été inscrit au portefeuille du client, car il est à son solde minimum autorisé. Movera prend cette part en charge. Reste affiché jusqu’à ce que vous le marquiez comme traité.",
  "Ride money in no payout": "Argent de courses dans aucun versement",
  "A driver has ride money older than a weekly payout already made for him that is in no payout. Solved when the money is in a payout.": "Un chauffeur a de l’argent de courses plus ancien qu’un versement hebdomadaire déjà fait pour lui, et qui n’est dans aucun versement. Résolu quand l’argent est dans un versement.",
  "Counted {0}, owed {1} · {2}": "Compté {0}, dû {1} · {2}",
  "Waived {0} of {1} · {2}": "Annulé {0} sur {1} · {2}",
  "{0} has ride money in no payout": "{0} a de l’argent de courses dans aucun versement",
  "{0} from {1} on": "{0} depuis le {1}",
};
