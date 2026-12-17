/** Swedish dictionary, area c95-second-approver: second approver for admin refunds (setting, approvals queue, 202 text, single-admin code) (contract v0.18.226 contract.json#adminApproval; fix plan 13b, owner Q5 + P1 4a). Add new keys at the end of this file. Merged in ../sv.ts in this order. */
import type { enC95SecondApprover } from "../en/c95-second-approver.ts";

export const svC95SecondApprover: Record<keyof typeof enC95SecondApprover, string> = {
  "Second approver for refunds": "Andra godkännare för återbetalningar",
  "A second admin must approve admin refunds over the maximum. Default ON; 2 000 kr and 180 EUR; a currency without a maximum always needs the second approver. Only a super admin changes it, with a reason and their two-step code; every change is in the audit.": "En andra administratör måste godkänna återbetalningar över maxbeloppet. Standard PÅ; 2 000 kr och 180 EUR; en valuta utan maxbelopp kräver alltid en andra godkännare. Bara en superadministratör ändrar det, med ett skäl och sin tvåstegskod; varje ändring finns i granskningsloggen.",
  "no maximum (always held)": "inget maxbelopp (väntar alltid)",
  "Second approver on": "Andra godkännare på",
  "Maximum in {0}": "Maxbelopp i {0}",
  "A maximum must be a number above 0.": "Ett maxbelopp måste vara ett tal över 0.",
  "A second admin must approve your own request.": "En annan administratör måste godkänna din egen begäran.",
  "Set up two-step sign-in to approve amounts over the limit.": "Konfigurera tvåstegsinloggning för att godkänna belopp över gränsen.",
  "This amount is over the limit. Enter your two-step sign-in code to approve it yourself.": "Beloppet är över gränsen. Ange din tvåstegskod för att godkänna det själv.",
  "This request is already approved.": "Begäran är redan godkänd.",
  "This request is already rejected.": "Begäran är redan avslagen.",
  "This request expired.": "Begäran har gått ut.",
  "My requests that were not approved": "Mina begäranden som inte godkändes",
  "Nothing waits.": "Inget väntar.",
  "Trip refund": "Återbetalning av resa",
  "Refund paid by hand": "Återbetalning betald manuellt",
  "Fee card refund": "Återbetalning av avgift till kort",
  "Over the limit: waiting for a second admin.": "Över gränsen: väntar på en andra administratör.",
  "Your two-step code (only admin)": "Din tvåstegskod (enda administratör)",
  "Approve it myself": "Godkänn själv",
  "Change the second approver for refunds": "Ändra andra godkännare för återbetalningar",
  "Approve a request": "Godkänn en begäran",
  "Reject a request": "Avslå en begäran",
};
