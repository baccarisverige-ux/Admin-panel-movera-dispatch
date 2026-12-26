import { ConfirmInfo } from "../ui/ConfirmInfo";
import { useState } from "react";
import { useCommand } from "../api/hooks";
import { tr, trn, trSentences, trx } from "../i18n";
import { useDialogFocus } from "../ui/useDialogFocus";
import { useLiveSessionMaybe } from "../live/LiveSessionContext";
import { SelfApproveCode } from "../live/LiveSecondApproval"; // v0.18.226 Part B
import { moneyPost } from "../live/moneyKey.ts";
import { NO_DRIVER_SHARE, noShowReversedText } from "../live/noShowReversed";

/**
 * v0.18.8 (G6, contract.json#arrivedWaiting.reverseNoShow, owner decisions 3 + 34): "Reverse no-show" on a no-show
 * trip. The admin writes why (required) and may tick "Take back the driver's share" (off: the driver keeps it).
 * POST /admin/trips/{tripId}/reverse-no-show, with the command's own Idempotency-Key; the server is idempotent too.
 */
export function ReverseNoShowButton({ tripId, zoneId, driverShareMinor, onDone }: { tripId: string; zoneId: string; /** The driver's share of the fee; null or 0 = none, so there is nothing to take back. */ driverShareMinor: number | null; onDone: (message: string) => void }) {
  const command = useCommand("admin.trip.reverseNoShow");
  const hasShare = Boolean(driverShareMinor);
  const session = useLiveSessionMaybe();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [takeBack, setTakeBack] = useState(false);
  const root = useDialogFocus(open, () => setOpen(false));
  const busy = command.phase === "submitting";
  const ready = reason.trim().length > 0 && !busy;

  return (
    <>
      <button type="button" className="dash-btn small ghost" data-command="admin.trip.reverseNoShow" disabled={busy} onClick={() => { setReason(""); setTakeBack(false); setOpen(true); }}>{tr("Reverse no-show")}</button>
      {command.message && !open ? <p className="state-line" data-testid="reverse-no-show-result">{trSentences(command.message)}</p> : null}
      {open ? (
        <div ref={root} tabIndex={-1} className="modal open" role="dialog" aria-modal="true" aria-label={tr("Reverse no-show")} data-testid="reverse-no-show-dialog">
          <form
            className="modal-card"
            onSubmit={(event) => {
              event.preventDefault();
              if (!ready) return;
              setOpen(false);
              void command.run({ targetId: tripId, scope: zoneId, reason: reason.trim(), before: "no_show", after: takeBack ? "reversed, driver share taken back" : "reversed", value: { takeBackDriverShare: takeBack } }).then((result) => {
                if (result) onDone(result.message);
              });
            }}
          >
            <h3>{tr("Reverse no-show")}</h3>
            <p>{tr("The rider pays nothing for this trip: an owed fee is waived, a paid fee goes back to the rider's wallet. The trip stays a no-show.")}</p>
            <ConfirmInfo
              what={tr("The rider pays nothing for this trip: an owed fee is waived, a paid fee goes back to the rider's wallet. The trip stays a no-show.")}
              where={tr("Trip {0} only.", [tripId])}
              who={!hasShare ? tr("The rider") : takeBack ? tr("The rider of this trip, and its driver: the driver's share of the no-show fee is taken from their earnings.") : tr("The rider of this trip. The driver keeps their share; Movera pays it.")}
              undo={tr("Money that was sent cannot be taken back from the panel. Check the amount and the person before you confirm.")}
              {...(hasShare ? {} : { money: tr(NO_DRIVER_SHARE) })}
              command="admin.trip.reverseNoShow"
            />
            <label>{trn("Reason (required){0}", <textarea aria-label={tr("Reason (required)")} value={reason} maxLength={1000} required rows={3} onChange={(event) => setReason(event.target.value)} />)}</label>
            {hasShare ? <label className="check-row">{trn("{0} Take back the driver’s share", <input type="checkbox" checked={takeBack} onChange={(event) => setTakeBack(event.target.checked)} data-testid="reverse-take-back" />)}</label> : null}
            <p className="op-help">{!hasShare ? tr(NO_DRIVER_SHARE) : takeBack ? tr("The driver's share of the no-show fee is taken from their earnings.") : tr("The driver keeps their share of the no-show fee. Movera pays it.")}</p>
            <button data-command="admin.confirm.submit" className="primary-btn" type="submit" disabled={!ready}>{tr("Confirm")}</button>
            <button data-command="admin.confirm.cancel" className="secondary-btn" type="button" onClick={() => setOpen(false)}>{tr("Cancel")}</button>
            {/* v0.18.226 Part B (contract.json#adminApproval.partB): the only admin approves a fee given back over the maximum with their own code. */}
            <SelfApproveCode disabled={!ready} doneText={(answer) => trx(noShowReversedText(answer, takeBack))} send={async (secondFactor) => {
              const trip = await session!.client.json<{ version: number }>(`/admin/trips/${encodeURIComponent(tripId)}`);
              return moneyPost(session!.client, `reverse-no-show:${tripId}`, `/admin/trips/${encodeURIComponent(tripId)}/reverse-no-show`, { expectedVersion: trip.version, reason: reason.trim(), takeBackDriverShare: takeBack, approvalAware: true, secondFactor });
            }} />
          </form>
        </div>
      ) : null}
    </>
  );
}
