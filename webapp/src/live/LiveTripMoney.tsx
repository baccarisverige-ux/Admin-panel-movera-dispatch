import { useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Receipt, RotateCcw, Scale, Wallet } from "lucide-react";
import { tr, uiLocale } from "../i18n";
import { useLiveSession, useLiveSessionMaybe } from "./LiveSessionContext";
import { liveMoney, parseMinor } from "./format";
import { driverPayBody, singleFlight } from "./moneyGuard";
import { TRIP_ENDED, driverPayBox } from "../trips/driverPayBox";
import { TripLongRide, type TripLongRideView } from "../dispatch/TripLongRide";
import { ErrorLine, isVersionMismatch } from "./ui";
import { NotConnected } from "./NotConnected";
import { lostDriverRow, moveraCommissionRow, moveraFeeRow, moveraFeeText } from "./moneyRows";
import { cardPaymentStateOf, moneyOf } from "./cardMoney";
import { positionOldLine, positionOldOf } from "./positionOld";
import { LiveCardPaymentState } from "./LiveCardPaymentState";
import { refundLeftOf, refundMadeNote } from "./refundDestination";
import { TripRefunds } from "./TripRefunds";
import { useSentText } from "../ui/sentText";
import { pendingOf } from "./secondApproval"; import { SelfApproveCode } from "./LiveSecondApproval"; // v0.18.226 P1 step 4 (adminApproval)
import { cardRenewalLine, cardRenewalOf } from "./cardRenewal";
import { zonedLabel } from "../api/hooks";
import { market, marketOfZone } from "../markets/markets";
import { RefundReasonPicker } from "./RefundReasonPicker"; import type { RefundReasonCode } from "./refundReasons"; // v0.18.226 P1 step 5 (finish.refund.reasons)
import { moneyPost } from "./moneyKey.ts";
import { shownRideNow, shownTrip, type ShownTrip } from "./tripShown.ts";
import type { Trip } from "./types";

/**
 * v0.18.10 (driver group 8 "Finish & cash", contract.json#finish; Rules decisions/admin-fake-by-group.md G8): the trip
 * page's money on live, every number from the server — who gets what (TripProjection.moneySplit: rider paid, driver's
 * one number with its lines, Movera, an earlier unpaid fee as its own line, tip, refunded), ended early, and three real
 * calls: Give money back (POST …/refund, optional "take from the driver"), Change the driver's pay (POST …/driver-pay,
 * reason, audited; v0.18.82 with the trip version the page shows) and Resend receipt (POST …/receipt/resend, reason).
 * Returns null in a demo build.
 */
type M = { amountMinor: number; currency: string };
type MoneyTrip = {
  tripId: string;
  zoneId?: string;
  /** Decision 122 (0.18.252): a booked card ride whose new hold was refused. */
  cardRenewal?: unknown;
  /** Job 21 (contract.json#longRide.projection): only in mode on, only once asked. */
  longRide?: TripLongRideView;
  /** v0.18.205 (contract.json#guestBooking.receipt): the receipt shows the guest beside the rider. */
  guestName?: string;
  version: number;
  status: string;
  paymentStatus?: string;
  /** What the ride was paid with (PaymentMethod; the admin gets the real id): where a card refund goes back to. */
  paymentMethod?: string;
  fare: M;
  /** The Movera credit used on the ride. */
  walletApplied?: M;
  driverId?: string;
  driverTotal?: M;
  earningsBreakdown?: { code: string; amount: M }[];
  debtCollected?: M;
  moneySplit?: { riderPaid: M; driverTotal: M; movera: M; debtCollected: M; tip?: M; refunded: M };
  /** v0.18.92 (BQ-M24): the admin's "Movera commission" — one server number on every trip with a commission. */
  moveraKeepsNow?: M;
  /** v0.18.226 P1c (contract.json#driverTripDetails.moveraCommission): Movera's real fee on a paid ride; absent → today's row. */
  moveraCommission?: M;
  /** v0.18.92 (moneyBase.lostDriverPaid): paid to the driver(s) who lost the trip, when above 0. */
  lostDriverPaid?: M;
  commission?: M;
  tip?: { amount: M; method: string; at: string };
  /** v0.18.251 positionOld: admin view only, the driver's position was too old at the end (positionOld.ts). */
  finish?: { endedEarly: boolean; endedBy?: string; reasonCode?: string; repriced?: boolean; positionOld?: unknown };
  /** v0.18.223 Fable 2 M8 (contract.json#cardPayments.adminViews): CardPaymentState on a ride ever held on a card. */
  cardPayment?: unknown;
};
/** The admin receipt (GET /admin/trips/{tripId}/receipt): only its cardPayment is read here. */
/** cardPaid / cardOpen (contract v0.18.247): what the card really paid of this ride, and what it still has to; an older server sends neither. */
type ReceiptRead = { cardPayment?: unknown; cardPaid?: unknown; cardOpen?: unknown };


