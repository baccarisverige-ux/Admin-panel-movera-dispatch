import { useQuery, useQueryClient } from "@tanstack/react-query";
import { BankPayoutsCard } from "../dispatch/BankPayoutsCard";
import { readServerContract } from "../dispatch/rideCheckServer";
import { loadBankPayouts, publishBankPayouts, undoBankPayouts } from "./bankPayouts";
import type { ConfigHttp } from "./configDocs";
import { useLiveSessionMaybe } from "./LiveSessionContext";

/**
 * Dispatch, Rides & stops: the bank payouts switch with the server's value (live/bankPayouts.ts). It has its own save, apart
 * from the page's Publish, because it asks for a code. Not in the demo. A country's Standard has
 * no switch: the card says that it is done per zone.
 */
export function LiveBankPayouts({ zoneId, zoneName }: { zoneId: string; zoneName: string }) {
  const session = useLiveSessionMaybe();
  const queries = useQueryClient();
  const shown = Boolean(session);
  const http = (): ConfigHttp => {
    const { client } = session!;
    return { json: (path) => client.json(path), put: (path, body) => client.put(path, body), post: (path, body) => client.post(path, body), serverContract: () => readServerContract(client.baseUrl) };
  };
  const read = useQuery({ queryKey: ["live", "bank-payouts", zoneId], enabled: shown, queryFn: () => loadBankPayouts(http(), zoneId) });
  if (!session || !read.data) return null;
  /** The page reads the server again after every try, also a refused one: a saved change may wait now. */
  const then = async (call: Promise<void>) => {
    try {
      await call;
    } finally {
      await queries.invalidateQueries();
    }
  };
  return <BankPayoutsCard key={zoneId} read={read.data} role={session.admin?.role ?? null} zoneName={zoneName} send={(change) => then(publishBankPayouts(http(), zoneId, change))} undo={() => then(undoBankPayouts(http(), zoneId))} />;
}
