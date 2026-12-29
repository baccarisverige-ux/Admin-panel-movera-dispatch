import { currentLanguage } from "../../i18n/core.ts";
import { timeOf, type MessageLang, type When } from "./model.ts";

/**
 * The page's own words in English, Swedish and French (every key in all three, checked by the compiler). They stay in
 * this folder so the page is new files only while other work changes the shared dictionaries.
 */
const EN = {
  heading: "Automatic messages",
  intro: "Sent by themselves in the support chat. {name} becomes the first name.",
  languages: "Language of the messages",
  beginning: "Beginning",
  during: "During the conversation",
  end: "End",
  person_wrote: "When the person writes",
  support_took: "When support takes the chat",
  support_silent: "When support has not answered for {time}",
  person_silent: "When the person has not answered for {time}",
  finished: "When support presses Finish",
  reopened: "When support opens the conversation again",
  whenChoice: "When it is sent",
  support_silent_choice: "When support has not answered",
  person_silent_choice: "When the person has not answered",
  add: "Add a message",
  remove: "Remove this message",
  time: "Time",
  unit: "Minutes or hours",
  minutes: "min",
  hours: "h",
  minuteOne: "{n} minute",
  minuteMany: "{n} minutes",
  hourOne: "{n} hour",
  hourMany: "{n} hours",
  noTime: "…",
  free: "Free a chat when support has not answered for",
  freeHelp: "Then anybody in support can take it.",
  freeLocked: "Only a Super admin can change this time.",
  own: "Own number",
  save: "Save",
  undo: "Undo changes",
  unsaved: "Changes not saved",
  saved: "Saved.",
  nothing: "Everything is saved.",
  readOnly: "Only admins who can edit settings can change these.",
  loading: "Loading.",
  missingText: "Write the text in {language}: {message}",
  badTime: "Write a whole number, from 1 minute to 7 days: {message}",
  badFree: "Write a whole number, from 10 minutes to 24 hours: {message}",
  noName: "{placeholder} only works when support takes the chat or finishes it. Remove it from: {message}",
  full: "No more than {n} messages.",
  notYet: "The server does not have automatic messages yet.",
  conflict: "Somebody else saved first. Your changes are still here. Copy what you need, then press Undo changes to see theirs.",
} as const;
export type TextKey = keyof typeof EN;

const SV: Record<TextKey, string> = {
  heading: "Automatiska meddelanden",
  intro: "Skickas av sig själva i supportchatten. {name} blir förnamnet.",
  languages: "Meddelandenas språk",
  beginning: "Början",
  during: "Under konversationen",
  end: "Slutet",
  person_wrote: "När personen skriver",
  support_took: "När supporten tar chatten",
  support_silent: "När supporten inte har svarat på {time}",
  person_silent: "När personen inte har svarat på {time}",
  finished: "När supporten trycker på Avsluta",
  reopened: "När supporten öppnar konversationen igen",
  whenChoice: "När det skickas",
  support_silent_choice: "När supporten inte har svarat",
  person_silent_choice: "När personen inte har svarat",
  add: "Lägg till ett meddelande",
  remove: "Ta bort meddelandet",
  time: "Tid",
  unit: "Minuter eller timmar",
  minutes: "min",
  hours: "tim",
  minuteOne: "{n} minut",
  minuteMany: "{n} minuter",
  hourOne: "{n} timme",
  hourMany: "{n} timmar",
  noTime: "…",
  free: "Släpp en chatt när supporten inte har svarat på",
  freeHelp: "Sedan kan vem som helst i supporten ta den.",
  freeLocked: "Bara en Super admin kan ändra den här tiden.",
  own: "Eget antal",
  save: "Spara",
  undo: "Ångra ändringar",
  unsaved: "Ändringarna är inte sparade",
  saved: "Sparat.",
  nothing: "Allt är sparat.",
  readOnly: "Bara administratörer som får ändra inställningar kan ändra det här.",
  loading: "Laddar.",
  missingText: "Skriv texten på {language}: {message}",
  badTime: "Skriv ett heltal, från 1 minut till 7 dagar: {message}",
  badFree: "Skriv ett heltal, från 10 minuter till 24 timmar: {message}",
  noName: "{placeholder} fungerar bara när supporten tar chatten eller avslutar den. Ta bort det från: {message}",
  full: "Högst {n} meddelanden.",
  notYet: "Servern har inte automatiska meddelanden än.",
  conflict: "Någon annan sparade först. Dina ändringar finns kvar här. Kopiera det du behöver och tryck sedan på Ångra ändringar för att se deras.",
};

