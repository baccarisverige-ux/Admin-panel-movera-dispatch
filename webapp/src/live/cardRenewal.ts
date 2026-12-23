import { tr } from "../i18n/index.ts";

/**
 * Owner decision 122 (row L-REHOLD-SILENT; contract 0.18.252 TripProjection.cardRenewal { state, payInCarAt }): a booked
 * card ride whose ONE new hold before pickup the bank refused. The rider may choose another card until payInCarAt
 * (pickup less 2 h); without a hold by then the server makes it pay in the car, same price. Words: leading 03:23.
 */
export type CardRenewal = { state: "refused" | "confirm_needed" | "moved_to_pay_in_car"; payInCarAt: string };

const STATES = ["refused", "confirm_needed", "moved_to_pay_in_car"] as const;
export const CARD_RENEWAL_REFUSED = "Card refused, the rider can choose another until {0}" as const;
export const CARD_RENEWAL_IN_CAR = "Now pay in the car" as const;

/** The server's field when it is whole; anything else (absent, a new state, no time) is no line. */
export function cardRenewalOf(raw: unknown): CardRenewal | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const state = STATES.find((one) => one === r["state"]);
  return state && typeof r["payInCarAt"] === "string" && r["payInCarAt"] ? { state, payInCarAt: r["payInCarAt"] } : null;
}

/** confirm_needed reads as refused: the rider has the same time and the same choices (no words of its own yet). */
export function cardRenewalLine(renewal: CardRenewal, time: string): string {
  return renewal.state === "moved_to_pay_in_car" ? tr(CARD_RENEWAL_IN_CAR) : tr(CARD_RENEWAL_REFUSED, [time]);
}
