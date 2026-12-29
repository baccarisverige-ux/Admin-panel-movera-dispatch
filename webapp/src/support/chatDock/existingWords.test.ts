import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { en } from "../../i18n/en.ts";
import { fr } from "../../i18n/fr.ts";
import { sv } from "../../i18n/sv.ts";

/**
 * Owner 2026-12-26: Support says a thing in the words the panel already has; a new sentence only where none is true.
 * Not used where it would give one thing two names: his pictures say "conversation", "Fermé" and "Adresse changée".
 * Left: the sentence that is not used any more. Right: the panel's own word that stands there now.
 */
const NOW: Readonly<Record<string, string>> = {
  "This ride's chat is closed. Answer in the support conversation.": "The chat is closed.",
  "Unknown topic": "Not known",
  "Filters · {0}": "Filters",
  "Who wrote": "Who wrote it",
  "Tools": "More",
  "You cannot open this conversation.": "You cannot see this.",
  "Put away": "Hide",
  "Put away: {0}": "Hide",
  "One rider": "Rider",
  "Choose one rider.": "Rider id, e.g. R0042",
  "One rider gets this message.": "Send to",
  "Sent. The rider gets it in the app.": "Sent.",
  "Message from Movera": "New message",
  "{0} unread": "Unread reply",
  "Cleaning claims": "Cleaning fee claims",
  "Cleaning claim": "Cleaning fee",
  "Ride number": "Trip",
  "Not flagged": "No",
  "Booked for": "Scheduled for",
  "Ride details": "Trip details",
  "Distance driven": "Distance",
  "PIN entered by the driver": "PIN verified {0}",
  "Needs help": "Asked for help",
  "Asked for help on Ride Check": "Asked for help",
  "owed": "To pay",
  "Ended by {0}": "by {0}",
  "until {0}": "Until {0}",
  "since {0}": "Since {0}",
  "No longer kept": "No longer available",
  "Asked {0}": "Asked",
  "Approved {0}": "Approved",
  "All valid": "All approved",
  "Something is missing": "Documents missing",
  "Automatic warning: low rating": "Low rating",
  "Credit": "Movera credit",
  "Hand to a colleague": "Hand over",
  "Hidden by staff": "Hidden",
  "Never match again": "Don't match again",
  "No case": "None",
  "No refund": "None",
  "Open the rider's page": "Open page",
  "Open to read": "Open",
  "Ordered {0}": "Ordered",
  "Report: ended": "Ticket: closed",
  "Report: open": "Ticket: ongoing",
  "Safety ticket": "Safety",
  "Saved card": "Card",
  "Unpaid": "Unpaid balance",
  "Way of paying": "Payment method",
  "This conversation is closed.": "Ticket: closed",
  "A colleague is on it": "Another admin works on this ticket.",
  "Closed by a colleague": "Ticket: closed",
  "Riders and drivers in two lists: not available yet.": "Not available yet",
  // The AI in the support chat.
  "{0}: a whole number from 1 to {1}.": "A whole number from {0} to {1}.",
  "{0}: a number above 0, at most {1}.": "{0} can be at most {1}.",
  "Fill in all eight limits, or none.": "Missing: {0}.",
  "One day cannot cost more than the month.": "{0} can be at most {1}.",
  "the model": "AI model",
  "the limits": "Limits",
  "The AI's limit of answers was reached": "Limit reached",
  "The AI did not work": "Something failed.",
  "The AI was too slow": "Answer late",
  "The AI's money was used up": "Budget used up",
  "The AI was switched off": "Switched off",
};

const SRC = fileURLToPath(new URL("../..", import.meta.url));
const PAGES = ["support/chatDock", "support/ai", "live"].flatMap((folder) => readdirSync(`${SRC}/${folder}`).filter((name) => /\.tsx?$/.test(name) && !name.endsWith(".test.ts")).map((name) => `${folder}/${name}`));

for (const [before, now] of Object.entries(NOW)) test(`Support has no sentence of its own for "${before}"`, () => {
  for (const [language, words] of Object.entries({ en, sv, fr })) {
    assert.equal(Object.hasOwn(words, before), false, `${language} still has it`);
    assert.equal(Object.hasOwn(words, now), true, `${language} has "${now}"`);
  }
  const quoted = JSON.stringify(before);
  assert.deepEqual(PAGES.filter((file) => readFileSync(`${SRC}/${file}`, "utf8").includes(`tr(${quoted}`)), []);
});
