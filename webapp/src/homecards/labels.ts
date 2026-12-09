import type { Lang } from "./model.ts";

/** Page texts in en, sv and fr. Moved into the shared i18n files when the page is mounted (after #435). */
const en = {
  title: "Home cards", crumb: "Riders › Promotions", newCard: "+ New default card", defaults: "Default cards", banners: "Banners (from Content)", // i18n-ignore: this file is the sv/en/fr dictionary
  defaultCard: "Default card", planAhead: "Plan ahead", fromContent: "From Content · edit in Content", lastCard: "Last card: cannot turn off",
  story: "{n} cards on → shown as a story ({n} bars, {s} s each)", likeToday: "1 card on → shown like today (no story, no bars)",
  riderSees: "Rider sees", serve: "Show Home cards to riders in this country (home.cards.serve)", readOnly: "Read only: changes need settings.publish.",
  edit: "Edit", save: "Save", cancel: "Cancel", useIt: "Use it", picture: "Picture", choosePicture: "Choose picture…", zoom: "Zoom",
  cardTitle: "Title", body: "Text", button: "Button", alt: "Picture description (spoken)", action: "Button action", colour: "Card colour", on: "On",
  dragHint: "Drag to move the picture; the frame is the card's picture box (3:4).",
  open_schedule: "Open schedule (today's card)", open_plan_ride: "Open Plan your ride", open_safety: "Open Safety", open_promotion_details: "Open promotion details",
  texts_required: "Title, text and button are needed in sv, en and fr (40 / 80 / 20 characters).", alt_required: "A picture needs its description in sv, en and fr.",
  unknown_action: "Pick an action from the list.", bad_colour: "Colour must be #RRGGBB.", image_bad_type: "Use a JPEG, PNG or WebP picture.", image_too_big: "The picture is over 8 MB.",
  last_card_on: "At least one card must stay on in the country.",
};
export type Labels = typeof en;
const sv: Labels = {
  title: "Hemkort", crumb: "Resenärer › Kampanjer", newCard: "+ Nytt standardkort", defaults: "Standardkort", banners: "Banners (från Innehåll)", // i18n-ignore
  defaultCard: "Standardkort", planAhead: "Planera i förväg", fromContent: "Från Innehåll · ändra i Innehåll", lastCard: "Sista kortet: kan inte stängas av",
  story: "{n} kort på → visas som en story ({n} staplar, {s} s var)", likeToday: "1 kort på → visas som idag (ingen story)",
  riderSees: "Resenären ser", serve: "Visa hemkort för resenärer i landet (home.cards.serve)", readOnly: "Endast läsning: ändringar kräver settings.publish.",
  edit: "Ändra", save: "Spara", cancel: "Avbryt", useIt: "Använd", picture: "Bild", choosePicture: "Välj bild…", zoom: "Zoom",
  cardTitle: "Rubrik", body: "Text", button: "Knapp", alt: "Bildbeskrivning (uppläst)", action: "Knappens åtgärd", colour: "Kortfärg", on: "På",
  dragHint: "Dra för att flytta bilden; ramen är kortets bildruta (3:4).",
  open_schedule: "Öppna bokning (dagens kort)", open_plan_ride: "Öppna Planera resa", open_safety: "Öppna Säkerhet", open_promotion_details: "Öppna kampanjdetaljer",
  texts_required: "Rubrik, text och knapp behövs på sv, en och fr (40 / 80 / 20 tecken).", alt_required: "En bild behöver beskrivning på sv, en och fr.",
  unknown_action: "Välj en åtgärd i listan.", bad_colour: "Färgen måste vara #RRGGBB.", image_bad_type: "Använd JPEG, PNG eller WebP.", image_too_big: "Bilden är över 8 MB.",
  last_card_on: "Minst ett kort måste vara på i landet.",
};
const fr: Labels = {
  title: "Cartes d'accueil", crumb: "Passagers › Promotions", newCard: "+ Nouvelle carte", defaults: "Cartes par défaut", banners: "Bannières (du Contenu)", // i18n-ignore
  defaultCard: "Carte par défaut", planAhead: "Planifier", fromContent: "Du Contenu · modifier dans Contenu", lastCard: "Dernière carte : impossible de la désactiver",
  story: "{n} cartes actives → en story ({n} barres, {s} s chacune)", likeToday: "1 carte active → comme aujourd'hui (pas de story)",
  riderSees: "Le passager voit", serve: "Afficher les cartes aux passagers de ce pays (home.cards.serve)", readOnly: "Lecture seule : il faut settings.publish.",
  edit: "Modifier", save: "Enregistrer", cancel: "Annuler", useIt: "Utiliser", picture: "Image", choosePicture: "Choisir une image…", zoom: "Zoom",
  cardTitle: "Titre", body: "Texte", button: "Bouton", alt: "Description de l'image (lue)", action: "Action du bouton", colour: "Couleur", on: "Active",
  dragHint: "Glissez pour déplacer l'image ; le cadre est la zone image de la carte (3:4).",
  open_schedule: "Ouvrir la réservation (carte actuelle)", open_plan_ride: "Ouvrir Planifier un trajet", open_safety: "Ouvrir Sécurité", open_promotion_details: "Ouvrir la promotion",
  texts_required: "Titre, texte et bouton requis en sv, en et fr (40 / 80 / 20 caractères).", alt_required: "Une image doit avoir sa description en sv, en et fr.",
  unknown_action: "Choisissez une action de la liste.", bad_colour: "La couleur doit être #RRGGBB.", image_bad_type: "Utilisez JPEG, PNG ou WebP.", image_too_big: "L'image dépasse 8 Mo.",
  last_card_on: "Au moins une carte doit rester active dans le pays.",
};
export const LABELS: Record<Lang, Labels> = { en, sv, fr };
