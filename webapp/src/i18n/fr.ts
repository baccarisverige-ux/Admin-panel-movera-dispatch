import type { MessageKey } from "./en.ts";
import { frA0Symbols } from "./fr/a0-symbols.ts";
import { frA1A } from "./fr/a1-a.ts";
import { frA2BC } from "./fr/a2-b-c.ts";
import { frA3DE } from "./fr/a3-d-e.ts";
import { frA4FL } from "./fr/a4-f-l.ts";
import { frA5MN } from "./fr/a5-m-n.ts";
import { frA6OP } from "./fr/a6-o-p.ts";
import { frA7QR } from "./fr/a7-q-r.ts";
import { frA8S } from "./fr/a8-s.ts";
import { frA9T } from "./fr/a9-t.ts";
import { frA10UZ } from "./fr/a10-u-z.ts";
import { frB1LanguageSwitch } from "./fr/b1-language-switch.ts";
import { frB2PickupPay } from "./fr/b2-pickup-pay.ts";
import { frB3LiveMapPins } from "./fr/b3-live-map-pins.ts";
import { frB4RadarExclusiveReservations } from "./fr/b4-radar-exclusive-reservations.ts";
import { frB5HandlePanel } from "./fr/b5-handle-panel.ts";
import { frB6AddMoneyOfferStatus } from "./fr/b6-add-money-offer-status.ts";
import { frB7SurgeLiveMap } from "./fr/b7-surge-live-map.ts";
import { frB8DriverMoneySupplyDemand } from "./fr/b8-driver-money-supply-demand.ts";
import { frC1ContractV072Part1 } from "./fr/c1-contract-v072-part1.ts";
import { frC1ContractV072Part2 } from "./fr/c1-contract-v072-part2.ts";
import { frC1ContractV072Part3 } from "./fr/c1-contract-v072-part3.ts";
import { frC1ContractV072Part4 } from "./fr/c1-contract-v072-part4.ts";
import { frC2RequestLimits } from "./fr/c2-request-limits.ts";
import { frC3RealAppPreview } from "./fr/c3-real-app-preview.ts";
import { frC4PhoneData } from "./fr/c4-phone-data.ts";
import { frC5AfterTestRules } from "./fr/c5-after-test-rules.ts";
import { frC2RidersPaymentsPayouts } from "./fr/c2-riders-payments-payouts.ts";
import { frC2Job7SmallFixes } from "./fr/c2-job7-small-fixes.ts";
import { frC2ServerAlerts } from "./fr/c2-server-alerts.ts";
import { frC5BookedRideLive } from "./fr/c5-booked-ride-live.ts";
import { frC2AdminLiveDrivers } from "./fr/c2-admin-live-drivers.ts";
import { frC6Job4TakeBack } from "./fr/c6-job4-take-back.ts";
import { frC7AirportQueue } from "./fr/c7-airport-queue.ts";
import { frC6InAppCalls } from "./fr/c6-in-app-calls.ts";
import { frC8NoDriverNearby } from "./fr/c8-no-driver-nearby.ts";
import { frC9BlockedPairs } from "./fr/c9-blocked-pairs.ts";
import { frC9SameAddress } from "./fr/c9-same-address.ts";
import { frC10RouteChangeSearching } from "./fr/c10-route-change-searching.ts";
import { frC10Lifecycle } from "./fr/c10-lifecycle.ts";
import { frC11BookedWaiting } from "./fr/c11-booked-waiting.ts";
import { frC12AdminMasking } from "./fr/c12-admin-masking.ts";
import { frC13EmergencyNumbers } from "./fr/c13-emergency-numbers.ts";
import { frC13ChatG92 } from "./fr/c13-chat-g92.ts";
import { frC14EmailVerified } from "./fr/c14-email-verified.ts";
import { frC15WaitingPriceShown } from "./fr/c15-waiting-price-shown.ts";
import { frC16DriverPayJ6 } from "./fr/c16-driver-pay-j6.ts";
import { frC17LanguageFallback } from "./fr/c17-language-fallback.ts";
import { frC16CommissionSteps } from "./fr/c16-commission-steps.ts";
import { frC17TipWindowRefundNotice } from "./fr/c17-tip-window-refund-notice.ts";
import { frC18MoneyM24 } from "./fr/c18-money-m24.ts";
import { frC18AutoArrive } from "./fr/c18-auto-arrive.ts";
import { frC19MoneyA26 } from "./fr/c19-money-a26.ts";
import { frC20V45O15Cleanup } from "./fr/c20-v45-o15-cleanup.ts";
import { frC21RideCheckCadence } from "./fr/c21-ride-check-cadence.ts";
import { frC22SosContactsSms } from "./fr/c22-sos-contacts-sms.ts";
import { frC23PayoutRunGuard } from "./fr/c23-payout-run-guard.ts";
import { frC27StopAutoArrive } from "./fr/c27-stop-auto-arrive.ts";
import { frC24FleetCountry } from "./fr/c24-fleet-country.ts";
import { frC28OfflineReasons } from "./fr/c28-offline-reasons.ts";
import { frC19DebtModel } from "./fr/c19-debt-model.ts";
import { frC25BonusCampaigns } from "./fr/c25-bonus-campaigns.ts";
import { frC29SupportOrder } from "./fr/c29-support-order.ts";
import { frC33TipsLimitsUndo } from "./fr/c33-tips-limits-undo.ts";
import { frC35WhereItLands } from "./fr/c35-where-it-lands.ts";
import { frC38FromTo } from "./fr/c38-from-to.ts";
import { frC39ConfirmDetails } from "./fr/c39-confirm-details.ts";
import { frC31PickupSpots } from "./fr/c31-pickup-spots.ts";
import { frC39ParkedGeofence } from "./fr/c39-parked-geofence.ts";
import { frC32ShareTrip } from "./fr/c32-share-trip.ts";
import { frC37AutoOfflineOutage } from "./fr/c37-auto-offline-outage.ts";
import { frC40OneStream } from "./fr/c40-one-stream.ts";
import { frC41LaneLate } from "./fr/c41-lane-late.ts";
import { frC49SmsSignIn } from "./fr/c49-sms-sign-in.ts";
import { frC48AccountDeletion } from "./fr/c48-account-deletion.ts";
import { frC50StripeFees } from "./fr/c50-stripe-fees.ts";
import { frC47PayRequest } from "./fr/c47-pay-request.ts";
import { frC51LiveLocation } from "./fr/c51-live-location.ts";
import { frC53SosPressTime } from "./fr/c53-sos-press-time.ts";
import { frC54Sessions } from "./fr/c54-sessions.ts";
import { frC55OfferBackup } from "./fr/c55-offer-backup.ts";
import { frC56DriverIncome } from "./fr/c56-driver-income.ts";
import { frC57AppUpdate } from "./fr/c57-app-update.ts";
import { frC58DriverProfile } from "./fr/c58-driver-profile.ts";
import { frC58SmsOther } from "./fr/c58-sms-other.ts";
import { frC60CrashCatcher } from "./fr/c60-crash-catcher.ts";
import { frC61FleetNeedsCar } from "./fr/c61-fleet-needs-car.ts";
import { frC62CarZones } from "./fr/c62-car-zones.ts";
import { frC63DriverCountry } from "./fr/c63-driver-country.ts";
import { frC64LiveTraffic } from "./fr/c64-live-traffic.ts";
import { frC65FrDocuments } from "./fr/c65-fr-documents.ts";
import { frC66VehiclesByFleet } from "./fr/c66-vehicles-by-fleet.ts";
import { frC67SignupV2 } from "./fr/c67-signup-v2.ts";
import { frC69GoogleRoadLines } from "./fr/c69-google-road-lines.ts";
import { frC70PreferredAreas } from "./fr/c70-preferred-areas.ts";
import { frC73CarCatalogue } from "./fr/c73-car-catalogue.ts";
import { frC74SmsProviders } from "./fr/c74-sms-providers.ts";
import { frC78Biometric } from "./fr/c78-biometric.ts";
import { frC76BugTraces } from "./fr/c76-bug-traces.ts";
import { frC77DeletedAccounts } from "./fr/c77-deleted-accounts.ts";
import { frC80SearchingSheet } from "./fr/c80-searching-sheet.ts";
import { frC81Sentry } from "./fr/c81-sentry.ts";
import { frC82BusyLabel } from "./fr/c82-busy-label.ts";
import { frC83MoveraMessages } from "./fr/c83-movera-messages.ts";
import { frC84LivePickupEta } from "./fr/c84-live-pickup-eta.ts";
import { frC85GuestBooking } from "./fr/c85-guest-booking.ts";
import { frC86MoveraCredit } from "./fr/c86-movera-credit.ts";
import { frC86CategoryBadge } from "./fr/c86-category-badge.ts";
import { frC87RiderGroups } from "./fr/c87-rider-groups.ts";
import { frC88PromotionForm } from "./fr/c88-promotion-form.ts";
import { frC89PromotionsWire } from "./fr/c89-promotions-wire.ts";
import { frC90CardPayments } from "./fr/c90-card-payments.ts";
import { frC91WalletPayouts } from "./fr/c91-wallet-payouts.ts";
import { frC92CardLimits } from "./fr/c92-card-limits.ts";
import { frC93BankHold } from "./fr/c93-bank-hold.ts";
import { frC94TwoFactor } from "./fr/c94-two-factor.ts";
import { frC95SecondApprover } from "./fr/c95-second-approver.ts";
import { frC106Refusals } from "./fr/c106-refusals.ts";
import { frC109ServerSettings } from "./fr/c109-server-settings.ts";
import { frC107BankPayouts } from "./fr/c107-bank-payouts.ts";
import { frC110BankDetails } from "./fr/c110-bank-details.ts";
import { frC111BankCheck } from "./fr/c111-bank-check.ts";
import { frC107NewFile } from "./fr/c107-new-file.ts";
import { frC99RefundReasons } from "./fr/c99-refund-reasons.ts";
import { frC92BookMaxSix } from "./fr/c92-book-max-six.ts";
import { frC95PayInTheApp } from "./fr/c95-pay-in-the-app.ts";
import { frC94CardDebts } from "./fr/c94-card-debts.ts";
import { frC92WorkEmail } from "./fr/c92-work-email.ts";
import { frC92PaymentDefaults } from "./fr/c92-payment-defaults.ts";
import { frC103ServerWords } from "./fr/c103-server-words.ts";
import { frC91CardMoney } from "./fr/c91-card-money.ts";
import { frC90PickupLock } from "./fr/c90-pickup-lock.ts";
import { frC91AirportPickup } from "./fr/c91-airport-pickup.ts";
import { frC86StaleFix } from "./fr/c86-stale-fix.ts";
import { frC87OldPositionOffers } from "./fr/c87-old-position-offers.ts";
import { frC88SilentWhileOnline } from "./fr/c88-silent-while-online.ts";
import { frC75UpgradeWhileSearching } from "./fr/c75-upgrade-while-searching.ts";
import { frC97DocumentNumbers } from "./fr/c97-document-numbers.ts";
// v0.18.226 P1b
import { frC96Invoices } from "./fr/c96-invoices.ts";
import { frC100IdentityCheck } from "./fr/c100-identity-check.ts";
import { frC98MoveraFee } from "./fr/c98-movera-fee.ts";
import { frC100RideCheck } from "./fr/c100-ride-check.ts";
import { frC101LongRide } from "./fr/c101-long-ride.ts";
import { frC102Reoffer } from "./fr/c102-reoffer.ts";
import { frC108SupportChatRide } from "./fr/c108-support-chat-ride.ts";
import { frC109SupportAi } from "./fr/c109-support-ai.ts";
import { frC103SmallRows } from "./fr/c103-small-rows.ts";
import { frC108PayoutLink } from "./fr/c108-payout-link.ts";
import { frC79DispatchOverview } from "./fr/c79-dispatch-overview.ts";
import { frC107HideDeadSettings } from "./fr/c107-hide-dead-settings.ts";
import { frC107RideCheckAnswers } from "./fr/c107-ride-check-answers.ts";
import { frC108PositionAge } from "./fr/c108-position-age.ts";
import { frC112VatButton } from "./fr/c112-vat-button.ts";
import { frC113ServerNotAnswering } from "./fr/c113-server-not-answering.ts";
import { frC113MoneyFix } from "./fr/c113-money-fix.ts";
import { frC114DriverSound } from "./fr/c114-driver-sound.ts";