const FR: Record<TextKey, string> = {
  heading: "Messages automatiques",
  intro: "Envoyés automatiquement dans le chat du support. {name} devient le prénom.",
  languages: "Langue des messages",
  beginning: "Début",
  during: "Pendant la conversation",
  end: "Fin",
  person_wrote: "Quand la personne écrit",
  support_took: "Quand le support prend le chat",
  support_silent: "Quand le support n'a pas répondu depuis {time}",
  person_silent: "Quand la personne n'a pas répondu depuis {time}",
  finished: "Quand le support appuie sur Terminer",
  reopened: "Quand le support rouvre la conversation",
  whenChoice: "Moment de l'envoi",
  support_silent_choice: "Quand le support n'a pas répondu",
  person_silent_choice: "Quand la personne n'a pas répondu",
  add: "Ajouter un message",
  remove: "Supprimer ce message",
  time: "Durée",
  unit: "Minutes ou heures",
  minutes: "min",
  hours: "h",
  minuteOne: "{n} minute",
  minuteMany: "{n} minutes",
  hourOne: "{n} heure",
  hourMany: "{n} heures",
  noTime: "…",
  free: "Libérer un chat quand le support n'a pas répondu depuis",
  freeHelp: "Ensuite, toute personne du support peut le prendre.",
  freeLocked: "Seul un Super admin peut changer cette durée.",
  own: "Autre durée",
  save: "Enregistrer",
  undo: "Annuler les modifications",
  unsaved: "Modifications non enregistrées",
  saved: "Enregistré.",
  nothing: "Tout est enregistré.",
  readOnly: "Seuls les admins qui peuvent modifier les réglages peuvent changer ceci.",
  loading: "Chargement.",
  missingText: "Écrivez le texte en {language} : {message}",
  badTime: "Écrivez un nombre entier, de 1 minute à 7 jours : {message}",
  badFree: "Écrivez un nombre entier, de 10 minutes à 24 heures : {message}",
  noName: "{placeholder} fonctionne seulement quand le support prend le chat ou le termine. Retirez-le de : {message}",
  full: "{n} messages au maximum.",
  notYet: "Le serveur n'a pas encore les messages automatiques.",
  conflict: "Quelqu'un d'autre a enregistré avant vous. Vos modifications sont toujours ici. Copiez ce qu'il vous faut, puis appuyez sur Annuler les modifications pour voir les siennes.",
};
export const PAGE_TEXTS: Record<MessageLang, Record<TextKey, string>> = { en: EN, sv: SV, fr: FR };
/** As in the picture: each language in its own words. */
export const LANG_NAMES: Record<MessageLang, string> = { en: "English", sv: "Svenska", fr: "Français" };

/** A text of the page in the admin's language. Without vars, {name} stays as it is: it is what the admin must write. */
export function say(key: TextKey, vars: Record<string, string> = {}, language: MessageLang = currentLanguage()): string {
  return PAGE_TEXTS[language][key].replace(/\{(\w+)\}/g, (whole, name: string) => vars[name] ?? whole);
}

/** "10 minutes", "1 hour". */
export function timeText(minutes: number | null | undefined, language?: MessageLang): string {
  const { amount, unit } = timeOf(minutes);
  if (!amount) return say("noTime", {}, language);
  const one = amount === "1";
  return say(unit === "h" ? (one ? "hourOne" : "hourMany") : one ? "minuteOne" : "minuteMany", { n: amount }, language);
}

export function whenText(when: When, minutes?: number | null, language?: MessageLang): string {
  return say(when, when === "support_silent" || when === "person_silent" ? { time: timeText(minutes, language) } : {}, language);
}
