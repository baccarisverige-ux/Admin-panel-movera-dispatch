import { ConfirmInfo } from "../ui/ConfirmInfo";
import { useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Modal } from "../ui/Modal";
import { tr } from "../i18n";
import { CURRENCIES, type CurrencyCode } from "../domain/money";
import { useLiveSession, useLiveSessionMaybe } from "./LiveSessionContext";
import { liveMoney, parseMinor } from "./format";
import { ErrorLine, isVersionMismatch } from "./ui";
import { refundLeftOf, refundMadeNote } from "./refundDestination";
import type { Refund, Trip } from "./types";
import { pendingOf } from "./secondApproval"; import { SelfApproveCode } from "./LiveSecondApproval"; // v0.18.226 P1 step 4 (adminApproval)
import { RefundReasonPicker } from "./RefundReasonPicker"; import type { RefundReasonCode } from "./refundReasons"; // v0.18.226 P1 step 5
import { moneyPost } from "./moneyKey.ts";
import { shownRideNow, shownTrip, type ShownTrip } from "./tripShown.ts";

const TERMINAL = ["completed", "cancelled_by_rider", "cancelled_by_driver", "cancelled_by_admin", "cancelled_by_system", "no_show", "expired", "failed"];

/** contract §7: only a finished trip whose money was taken can be refunded. */
export function refundable(trip: Pick<Trip, "status" | "paymentStatus">): boolean {
  return TERMINAL.includes(trip.status) && (trip.paymentStatus === "captured" || trip.paymentStatus === "partially_refunded");
}

/**
 * Live builds only: the demo trip page's Refund button opens this dialog instead, for part or all of the fare
 * (POST /admin/trips/{id}/refund with expectedVersion; v0.7.2: one admin is enough, it is made at once).
 * Returns null in a demo build, where the page keeps its own Refund button.
 */
export function useLiveRefund(tripId: string) {
  const live = useLiveSessionMaybe();
  const [open, setOpen] = useState(false);
  if (!live) return null;
  return {
    open: () => setOpen(true),
    dialog: <LiveRefundDialog tripId={tripId} open={open} onClose={() => setOpen(false)} />,
  };
}

function LiveRefundDialog({ tripId, open, onClose }: { tripId: string; open: boolean; onClose: () => void }) {
  const { client } = useLiveSession();
  const queryClient = useQueryClient();
  const trip = useQuery({ queryKey: ["live", "trip", tripId], queryFn: () => client.json<Trip>(`/admin/trips/${encodeURIComponent(tripId)}`), enabled: open });
  const [notice, setNotice] = useState<string | null>(null);
  // The refund is for the ride the dialog was opened on (live/tripShown.ts): a read behind it never changes that one.
  const [opened, setOpened] = useState<ShownTrip | null>(null);
  const fresh = open && trip.data && !trip.isFetching ? trip.data : null;
  useEffect(() => {
    if (!open) setOpened(null);
    else if (fresh) setOpened((was) => was ?? shownTrip(fresh));
  }, [open, fresh]);
  const [held, setHeld] = useState<{ shown: ShownTrip; amountMinor: number; reason: string; reasonCode: RefundReasonCode } | null>(null); // v0.18.226 P1 step 4: a held refund
  const rideFor = (shown: ShownTrip) => shownRideNow(client, trip.data!, `/admin/trips/${encodeURIComponent(trip.data!.tripId)}/refund`, {}, shown);
  return (
    <>
      {notice ? <p className="state-line" role="status">{notice}</p> : null}
      {held && trip.data ? <SelfApproveCode onChanged={async () => { const { data } = await trip.refetch(); if (data) setHeld((was) => was && { ...was, shown: shownTrip(data) }); }} doneText={tr("Refund made: {0}.", [liveMoney({ amountMinor: held.amountMinor, currency: trip.data.fare.currency })])} send={async (secondFactor) => { const now = await rideFor(held.shown); return moneyPost(client, `refund:${now.tripId}`, `/admin/trips/${encodeURIComponent(now.tripId)}/refund`, { expectedVersion: now.version, amount: { amountMinor: held.amountMinor, currency: now.fare.currency }, reason: held.reason, reasonCode: held.reasonCode, approvalAware: true, secondFactor }); }} /> : null}
      {trip.data ? (
        <RefundForm
          open={open}
          trip={trip.data}
          onClose={onClose}
          onSend={async (amountMinor, reason, reasonCode) => {
            const shown = opened ?? shownTrip(trip.data!);
            try {
              const current = await rideFor(shown);
              const answer = await moneyPost<Partial<Refund>>(client, `refund:${current.tripId}`, `/admin/trips/${encodeURIComponent(current.tripId)}/refund`, { expectedVersion: current.version, amount: { amountMinor, currency: current.fare.currency }, reason, reasonCode, approvalAware: true });
              // v0.18.226 P1 step 4 (contract.json#adminApproval): over the maximum it waits for a second admin (202).
              // Fable security C1: an answer with destination card says Back to card.
              setHeld(pendingOf(answer) ? { shown, amountMinor, reason, reasonCode } : null);
              if (pendingOf(answer)) setNotice(tr("Over the limit: waiting for a second admin.")); // v0.18.226 P1 step 4: held, nothing moved
              else setNotice(refundMadeNote(tr("Refund made: {0}.", [liveMoney({ amountMinor, currency: current.fare.currency })]), answer, null, { amount: { amountMinor, currency: current.fare.currency }, credit: current.walletApplied }));
            } catch (error) {
              // The next press is for the newest ride, which the dialog reads now.
              setOpened(null);
              if (isVersionMismatch(error)) setNotice(tr("Someone else changed this record. It was reloaded; check it and try again."));
              throw error;
            } finally {
              void queryClient.invalidateQueries({ queryKey: ["live", "trip", tripId] });
              void queryClient.invalidateQueries({ queryKey: ["records"] });
            }
          }}
        />
      ) : open ? (
        <Modal open title={tr("Refund trip")} onClose={onClose}>
          {trip.error ? <ErrorLine error={trip.error} onRetry={() => void trip.refetch()} /> : <p className="state-line">{tr("Loading.")}</p>}
        </Modal>
      ) : null}
    </>
  );
}

