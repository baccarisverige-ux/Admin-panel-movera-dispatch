# Stop A: server words the admin shows only in English

Read on 2026-12-22. Admin train 2 (a2a09ae8), admin main (22f5a14b), server main (b2b9b24) and server #426 8ad84fe, #434 f8ec644, #442 dc3190e, #444 a22e969, #446 3d9ae46. Nothing built, nothing run.

## 1. How the admin recognises them

**Card alerts** have a fixed key, `card_alerts.alert_key`, and it already reaches the admin:

- Payments page, "Card alerts": `alertKey`. `cardAlertTitle` (`src/live/transferRefused.ts`) already does this for `transfer_refused:`; every other alert shows the server's title.
- Alerts page, bell, dispatch, handover: kind `payment_failed`, `causeKey` = `card:` + the same key.

Plan: one list, start of the key -> our words, used in both places. No sentence is ever compared. An unknown key keeps the server's own title, so a new alert is never hidden.

**Refusals** have `reason`. Plan: lines in `errorText` (`src/live/format.ts`).

## 2. The ones in the order

| Server text | Code | Can the admin tell? | On server main today | Comes with |
|---|---|---|---|---|
| A company driver's payout waits | `company_payout_stop:` | Partly, see 3a | No | #444 |
| A driver left a company with money earned there | `company_payout_stop:` (the same) | Partly, see 3a | No | #444 |
| Mark as paid refused, 409 | `payout_goes_to_company` | Yes | No | #444 |
| A card debt charge has had no answer | `card_debt_stuck:` | Yes | No | #426, inside S1 (#434) |
| A card refund was made outside Movera | `refund_outside:` | Yes | **Yes, already** (#434 only changes its detail) | today |
| A card payment step keeps failing | `card_job_stuck:` | Yes | **Yes, already** (#446 only opens it again) | today |
| A hold was captured / cancelled outside the server | `hold_outside:` (one for both) | Partly, see 3b | No | #446 |
| At most X is left to refund (never charged / written off) | `refund_too_large` (one for all) | Partly, see 3c | The plain one yes, the two reasons no | today / #446 |
| Automatic message is wrong | `auto_message_invalid`, details `message:<id>` | Yes, which message; not which field | No | #442, support |
| {name} not allowed here | `auto_message_name_not_allowed` | Yes | No | #442, support |
| Only a super admin | `super_admin_only`, 403 | Yes. It is **not** English today: every 403 says "Your role cannot do that." in three languages. A clearer text is possible | Yes for SMS sign-in; chat free again no | today / #442 |
| Invitation not yours | `not_receiver`, `not_sender`, 403 | **Never reaches the admin.** Only the driver's own calls answer it (server `src/drivers/routes.ts`); the admin's accept and cancel use other code | - | driver app, not this job |

None of these texts is in the admin today, on main or on train 2.

## 3. Where a server part is missing

- **a. Two company alerts, one key.** "Waits" and "left, payouts paused" cannot be told apart.
- **b. Captured or cancelled, one key.** In one the money was taken, in the other not.
- **c. Refund too large, one reason.** The amount left and the why are only inside the English sentence.
- **d. The detail line** of every card alert is free English text, sometimes whole sentences (#444: what releasing the pause does).

Smallest server part, additive: a `code` on the card alert (for example `company_waits`, `company_left`, `hold_captured`, `hold_cancelled`) sent on both pages, and `details` on `refund_too_large` (`left:<minor>:<currency>`, `why:never_charged|written_off`). It needs a contract number.

Until then the admin says only what is true for both, for example "Money of a company waits with a driver" and "A card hold was changed outside Movera", and keeps the server's English detail under it. For the refund: "That is more than is left to refund on this ride."

## 4. More of the same, not in the order

These are on server main today and also only in English. The same list covers them:

`payout_failed:`, `dispute:`, `refund_failed:`, `refund_refused:`, `transfer.failed:`, `transfer.reversed:`, `transfer_unrecorded:`, `low_balance:`, `renewal_refused:`, `stripe_auth_refused:`, `connect_webhook_secret_missing`, `approved_fee_refund_not_sent:`, `erased_disputed:`, `payout_schedule:` (the key also says pause or restore; "could not be set back" and "stays manual" share one).

`transfer_refused:` has words on the Payments page, but the Alerts page still shows the English title.

## 5. Proposal

1. One branch on admin train 2: the key list for all card alerts (2 and 4), used on both pages, and the refusals. Words for a code no server sends yet do no harm, so it can go live before or after each server release.
2. The server part (3) as its own small job. When it is there, the admin reads `code` first and the key second.
3. `not_receiver` and `not_sender` go to the driver app's list.
4. Tests, red first: every key start and every reason has en, sv and fr; an unknown key keeps the server's title; no test and no code compares a server sentence. Pictures of the Payments and Alerts pages in Swedish and French.

Not touched: `system:under_minimum` and the refund box (builder H). `refund_too_large` is one line in `errorText`; if builder H shows it inside the refund box, H takes that line.

## Answers

1. All card alerts, one list. 2. The server part is an own small job after the payment release; until then only words that are true for both cases. 3. This job takes `refund_too_large`; builder H keeps the refund box's own sentence. The words come from the review: proposals in WORDS.md.
