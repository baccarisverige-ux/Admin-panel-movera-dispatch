import type { SettingInfoText } from "../SettingInfo.ts";

/**
 * v0.18.226 P1b (contract.json#sellerDetails.invoice.settings): English "i" texts of Settings › Invoices
 * (config/InvoiceSettingsPanel.tsx), one per field, six parts each. Written from the server rules (src/finance/invoices.ts).
 */
const WHERE = "Riders and admins who ask for an invoice of a ride in the country picked at the top (Settings › Invoices), and the drivers' companies that sell the rides; invoices made after Save. An invoice already made never changes.";
const t = (what: string, range: string, deflt: string, example: string, extremes: string): SettingInfoText => ({ what, where: WHERE, range, default: deflt, example, extremes });

export const INVOICE_INFO: Readonly<Record<string, SettingInfoText>> = {
  "invoice.vatRatePct": t(
    "The country's VAT rate on a ride invoice: the rate of every line whose rule is \"The country's VAT rate\". The seller (the driver's company) charges it; Movera only prints it.",
    "A percent more than 0 and less than 100, or empty (not set).",
    "Not set: no invoice can be made in the country while a line needs it.",
    "6 in Sweden (passenger transport); 10 in France (VTC rides). The accountant gives the number.",
    "Empty: the rider's and the admin's invoice request answers \"settings not complete\"; a wrong rate prints wrong VAT on every new invoice.",
  ),
  "invoice.lineRules": t(
    "For each kind of price line (base, distance, time, waiting, tip, fees …) whether it is on the invoice and with which VAT: the country's rate, another rate, no VAT, or not on the invoice at all.",
    "One of four rules per line; \"Another VAT rate\" needs its own percent (more than 0, less than 100). Empty = not set.",
    "Every line not set: no invoice can be made until each line that appears on a ride has a rule.",
    "Tip: No VAT; app_fee: Not on the invoice (Movera's own fee); base, distance, time: The country's VAT rate.",
    "Not set on a line a ride has: that ride gets no invoice (\"settings not complete\" names the line). Not on the invoice: the line is left out; a ride with no line left gets no invoice.",
  ),
  "invoice.exemptText": t(
    "The sentence printed on the invoice of a seller who is NOT registered for VAT (the law's reason why there is no VAT), in Swedish, French and English (the invoice's language).",
    "Three texts of at most 500 characters, all filled or all empty.",
    "Empty: an invoice of a seller not registered for VAT cannot be made (\"settings not complete\").",
    "France: \"TVA non applicable, art. 293 B du CGI\".",
    "Empty: no invoice for VAT-exempt sellers; a wrong sentence is printed as written on every new invoice of such a seller.",
  ),
  "invoice.onBehalfOn": t(
    "Whether every new invoice of the country says it was issued by Movera in the name and on behalf of the seller (self-billing). Turn it on only when the legal agreement with the sellers allows it.",
    "ON or OFF. ON needs the sentence in all three languages.",
    "OFF in every country.",
    "France ON: \"Facture établie par Movera au nom et pour le compte du vendeur.\" at the foot of each new invoice.",
    "OFF: no such sentence (the invoice is the seller's own). ON: the sentence is on every new invoice of the country.",
  ),
  "invoice.onBehalfText": t(
    "The issued-by-Movera sentence printed at the foot of the invoice while the switch above is ON, in Swedish, French and English.",
    "Three texts of at most 500 characters.",
    "Empty.",
    "Swedish: \"Fakturan är utfärdad av Movera i säljarens namn och för dennes räkning.\"",
    "Empty while OFF: nothing printed. The switch cannot be turned ON while one language is empty.",
  ),
  "invoice.invoiceRetentionYears": t(
    "How many years a ride's seller snapshot and its invoice and credit notes are kept (the bookkeeping law's period).",
    "Whole years 1 to 30, or empty (not set).",
    "Not set (the accountant's answer).",
    "7 in Sweden; 10 in France.",
    "Too few years breaks the bookkeeping law; more years keep the data longer than needed.",
  ),
  "invoice.platformRetentionYears": t(
    "How many years Movera keeps its own records of the invoices it made for sellers (the platform's own period).",
    "Whole years 1 to 30, or empty (not set).",
    "Not set (the accountant's answer).",
    "10.",
    "Too few years: Movera cannot show what it issued; more years keep the data longer than needed.",
  ),
};
