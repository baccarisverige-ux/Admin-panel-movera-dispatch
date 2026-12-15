/** French dictionary, area c90-card-payments: Dispatch › Rides & stops "Card & Apple Pay" (contract v0.18.223 contract.json#cardPayments; owner 2026-12-14). Add new keys at the end of this file. Merged in ../fr.ts in this order. */
import type { enC90CardPayments } from "../en/c90-card-payments.ts";

export const frC90CardPayments: Record<keyof typeof enC90CardPayments, string> = {
  "Card & Apple Pay": "Carte et Apple Pay",
  "Riders in this zone can pay the ride by card or Apple Pay (Stripe), next to Pay in car. The card is held at booking for the price plus the extra % and only the final price is charged at the end.": "Les passagers de cette zone peuvent payer la course par carte ou Apple Pay (Stripe), en plus du paiement à bord. La carte est bloquée à la réservation pour le prix plus le pourcentage en plus, et seul le prix final est débité à la fin.",
  "Riders can pay by card and Apple Pay": "Les passagers peuvent payer par carte et Apple Pay",
  "This country is cash only: card and Apple Pay stay off.": "Ce pays est en espèces uniquement : carte et Apple Pay restent désactivés.",
  "Off: riders see only Pay in car. Usual value: off until Stripe is connected.": "Désactivé : les passagers ne voient que Payer à bord. Valeur habituelle : désactivé tant que Stripe n'est pas connecté.",
  "Hold extra %": "Blocage en plus (%)",
  "Held on the card above the price at booking, so a longer ride is covered. 0 to 100, usual value 20.": "Bloqué sur la carte en plus du prix à la réservation, pour couvrir une course plus longue. 0 à 100, valeur habituelle 20.",
  "Card & Apple Pay could not be read from the server for this zone. Reload the page and try again.": "Carte et Apple Pay n'a pas pu être lu depuis le serveur pour cette zone. Rechargez la page et réessayez.",
  "Turn on card and Apple Pay in this zone? After you publish, riders here can pay by card and Apple Pay.": "Activer la carte et Apple Pay dans cette zone ? Après la publication, les passagers d'ici pourront payer par carte et Apple Pay.",
  // v0.18.223 (contract.json#cardPayments.googlePay): Google Pay is back (Android), a name, not translated.
  "Google Pay": "Google Pay",
  // v0.18.223 (cardPayments.googlePay): the payment-method explanation lines name Google Pay.
  "Payment methods are set per country in Settings › Payment methods (Pay in car, card, Apple Pay, Google Pay).": "Les moyens de paiement se règlent par pays dans Réglages › Moyens de paiement (Payer à bord, carte, Apple Pay, Google Pay).",
  "What the rider can pay with, and the language each app starts in. Pay in car (cash), card, Apple Pay and Google Pay; untick one to turn it off in that country. The wallet stays: one balance per currency, used first (Features › Wallet).": "Ce avec quoi le passager peut payer, et la langue de départ de chaque app. Payer à bord (espèces), carte, Apple Pay et Google Pay ; décochez-en un pour le désactiver dans ce pays. Le portefeuille reste : un solde par devise, utilisé en premier (Fonctionnalités › Portefeuille).",
  // Fable 2 follow-up A: Go back to Standard declined at the card question.
  "Not changed: the zone keeps its own settings.": "Rien n'a changé : la zone garde ses propres réglages.",
  // Fable 2 follow-up E: Go back to Standard reads the live documents; Copy to all zones names a skipped zone.
  "Not changed: the published settings could not be read. Try again.": "Rien n'a changé : les réglages publiés n'ont pas pu être lus. Réessayez.",
  "Not copied to {0}: its rider settings could not be read. Try again.": "Non copié vers {0} : les réglages passagers de la zone n'ont pas pu être lus. Réessayez.",
};
