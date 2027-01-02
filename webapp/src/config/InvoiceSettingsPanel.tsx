import { useEffect, useState } from "react";
import { tr, trSentences, trx } from "../i18n";
import { useLiveSessionMaybe } from "../live/LiveSessionContext";
import { useMarketScope } from "../markets/useMarketScope";
import { FieldErrorScope, useFieldErrors } from "../ui/fieldErrors";
import { useNumberText } from "../pricing/useNumberText";
import { RATE_DECIMALS } from "../pricing/numberInput";
import { ConfirmInfo } from "../ui/ConfirmInfo";
import { Modal } from "../ui/Modal";
import { SettingInfo } from "../ui/SettingInfo";
import { errorText } from "../live/format";
import { isVersionMismatch } from "../live/ui";
import { exemptMissing, INVOICE_COUNTRIES, invoiceLineLabel, LINE_TYPES, RULE_KINDS, RULE_LABEL, settingsBody, settingsIssue, unsetParts, type InvoiceSettings, type LineRuleKind } from "../live/invoiceAdmin";

type Text3 = { sv: string; fr: string; en: string };
const EMPTY: Text3 = { sv: "", fr: "", en: "" };
const LANGS = [["sv", "Swedish"], ["fr", "French"], ["en", "English"]] as const;

/** A number that may be empty, read the same in every browser; a text that can mean two numbers is asked again. */
function NumberBox({ label, value, decimals, placeholder, disabled, onChange }: { label: string; value: number | null; decimals: number; placeholder?: string; disabled: boolean; onChange: (value: number | null) => void }) {
  const { box, refused, errorId } = useNumberText({ value, label, decimals, disabled, onChange });
  return (
    <>
      {/* info-skip: the box itself; each place it stands at has its own i beside it */}
      <input {...box} aria-label={label} aria-describedby={refused ? errorId : undefined} placeholder={placeholder} />
      {refused ? <small id={errorId} className="num-field-error" role="status">{trSentences(refused)}</small> : null}
    </>
  );
}

/**
 * v0.18.226 P1b admin step A (contract.json#sellerDetails.invoice.settings; Fable admin plan A): Settings › Invoices of
 * the country picked in the top bar. GET /admin/invoice-settings/{country} (settings.read) and PUT with the version seen
 * and a reason (settings.publish). Every rule starts unset: until the accountant's answers are entered, no invoice can be
 * made in that country, and the panel says so. The "issued by Movera" sentence is OFF by default; ON needs all three texts.
 */
