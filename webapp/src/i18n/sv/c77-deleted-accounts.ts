/** Swedish dictionary, area c77-deleted-accounts: People › Deleted accounts and the Support mark of the account_deletion follow-up ticket (contract v0.18.188 contract.json#deletionFollowUp; owner 2026-11-29 "safe way", "add a section in admin for drivers' and riders' deleted account history"). Add new keys at the end of this file. Merged in ../sv.ts in this order. */
import type { enC77DeletedAccounts } from "../en/c77-deleted-accounts.ts";

export const svC77DeletedAccounts: Record<keyof typeof enC77DeletedAccounts, string> = {
  "Deleted accounts": "Raderade konton",
  "Every account deletion of drivers and riders. The phone number is never shown; after the erase only the anonymised id and the dates.": "Alla raderade konton för förare och resenärer. Telefonnumret visas aldrig; efter raderingen visas bara det anonyma id:t och datumen.",
  "Follow-up only: the deletion cannot be blocked or undone from here.": "Endast uppföljning: raderingen kan inte stoppas eller ångras härifrån.",
  "Started by": "Startad av",
  "Kept by law": "Sparas enligt lag",
  "Follow-up ticket": "Uppföljningsärende",
  "Personal data erased on {0}": "Personuppgifter raderade {0}",
  "Closed, pending erase ({0} days left)": "Stängt, väntar på radering ({0} dagar kvar)",
  "An admin": "En admin",
  "The driver in the app": "Föraren i appen",
  "The rider in the app": "Resenären i appen",
  "Trips: {0}": "Resor: {0}",
  "Earnings: {0}": "Intäkter: {0}",
  "Wallet: {0}": "Plånbok: {0}",
  "Debts: {0}": "Skulder: {0}",
  "Open {0} days": "Öppet {0} dagar",
  "Open {0} h": "Öppet {0} h",
  "Account deleted": "Konto raderat",
  "No deleted accounts.": "Inga raderade konton.",
  "Live data only: sign in to the Movera server to see the deleted accounts.": "Endast livedata: logga in på Movera-servern för att se raderade konton.",
};
