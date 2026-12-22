import type { AutoMessage } from "./model.ts";

/**
 * The standard messages. English: approved by the owner 2026-12-22 (job-19-admin-automatic-messages.png). Swedish and
 * French are translations that wait for the owner's yes. On/off as in the picture; what really is on in a country is
 * the server's answer, never this list.
 */
export const DEFAULT_MESSAGES: readonly AutoMessage[] = [
  {
    id: "person_wrote", when: "person_wrote", on: true,
    texts: {
      en: "Thank you for your message. We have received it and will answer you here as soon as we can.",
      sv: "Tack för ditt meddelande. Vi har tagit emot det och svarar dig här så snart vi kan.",
      fr: "Merci pour votre message. Nous l'avons bien reçu et nous vous répondrons ici dès que possible.",
    },
  },
  {
    id: "support_took", when: "support_took", on: true,
    texts: {
      en: "Hi, I am {name} from Movera Support. I will help you with this.",
      sv: "Hej, jag är {name} från Movera Support. Jag hjälper dig med det här.",
      fr: "Bonjour, je suis {name} de Movera Support. Je vais vous aider.",
    },
  },
  {
    id: "support_silent", when: "support_silent", on: false, afterMinutes: 10,
    texts: {
      en: "Thank you for waiting. We are still working on your question.",
      sv: "Tack för att du väntar. Vi arbetar fortfarande med din fråga.",
      fr: "Merci de patienter. Nous travaillons toujours sur votre question.",
    },
  },
  {
    id: "person_silent", when: "person_silent", on: false, afterMinutes: 1440,
    texts: {
      en: "Do you still need help? Just write to us here.",
      sv: "Behöver du fortfarande hjälp? Skriv bara till oss här.",
      fr: "Avez-vous encore besoin d'aide ? Écrivez-nous simplement ici.",
    },
  },
  {
    id: "finished", when: "finished", on: true,
    texts: {
      en: "Your conversation is now finished. Thank you for contacting Movera. If you need more help, you are welcome to write to us again.",
      sv: "Din konversation är nu avslutad. Tack för att du kontaktade Movera. Om du behöver mer hjälp är du välkommen att skriva till oss igen.",
      fr: "Votre conversation est maintenant terminée. Merci d'avoir contacté Movera. Si vous avez encore besoin d'aide, n'hésitez pas à nous écrire à nouveau.",
    },
  },
];