function RefundForm({ open, trip, onClose, onSend }: { open: boolean; trip: Trip; onClose: () => void; onSend: (amountMinor: number, reason: string, reasonCode: RefundReasonCode) => Promise<void> }) {
  const [amount, setAmount] = useState("");
  const [reason, setReason] = useState("");
  const [reasonCode, setReasonCode] = useState<RefundReasonCode | null>(null); // v0.18.226 P1 step 5: never preselected
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const sending = useRef(false);
  useEffect(() => {
    if (open) {
      setAmount("");
      setReason("");
      setReasonCode(null);
      setError(null);
      setBusy(false);
      sending.current = false;
    }
  }, [open]);
  const currency = trip.fare.currency;
  const symbol = currency in CURRENCIES ? CURRENCIES[currency as CurrencyCode].symbol : currency;
  const minor = amount.trim() ? parseMinor(amount, currency) : null;
  const most = Math.min(trip.fare.amountMinor, refundLeftOf(trip) ?? trip.fare.amountMinor);
  const amountError = !amount.trim() ? null : minor === null || minor <= 0 ? tr("Enter an amount above 0.") : minor > most ? tr("At most {0} can be refunded.", [liveMoney({ amountMinor: most, currency })]) : null;
  const reasonText = reason.trim();
  const invalid = minor === null || Boolean(amountError) || reasonText.length === 0 || reasonText.length > 1000 || reasonCode === null;
  return (
    <Modal open={open} title={tr("Refund trip")} onClose={onClose}>
      <form
        className="live-dialog"
        onSubmit={async (event) => {
          event.preventDefault();
          if (invalid || sending.current || minor === null || reasonCode === null) return;
          sending.current = true;
          setBusy(true);
          setError(null);
          try {
            await onSend(minor, reasonText, reasonCode);
            onClose();
          } catch (caught) {
            setError(caught);
            sending.current = false;
          } finally {
            setBusy(false);
          }
        }}
      >
        <p>{tr("The money goes back to the rider. The reason is written in the audit.")}</p>
        <ConfirmInfo
          what={tr("The money goes back to the rider. The reason is written in the audit.")}
          where={tr("This trip only.")}
          who={tr("The people whose money this is: the rider, driver or fleet named here. Nobody else.")}
          undo={tr("Money that was sent cannot be taken back from the panel. Check the amount and the person before you confirm.")}
          command="admin.server.tripRefund"
        />
        <label>
          {tr("Amount ({0})", [symbol])}
          <input inputMode="decimal" value={amount} onChange={(event) => setAmount(event.target.value)} aria-invalid={Boolean(amountError)} />
        </label>
        {amountError ? <p className="live-error" role="alert">{amountError}</p> : null}
        <label>
          {tr("Reason (required)")}
          <textarea value={reason} maxLength={1000} rows={3} onChange={(event) => setReason(event.target.value)} />
        </label>
        <RefundReasonPicker value={reasonCode} onChange={setReasonCode} hasDriver={Boolean(trip.driverId)} name="refund-dialog-reason" />
        {error ? <ErrorLine error={error} /> : null}
        <div className="actions">
          <button data-command="admin.server.dialogConfirm" type="submit" className="primary-btn" disabled={invalid || busy}>
            {busy ? tr("Sending.") : tr("Refund")}
          </button>
          <button data-command="admin.server.dialogCancel" type="button" className="secondary-btn" onClick={onClose} disabled={busy}>{tr("Cancel")}</button>
        </div>
      </form>
    </Modal>
  );
}
