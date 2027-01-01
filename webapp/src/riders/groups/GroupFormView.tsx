import { useEffect, useState } from "react";
import { AlertTriangle, Plus, X } from "lucide-react";
import { currentLanguage, tr } from "../../i18n/core.ts";
import {
  LIMITS, OP_SIGN, PERIODS, QUALITY_WARNING, addRuleMenu, filterOf, matchesLine, minorOf, newRule, periodText, ruleProblem, usesQuality,
  type GroupRule, type Op, type RuleKey,
} from "./groupRules.ts";
import { numberInputError, parseNumberInput, RATE_DECIMALS } from "../../pricing/numberInput.ts";
import type { GroupPreview, RiderGroup } from "./api/riderGroups.ts";

/**
 * v0.18.210 (contract.json#riderGroups; mockup riders-groups-new-v4.png): the New / Edit group form as drawn (controlled,
 * no data loading; GroupForm.tsx loads and saves, the test draws it with react-dom/server). Group name, City, "Who is in
 * (all must be true)", "+ Add rule" with the menu of riders-groups-filters.png (no age, gender or private data), the
 * QUALITY warning, Max riders + When full: wait list, the live preview. No promotion and no dates on a group.
 */

const EXPONENT: Record<string, number> = { SEK: 2, EUR: 2, TND: 3 };

export type FormState = { name: string; cityZoneId: string; rules: GroupRule[]; maxRiders: string };

export function formOf(group: RiderGroup | null): FormState {
  if (!group) return { name: "", cityZoneId: "", rules: [newRule("rides")], maxRiders: "" };
  // The City field is the first "zone in [one zone]" rule.
  const city = group.rules.find((rule) => rule.key === "zone" && Array.isArray(rule.value) && rule.value.length === 1);
  return {
    name: group.name,
    cityZoneId: city ? String((city.value as unknown[])[0]) : "",
    rules: group.rules.filter((rule) => rule !== city),
    maxRiders: group.maxRiders === null ? "" : String(group.maxRiders),
  };
}

/** The body the server gets: City becomes one zone rule (last 90 days), max riders a whole number or null. */
/** Digits only: "10.000" can mean 10 or 10000, so it is asked again. */
const refusedMax = (text: string) => text.trim() !== "" && numberInputError(text, 1, LIMITS.maxRidersMax, undefined, 0) !== null;

export function bodyOf(form: FormState, country: string): { body: { name: string; country: string; rules: GroupRule[]; maxRiders: number | null } } | { error: string } {
  const name = form.name.trim();
  if (!name || name.length > LIMITS.nameMax) return { error: tr("Give the group a name (at most 60 characters).") };
  const rules = [...(form.cityZoneId ? [{ key: "zone" as const, op: "in" as const, value: [form.cityZoneId], periodDays: 90 as const }] : []), ...form.rules];
  if (rules.length === 0) return { error: tr("Too broad: add a rule.") };
  if (rules.length > LIMITS.rulesMax) return { error: tr("At most 10 rules.") };
  if (rules.some((rule) => ruleProblem(rule) !== null)) return { error: tr("A rule is not complete. Check its value.") };
  const max = form.maxRiders.trim() === "" ? null : Number(form.maxRiders);
  if (max !== null && (refusedMax(form.maxRiders) || max < 1 || max > LIMITS.maxRidersMax)) return { error: tr("Max riders is a whole number from 1, or empty for no limit.") };
  return { body: { name, country, rules, maxRiders: max } };
}

export type GroupFormViewProps = {
  form: FormState;
  zones: readonly { zoneId: string; label: string }[];
  currency: string;
  preview: GroupPreview | null;
  previewNote: string;
  menuOpen: boolean;
  error: string;
  busy?: boolean;
  isNew: boolean;
  /** v0.18.213: the held-riders warning lines (heldLines); none for a new group. */
  held?: readonly string[];
  onChange?: (form: FormState) => void;
  onMenu?: (open: boolean) => void;
  onSave?: () => void;
  onCancel?: () => void;
};

