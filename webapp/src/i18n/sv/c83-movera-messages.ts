/** Swedish dictionary, area c83-movera-messages: Admin › Support "New message" to drivers (contract v0.18.202 contract.json#driverNoticeGroups.moveraSend; Fable 2026-12-05). Add new keys at the end of this file. Merged in ../sv.ts in this order. */
import type { enC83MoveraMessages } from "../en/c83-movera-messages.ts";

export const svC83MoveraMessages: Record<keyof typeof enC83MoveraMessages, string> = {
  "New message": "Nytt meddelande",
  "Message from Movera to drivers": "Meddelande från Movera till förare",
  "One driver": "En förare",
  "Several drivers": "Flera förare",
  "Driver ids": "Förar-id",
  "{0} drivers get this message.": "{0} förare får meddelandet.",
  "Type {0} to send to all drivers.": "Skriv {0} för att skicka till alla förare.",
  "Number of drivers": "Antal förare",
  "Sent. {0} drivers will get it.": "Skickat. {0} förare får det.",
  "Not valid ids: {0}": "Ogiltiga id: {0}",
  "Choose one driver.": "Välj en förare.",
  "Add at least one driver id.": "Lägg till minst ett förar-id.",
  "At most 500 drivers at once. Use All drivers.": "Högst 500 förare åt gången. Använd Alla förare.",
  "Write a title (1-80 characters).": "Skriv en rubrik (1-80 tecken).",
  "Write the message (1-2000 characters).": "Skriv meddelandet (1-2000 tecken).",
  "Ticket origin": "Ärendets ursprung",
  "From Movera": "Från Movera",
  "From the person": "Från personen",
  "Unread reply": "Oläst svar",
  "Close ticket": "Stäng ärendet",
  "Ticket closed.": "Ärendet stängt.",
  "Message several or all drivers": "Skicka meddelande till flera eller alla förare",
  "Notify drivers with no favourite areas": "Avisera förare utan favoritområden",
  "Booked-ride notices go to drivers whose favourite areas hold the pickup. On: drivers with no favourite areas get them too. Off: they get none, but still see the rides in Booked rides.": "Aviseringar om bokade resor går till förare vars favoritområden innehåller upphämtningen. På: förare utan favoritområden får dem också. Av: de får inga, men ser ändå resorna i Bokade resor.",
};
