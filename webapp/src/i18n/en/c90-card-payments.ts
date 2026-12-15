/** en dictionary, area c90-card-payments: Dispatch › Rides & stops "Card & Apple Pay" (contract v0.18.223 contract.json#cardPayments; owner 2026-12-14). Add new keys at the end of this file. Merged in ../en.ts in this order. */
export const enC90CardPayments = {
  "Card & Apple Pay": "Card & Apple Pay",
  "Riders in this zone can pay the ride by card or Apple Pay (Stripe), next to Pay in car. The card is held at booking for the price plus the extra % and only the final price is charged at the end.": "Riders in this zone can pay the ride by card or Apple Pay (Stripe), next to Pay in car. The card is held at booking for the price plus the extra % and only the final price is charged at the end.",
  "Riders can pay by card and Apple Pay": "Riders can pay by card and Apple Pay",
  "This country is cash only: card and Apple Pay stay off.": "This country is cash only: card and Apple Pay stay off.",
  "Off: riders see only Pay in car. Usual value: off until Stripe is connected.": "Off: riders see only Pay in car. Usual value: off until Stripe is connected.",
  "Hold extra %": "Hold extra %",
  "Held on the card above the price at booking, so a longer ride is covered. 0 to 100, usual value 20.": "Held on the card above the price at booking, so a longer ride is covered. 0 to 100, usual value 20.",
  "Card & Apple Pay could not be read from the server for this zone. Reload the page and try again.": "Card & Apple Pay could not be read from the server for this zone. Reload the page and try again.",
  "Turn on card and Apple Pay in this zone? After you publish, riders here can pay by card and Apple Pay.": "Turn on card and Apple Pay in this zone? After you publish, riders here can pay by card and Apple Pay.",
  // v0.18.223 (contract.json#cardPayments.googlePay): Google Pay is back (Android), a name, not translated.
  "Google Pay": "Google Pay",
  // v0.18.223 (cardPayments.googlePay): the payment-method explanation lines name Google Pay.
  "Payment methods are set per country in Settings › Payment methods (Pay in car, card, Apple Pay, Google Pay).": "Payment methods are set per country in Settings › Payment methods (Pay in car, card, Apple Pay, Google Pay).",
  "What the rider can pay with, and the language each app starts in. Pay in car (cash), card, Apple Pay and Google Pay; untick one to turn it off in that country. The wallet stays: one balance per currency, used first (Features › Wallet).": "What the rider can pay with, and the language each app starts in. Pay in car (cash), card, Apple Pay and Google Pay; untick one to turn it off in that country. The wallet stays: one balance per currency, used first (Features › Wallet).",
  // Fable 2 follow-up A: Go back to Standard declined at the card question.
  "Not changed: the zone keeps its own settings.": "Not changed: the zone keeps its own settings.",
  // Fable 2 follow-up E: Go back to Standard reads the live documents; Copy to all zones names a skipped zone.
  "Not changed: the published settings could not be read. Try again.": "Not changed: the published settings could not be read. Try again.",
  "Not copied to {0}: its rider settings could not be read. Try again.": "Not copied to {0}: its rider settings could not be read. Try again.",
} as const;
