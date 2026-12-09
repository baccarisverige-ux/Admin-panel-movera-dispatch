import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { History } from "lucide-react";
import { tr, trn } from "../i18n";
import { useLiveSessionMaybe } from "./LiveSessionContext";
import { liveMoney } from "./format";
import { readRiderWalletHistory, walletEntryKindText, type WalletEntry } from "./riderWallet";
import { walletByCurrency } from "./tripLive";
import { DateText, ErrorLine } from "./ui";

/**
 * Rider › Wallet (Rules plan/WALLET-STEPS-S2.md; owner 2026-12-09 "Vouchers + wallet now"): the rider's Movera balance,
 * one per currency (a balance below 0 is what the rider owes), and the wallet history newest first, from
 * GET /admin/riders/{riderId}/wallet/entries. "Add money to wallet" (LiveWalletCredit) stays beside it, unchanged.
 */
export function LiveRiderWallet({ riderId, walletByCurrency: balancesIn, walletMinor, currency }: { riderId: string; walletByCurrency?: { amountMinor: number; currency: string }[]; walletMinor: number | null; currency: string | null }) {
  const session = useLiveSessionMaybe();
  const [pages, setPages] = useState<(string | null)[]>([null]);
  const balances = walletByCurrency({ walletByCurrency: balancesIn, walletMinor, currency });
  const first = useQuery({ queryKey: ["live", "rider-wallet", riderId, pages], enabled: Boolean(session), queryFn: async () => {
    const out: { items: WalletEntry[]; nextCursor: string | null; missing: boolean } = { items: [], nextCursor: null, missing: false };
    for (const cursor of pages) {
      const page = await readRiderWalletHistory(session!.client, riderId, cursor);
      out.items.push(...page.items);
      out.nextCursor = page.nextCursor;
      out.missing = page.missing;
      if (page.missing || !page.nextCursor) break;
    }
    return out;
  } });

  return (
    <section className="fd-box" data-testid="live-rider-wallet">
      <h3>{trn("{0} Wallet balance and history", <History size={16} aria-hidden="true" />)}</h3>
      <ul className="rd-ledger" aria-label={tr("Wallet balance per currency")} data-testid="rider-wallet-balances">
        {balances.length ? balances.map((money) => (
          <li key={money.currency}><b>{money.amountMinor < 0 ? tr("Owes {0}", [liveMoney({ amountMinor: -money.amountMinor, currency: money.currency })]) : liveMoney(money)}</b><span>{money.currency}</span></li>
        )) : <li><b>{currency ? liveMoney({ amountMinor: 0, currency }) : "—"}</b><span>{tr("No balance yet.")}</span></li>}
      </ul>
      {first.isLoading ? <p className="state-line">{tr("Loading.")}</p> : first.error ? <ErrorLine error={first.error} onRetry={() => void first.refetch()} /> : first.data?.missing ? (
        <p className="dx-calm" data-testid="rider-wallet-history-missing">{tr("The wallet history is not on this server yet.")}</p>
      ) : !first.data?.items.length ? <p className="dx-calm">{tr("No wallet entries yet.")}</p> : (
        <table className="data-table" data-testid="rider-wallet-history">
          <thead><tr><th scope="col">{tr("When")}</th><th scope="col">{tr("What")}</th><th scope="col">{tr("Amount")}</th><th scope="col">{tr("Ride")}</th></tr></thead>
          <tbody>
            {first.data.items.map((entry) => (
              <tr key={entry.entryId} data-entry={entry.entryId}>
                <td><DateText value={entry.at} withTime /></td>
                <td>{walletEntryKindText(entry.kind)}</td>
                <td>{entry.amount.amountMinor > 0 ? "+" : entry.amount.amountMinor < 0 ? "−" : ""}{liveMoney({ amountMinor: Math.abs(entry.amount.amountMinor), currency: entry.amount.currency })}</td>
                <td>{entry.tripId ?? "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {first.data?.nextCursor ? <button type="button" className="link-action" data-command="admin.server.loadMore" onClick={() => setPages((list) => [...list, first.data!.nextCursor])}>{tr("Show older entries")}</button> : null}
    </section>
  );
}