/** French. Same keys as en.ts (the compiler checks it); placeholders like {0} are kept, a plural ending may be left out. */
/** Split by area (base job, rule 25) into ./fr/*.ts with no text change; add a key to the area file it belongs to (see the PR note). */
export const fr: Record<MessageKey, string> = {
  ...frA0Symbols,
  ...frA1A,
  ...frA2BC,
  ...frA3DE,
  ...frA4FL,
  ...frA5MN,
  ...frA6OP,
  ...frA7QR,
  ...frA8S,
  ...frA9T,
  ...frA10UZ,
  ...frB1LanguageSwitch,
  ...frB2PickupPay,
  ...frB3LiveMapPins,
  ...frB4RadarExclusiveReservations,
  ...frB5HandlePanel,
  ...frB6AddMoneyOfferStatus,
  ...frB7SurgeLiveMap,
  ...frB8DriverMoneySupplyDemand,
  ...frC1ContractV072Part1,
  ...frC1ContractV072Part2,
  ...frC1ContractV072Part3,
  ...frC1ContractV072Part4,
  ...frC2RequestLimits,
  ...frC3RealAppPreview,
  ...frC4PhoneData,
  ...frC5AfterTestRules,
  ...frC2RidersPaymentsPayouts,
  ...frC2Job7SmallFixes,
  ...frC2ServerAlerts,
  ...frC5BookedRideLive,
  ...frC2AdminLiveDrivers,
  ...frC6Job4TakeBack,
  ...frC7AirportQueue,
  ...frC6InAppCalls,
  ...frC8NoDriverNearby,
  ...frC9BlockedPairs,
  ...frC9SameAddress,
  ...frC10RouteChangeSearching,
  ...frC10Lifecycle,
  ...frC11BookedWaiting,
  ...frC12AdminMasking,
  ...frC13EmergencyNumbers,
  ...frC13ChatG92,
  ...frC14EmailVerified,
  ...frC15WaitingPriceShown,
  ...frC16DriverPayJ6,
  ...frC17LanguageFallback,
  ...frC16CommissionSteps,
  ...frC17TipWindowRefundNotice,
  ...frC18MoneyM24,
  ...frC18AutoArrive,
  ...frC19MoneyA26,
  ...frC20V45O15Cleanup,
  ...frC21RideCheckCadence,
  ...frC22SosContactsSms,
  ...frC23PayoutRunGuard,
  ...frC27StopAutoArrive,
  ...frC24FleetCountry,
  ...frC28OfflineReasons,
  ...frC19DebtModel,
  ...frC25BonusCampaigns,
  ...frC29SupportOrder,
  ...frC33TipsLimitsUndo,
  ...frC35WhereItLands,
  ...frC38FromTo,
  ...frC39ConfirmDetails,
  ...frC31PickupSpots,
  ...frC39ParkedGeofence,
  ...frC32ShareTrip,
  ...frC37AutoOfflineOutage,
  ...frC40OneStream,
  ...frC41LaneLate,
  ...frC49SmsSignIn,
  ...frC48AccountDeletion,
  ...frC50StripeFees,
  ...frC47PayRequest,
  ...frC51LiveLocation,
  ...frC53SosPressTime,
  ...frC54Sessions,
  ...frC55OfferBackup,
  ...frC56DriverIncome,
  ...frC57AppUpdate,
  ...frC58DriverProfile,
  ...frC58SmsOther,
  ...frC60CrashCatcher,
  ...frC61FleetNeedsCar,
  ...frC62CarZones,
  ...frC63DriverCountry,
  ...frC64LiveTraffic,
  ...frC65FrDocuments,
  ...frC66VehiclesByFleet,
  ...frC67SignupV2,
  ...frC69GoogleRoadLines,
  ...frC70PreferredAreas,
  ...frC73CarCatalogue,
  ...frC74SmsProviders,
  ...frC78Biometric,
  ...frC76BugTraces,
  ...frC77DeletedAccounts,
  ...frC75UpgradeWhileSearching,
  ...frC80SearchingSheet,
  ...frC81Sentry,
  ...frC82BusyLabel,
  ...frC83MoveraMessages,
  ...frC84LivePickupEta,
  ...frC85GuestBooking,
  ...frC86MoveraCredit,
  ...frC86CategoryBadge,
  ...frC87RiderGroups,
  ...frC88PromotionForm,
  ...frC89PromotionsWire,
  ...frC90CardPayments,
  // v0.18.226 P1b
  ...frC96Invoices,
  ...frC91CardMoney,
  ...frC90PickupLock,
  ...frC91AirportPickup,
  ...frC86StaleFix,
  ...frC87OldPositionOffers,
  ...frC88SilentWhileOnline,
  ...frC91WalletPayouts,
  ...frC92CardLimits,
  ...frC93BankHold,
  ...frC94TwoFactor,
  ...frC95SecondApprover,
  ...frC99RefundReasons,
  ...frC106Refusals,
  ...frC109ServerSettings,
  ...frC107NewFile,
  ...frC97DocumentNumbers,
  ...frC98MoveraFee,
  ...frC92BookMaxSix,
  ...frC95PayInTheApp,
  ...frC94CardDebts,
  ...frC92WorkEmail,
  ...frC92PaymentDefaults,
  ...frC100RideCheck,
  ...frC100IdentityCheck,
  ...frC101LongRide,
  ...frC102Reoffer,
  ...frC103ServerWords,
  ...frC103SmallRows,
  ...frC108PayoutLink,
  ...frC79DispatchOverview,
  ...frC107HideDeadSettings,
  ...frC107RideCheckAnswers,
  ...frC108PositionAge,
  ...frC107BankPayouts,
  ...frC110BankDetails,
  ...frC111BankCheck,
  ...frC112VatButton,
  ...frC113ServerNotAnswering,
  ...frC113MoneyFix,
  ...frC108SupportChatRide,
  ...frC109SupportAi,
  ...frC114DriverSound,
};