export default function InvoiceSettingsPanel({ editable }: { editable: boolean }) {
  const live = useLiveSessionMaybe();
  const { market } = useMarketScope();
  const country = market.id;
  const supported = INVOICE_COUNTRIES.includes(country);
  const [saved, setSaved] = useState<InvoiceSettings | null>(null);
  const [draft, setDraft] = useState<InvoiceSettings | null>(null);
  const [failure, setFailure] = useState("");
  const [notice, setNotice] = useState("");
  const [asking, setAsking] = useState(false);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!live || !supported) return;
    let alive = true;
    setSaved(null);
    setDraft(null);
    setFailure("");
    setNotice("");
    live.client.json<InvoiceSettings>(`/admin/invoice-settings/${country}`)
      .then((found) => { if (alive) { setSaved(found); setDraft(found); } })
      .catch((error) => alive && setFailure(errorText(error)));
    return () => { alive = false; };
  }, [live, country, supported]);

  const issue = draft ? settingsIssue(draft) : null;
  const unset = saved ? unsetParts(saved) : [];
  const dirty = Boolean(draft && saved && JSON.stringify(draft) !== JSON.stringify(saved));
  const canEdit = editable && !busy;
  const set = (patch: Partial<InvoiceSettings>) => draft && setDraft({ ...draft, ...patch });
  const setRule = (type: string, rule: LineRuleKind | "") => {
    if (!draft) return;
    const lineRules = { ...draft.lineRules };
    if (rule === "") delete lineRules[type];
    else lineRules[type] = rule === "other_rate" ? { rule, pct: draft.lineRules[type]?.pct ?? draft.vatRatePct ?? 25 } : { rule };
    setDraft({ ...draft, lineRules });
  };
  const setText = (key: "exemptText" | "onBehalfText", lang: keyof Text3, value: string) => draft && setDraft({ ...draft, [key]: { ...(draft[key] ?? EMPTY), [lang]: value } });
  const lineName = (type: string) => { const key = invoiceLineLabel(type); return key ? trx(key) : type; };
  const partName = (part: string) => (part === "vatRatePct" ? tr("The country's VAT rate (%)") : lineName(part));
  const fieldErrors = useFieldErrors();

  async function save() {
    if (!live || !draft || issue || fieldErrors.first || !reason.trim()) return;
    setBusy(true);
    setFailure("");
    try {
      const fresh = await live.client.put<InvoiceSettings>(`/admin/invoice-settings/${country}`, settingsBody(draft, reason));
      setSaved(fresh);
      setDraft(fresh);
      setAsking(false);
      setReason("");
      setNotice(tr("Invoice settings of {0} saved.", [market.name]));
    } catch (error) {
      if (isVersionMismatch(error)) {
        const fresh = await live.client.json<InvoiceSettings>(`/admin/invoice-settings/${country}`);
        setSaved(fresh);
        setDraft(fresh);
        setAsking(false);
        setFailure(tr("Someone else changed this record. It was reloaded; check it and try again."));
      } else setFailure(errorText(error));
    } finally {
      setBusy(false);
    }
  }

  return (
    <article className="panel" id="invoice-settings" data-testid="invoice-settings">
      <h3>{tr("Invoices · {0}", [market.name])}</h3>
      <p className="dx-calm">{tr("A ride's invoice is made by the server when the rider or an admin asks for it; the seller is the driver's company (fleet). These are the accountant's answers for this country.")}</p>
      {!live ? (
        <p className="dx-calm">{tr("Only on the live server.")}</p>
      ) : !supported ? (
        <p className="dx-calm" data-testid="invoice-settings-country">{tr("Invoices are set for Sweden and France only.")}</p>
      ) : !draft || !saved ? (
        failure ? <p role="alert" className="pl-warn">{failure}</p> : <p className="dx-calm">{tr("Loading…")}</p>
      ) : (
        <>
          {unset.length > 0 ? (
            <p className="fd-banner amber" role="status" data-testid="invoice-settings-unset">
              {tr("Not set — no invoice can be made for this country.")} {tr("Missing: {0}.", [unset.map(partName).join(", ")])}
            </p>
          ) : null}
          {exemptMissing(saved) ? (
            <p className="fd-banner amber" data-testid="invoice-settings-exempt-missing">{tr("No VAT-exempt sentence yet: a seller not registered for VAT gets no invoice in this country.")}</p>
          ) : null}
          <FieldErrorScope value={fieldErrors.report}>
          <div className="field-grid">
            <label>
              {tr("The country's VAT rate (%)")}{" "}
              <NumberBox label={tr("The country's VAT rate (%)")} decimals={RATE_DECIMALS} value={draft.vatRatePct} placeholder={tr("Not set")} disabled={!canEdit} onChange={(vatRatePct) => set({ vatRatePct })} />
              <SettingInfo id="invoice.vatRatePct" label={tr("The country's VAT rate (%)")} />
            </label>
            <label>
              {tr("Keep invoices (years)")}{" "}
              <NumberBox label={tr("Keep invoices (years)")} decimals={0} value={draft.invoiceRetentionYears} placeholder={tr("Not set")} disabled={!canEdit} onChange={(invoiceRetentionYears) => set({ invoiceRetentionYears })} />
              <SettingInfo id="invoice.invoiceRetentionYears" label={tr("Keep invoices (years)")} />
            </label>
            <label>
              {tr("Keep Movera's own records (years)")}{" "}
              <NumberBox label={tr("Keep Movera's own records (years)")} decimals={0} value={draft.platformRetentionYears} placeholder={tr("Not set")} disabled={!canEdit} onChange={(platformRetentionYears) => set({ platformRetentionYears })} />
              <SettingInfo id="invoice.platformRetentionYears" label={tr("Keep Movera's own records (years)")} />
            </label>
          </div>

          <h4 className="op-sub">{tr("Invoice lines")} <SettingInfo id="invoice.lineRules" label={tr("Invoice lines")} /></h4>
          <table className="live-table" data-testid="invoice-line-rules">
            <thead><tr><th>{tr("Line")}</th><th>{tr("VAT")}</th><th>{tr("Rate (%)")}</th></tr></thead>
            <tbody>
              {LINE_TYPES.map((type) => {
                const rule = draft.lineRules[type];
                return (
                  <tr key={type} data-line-type={type}>
                    <td>{lineName(type)} <small className="live-muted"><code>{type}</code></small></td>
                    <td>
                      {/* info-at: invoice.lineRules */}
                      <select aria-label={tr("VAT rule of {0}", [lineName(type)])} value={rule?.rule ?? ""} disabled={!canEdit} onChange={(e) => setRule(type, e.target.value as LineRuleKind | "")}>
                        <option value="">{tr("Not set")}</option>
                        {RULE_KINDS.map((kind) => <option key={kind} value={kind}>{trx(RULE_LABEL[kind])}</option>)}
                      </select>
                    </td>
                    <td>
                      {rule?.rule === "other_rate" ? (
                        // info-at: invoice.lineRules
                        <NumberBox label={tr("Rate of {0} (%)", [lineName(type)])} decimals={RATE_DECIMALS} value={rule.pct ?? null} disabled={!canEdit} onChange={(pct) => setDraft({ ...draft, lineRules: { ...draft.lineRules, [type]: { rule: "other_rate", pct: pct ?? undefined } } })} />
                      ) : null}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          </FieldErrorScope>

          <h4 className="op-sub">{tr("Seller not registered for VAT")} <SettingInfo id="invoice.exemptText" label={tr("Seller not registered for VAT")} /></h4>
          <div className="field-grid">
            {LANGS.map(([lang, name]) => (
              <label key={`exempt-${lang}`}>
                {trx(name)}
                {/* info-at: invoice.exemptText */}
                <textarea aria-label={tr("VAT-exempt sentence ({0})", [trx(name)])} maxLength={500} value={draft.exemptText?.[lang] ?? ""} disabled={!canEdit} onChange={(e) => setText("exemptText", lang, e.target.value)} />
              </label>
            ))}
          </div>

          <h4 className="op-sub">{tr("Invoice issued by Movera on behalf of the seller")}</h4>
          <label className="mc-switch">
            <input type="checkbox" role="switch" aria-label={tr("Print the issued-by-Movera sentence")} data-testid="invoice-on-behalf" checked={draft.onBehalfOn} disabled={!canEdit} onChange={(e) => set({ onBehalfOn: e.target.checked })} />
            {draft.onBehalfOn ? tr("ON") : tr("OFF")}
            <SettingInfo id="invoice.onBehalfOn" label={tr("Print the issued-by-Movera sentence")} />
          </label>
          <div className="field-grid">
            {LANGS.map(([lang, name]) => (
              <label key={`behalf-${lang}`}>
                {trx(name)}
                {/* info-at: invoice.onBehalfText */}
                <textarea aria-label={tr("Issued-by-Movera sentence ({0})", [trx(name)])} maxLength={500} value={draft.onBehalfText?.[lang] ?? ""} disabled={!canEdit} onChange={(e) => setText("onBehalfText", lang, e.target.value)} />
              </label>
            ))}
          </div>
          <SettingInfo id="invoice.onBehalfText" label={tr("Issued-by-Movera sentence")} />

          {issue ? <p className="pl-warn" role="alert" data-testid="invoice-settings-issue">{trx(issue)}</p> : null}
          {notice ? <p role="status">{notice}</p> : null}
          {failure ? <p role="alert" className="pl-warn">{failure}</p> : null}
          {editable ? (
            <button type="button" data-command="admin.server.invoiceSettings" className="dash-btn publish" disabled={!dirty || busy || issue !== null || fieldErrors.first !== null} onClick={() => { setNotice(""); setFailure(""); setAsking(true); }}>
              {tr("Save invoice settings")}
            </button>
          ) : <p className="dx-calm">{tr("Only admins who publish settings can change these.")}</p>}
        </>
      )}
      {asking && draft ? (
        <Modal open title={tr("Save the invoice settings of {0}?", [market.name])} onClose={() => setAsking(false)}>
          <div className="live-form" data-testid="invoice-settings-dialog">
            <ConfirmInfo
              what={tr("The VAT rules, the sentences and the keeping years of invoices in {0}.", [market.name])}
              change={tr("Invoice settings of {0}", [market.name])}
              where={tr("Only {0}. No other country changes.", [market.name])}
              who={tr("Riders and admins who ask for an invoice of a ride in {0}; the companies (fleets) that sell the rides.", [market.name])}
              when={tr("Invoices made from now on. An invoice already made never changes.")}
              money={tr("No money moves. The VAT shown on new invoices follows these rules.")}
              undo={tr("Save the earlier values again. Invoices already made keep what they say.")}
              command="admin.server.invoiceSettings"
            />
            <label>
              {tr("Reason")}
              {/* info-skip: the reason typed in the confirm dialog is not a setting */}
              <textarea aria-label={tr("Reason")} value={reason} maxLength={500} onChange={(e) => setReason(e.target.value)} />
            </label>
            {failure ? <p className="state-line live-error" role="alert">{failure}</p> : null}
            <div className="actions">
              <button type="button" data-command="admin.confirm.cancel" className="secondary-btn" onClick={() => setAsking(false)}>{tr("Cancel")}</button>
              <button type="button" className="primary-btn" data-command="admin.server.invoiceSettings" disabled={busy || !reason.trim()} onClick={() => void save()}>{busy ? tr("Saving.") : tr("Save")}</button>
            </div>
          </div>
        </Modal>
      ) : null}
    </article>
  );
}
