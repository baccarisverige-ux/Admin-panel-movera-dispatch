/** Swedish dictionary, area c93-bank-hold: driver page bank change pause, Payments › Card pause hours, Mark as paid confirm (contract v0.18.226 contract.json#payoutHold.bankChange; Fable fix plan step 12, owner Q4 2026-12-16). Add new keys at the end of this file. Merged in ../sv.ts in this order. */
import type { enC93BankHold } from "../en/c93-bank-hold.ts";

export const svC93BankHold: Record<keyof typeof enC93BankHold, string> = {
  "Bank account changed": "Bankkontot har ändrats",
  "Payouts paused until {0}: bank account changed from •••• {1} to •••• {2}.": "Utbetalningar pausade till {0}: bankkontot ändrades från •••• {1} till •••• {2}.",
  "Payouts paused until {0}: first bank account •••• {1} on an active payout account.": "Utbetalningar pausade till {0}: första bankkontot •••• {1} på ett aktivt utbetalningskonto.",
  "Release early": "Släpp tidigare",
  "Released. The driver is paid at the next payout run.": "Släppt. Föraren får betalt vid nästa utbetalning.",
  "No bank change pause is running for this driver any more. The page was reloaded.": "Ingen paus efter bankbyte pågår längre för föraren. Sidan laddades om.",
  "Pause after a bank change": "Paus efter bankbyte",
  "When a driver's bank account for payouts changes, all his payouts wait this many hours, and he is told by app, SMS and e-mail. 0 = off.": "När en förares bankkonto för utbetalningar ändras väntar alla hans utbetalningar så många timmar, och han meddelas i appen, via sms och e-post. 0 = av.",
  "Saved. It applies to the next bank change; a running pause keeps its end.": "Sparat. Det gäller vid nästa bankbyte; en pågående paus behåller sitt slut.",
  "This driver changed bank account (from •••• {0} to •••• {1}). Payouts are paused until {2}. Mark this payout paid anyway?": "Föraren har bytt bankkonto (från •••• {0} till •••• {1}). Utbetalningar är pausade till {2}. Markera utbetalningen som betald ändå?",
  "This driver added a bank account (•••• {0}). Payouts are paused until {1}. Mark this payout paid anyway?": "Föraren har lagt till ett bankkonto (•••• {0}). Utbetalningar är pausade till {1}. Markera utbetalningen som betald ändå?",
  "SMS": "Sms",
  "sent": "skickad",
  "failed": "misslyckades",
  "waiting": "väntar",
  "no e-mail on file": "ingen e-post registrerad",
  "Release a bank change pause early": "Släpp en paus efter bankbyte tidigare",
  "Change the pause after a bank change": "Ändra pausen efter bankbyte",
  "Mark paid anyway": "Markera som betald ändå",
  "Stripe payouts: being set to manual (paused)…": "Stripe-utbetalningar: sätts till manuella (pausade)…",
  "Stripe payouts: manual (paused) while the pause runs.": "Stripe-utbetalningar: manuella (pausade) medan pausen pågår.",
  "Stripe payouts: still manual; the usual schedule is being set back.": "Stripe-utbetalningar: fortfarande manuella; det vanliga schemat återställs.",
  "No longer in fleet {0}, with money earned there": "Inte längre i flottan {0}, med pengar intjänade där",
  "Releasing sends ALL waiting money to the driver, also the part earned in the fleet.": "Om du släpper utbetalningarna får föraren ALLA väntande pengar, även den del som tjänades i flottan.",
};
