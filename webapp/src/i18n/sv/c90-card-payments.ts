/** Swedish dictionary, area c90-card-payments: Dispatch › Rides & stops "Card & Apple Pay" (contract v0.18.223 contract.json#cardPayments; owner 2026-12-14). Add new keys at the end of this file. Merged in ../sv.ts in this order. */
import type { enC90CardPayments } from "../en/c90-card-payments.ts";

export const svC90CardPayments: Record<keyof typeof enC90CardPayments, string> = {
  "Card & Apple Pay": "Kort och Apple Pay",
  "Riders in this zone can pay the ride by card or Apple Pay (Stripe), next to Pay in car. The card is held at booking for the price plus the extra % and only the final price is charged at the end.": "Resenärer i den här zonen kan betala resan med kort eller Apple Pay (Stripe), bredvid Betala i bilen. Kortet reserveras vid bokning för priset plus den extra procenten och bara slutpriset dras i slutet.",
  "Riders can pay by card and Apple Pay": "Resenärer kan betala med kort och Apple Pay",
  "This country is cash only: card and Apple Pay stay off.": "Det här landet har bara kontant betalning: kort och Apple Pay är avstängda.",
  "Off: riders see only Pay in car. Usual value: off until Stripe is connected.": "Av: resenärer ser bara Betala i bilen. Vanligt värde: av tills Stripe är kopplat.",
  "Hold extra %": "Extra reservation %",
  "Held on the card above the price at booking, so a longer ride is covered. 0 to 100, usual value 20.": "Reserveras på kortet utöver priset vid bokning, så att en längre resa täcks. 0 till 100, vanligt värde 20.",
  "Card & Apple Pay could not be read from the server for this zone. Reload the page and try again.": "Kort och Apple Pay kunde inte läsas från servern för den här zonen. Ladda om sidan och försök igen.",
  "Turn on card and Apple Pay in this zone? After you publish, riders here can pay by card and Apple Pay.": "Slå på kort och Apple Pay i den här zonen? Efter publicering kan resenärer här betala med kort och Apple Pay.",
  // v0.18.223 (contract.json#cardPayments.googlePay): Google Pay is back (Android), a name, not translated.
  "Google Pay": "Google Pay",
  // v0.18.223 (cardPayments.googlePay): the payment-method explanation lines name Google Pay.
  "Payment methods are set per country in Settings › Payment methods (Pay in car, card, Apple Pay, Google Pay).": "Betalsätt ställs in per land i Inställningar › Betalsätt (Betala i bilen, kort, Apple Pay, Google Pay).",
  "What the rider can pay with, and the language each app starts in. Pay in car (cash), card, Apple Pay and Google Pay; untick one to turn it off in that country. The wallet stays: one balance per currency, used first (Features › Wallet).": "Vad resenären kan betala med, och vilket språk varje app startar på. Betala i bilen (kontant), kort, Apple Pay och Google Pay; avmarkera ett för att stänga av det i det landet. Plånboken finns kvar: ett saldo per valuta, används först (Funktioner › Plånbok).",
  // Fable 2 follow-up A: Go back to Standard declined at the card question.
  "Not changed: the zone keeps its own settings.": "Inget ändrades: zonen behåller sina egna inställningar.",
  // Fable 2 follow-up E: Go back to Standard reads the live documents; Copy to all zones names a skipped zone.
  "Not changed: the published settings could not be read. Try again.": "Inget ändrades: de publicerade inställningarna kunde inte läsas. Försök igen.",
  "Not copied to {0}: its rider settings could not be read. Try again.": "Inte kopierat till {0}: zonens resenärsinställningar kunde inte läsas. Försök igen.",
};
