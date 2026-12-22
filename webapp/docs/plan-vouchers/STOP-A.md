# Voucher codes in the admin: Stop A (plan, nothing built)

Rows: L-VOUCHER-ONE-ADMIN (stop button) and L-CREDIT-FAKE-RIDE (report). Pictures: trial cards in the real pages, made-up data. They are drawings, not the finished page.

## What is there today

- The live admin has NO page for voucher codes. "Promotions > Voucher codes" is demo only and hidden on the live server. So a stop button alone has nowhere to stand: the list must come with it.
- The server can list codes (`GET /admin/vouchers`) and make one (`POST /admin/vouchers`). It has no pause and no end. Its database already knows the states running, paused and ended.
- Finance > Rider-driver pairs counts only promotion money. A ride paid with Movera credit is counted as a trip, but its credit is not shown.

## Part 1: the list and the stop buttons (A-list-computer, A-list-phone, B-end)

Where: Riders > Rider promotions, a new tab "Voucher codes", for the country chosen at the top.

| Button | When | What happens |
|---|---|---|
| Pause | running | No rider can use the code. "Start again" brings it back |
| Start again | paused | The code works again until its end day |
| End | running or paused | For good. Make a new code instead |

- Credit that a rider already has is never taken back. The page and the End window say so.
- Pause and End work also when promotions are switched off in the country.
- End asks for a reason. Every step is in the audit.
- Who: seeing = `riders.read`. Pause, start again and end = `riders.promotions.start` (senior), as for promotions.
- Two admins at once: the version last read goes with every step. Changed in between: the list is read again and the admin is told.
- Older server: the list is shown without the three buttons, with one line that says why.
- On a phone each code is a card, so the buttons are always in sight.

## Part 2: a new code (C-new-code)

- Needed only when voucher codes are to be used. It can come after part 1.
- Making a code = senior only. Over the second-approver maximum (2 000 kr, 180 EUR, 600 TND) it waits for a second admin and no rider can use it. The admin with no colleague confirms with the own two-step code, as for refunds.
- The page says before sending how much Movera can pay at most, and whether it will wait.

## Part 3: fake rides (D-pairs)

Advice: a report, not a new setting. Two new columns in Rider-driver pairs:

- "Paid with Movera credit": the sum and the number of trips.
- "Same person?": Same phone, Same account, Same device, or No sign.

The report alone is not enough. It lists only pairs with 5 trips or more in a week, so ONE fake ride with a shared phone stays unseen. For a shared phone, account or device an alert is needed at the first ride. The admin can then hold the driver's payout. No ride is stopped: an honest rider would have to pay cash by surprise.

Older server: the two columns are not shown.

## What the contract must say (J)

1. The routes for pause, start again and end, with `expectedVersion`; for end a `reason` of 3 to 300 characters.
2. A state "waits for approval" in the list, or how the admin finds the waiting code; and the name of the approval action.
3. Which sum is compared with the maximum. The most a code can pay is the smaller of (credit x riders) and the budget.
4. In CreditPairRow, all optional: the credit paid, the number of such trips, and the same-person sign.
5. Whether "paid with Movera credit" means the whole wallet part of a ride or only money from a voucher. In the wallet the two are mixed. Advice: the whole wallet part; simple and true.
6. The alert: its kind, its level and its words in three languages.

## Questions for the owner

1. A code that can cost more than 2,000 kr needs a second admin, and only a senior admin may make one: yes? (Fable 1's question Q-C. Advice: yes.)
2. Fake rides: show and warn, never stop the ride: yes? (Advice: yes.)

## Tests when it is built

Unit: buttons per state and role, older server, version conflict, currencies. Browser: list, pause, start again, end, new code under and over the maximum, pairs with and without the new fields; computer and phone; English, Swedish and French. No new CSS: the pages use what is there.
