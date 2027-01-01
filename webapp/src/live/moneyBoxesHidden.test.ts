import assert from "node:assert/strict";
import test from "node:test";
import { liveHandles } from "./liveCommands.ts";

/**
 * Money boxes of the demo that read "1,500" as 1.5 and are left as they are: on live their button is not there
 * (CommandButton shows none for a command the server does not handle). When one of these becomes live, its boxes
 * need `money` first (pricing/NumberField.tsx), so that an amount with too many decimals is asked again.
 */
test("the demo's own money boxes have no button on live", () => {
  for (const command of [
    "admin.rider.refund", // Rider page, Refund a ride
    "admin.riders.promoCreate", "admin.riders.promoEdit", // Riders and rider page, promotions
    "admin.promo.voucher", "admin.promo.referral", "admin.promo.autoStop", // Growth, Promotions
    "admin.drivers.bonusEdit", // the bonus builder
    "admin.payment.rules", "admin.payout.schedule", // Payments rules, payout schedule
    "admin.team.limits", // Limits per role
    "admin.zone.save", // Zone fee, airport fee, queue fee
  ]) assert.equal(liveHandles(command), false, command);
});
