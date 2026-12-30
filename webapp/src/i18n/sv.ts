import type { MessageKey } from "./en.ts";
import { svA0Symbols } from "./sv/a0-symbols.ts";
import { svA1A } from "./sv/a1-a.ts";
import { svA2BC } from "./sv/a2-b-c.ts";
import { svA3DE } from "./sv/a3-d-e.ts";
import { svA4FL } from "./sv/a4-f-l.ts";
import { svA5MN } from "./sv/a5-m-n.ts";
import { svA6OP } from "./sv/a6-o-p.ts";
import { svA7QR } from "./sv/a7-q-r.ts";
import { svA8S } from "./sv/a8-s.ts";
import { svA9T } from "./sv/a9-t.ts";
import { svA10UZ } from "./sv/a10-u-z.ts";
import { svB1LanguageSwitch } from "./sv/b1-language-switch.ts";
import { svB2PickupPay } from "./sv/b2-pickup-pay.ts";
import { svB3LiveMapPins } from "./sv/b3-live-map-pins.ts";
import { svB4RadarExclusiveReservations } from "./sv/b4-radar-exclusive-reservations.ts";
import { svB5HandlePanel } from "./sv/b5-handle-panel.ts";
import { svB6AddMoneyOfferStatus } from "./sv/b6-add-money-offer-status.ts";
import { svB7SurgeLiveMap } from "./sv/b7-surge-live-map.ts";
import { svB8DriverMoneySupplyDemand } from "./sv/b8-driver-money-supply-demand.ts";
import { svC1ContractV072Part1 } from "./sv/c1-contract-v072-part1.ts";
import { svC1ContractV072Part2 } from "./sv/c1-contract-v072-part2.ts";
import { svC1ContractV072Part3 } from "./sv/c1-contract-v072-part3.ts";
import { svC1ContractV072Part4 } from "./sv/c1-contract-v072-part4.ts";
import { svC2RequestLimits } from "./sv/c2-request-limits.ts";
import { svC3RealAppPreview } from "./sv/c3-real-app-preview.ts";
import { svC4PhoneData } from "./sv/c4-phone-data.ts";
import { svC5AfterTestRules } from "./sv/c5-after-test-rules.ts";
import { svC2RidersPaymentsPayouts } from "./sv/c2-riders-payments-payouts.ts";
import { svC2Job7SmallFixes } from "./sv/c2-job7-small-fixes.ts";
import { svC2ServerAlerts } from "./sv/c2-server-alerts.ts";
import { svC5BookedRideLive } from "./sv/c5-booked-ride-live.ts";
import { svC2AdminLiveDrivers } from "./sv/c2-admin-live-drivers.ts";
import { svC6Job4TakeBack } from "./sv/c6-job4-take-back.ts";
import { svC7AirportQueue } from "./sv/c7-airport-queue.ts";
import { svC6InAppCalls } from "./sv/c6-in-app-calls.ts";
import { svC8NoDriverNearby } from "./sv/c8-no-driver-nearby.ts";
import { svC9BlockedPairs } from "./sv/c9-blocked-pairs.ts";
import { svC9SameAddress } from "./sv/c9-same-address.ts";
import { svC10RouteChangeSearching } from "./sv/c10-route-change-searching.ts";
import { svC10Lifecycle } from "./sv/c10-lifecycle.ts";
import { svC11BookedWaiting } from "./sv/c11-booked-waiting.ts";
import { svC12AdminMasking } from "./sv/c12-admin-masking.ts";
import { svC13EmergencyNumbers } from "./sv/c13-emergency-numbers.ts";
import { svC13ChatG92 } from "./sv/c13-chat-g92.ts";
import { svC14EmailVerified } from "./sv/c14-email-verified.ts";
import { svC15WaitingPriceShown } from "./sv/c15-waiting-price-shown.ts";
import { svC16DriverPayJ6 } from "./sv/c16-driver-pay-j6.ts";
import { svC17LanguageFallback } from "./sv/c17-language-fallback.ts";
import { svC16CommissionSteps } from "./sv/c16-commission-steps.ts";
import { svC17TipWindowRefundNotice } from "./sv/c17-tip-window-refund-notice.ts";
import { svC18MoneyM24 } from "./sv/c18-money-m24.ts";
import { svC18AutoArrive } from "./sv/c18-auto-arrive.ts";
import { svC19MoneyA26 } from "./sv/c19-money-a26.ts";
import { svC20V45O15Cleanup } from "./sv/c20-v45-o15-cleanup.ts";
import { svC21RideCheckCadence } from "./sv/c21-ride-check-cadence.ts";
import { svC22SosContactsSms } from "./sv/c22-sos-contacts-sms.ts";
import { svC23PayoutRunGuard } from "./sv/c23-payout-run-guard.ts";
import { svC27StopAutoArrive } from "./sv/c27-stop-auto-arrive.ts";
import { svC24FleetCountry } from "./sv/c24-fleet-country.ts";
import { svC28OfflineReasons } from "./sv/c28-offline-reasons.ts";
import { svC19DebtModel } from "./sv/c19-debt-model.ts";
import { svC25BonusCampaigns } from "./sv/c25-bonus-campaigns.ts";
import { svC29SupportOrder } from "./sv/c29-support-order.ts";
import { svC33TipsLimitsUndo } from "./sv/c33-tips-limits-undo.ts";
import { svC35WhereItLands } from "./sv/c35-where-it-lands.ts";
import { svC38FromTo } from "./sv/c38-from-to.ts";
import { svC39ConfirmDetails } from "./sv/c39-confirm-details.ts";
import { svC31PickupSpots } from "./sv/c31-pickup-spots.ts";
import { svC39ParkedGeofence } from "./sv/c39-parked-geofence.ts";
import { svC32ShareTrip } from "./sv/c32-share-trip.ts";
import { svC37AutoOfflineOutage } from "./sv/c37-auto-offline-outage.ts";
import { svC40OneStream } from "./sv/c40-one-stream.ts";
import { svC41LaneLate } from "./sv/c41-lane-late.ts";
import { svC49SmsSignIn } from "./sv/c49-sms-sign-in.ts";
import { svC48AccountDeletion } from "./sv/c48-account-deletion.ts";
import { svC50StripeFees } from "./sv/c50-stripe-fees.ts";
import { svC47PayRequest } from "./sv/c47-pay-request.ts";
import { svC51LiveLocation } from "./sv/c51-live-location.ts";
import { svC53SosPressTime } from "./sv/c53-sos-press-time.ts";
import { svC54Sessions } from "./sv/c54-sessions.ts";
import { svC55OfferBackup } from "./sv/c55-offer-backup.ts";
import { svC56DriverIncome } from "./sv/c56-driver-income.ts";
import { svC57AppUpdate } from "./sv/c57-app-update.ts";
import { svC58DriverProfile } from "./sv/c58-driver-profile.ts";
import { svC58SmsOther } from "./sv/c58-sms-other.ts";
import { svC60CrashCatcher } from "./sv/c60-crash-catcher.ts";
import { svC61FleetNeedsCar } from "./sv/c61-fleet-needs-car.ts";
import { svC62CarZones } from "./sv/c62-car-zones.ts";
import { svC63DriverCountry } from "./sv/c63-driver-country.ts";
import { svC64LiveTraffic } from "./sv/c64-live-traffic.ts";
import { svC65FrDocuments } from "./sv/c65-fr-documents.ts";
import { svC66VehiclesByFleet } from "./sv/c66-vehicles-by-fleet.ts";
import { svC67SignupV2 } from "./sv/c67-signup-v2.ts";
import { svC69GoogleRoadLines } from "./sv/c69-google-road-lines.ts";
import { svC70PreferredAreas } from "./sv/c70-preferred-areas.ts";
import { svC73CarCatalogue } from "./sv/c73-car-catalogue.ts";
import { svC74SmsProviders } from "./sv/c74-sms-providers.ts";
import { svC78Biometric } from "./sv/c78-biometric.ts";
import { svC76BugTraces } from "./sv/c76-bug-traces.ts";
import { svC77DeletedAccounts } from "./sv/c77-deleted-accounts.ts";
import { svC80SearchingSheet } from "./sv/c80-searching-sheet.ts";
import { svC81Sentry } from "./sv/c81-sentry.ts";
import { svC82BusyLabel } from "./sv/c82-busy-label.ts";
import { svC83MoveraMessages } from "./sv/c83-movera-messages.ts";
import { svC84LivePickupEta } from "./sv/c84-live-pickup-eta.ts";
import { svC85GuestBooking } from "./sv/c85-guest-booking.ts";
import { svC86MoveraCredit } from "./sv/c86-movera-credit.ts";
import { svC86CategoryBadge } from "./sv/c86-category-badge.ts";
import { svC87RiderGroups } from "./sv/c87-rider-groups.ts";
import { svC88PromotionForm } from "./sv/c88-promotion-form.ts";
import { svC89PromotionsWire } from "./sv/c89-promotions-wire.ts";
import { svC90CardPayments } from "./sv/c90-card-payments.ts";
import { svC91WalletPayouts } from "./sv/c91-wallet-payouts.ts";
import { svC92CardLimits } from "./sv/c92-card-limits.ts";
import { svC93BankHold } from "./sv/c93-bank-hold.ts";
import { svC94TwoFactor } from "./sv/c94-two-factor.ts";
import { svC95SecondApprover } from "./sv/c95-second-approver.ts";
import { svC106Refusals } from "./sv/c106-refusals.ts";
import { svC109ServerSettings } from "./sv/c109-server-settings.ts";
import { svC107BankPayouts } from "./sv/c107-bank-payouts.ts";
import { svC110BankDetails } from "./sv/c110-bank-details.ts";
import { svC111BankCheck } from "./sv/c111-bank-check.ts";
import { svC107NewFile } from "./sv/c107-new-file.ts";
import { svC99RefundReasons } from "./sv/c99-refund-reasons.ts";
import { svC92BookMaxSix } from "./sv/c92-book-max-six.ts";
import { svC95PayInTheApp } from "./sv/c95-pay-in-the-app.ts";
import { svC94CardDebts } from "./sv/c94-card-debts.ts";
import { svC92WorkEmail } from "./sv/c92-work-email.ts";
import { svC92PaymentDefaults } from "./sv/c92-payment-defaults.ts";
import { svC103ServerWords } from "./sv/c103-server-words.ts";
import { svC91CardMoney } from "./sv/c91-card-money.ts";
import { svC90PickupLock } from "./sv/c90-pickup-lock.ts";
import { svC91AirportPickup } from "./sv/c91-airport-pickup.ts";
import { svC86StaleFix } from "./sv/c86-stale-fix.ts";
import { svC87OldPositionOffers } from "./sv/c87-old-position-offers.ts";
import { svC88SilentWhileOnline } from "./sv/c88-silent-while-online.ts";
import { svC75UpgradeWhileSearching } from "./sv/c75-upgrade-while-searching.ts";
import { svC97DocumentNumbers } from "./sv/c97-document-numbers.ts";
// v0.18.226 P1b
import { svC96Invoices } from "./sv/c96-invoices.ts";
import { svC100IdentityCheck } from "./sv/c100-identity-check.ts";
import { svC98MoveraFee } from "./sv/c98-movera-fee.ts";
import { svC100RideCheck } from "./sv/c100-ride-check.ts";
import { svC101LongRide } from "./sv/c101-long-ride.ts";
import { svC102Reoffer } from "./sv/c102-reoffer.ts";
import { svC108SupportChatRide } from "./sv/c108-support-chat-ride.ts";
import { svC109SupportAi } from "./sv/c109-support-ai.ts";
import { svC103SmallRows } from "./sv/c103-small-rows.ts";
import { svC108PayoutLink } from "./sv/c108-payout-link.ts";
import { svC79DispatchOverview } from "./sv/c79-dispatch-overview.ts";
import { svC107HideDeadSettings } from "./sv/c107-hide-dead-settings.ts";
import { svC107RideCheckAnswers } from "./sv/c107-ride-check-answers.ts";
import { svC108PositionAge } from "./sv/c108-position-age.ts";
import { svC112VatButton } from "./sv/c112-vat-button.ts";
import { svC113ServerNotAnswering } from "./sv/c113-server-not-answering.ts";
import { svC113MoneyFix } from "./sv/c113-money-fix.ts";
import { svC114DriverSound } from "./sv/c114-driver-sound.ts";