function lineLabel(code: string): string {
  if (code === "trip") return tr("Trip");
  if (code === "pickup_pay") return tr("Pickup pay");
  if (code === "bonus") return tr("Bonus");
  if (code === "tip") return tr("Tip");
  if (code === "adjustment") return tr("Changed by Movera");
  return code;
}

export function LiveTripMoney({ tripId }: { tripId: string }) {
  const live = useLiveSessionMaybe();
  if (!live) return null;
  return <Money tripId={tripId} />;
}

function Money({ tripId }: { tripId: string }) {
  const { client } = useLiveSession();
  const queryClient = useQueryClient();
  const path = `/admin/trips/${encodeURIComponent(tripId)}`;
  const trip = useQuery({ queryKey: ["live", "trip", tripId], queryFn: () => client.json<MoneyTrip>(path) });
  const card = cardPaymentStateOf(trip.data?.cardPayment);
  // M8: the receipt's card state, read only for an ended, paid card ride (else the server answers 409 receipt_not_ready).
  const receiptOn = Boolean(card) && TRIP_ENDED.includes(trip.data?.status ?? "") && ["captured", "partially_refunded", "refunded"].includes(trip.data?.paymentStatus ?? "");
  const receipt = useQuery({ queryKey: ["live", "trip-receipt", tripId], enabled: receiptOn, queryFn: () => client.json<ReceiptRead>(`${path}/receipt`) });
  const receiptCard = cardPaymentStateOf(receipt.data?.cardPayment);
  const cardPaid = moneyOf(receipt.data?.cardPaid);
  const cardOpen = moneyOf(receipt.data?.cardOpen);
  // Each box: an answer takes away only what was sent, never what is typed since (ui/sentText.ts).
  const { text: refund, type: setRefund, touched: refundTouched, taken: refundTaken } = useSentText("");
  const { text: refundWhy, type: setRefundWhy, taken: refundWhyTaken } = useSentText("");
  const { text: refundReason, type: setRefundReason, taken: refundReasonTaken } = useSentText<RefundReasonCode | null>(null); // v0.18.226 P1 step 5: never preselected
  const { text: pay, type: setPay, touched: payTouched, taken: payTaken } = useSentText("");
  const { text: payWhy, type: setPayWhy, taken: payWhyTaken } = useSentText("");
  const { text: receiptWhy, type: setReceiptWhy, taken: receiptWhyTaken } = useSentText("");
  // The page is read again while the admin types: an amount is for the ride it was typed on (live/tripShown.ts).
  const [typedOn, setTypedOn] = useState<ShownTrip | null>(null);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  // v0.18.82 S5 J4a (owner 106): one money request at a time, even for a double click before the re-render.
  const once = useRef(singleFlight()).current;

  if (trip.error) return <ErrorLine error={trip.error} onRetry={() => void trip.refetch()} />;
  const t = trip.data;
  if (!t) return <p className="state-line">{tr("Loading.")}</p>;
  const currency = t.fare.currency;
  const renewal = cardRenewalOf(t.cardRenewal);
  const ended = TRIP_ENDED.includes(t.status);
  const paid = ended && (t.paymentStatus === "captured" || t.paymentStatus === "partially_refunded");
  const split = t.moneySplit;
  // BQ-M24 (v0.18.92 moneyBase.commissionRow.admin): the row is the server's moveraKeepsNow, paid or not; never worked out.
  const moveraRow = moveraCommissionRow(t);
  // v0.18.226 P1c (owner 2026-12-17, option A): the real fee beside the net row on a paid ride; absent → today's single row.
  const feeRow = moveraFeeRow(t);
  const lostDriver = lostDriverRow(t);
  const positionOld = positionOldOf(t.finish); // v0.18.251: why the booked price stayed

  const typing = <V,>(set: (value: V) => void) => (value: V) => {
    setTypedOn((was) => was ?? shownTrip(t as unknown as Trip));
    set(value);
  };
  const rideFor = async (kind: "refund" | "driver-pay") => (await shownRideNow(client, t as unknown as Trip, `${path}/${kind}`, {}, typedOn ?? shownTrip(t as unknown as Trip))) as unknown as MoneyTrip;
  const run = (work: () => Promise<string>) => once(async () => {
    setBusy(true);
    setError(null);
    setNotice("");
    try {
      setNotice(await work());
      setTypedOn(null);
      void queryClient.invalidateQueries({ queryKey: ["live", "trip", tripId] });
      void queryClient.invalidateQueries({ queryKey: ["live", "trip-receipt", tripId] });
      void queryClient.invalidateQueries({ queryKey: ["live", "trip-refunds", tripId] });
      void queryClient.invalidateQueries({ queryKey: ["records"] });
    } catch (caught) {
      setError(caught);
      if (isVersionMismatch(caught)) setTypedOn(null); // the next press is for the newest ride
      // v0.18.82 (moneyBase.versionGuard): a stale version (someone changed the trip, or a second click) reloads the
      // trip; the line under the buttons says "Someone else changed this record. It was reloaded; …".
      if (isVersionMismatch(caught)) void queryClient.invalidateQueries({ queryKey: ["live", "trip", tripId] });
    } finally {
      setBusy(false);
    }
  });
  /** After the own approval: as after the ordinary press, what was sent goes from its boxes; a held one stays (nothing moved). */
  const afterOwnCode = (answer: unknown, ...sent: (() => void)[]) => {
    if (pendingOf(answer)) return answer;
    for (const taken of sent) taken();
    setTypedOn(null);
    return answer;
  };
  const refundMinor = parseMinor(refund, currency);
  const refundLeft = paid ? refundLeftOf(t) : null;
  const refundTooMuch = refundLeft !== null && refundMinor !== null && refundMinor > refundLeft;
  const payNegative = pay.trim().startsWith("-") || pay.trim().startsWith("−");
  const payAbs = parseMinor(pay.trim().replace(/^[-−+]/, ""), currency);
  const payMinor = payAbs === null ? null : payNegative ? -payAbs : payAbs;

  return (
    <div className="op-actions-grid" data-testid="live-trip-money">
      <div className="op-action green" data-testid="trip-who-gets-what">
        <h4><Scale size={15} aria-hidden="true" /> {tr("Who gets what")}</h4>
        {/* BQ-M24: the server sends moneySplit only on a paid end; the Movera commission row and the lost-driver line show on
            every trip (the server's numbers), the paid lines only with the split. */}
        <ul className="cx-lines">
          {split ? <li>{tr("Rider paid")}: <b>{liveMoney(split.riderPaid)}</b></li> : null}
          {split && cardPaid && cardPaid.amountMinor > 0 ? <li className="dx-note" data-testid="trip-card-paid">{tr("Paid by card")}: {liveMoney(cardPaid)}</li> : null}
          {split && cardOpen && cardOpen.amountMinor > 0 ? <li className="dx-warn" data-testid="trip-card-open">{tr("Not paid yet (card)")}: <b>{liveMoney(cardOpen)}</b></li> : null}
          {split ? <li>{tr("Driver gets")}: <b>{liveMoney(split.driverTotal)}</b></li> : null}
          {split ? (t.earningsBreakdown ?? []).map((line) => <li key={line.code} className="dx-note">· {lineLabel(line.code)}: {liveMoney(line.amount)}</li>) : null}
          {feeRow ? <li data-testid="trip-movera-fee">{tr("Movera's fee")}: <b>{moveraFeeText(feeRow)}</b></li> : null}
          <li data-testid="trip-movera-commission">{feeRow ? tr("Movera keeps now") : tr("Movera commission")}: <b>{moveraRow ? liveMoney(moveraRow) : <NotConnected />}</b></li>
          {lostDriver ? <li data-testid="trip-lost-driver-line">{tr("Paid to the driver who lost the trip")}: <b>{liveMoney(lostDriver)}</b></li> : null}
          {split && split.debtCollected.amountMinor > 0 ? <li data-testid="trip-debt-line">{tr("Earlier unpaid fee (to that trip)")}: <b>{liveMoney(split.debtCollected)}</b></li> : null}
          {split?.tip ? <li>{tr("Tip")}: <b>{liveMoney(split.tip)}</b>{t.tip ? ` (${t.tip.method === "cash" ? tr("Pay in car") : t.tip.method})` : ""}</li> : null}
          {split && split.refunded.amountMinor > 0 ? <li>{tr("Refunded")}: <b>{liveMoney(split.refunded)}</b></li> : null}
        </ul>
        {t.finish?.endedEarly ? (
          <p className="dx-warn" data-testid="trip-ended-early">
            {t.finish.endedBy === "rider" ? tr("The rider ended the trip early.") : tr("The driver ended the trip before the destination.")}
            {t.finish.repriced === false ? ` ${tr("The booked price applies.")}` : t.finish.repriced ? ` ${tr("The price is for the distance driven.")}` : ""}
          </p>
        ) : null}
        {renewal ? <p className={renewal.state === "moved_to_pay_in_car" ? "dx-note" : "dx-warn"} data-testid="trip-card-renewal">{cardRenewalLine(renewal, zonedLabel(renewal.payInCarAt, (marketOfZone(t.zoneId ?? "") ?? market("SE")).timeZone))}</p> : null}
        {positionOld ? <p className="dx-note" data-testid="trip-position-old">{positionOldLine(positionOld, uiLocale(), tr)}</p> : null}
      </div>

      <TripLongRide value={t.longRide} zoneId={t.zoneId} />

      {card ? <LiveCardPaymentState state={card} title={tr("Card payment")} testId="trip-card-payment" /> : null}
      {receiptCard ? <LiveCardPaymentState state={receiptCard} title={tr("Card payment on the receipt")} testId="receipt-card-payment" /> : null}
      {receipt.error ? <ErrorLine error={receipt.error} onRetry={() => void receipt.refetch()} /> : null}

      <div className="op-action green" data-testid="refund-box">
        <h4><RotateCcw size={15} aria-hidden="true" /> {tr("Give money back")}</h4>
        <div className="op-inline wrap">
          <label className="op-money"><input aria-label={tr("Refund amount")} inputMode="decimal" value={refund} placeholder="0" onInput={refundTouched} onChange={(e) => typing(setRefund)(e.target.value)} disabled={!paid} /><span>{currency}</span></label>
          <input aria-label={tr("Why")} value={refundWhy} placeholder={tr("Why?")} onChange={(e) => typing(setRefundWhy)(e.target.value)} disabled={!paid} />
          <RefundReasonPicker value={refundReason} onChange={typing(setRefundReason)} hasDriver={Boolean(t.driverId)} disabled={!paid} />
          {/* v0.18.91 job A7 (contract.json#finish.refund.driverNotice): the driver is told how much and why. */}
          {refundReason === "driver_fault" ? <p className="op-help" data-testid="refund-driver-notice">{tr("The driver gets a notice with the amount taken from their pay and this reason.")}</p> : null}
          <button type="button" className="dash-btn small" data-command="admin.trip.partRefund" disabled={busy || !paid || !refundMinor || refundTooMuch || !refundWhy.trim() || !refundReason} title={!paid ? tr("Only a paid, finished trip can be refunded.") : undefined}
            onClick={() => void run(async () => {
              const t = await rideFor("refund");
              const answer = await moneyPost<unknown>(client, `refund:${t.tripId}`, `${path}/refund`, { expectedVersion: t.version, amount: { amountMinor: refundMinor!, currency }, reason: refundWhy.trim(), reasonCode: refundReason, approvalAware: true }); // v0.18.226 Part B
              if (pendingOf(answer)) return tr("Over the limit: waiting for a second admin."); // v0.18.226 P1 step 4: held, nothing moved
              refundTaken(); refundWhyTaken(); refundReasonTaken();
              const made = tr("Refund made: {0}.", [liveMoney({ amountMinor: refundMinor!, currency })]);
              // contract.json#cardPayments.refunds: a card refund is queued and sent by the server, never shown as sent here.
              // Fable security C1: an answer with destination card says Back to card.
              return refundMadeNote(made, answer, card ? tr("The card gets it back when the server sends it: see Card payment.") : null, { amount: { amountMinor: refundMinor!, currency }, credit: t.walletApplied });
            })}>{tr("Give money back")}</button>
          <SelfApproveCode onChanged={() => setTypedOn(null)} disabled={busy || !paid || !refundMinor || refundTooMuch || !refundWhy.trim() || !refundReason} doneText={tr("Refund made: {0}.", [liveMoney({ amountMinor: refundMinor ?? 0, currency })])} send={async (secondFactor) => { const t = await rideFor("refund"); return afterOwnCode(await moneyPost<unknown>(client, `refund:${t.tripId}`, `${path}/refund`, { expectedVersion: t.version, amount: { amountMinor: refundMinor!, currency }, reason: refundWhy.trim(), reasonCode: refundReason, approvalAware: true, secondFactor }), refundTaken, refundWhyTaken, refundReasonTaken); }} />
        </div>
        {refundTooMuch ? <p className="live-error" role="alert" data-testid="refund-too-much">{tr("At most {0} can be refunded.", [liveMoney({ amountMinor: refundLeft!, currency })])}</p> : null}
        <TripRefunds tripId={tripId} paidWith={t.paymentMethod ?? null} />
      </div>

      {/* BQ-A28 (owner "screens must be simple"): only after the end, when the +/− change works; during the trip the page
          shows the "Driver pay" box (J6a) instead, never both. */}
      {driverPayBox(t.status, Boolean(t.driverId)) === "change" ? <div className="op-action blue">
        <h4><Wallet size={15} aria-hidden="true" /> {tr("Change the driver's pay")}</h4>
        <p className="op-help">{tr("Use + to add, − to take away.")}</p>
        <div className="op-inline wrap">
          <label className="op-money"><input aria-label={tr("Driver pay change")} inputMode="decimal" value={pay} placeholder="+0" onInput={payTouched} onChange={(e) => typing(setPay)(e.target.value)} disabled={!ended || !t.driverId} /><span>{currency}</span></label>
          <input aria-label={tr("Reason for the pay change")} value={payWhy} placeholder={tr("Why?")} onChange={(e) => typing(setPayWhy)(e.target.value)} disabled={!ended || !t.driverId} />
          <button type="button" className="dash-btn small" data-command="admin.trip.pay" disabled={busy || !ended || !t.driverId || !payMinor || !payWhy.trim()} title={!ended ? tr("The trip is not finished.") : undefined}
            onClick={() => void run(async () => {
              const t = await rideFor("driver-pay");
              const answer = await moneyPost<unknown>(client, `driver-pay:${t.tripId}`, `${path}/driver-pay`, { ...driverPayBody(t, payMinor!, currency, payWhy), approvalAware: true }); // v0.18.226 Part B
              if (pendingOf(answer)) return tr("Over the limit: waiting for a second admin.");
              payTaken(); payWhyTaken();
              return tr("Driver pay changed.");
            })}>{tr("Change pay")}</button>
          <SelfApproveCode onChanged={() => setTypedOn(null)} disabled={busy || !ended || !t.driverId || !payMinor || !payWhy.trim()} doneText={tr("Driver pay changed.")} send={async (secondFactor) => { const t = await rideFor("driver-pay"); return afterOwnCode(await moneyPost<unknown>(client, `driver-pay:${t.tripId}`, `${path}/driver-pay`, { ...driverPayBody(t, payMinor!, currency, payWhy), approvalAware: true, secondFactor }), payTaken, payWhyTaken); }} />{/* v0.18.226 Part B: only after the server asked */}
        </div>
      </div> : null}

      <div className="op-action grey">
        <h4><Receipt size={15} aria-hidden="true" /> {tr("Resend receipt")}</h4>
        {trip.data?.guestName ? <small className="op-help" data-testid="receipt-guest">{tr("Receipt shows: For {0}", [trip.data.guestName])}</small> : null}
        <div className="op-inline wrap">
          <input aria-label={tr("Reason for resending")} value={receiptWhy} placeholder={tr("Why?")} onChange={(e) => setReceiptWhy(e.target.value)} disabled={!ended} />
          <button type="button" className="dash-btn small ghost" data-command="admin.trip.receipt" disabled={busy || !ended || !receiptWhy.trim()} title={!ended ? tr("The trip is not finished.") : undefined}
            onClick={() => void run(async () => {
              await client.post(`${path}/receipt/resend`, { reason: receiptWhy.trim() });
              receiptWhyTaken();
              return tr("Receipt sent again to the rider (in the app).");
            })}>{tr("Resend receipt")}</button>
        </div>
      </div>
      {notice ? <p className="state-line" role="status">{notice}</p> : null}
      {error ? <ErrorLine error={error} /> : null}
    </div>
  );
}