/** The form as drawn (controlled; no data loading): rendered by GroupForm and by groupsTab.test.ts. */
export function GroupFormView({ form, zones, currency, preview, previewNote, menuOpen, error, busy = false, isNew, held = [], onChange, onMenu, onSave, onCancel }: GroupFormViewProps) {
  const set = (patch: Partial<FormState>) => onChange?.({ ...form, ...patch });
  const setRule = (i: number, patch: Partial<GroupRule>) => set({ rules: form.rules.map((rule, j) => (j === i ? ({ ...rule, ...patch } as GroupRule) : rule)) });
  const exponent = EXPONENT[currency] ?? 2;
  const quality = usesQuality(form.rules) || menuOpen;
  return (
    <div className="db-view groups-form" data-testid="group-form">
      <section className="dash-card">
        <h3>{isNew ? tr("New rider group") : tr("Edit rider group")}</h3>
        {held.length ? <div data-testid="held-by-promotions" role="note">{held.map((line) => <p key={line} className="state-line warn"><AlertTriangle size={13} aria-hidden="true" /> {line}</p>)}</div> : null}
        <label className="field">{tr("Group name")}
          <input value={form.name} maxLength={LIMITS.nameMax} onChange={(e) => set({ name: e.target.value })} />
        </label>
        <label className="field">{tr("City")}
          <select value={form.cityZoneId} onChange={(e) => set({ cityZoneId: e.target.value })}>
            <option value="">{tr("Every city")}</option>
            {zones.map((zone) => <option key={zone.zoneId} value={zone.zoneId}>{zone.label}</option>)}
          </select>
        </label>
        <p className="field-label">{tr("Who is in (all must be true)")}</p>
        {form.rules.map((rule, i) => {
          const spec = filterOf(rule.key)!;
          return (
            <div className="rule-row" key={i} data-rule={rule.key}>
              <b>{tr(spec.label)}</b>
              {spec.period ? (
                <select aria-label={tr("Period")} value={String(rule.periodDays ?? "")} onChange={(e) => setRule(i, { periodDays: e.target.value ? (Number(e.target.value) as 7 | 30 | 90) : undefined })}>
                  {PERIODS.map((p) => <option key={String(p)} value={p ?? ""}>{periodText(p)}</option>)}
                </select>
              ) : null}
              <select aria-label={tr("Compare")} value={rule.op} onChange={(e) => setRule(i, { op: e.target.value as Op })}>
                {spec.ops.map((op) => <option key={op} value={op}>{OP_SIGN[op]}</option>)}
              </select>
              <RuleValue rule={rule} zones={zones} exponent={exponent} currency={currency} onValue={(value) => setRule(i, { value })} onCategories={(categoryIds) => setRule(i, { categoryIds })} />
              <button data-command="admin.server.dialogCancel" type="button" className="dash-btn small ghost" aria-label={tr("Remove rule")} onClick={() => set({ rules: form.rules.filter((_, j) => j !== i) })}><X size={14} aria-hidden="true" /></button>
            </div>
          );
        })}
        <button data-command="admin.server.dialogCancel" type="button" className="dash-btn small ghost" data-testid="add-rule" disabled={form.rules.length >= LIMITS.rulesMax} onClick={() => onMenu?.(!menuOpen)}><Plus size={13} aria-hidden="true" /> {tr("Add rule")}</button>
        {menuOpen ? (
          <div className="rule-menu" data-testid="add-rule-menu" role="menu">
            {addRuleMenu().map((g) => (
              <div key={g.group} data-menu-group={g.group}>
                <h4>{tr(g.title)}</h4>
                {g.filters.map((spec) => (
                  <button data-command="admin.server.dialogCancel" type="button" role="menuitem" key={spec.key} data-filter={spec.key} className="link-button"
                    onClick={() => { set({ rules: [...form.rules, newRule(spec.key as RuleKey)] }); onMenu?.(false); }}>{tr(spec.label)}</button>
                ))}
              </div>
            ))}
            <p className="muted">{tr("Every rule: pick a period (7 / 30 / 90 days / all time) and ≥ ≤ = a value. No age, gender or other private data.")}</p>
          </div>
        ) : null}
        {quality ? <p className="state-line warn" data-testid="quality-warning" role="note"><AlertTriangle size={13} aria-hidden="true" /> {tr(QUALITY_WARNING)}</p> : null}
        <div className="field-row">
          <label className="field">{tr("Max riders")}
            <input inputMode="numeric" aria-invalid={refusedMax(form.maxRiders) || undefined} value={form.maxRiders} placeholder={tr("No limit")} onChange={(e) => set({ maxRiders: e.target.value })} />
          </label>
          <label className="field">{tr("When full")}
            <select value="wait_list" disabled><option value="wait_list">{tr("Wait list (first in, first served)")}</option></select>
          </label>
        </div>
        <p className="muted">{tr("Promotions pick a group in Promotions › All promotions (\"Who gets it\").")}</p>
        {error ? <p className="state-line live-error" role="alert">{error}</p> : null}
        <div className="cat-actions">
          <button data-command="admin.server.dialogCancel" type="button" className="dash-btn ghost" onClick={onCancel}>{tr("Cancel")}</button>
          {isNew
            ? <button data-command="admin.server.riderGroupCreate" type="button" className="dash-btn primary" disabled={busy} onClick={onSave}>{tr("Save")}</button>
            : <button data-command="admin.server.riderGroupEdit" type="button" className="dash-btn primary" disabled={busy} onClick={onSave}>{tr("Save")}</button>}
        </div>
      </section>
      <aside className="dash-card" data-testid="live-preview" aria-live="polite">
        <h3>{tr("Live preview")}</h3>
        <small className="muted">{tr("Updated now · recounted every night")}</small>
        {preview ? (
          <>
            <p className="preview-count" data-testid="preview-matches">{matchesLine(preview)}</p>
            <dl className="db-stats">
              <div><dt>{tr("Avg rides / month")}</dt><dd>{preview.avgRidesPerMonth ?? "–"}</dd></div>
              <div><dt>{tr("Avg spent / month")}</dt><dd>{preview.avgSpentPerMonth ? `${(preview.avgSpentPerMonth.amountMinor / 10 ** exponent).toLocaleString(currentLanguage())} ${currency}` : "–"}</dd></div>
              <div><dt>{tr("Avg rating")}</dt><dd>{preview.avgRating ?? "–"}</dd></div>
            </dl>
            {preview.examples?.length ? (
              <ul className="preview-examples" data-testid="preview-examples">
                {preview.examples.map((e) => <li key={e.riderId}><b>{e.name}</b> <small>{tr("{n} rides", { n: e.rides30 })}{e.rating !== null ? ` · ${e.rating}` : ""}</small></li>)}
              </ul>
            ) : null}
          </>
        ) : null}
        {previewNote ? <p className="state-line" data-testid="preview-note">{previewNote}</p> : null}
      </aside>
    </div>
  );
}

