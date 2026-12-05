import { UserPlus } from "lucide-react";
import { Card, Switch } from "./fields";
import type { ZoneDispatch } from "./rules";
import { GUEST_BOOKING_HELP, guestBookingOf } from "./rules/guestBooking";
import { tr } from "../i18n";

type Props = { zone: ZoneDispatch; onChange: (next: ZoneDispatch) => void; disabled: boolean };

/**
 * v0.18.205 (contract.json#guestBooking.admin; Fable guest booking admin step): Dispatch › Rides "Book for someone
 * else", per zone, default on. Only admins who edit dispatch change it (disabled = read-only otherwise). Publishing it
 * changes the zone's features.guestBooking in the rider app.
 */
export function GuestBookingCard({ zone, onChange, disabled }: Props) {
  const on = guestBookingOf(zone);
  return (
    <Card title={tr("Book for someone else")} info="dispatch.zone.guestBooking" tone="blue" icon={<UserPlus size={18} />} help={tr(GUEST_BOOKING_HELP)} off={!on} aside={<Switch label={tr("Book for someone else")} on={on} disabled={disabled} onChange={(next) => onChange({ ...zone, guestBooking: { on: next } })} />}>
      <small className="as-help" data-testid="guest-booking-help">{tr(GUEST_BOOKING_HELP)}</small>
    </Card>
  );
}
