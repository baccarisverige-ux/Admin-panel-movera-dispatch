import { formatNumber, tr } from "../i18n/index.ts";
/** The dispatch "sent to" notices of the live admin API. Moved out of liveAdminApi.ts unchanged (file size, Rule 25). */

/** What the admin reads when some chosen drivers already saw the ride (owner bug 2026-11-01), in the admin's language. */
/** The server's moneySend answer (contract.json#adminDispatch.driverBonus.applyTo); skipped/reachKm since the live fix 2026-11-02. */
export type MoneySendAnswer = { exclusiveTo: string | null; radarTo: string[]; skipped?: { expired?: number; busy?: number; far?: number }; reachKm?: number | null };

/** Owner decision 2026-11-01: what "Add money" sent at once, in the admin's language. */
export function moneySendNotice(send: MoneySendAnswer, scope: "exclusive" | "radar" | "both"): string {
  const parts = [
    send.exclusiveTo ? tr("Sent now as an Exclusive offer to the nearest free driver.") : "",
    send.radarTo.length ? tr(send.radarTo.length === 1 ? "Sent now as Radar to {0} driver." : "Sent now as Radar to {0} drivers.", [send.radarTo.length]) : "",
  ].filter(Boolean);
  if (parts.length) return parts.join(" ");
  // Live fix 2026-11-02 (audit 3c): nobody got it — say so honestly, with the server's reasons.
  const expired = send.skipped?.expired ?? 0;
  const busy = send.skipped?.busy ?? 0;
  const far = send.skipped?.far ?? 0;
  if (send.skipped) {
    const why = [
      expired ? tr(expired === 1 ? "{0} driver let the offer expire" : "{0} drivers let the offer expire", [expired]) : "",
      busy ? tr(busy === 1 ? "{0} driver could not take it" : "{0} drivers could not take it", [busy]) : "",
      far ? tr(far === 1 ? "{0} driver farther away" : "{0} drivers farther away", [far]) : "",
    ].filter(Boolean);
    const head = typeof send.reachKm === "number"
      ? tr("The money waits — no free driver within {0} km", [formatNumber(send.reachKm, { maximumFractionDigits: 1 })])
      : tr("The money waits — no free driver");
    const next = scope === "exclusive" ? tr("It goes with the next Exclusive offer.") : scope === "radar" ? tr("It goes with the next Radar offer.") : tr("It goes with the next offer.");
    return `${head}${why.length ? ` (${why.join(", ")})` : ""}. ${next}`;
  }
  if (scope === "exclusive") return tr("Already on the Exclusive offer, or nobody free nearby: it goes with the next Exclusive offer.");
  if (scope === "radar") return tr("Already on the Radar offers, or nobody free nearby: it goes with the next Radar offer.");
  return tr("Already on the offers out, or nobody free nearby: it goes with the next offer.");
}

/** v0.18.26 (owner "Yes, respect it"): drivers left out because their Ride preferences switch this ride type off. */
export function switchedOffNotice(count: number): string | null {
  if (!count) return null;
  return tr(count === 1 ? "{0} driver switched this ride type off in their ride preferences." : "{0} drivers switched this ride type off in their ride preferences.", [count]);
}

/** Server e36f27a2: Radar group drivers skipped with reservation_clash, on their own line (not "offline / on a trip"). */
export function clashNotice(count: number): string | null {
  if (!count) return null;
  return tr(count === 1 ? "{0} driver has a booked ride that clashes with this ride." : "{0} drivers have a booked ride that clashes with this ride.", [count]);
}

export function refreshedNotice(refreshed: number, sent: number, raised: boolean, skipped = 0): string | null {
  if (refreshed === 0 && skipped === 0) return null;
  // Counted from the server's answer, never from the drivers ticked (checker M1).
  const out = skipped ? tr(skipped === 1 ? "{0} driver could not take it (offline / on a trip)." : "{0} drivers could not take it (offline / on a trip).", [skipped]) : "";
  if (refreshed === 0) return `${tr(sent === 1 ? "Sent to {0} driver" : "Sent to {0} drivers", [sent])} · ${out}`;
  const first = raised
    ? tr(refreshed === 1 ? "Price raised for {0} driver who already saw the ride." : "Price raised for {0} drivers who already saw the ride.", [refreshed])
    : tr(refreshed === 1 ? "{0} driver already sees the ride and keeps the offer." : "{0} drivers already see the ride and keep the offer.", [refreshed]);
  return [first, sent > 0 ? tr(sent === 1 ? "Also sent to {0} new driver." : "Also sent to {0} new drivers.", [sent]) : "", out].filter(Boolean).join(" ");
}