const isWhole = (kind: string) => kind === "count" || kind === "days";
const ruleNumberProblem = (kind: string, typed: string) => numberInputError(typed, kind === "rating" ? 1 : 0, kind === "rating" ? 5 : undefined, undefined, isWhole(kind) ? 0 : RATE_DECIMALS);
/** The number of a rule, as it is typed ("4," on the way to "4,8"). A refused text stays to be read; its rule is -1: not complete. */
function RuleNumber({ value, kind, onValue }: { value: unknown; kind: string; onValue: (v: unknown) => void }) {
  const [text, setText] = useState(String(value ?? ""));
  const problem = (typed: string) => ruleNumberProblem(kind, typed);
  useEffect(() => {
    // The rule above was removed, so this row holds another rule now.
    setText((current) => (value === -1 ? (ruleNumberProblem(kind, current) ? current : "") : parseNumberInput(current) === value ? current : String(value ?? "")));
  }, [value, kind]);
  return <input inputMode={isWhole(kind) ? "numeric" : "decimal"} aria-label={tr("Value")} aria-invalid={problem(text) !== null || undefined} value={text} onChange={(e) => { setText(e.target.value); onValue(problem(e.target.value) ? -1 : parseNumberInput(e.target.value)); }} />;
}

function RuleValue({ rule, zones, exponent, currency, onValue, onCategories }: { rule: GroupRule; zones: readonly { zoneId: string; label: string }[]; exponent: number; currency: string; onValue: (v: unknown) => void; onCategories: (ids: string[]) => void }) {
  const spec = filterOf(rule.key)!;
  switch (spec.valueType) {
    case "zoneIds":
      return (
        <select multiple aria-label={tr("Zones")} value={(rule.value as string[]) ?? []} onChange={(e) => onValue([...e.target.selectedOptions].map((o) => o.value))}>
          {zones.map((zone) => <option key={zone.zoneId} value={zone.zoneId}>{zone.label}</option>)}
        </select>
      );
    case "languages":
      return (
        <select multiple aria-label={tr("Language")} value={(rule.value as string[]) ?? []} onChange={(e) => onValue([...e.target.selectedOptions].map((o) => o.value))}>
          {["sv", "en", "fr"].map((l) => <option key={l} value={l}>{l}</option>)}
        </select>
      );
    case "platform":
      return (
        <select aria-label={tr("iPhone / Android")} value={Array.isArray(rule.value) ? String(rule.value[0] ?? "ios") : String(rule.value)} onChange={(e) => onValue(rule.op === "in" ? [e.target.value] : e.target.value)}>
          <option value="ios">{tr("iPhone")}</option><option value="android">{tr("Android")}</option>
        </select>
      );
    case "boolean":
      return <select aria-label={tr("Notifications on")} value={rule.value ? "true" : "false"} onChange={(e) => onValue(e.target.value === "true")}><option value="true">{tr("Yes")}</option><option value="false">{tr("No")}</option></select>;
    case "version":
      return <input aria-label={tr("App version")} placeholder="2.10.0" value={String(rule.value ?? "")} onChange={(e) => onValue(e.target.value.trim())} />;
    case "money":
      return (
        <span className="money-input">
          <input inputMode="decimal" aria-label={tr("Amount")} defaultValue={typeof rule.value === "number" ? String(rule.value / 10 ** exponent) : ""} onChange={(e) => onValue(minorOf(e.target.value, exponent) ?? -1)} /> {currency}
        </span>
      );
    default:
      return (
        <>
          <RuleNumber key={rule.key} value={rule.value} kind={spec.valueType} onValue={onValue} />
          {spec.needsCategories ? <input aria-label={tr("Categories")} placeholder={tr("Category ids, e.g. comfort, xl")} defaultValue={(rule.categoryIds ?? []).join(", ")} onChange={(e) => onCategories(e.target.value.split(",").map((s) => s.trim()).filter(Boolean))} /> : null}
        </>
      );
  }
}

