import contract from "../../../contracts/contract.json" with { type: "json" };

/**
 * Contract v0.18.257 topRatedRow (owner decision 180): RiderAppConfig.topRatedRow { on } per zone, in the zone's rider
 * document. On: the rider app shows the top-rated drivers row under the cars on Choose a ride, and its page. The same
 * reading rule as the server and the rider app: absent (an older server) or a bad value = the contract's default (on).
 */
export type TopRatedRow = { on: boolean };

const D = contract.configDefaults as unknown as { topRatedRowOn?: unknown };
const DEFAULT_ON = typeof D.topRatedRowOn === "boolean" ? D.topRatedRowOn : true;

export function topRatedRowOf(raw: unknown): TopRatedRow {
  const on = typeof raw === "object" && raw !== null ? (raw as { on?: unknown }).on : undefined;
  return { on: typeof on === "boolean" ? on : DEFAULT_ON };
}
