/** French dictionary, area c83-movera-messages: Admin › Support "New message" to drivers (contract v0.18.202 contract.json#driverNoticeGroups.moveraSend; Fable 2026-12-05). Add new keys at the end of this file. Merged in ../fr.ts in this order. */
import type { enC83MoveraMessages } from "../en/c83-movera-messages.ts";

export const frC83MoveraMessages: Record<keyof typeof enC83MoveraMessages, string> = {
  "New message": "Nouveau message",
  "Message from Movera to drivers": "Message de Movera aux chauffeurs",
  "One driver": "Un chauffeur",
  "Several drivers": "Plusieurs chauffeurs",
  "Driver ids": "Identifiants des chauffeurs",
  "{0} drivers get this message.": "{0} chauffeurs recevront ce message.",
  "Type {0} to send to all drivers.": "Tapez {0} pour envoyer à tous les chauffeurs.",
  "Number of drivers": "Nombre de chauffeurs",
  "Sent. {0} drivers will get it.": "Envoyé. {0} chauffeurs le recevront.",
  "Not valid ids: {0}": "Identifiants non valides : {0}",
  "Choose one driver.": "Choisissez un chauffeur.",
  "Add at least one driver id.": "Ajoutez au moins un identifiant de chauffeur.",
  "At most 500 drivers at once. Use All drivers.": "500 chauffeurs au plus à la fois. Utilisez Tous les chauffeurs.",
  "Write a title (1-80 characters).": "Écrivez un titre (1 à 80 caractères).",
  "Write the message (1-2000 characters).": "Écrivez le message (1 à 2000 caractères).",
  "Ticket origin": "Origine du ticket",
  "From Movera": "De Movera",
  "From the person": "De la personne",
  "Unread reply": "Réponse non lue",
  "Close ticket": "Fermer le ticket",
  "Ticket closed.": "Ticket fermé.",
  "Message several or all drivers": "Écrire à plusieurs ou à tous les chauffeurs",
  "Notify drivers with no favourite areas": "Prévenir les chauffeurs sans zones favorites",
  "Booked-ride notices go to drivers whose favourite areas hold the pickup. On: drivers with no favourite areas get them too. Off: they get none, but still see the rides in Booked rides.": "Les avis de courses programmées vont aux chauffeurs dont les zones favorites contiennent la prise en charge. Activé : les chauffeurs sans zone favorite les reçoivent aussi. Désactivé : ils n’en reçoivent pas, mais voient toujours les courses dans Courses programmées.",
};
