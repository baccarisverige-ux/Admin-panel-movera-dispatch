import { useQuery, useQueryClient } from "@tanstack/react-query";
import { BankPayoutsCard } from "../dispatch/BankPayoutsCard";
import { readServerContract } from "../dispatch/rideCheckServer";
import { bankDetailsMode } from "./bankDetailsMode";
import { loadBankPayouts, publishBankPayouts, undoBankPayouts } from "./bankPayouts";
import { countryOfStandard, type ConfigHttp } from "./configDocs";
import { useLiveSessionMaybe } from "./LiveSessionContext";

type Zone = { zoneId: string; zoneName: string };
const SWITCHES = {
  payouts: { key: "bank-payouts", load: loadBankPayouts, publish: publishBankPayouts, undo: undoBankPayouts },
  mode: { key: "bank-details-mode", ...bankDetailsMode },
} as const;

/** Dispatch, Rides & stops: the bank payouts switch with the server's value (live/bankPayouts.ts). */
export const LiveBankPayouts = (zone: Zone) => <LiveZoneSwitch kind="payouts" {...zone} />;
/** Beside it: how the zone's drivers give their bank (live/bankDetailsMode.ts). */
export const LiveBankDetailsMode = (zone: Zone) => <LiveZoneSwitch kind="mode" {...zone} />;

/**
 * Each has its own save, apart from the page's Publish, because it asks for a code. Not in the demo. On a country's
 * Standard the bank payouts card says that it is done per zone; the other one is not shown there.
 */
function LiveZoneSwitch({ kind, zoneId, zoneName }: Zone & { kind: keyof typeof SWITCHES }) {
  const { key, load, publish, undo } = SWITCHES[kind];
  const session = useLiveSessionMaybe();
  const queries = useQueryClient();
  const shown = Boolean(session) && (kind === "payouts" || !countryOfStandard(zoneId));
  const http = (): ConfigHttp => {
    const { client } = session!;
    return { json: (path) => client.json(path), put: (path, body) => client.put(path, body), post: (path, body) => client.post(path, body), serverContract: () => readServerContract(client.baseUrl) };
  };
  const read = useQuery({ queryKey: ["live", key, zoneId], enabled: shown, queryFn: () => load(http(), zoneId) });
  if (!session || !shown || !read.data) return null;
  /** The page reads the server again after every try, also a refused one: a saved change may wait now. */
  const then = async (call: Promise<void>) => {
    try {
      await call;
    } finally {
      await queries.invalidateQueries();
    }
  };
  return <BankPayoutsCard key={zoneId} kind={kind} read={read.data} role={session.admin?.role ?? null} zoneName={zoneName} send={(change) => then(publish(http(), zoneId, change))} undo={() => then(undo(http(), zoneId))} />;
}
