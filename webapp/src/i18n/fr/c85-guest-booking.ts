/** French dictionary, area c85-guest-booking: guest booking, "For <guest>", Dispatch › Rides "Book for someone else" (contract v0.18.205 contract.json#guestBooking; Fable guest booking admin step). Add new keys at the end of this file. Merged in ../fr.ts in this order. */
import type { enC85GuestBooking } from "../en/c85-guest-booking.ts";

export const frC85GuestBooking: Record<keyof typeof enC85GuestBooking, string> = {
  "Book for someone else": "Réserver pour quelqu'un d'autre",
  "Lets riders book a ride for someone else and type that person's name. The driver sees the name after accepting; the booking, payment and receipt stay with the rider.": "Permet aux passagers de réserver une course pour quelqu'un d'autre et de saisir son nom. Le chauffeur voit le nom après avoir accepté ; la réservation, le paiement et le reçu restent au passager.",
  "For {0}": "Pour {0}",
  "Guest ride": "Course invité",
  "Matched the guest's name": "Correspond au nom de l'invité",
  "Matched the rider's name": "Correspond au nom du passager",
  "Receipt shows: For {0}": "Le reçu indique : Pour {0}",
};
