# Words: proposals for the review

Not final. The review decides the words; then they are built. "Both" = one key for two cases, so the words are true for both.

## Card alerts (start of the key)

| Key | en | sv | fr |
|---|---|---|---|
| `approved_fee_refund_not_sent:` | An approved fee refund was not sent | En godkänd återbetalning av en avgift skickades inte | Un remboursement de frais approuvé n’a pas été envoyé |
| `payout_schedule:payout_pause:` | A driver's Stripe payouts could not be held after a bank change | En förares Stripe-utbetalningar kunde inte pausas efter ett bankbyte | Les versements Stripe d’un chauffeur n’ont pas pu être suspendus après un changement de banque |
| `payout_schedule:payout_restore:` (both) | A driver's Stripe payout schedule was not set back after a bank change: check it in Stripe | En förares utbetalningsschema i Stripe återställdes inte efter ett bankbyte: kontrollera i Stripe | Le calendrier de versement Stripe d’un chauffeur n’a pas été rétabli après un changement de banque : vérifiez dans Stripe |
| `transfer_refused:payout_pause:` | Stripe refused to hold a driver's payouts after a bank change | Stripe nekade att pausa en förares utbetalningar efter ett bankbyte | Stripe a refusé de suspendre les versements d’un chauffeur après un changement de banque |
| `transfer_refused:payout_restore:` | Stripe refused to set a driver's payout schedule back after a bank change | Stripe nekade att återställa en förares utbetalningsschema efter ett bankbyte | Stripe a refusé de rétablir le calendrier de versement d’un chauffeur après un changement de banque |
| `erased_disputed:` | A disputed card debt of an erased account waits for an admin | En ifrågasatt kortskuld på ett raderat konto väntar på en admin | Une dette carte contestée d’un compte effacé attend un administrateur |
| `payout_failed:` | A driver's bank payout failed | En förares utbetalning till banken misslyckades | Le versement bancaire d’un chauffeur a échoué |
| `dispute:` | Card dispute (chargeback) on a ride | Korttvist (chargeback) på en resa | Litige carte (chargeback) sur une course |
| `refund_failed:` | A card refund failed | En återbetalning till kort misslyckades | Un remboursement sur carte a échoué |
| `refund_refused:` | Stripe refused a card refund | Stripe nekade en återbetalning till kort | Stripe a refusé un remboursement sur carte |
| `refund_outside:` | A card refund was made outside Movera | En återbetalning till kort gjordes utanför Movera | Un remboursement sur carte a été fait hors de Movera |
| `transfer.failed:` | A card payout transfer to a driver failed | En kortöverföring till en förare misslyckades | Un virement carte vers un chauffeur a échoué |
| `transfer.reversed:` | A card payout transfer to a driver was reversed | En kortöverföring till en förare återfördes | Un virement carte vers un chauffeur a été annulé |
| `transfer_unrecorded:` | A transfer was sent for a payout that was no longer waiting | En överföring skickades för en utbetalning som inte längre väntade | Un virement a été envoyé pour un versement qui n’était plus en attente |
| `low_balance:` | The Stripe balance is below the planned driver payouts | Saldot i Stripe är lägre än de planerade utbetalningarna till förare | Le solde Stripe est inférieur aux versements prévus aux chauffeurs |
| `renewal_refused:` | A card hold could not be renewed | En kortreservation kunde inte förnyas | Une autorisation de carte n’a pas pu être renouvelée |
| `card_job_stuck:` | A card payment step keeps failing | Ett steg i en kortbetalning misslyckas gång på gång | Une étape d’un paiement par carte échoue sans cesse |
| `stripe_auth_refused:` | Stripe refused the server's key: card payments fail until it is fixed | Stripe nekade serverns nyckel: kortbetalningar fungerar inte förrän det är åtgärdat | Stripe a refusé la clé du serveur : les paiements par carte échouent jusqu’à la correction |
| `connect_webhook_secret_missing` (whole key) | Card payments are on, but the server gets no driver payout events from Stripe | Kortbetalningar är på, men servern får inga händelser om förarnas utbetalningar från Stripe | Les paiements par carte sont activés, mais le serveur ne reçoit pas les événements de versement des chauffeurs de Stripe |
| `card_debt_stuck:` | A card debt charge has had no answer for more than a day: check it in Stripe | En debitering av en kortskuld har inte fått svar på mer än ett dygn: kontrollera i Stripe | Un débit de dette carte est sans réponse depuis plus d’un jour : vérifiez dans Stripe |
| `company_payout_stop:` (both) | Money of a company waits with a driver | Ett företags pengar väntar hos en förare | L’argent d’une société est en attente chez un chauffeur |
| `hold_outside:` (both) | A card hold was changed outside Movera: check it in Stripe | En kortreservation ändrades utanför Movera: kontrollera i Stripe | Une autorisation de carte a été modifiée hors de Movera : vérifiez dans Stripe |

## Refusals (reason)

| Reason | en | sv | fr |
|---|---|---|---|
| `payout_goes_to_company` | This driver drives for a company and is not its owner. The money goes to the company, so the payout waits. | Föraren kör för ett företag och är inte dess ägare. Pengarna går till företaget, så utbetalningen väntar. | Ce chauffeur roule pour une société et n’en est pas le propriétaire. L’argent revient à la société : le versement attend. |
| `refund_too_large` (all cases) | That is more than is left to refund on this ride. | Det är mer än vad som finns kvar att återbetala på resan. | C’est plus que ce qu’il reste à rembourser sur cette course. |
| `auto_message_invalid` | An automatic message is not valid. Check its texts and minutes. Nothing was saved. | Ett automatiskt meddelande är inte giltigt. Kontrollera texterna och minuterna. Inget sparades. | Un message automatique n’est pas valide. Vérifiez ses textes et ses minutes. Rien n’a été enregistré. |
| `auto_message_name_not_allowed` | {name} works only in the messages sent when support takes or finishes the chat. Nothing was saved. | {name} fungerar bara i meddelandena som skickas när supporten tar eller avslutar chatten. Inget sparades. | {name} ne fonctionne que dans les messages envoyés quand le support prend ou termine la discussion. Rien n’a été enregistré. |
| `super_admin_only` | Only a Super admin can change this. | Bara en Super admin kan ändra det här. | Seul un Super admin peut modifier ceci. |
