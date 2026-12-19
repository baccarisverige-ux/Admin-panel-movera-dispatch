import { useQuery } from "@tanstack/react-query";
import { useLiveSession } from "./LiveSessionContext";
import { loadPaymentDefaults, paymentDefaultsRow } from "./paymentDefaults";

/**
 * Payment screens D-1: the "Default payment" row on the rider page, under Work e-mail (one <div> of the profile list).
 * Read only; loads on its own and shows nothing until (and unless) the server answers, so the page never waits for it.
 */
export function LivePaymentDefaultsRow({ riderId }: { riderId: string }) {
  const { client } = useLiveSession();
  const q = useQuery({ queryKey: ["live", "rider-payment-defaults", riderId], queryFn: () => loadPaymentDefaults(client, riderId), retry: false, staleTime: 60_000 });
  if (!q.data) return null;
  const row = paymentDefaultsRow(q.data);
  return (
    <div data-testid="rider-payment-defaults">
      <dt>{row.label}</dt>
      <dd data-testid="rider-payment-defaults-value">{row.value}</dd>
    </div>
  );
}
