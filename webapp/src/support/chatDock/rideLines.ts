/**
 * The rider app puts six lines about the ride before the rider's words ("Get help with a ride", "Lost items", a Help
 * topic with a chosen ride). This is the rider app's own rule for taking them out again on the rider's page
 * (SupportRideDetails.read in support_ride_details.dart): all six lines, in their order, in one language of the app,
 * with values that look as the app wrote them, then an empty line. Anything else stays whole, so no word is ever lost.
 */
const LABELS = [
  ["Resetyp:", "Datum och tid:", "Från:", "Till:", "Pris:", "Betalning:"],
  ["Type de course :", "Date et heure :", "De :", "À :", "Prix :", "Paiement :"],
  ["Ride type:", "Date and time:", "From:", "To:", "Price:", "Payment:"],
];
/** What the app can write in place of a price, or after it. */
const PRICE_WORDS = new Set(["Misslyckades", "Avslutad i förtid", "Avbokad", "Échec", "Écourtée", "Annulé", "Failed", "Ended early", "Cancelled"]);
const WHEN = /^.{3,40} · \d{2}:\d{2}$/;
const MONEY = /^[^\d\s]{0,4}\s?\d[\d\s.,]*\s?[^\d\s]{0,4}$/;

/** Words the rider wrote behind a value of the app. */
const isSentence = (value: string) => value.split(/\s+/).length > 4 || /[,;:!?]|\.(\s|$)/.test(value);

function isPrice(value: string): boolean {
  const [first = "", ...rest] = value.split(" · ");
  return (MONEY.test(first) || PRICE_WORDS.has(first)) && rest.every((part) => PRICE_WORDS.has(part));
}

/** The rider's words after the ride lines; null when `text` does not start with them. */
export function wordsAfterRideLines(text: string): string | null {
  const lines = text.replaceAll("\r\n", "\n").split("\n");
  // French has a no-break space before the colon.
  const ride = lines.slice(0, 6).map((line) => line.replaceAll("\u00a0", " "));
  const labels = LABELS.find((set) => set.every((label, at) => ride[at]?.startsWith(label)));
  if (!labels || lines[6]?.trim()) return null;
  const values = labels.map((label, at) => ride[at]!.slice(label.length).trim());
  const [type, when, , , price, payment] = values as [string, string, string, string, string, string];
  if (values.some((value) => !value) || type.length > 40 || payment.length > 40 || price.length > 60) return null;
  if (!WHEN.test(when) || !isPrice(price) || isSentence(type) || isSentence(payment)) return null;
  return lines.slice(6).join("\n").trim();
}
