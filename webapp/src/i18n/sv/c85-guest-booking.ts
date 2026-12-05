/** Swedish dictionary, area c85-guest-booking: guest booking, "For <guest>", Dispatch › Rides "Book for someone else" (contract v0.18.205 contract.json#guestBooking; Fable guest booking admin step). Add new keys at the end of this file. Merged in ../sv.ts in this order. */
import type { enC85GuestBooking } from "../en/c85-guest-booking.ts";

export const svC85GuestBooking: Record<keyof typeof enC85GuestBooking, string> = {
  "Book for someone else": "Boka åt någon annan",
  "Lets riders book a ride for someone else and type that person's name. The driver sees the name after accepting; the booking, payment and receipt stay with the rider.": "Låter resenärer boka en resa åt någon annan och skriva in personens namn. Föraren ser namnet efter att ha accepterat; bokningen, betalningen och kvittot stannar hos resenären.",
  "For {0}": "För {0}",
  "Guest ride": "Gästresa",
  "Matched the guest's name": "Träff på gästens namn",
  "Matched the rider's name": "Träff på resenärens namn",
  "Receipt shows: For {0}": "Kvittot visar: För {0}",
};