/** Swedish. Same keys as en.ts (the compiler checks it); placeholders like {0} are kept, a plural ending may be left out. */
/** Split by area (base job, rule 25) into ./sv/*.ts with no text change; add a key to the area file it belongs to (see the PR note). */
export const sv: Record<MessageKey, string> = {
  ...svA0Symbols,
  ...svA1A,
  ...svA2BC,
  ...svA3DE,
  ...svA4FL,
  ...svA5MN,
  ...svA6OP,
  ...svA7QR,
  ...svA8S,
  ...svA9T,
  ...svA10UZ,
  ...svB1LanguageSwitch,
  ...svB2PickupPay,
  ...svB3LiveMapPins,
  ...svB4RadarExclusiveReservations,
  ...svB5HandlePanel,
  ...svB6AddMoneyOfferStatus,
  ...svB7SurgeLiveMap,
  ...svB8DriverMoneySupplyDemand,
  ...svC1ContractV072Part1,
  ...svC1ContractV072Part2,
  ...svC1ContractV072Part3,
  ...svC1ContractV072Part4,
  ...svC2RequestLimits,
  ...svC3RealAppPreview,
  ...svC4PhoneData,
  ...svC5AfterTestRules,
  ...svC2RidersPaymentsPayouts,
  ...svC2Job7SmallFixes,
  ...svC2ServerAlerts,
  ...svC5BookedRideLive,
  ...svC2AdminLiveDrivers,
  ...svC6Job4TakeBack,
  ...svC7AirportQueue,
  ...svC6InAppCalls,
  ...svC8NoDriverNearby,
  ...svC9BlockedPairs,
  ...svC9SameAddress,
  ...svC10RouteChangeSearching,
  ...svC10Lifecycle,
  ...svC11BookedWaiting,
  ...svC12AdminMasking,
  ...svC13EmergencyNumbers,
  ...svC13ChatG92,
  ...svC14EmailVerified,
  ...svC15WaitingPriceShown,
  ...svC16DriverPayJ6,
  ...svC17LanguageFallback,
  ...svC16CommissionSteps,
  ...svC17TipWindowRefundNotice,
  ...svC18MoneyM24,
  ...svC18AutoArrive,
  ...svC19MoneyA26,
  ...svC20V45O15Cleanup,
  ...svC21RideCheckCadence,
  ...svC22SosContactsSms,
  ...svC23PayoutRunGuard,
  ...svC27StopAutoArrive,
  ...svC24FleetCountry,
  ...svC28OfflineReasons,
  ...svC19DebtModel,
  ...svC25BonusCampaigns,
  ...svC29SupportOrder,
  ...svC33TipsLimitsUndo,
  ...svC35WhereItLands,
  ...svC38FromTo,
  ...svC39ConfirmDetails,
  ...svC31PickupSpots,
  ...svC39ParkedGeofence,
  ...svC32ShareTrip,
  ...svC37AutoOfflineOutage,
  ...svC40OneStream,
  ...svC41LaneLate,
  ...svC49SmsSignIn,
  ...svC48AccountDeletion,
  ...svC50StripeFees,
  ...svC47PayRequest,
  ...svC51LiveLocation,
  ...svC53SosPressTime,
  ...svC54Sessions,
  ...svC55OfferBackup,
  ...svC56DriverIncome,
  ...svC57AppUpdate,
  ...svC58DriverProfile,
  ...svC58SmsOther,
  ...svC60CrashCatcher,
  ...svC61FleetNeedsCar,
  ...svC62CarZones,
  ...svC63DriverCountry,
  ...svC64LiveTraffic,
  ...svC65FrDocuments,
  ...svC66VehiclesByFleet,
  ...svC67SignupV2,
  ...svC69GoogleRoadLines,
  ...svC70PreferredAreas,
  ...svC73CarCatalogue,
  ...svC74SmsProviders,
  ...svC78Biometric,
  ...svC76BugTraces,
  ...svC77DeletedAccounts,
  ...svC75UpgradeWhileSearching,
  ...svC80SearchingSheet,
  ...svC81Sentry,
  ...svC82BusyLabel,
  ...svC83MoveraMessages,
  ...svC84LivePickupEta,
  ...svC85GuestBooking,
  ...svC86MoveraCredit,
  ...svC86CategoryBadge,
  ...svC87RiderGroups,
  ...svC88PromotionForm,
  ...svC89PromotionsWire,
  ...svC90CardPayments,
  // v0.18.226 P1b
  ...svC96Invoices,
  ...svC91CardMoney,
  ...svC90PickupLock,
  ...svC91AirportPickup,
  ...svC86StaleFix,
  ...svC87OldPositionOffers,
  ...svC88SilentWhileOnline,
  ...svC91WalletPayouts,
  ...svC92CardLimits,
  ...svC93BankHold,
  ...svC94TwoFactor,
  ...svC95SecondApprover,
  ...svC99RefundReasons,
  ...svC106Refusals,
  ...svC109ServerSettings,
  ...svC107NewFile,
  ...svC97DocumentNumbers,
  ...svC98MoveraFee,
  ...svC92BookMaxSix,
  ...svC95PayInTheApp,
  ...svC94CardDebts,
  ...svC92WorkEmail,
  ...svC92PaymentDefaults,
  ...svC100RideCheck,
  ...svC100IdentityCheck,
  ...svC101LongRide,
  ...svC102Reoffer,
  ...svC103ServerWords,
  ...svC103SmallRows,
  ...svC108PayoutLink,
  ...svC79DispatchOverview,
  ...svC107HideDeadSettings,
  ...svC107RideCheckAnswers,
  ...svC108PositionAge,
  ...svC107BankPayouts,
  ...svC110BankDetails,
  ...svC111BankCheck,
  ...svC112VatButton,
  ...svC113ServerNotAnswering,
  ...svC113MoneyFix,
  ...svC108SupportChatRide,
  ...svC109SupportAi,
  ...svC114DriverSound,
};
