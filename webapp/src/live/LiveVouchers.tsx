import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { tr } from "../i18n";
import type { Market } from "../markets/markets";
import { useLiveSession } from "./LiveSessionContext";
import { errorText, liveMoney } from "./format";
import { createVoucher, readVouchers, voucherBody, voucherProblem, voucherRefusalText, voucherStatusText, VOUCHER_FORM_EMPTY, type Voucher, type VoucherForm } from "./vouchers";
import { ErrorLine } from "./ui";

/**
 * Riders › Vouchers (owner 2026-12-09: the rider types the code on Wallet & Payments; the amount is credited to the
 * rider's wallet, Movera-funded; no voucher field on Choose a ride). For the country picked at the top: its currency
 * and time zone. Server shape: movera-server draft PR #379 (POST /admin/vouchers). The draft has no list route yet, so
 * vouchers created here in this visit are listed under the server's answer until it has one.
 */
export function LiveVouchers({ place }: { place: Pick<Market, "id" | "name" | "currency" | "timeZone"> }) {
  const { client, can } = useLiveSession();
  const queryClient = useQueryClient();
  const key = ["live", "vouchers", place.id];
  const list = useQuery({ queryKey: key, queryFn: () => readVouchers(client, place.id) });
  const editable = can("riders.promotions");
  const [form, setForm] = useState<VoucherForm>(VOUCHER_FORM_EMPTY);
  const [made, setMade] = useState<Voucher[]>([]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const body = voucherBody(form, { country: place.id, currency: place.currency, timeZone: place.timeZone });
  const problem = voucherProblem(body);
  const touched = Object.values(form).some((value) => value !== "");
  const shown = [...made.filter((one) => one.country === place.id && !(list.data?.items ?? []).some((row) => row.voucherId === one.voucherId)), ...(list.data?.items ?? [])];
  const set = (name: keyof VoucherForm) => (event: { target: { value: string } }) => setForm((old) => ({ ...old, [name]: event.target.value }));

  async function save() {
    if (problem || busy) return;
    setBusy(true);
    setMessage("");
    try {
      const saved = await createVoucher(client, body);
      setMade((old) => [saved, ...old]);
      setForm(VOUCHER_FORM_EMPTY);
      setMessage(tr("Voucher {0} saved.", [saved.code]));
      void queryClient.invalidateQueries({ queryKey: key });
    } catch (error) {
      const reason = (error as { reason?: string | null } | null)?.reason;
      setMessage(reason ? voucherRefusalText(reason) : errorText(error));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="panel fn-panel" aria-label={tr("Vouchers")} data-testid="live-vouchers">
      <h3>{tr("Vouchers · {0}", [place.name])}</h3>
      <p className="op-help">{tr("A rider types the code in Wallet & Payments; the amount goes to the rider's Movera balance, paid by Movera. Each rider can use a code once.")}</p>
      {list.isLoading ? <p className="state-line">{tr("Loading.")}</p> : list.error ? <ErrorLine error={list.error} onRetry={() => void queryClient.invalidateQueries({ queryKey: key })} /> : (
        <>
          {list.data?.missing ? <p className="dx-calm" data-testid="vouchers-list-missing">{tr("The voucher list is not on this server yet; vouchers you create now are shown below.")}</p> : null}
          {shown.length === 0 ? <p className="dx-calm">{tr("No vouchers yet.")}</p> : (
            <table className="data-table" data-testid="vouchers-list">
              <thead><tr><th scope="col">{tr("Code")}</th><th scope="col">{tr("Amount")}</th><th scope="col">{tr("Used")}</th><th scope="col">{tr("Budget used")}</th><th scope="col">{tr("Dates")}</th><th scope="col">{tr("Status")}</th></tr></thead>
              <tbody>
                {shown.map((row) => (
                  <tr key={row.voucherId} data-voucher={row.voucherId}>
                    <td><code>{row.code}</code></td>
                    <td>{liveMoney(row.amount)}</td>
                    <td>{tr("{0} of {1}", [row.uses, row.maxUsesTotal])}</td>
                    <td>{tr("{0} of {1}", [liveMoney(row.paid), liveMoney(row.budget)])}</td>
                    <td>{row.startsLocal.replace("T", " ")} → {row.endsLocal.replace("T", " ")}</td>
                    <td>{voucherStatusText(row.status)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </>
      )}
      {editable ? (
        <form className="live-form" data-testid="voucher-create" onSubmit={(event) => { event.preventDefault(); void save(); }}>
          <h4>{tr("Create voucher")}</h4>
          <label className="field"><span>{tr("Code")}</span><input value={form.code} maxLength={24} autoCapitalize="characters" onChange={set("code")} placeholder="WELCOME-50" /></label>
          <label className="field"><span>{tr("Amount per rider ({0})", [place.currency])}</span><input inputMode="decimal" value={form.amount} onChange={set("amount")} /></label>
          <label className="field"><span>{tr("Most riders")}</span><input inputMode="numeric" value={form.maxUses} onChange={set("maxUses")} /></label>
          <label className="field"><span>{tr("Total budget ({0})", [place.currency])}</span><input inputMode="decimal" value={form.budget} onChange={set("budget")} /></label>
          <label className="field"><span>{tr("Starts ({0})", [place.timeZone])}</span><input type="datetime-local" value={form.startsLocal} onChange={set("startsLocal")} /></label>
          <label className="field"><span>{tr("Ends ({0})", [place.timeZone])}</span><input type="datetime-local" value={form.endsLocal} onChange={set("endsLocal")} /></label>
          {touched && problem ? <small className="fine" data-testid="voucher-problem">{voucherRefusalText(problem)}</small> : null}
          {message ? <p role="status">{message}</p> : null}
          <div className="actions"><button type="submit" className="primary-btn" data-command="admin.server.voucherCreate" disabled={busy || Boolean(problem)}>{busy ? tr("Saving.") : tr("Create voucher")}</button></div>
        </form>
      ) : null}
    </section>
  );
}
