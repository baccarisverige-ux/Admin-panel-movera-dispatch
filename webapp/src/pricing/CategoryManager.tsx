import { useState } from "react";
import { Archive, Lock, Pencil, Plus, ShieldAlert, Tags, Undo2, X } from "lucide-react";
import { CommandButton } from "../ui/CommandButton";
import { useDialogFocus } from "../ui/useDialogFocus";
import {
  SLICE_KEY,
  addCategory,
  archiveCategory,
  editCategory,
  restoreCategory,
  restoreDeadline,
  categoryLine,
  usageBlocks,
  validateCategory,
  type CategoryLines,
  type CategoryUsage,
  type PricingStore,
} from "./zonePricing";
import { currentLanguage, tr, trn, uiLocale, trx } from "../i18n";
import { SettingInfo } from "../ui/SettingInfo";
import { WholeBox } from "../ui/WholeBox";
import { FieldErrorScope, useFieldErrors } from "../ui/fieldErrors";

type Props = {
  store: PricingStore;
  usageOf: (categoryId: string) => CategoryUsage;
  agentId: string | null;
  canEdit: boolean;
  locale: string;
  onClose: () => void;
  onNotice: (message: string) => void;
};

type Form = { label: string; line: string; lines: CategoryLines; seats: number };

const NO_LINES: CategoryLines = { sv: "", fr: "", en: "" };

/**
 * Owner 2026-10-27 (contract v0.7.1): the sub-line under the car type's name, written in Swedish, French and
 * English; the rider app shows the one in the rider's language.
 */
function LineFields({ form, setForm, prefix }: { form: Form; setForm: (form: Form) => void; prefix: "Category" | "New category" }) {
  const label = { sv: tr("Short line in Swedish"), fr: tr("Short line in French"), en: tr("Short line in English") };
  return (
    <div className="cat-lines">
      {(["sv", "fr", "en"] as const).map((code) => (
        <label key={code} className="cat-line">
          <span>{code.toUpperCase()}</span>
          {/* info-at: pricing.category.line */}
          <input
            aria-label={`${prefix === "Category" ? tr("Category line") : tr("New category line")} · ${label[code]}`}
            placeholder={label[code]}
            maxLength={80}
            value={form.lines[code]}
            onChange={(event) => {
              const lines = { ...form.lines, [code]: event.target.value };
              setForm({ ...form, lines, line: code === "en" ? event.target.value : form.line || event.target.value });
            }}
          /><SettingInfo id="pricing.category.line" />
        </label>
      ))}
    </div>
  );
}

/** Add, rename or delete categories. Delete is a safe archive, blocked while anything uses it. */
export function CategoryManager({ store, usageOf, agentId, canEdit, onClose, onNotice }: Props) {
  const root = useDialogFocus(true, onClose);
  const [editing, setEditing] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<string | null>(null);
  const [form, setForm] = useState<Form>({ label: "", line: "", lines: NO_LINES, seats: 4 });
  const language = currentLanguage();
  const [adding, setAdding] = useState(false);
  const fieldErrors = useFieldErrors();
  const now = new Date().toISOString();
  const active = store.categories.filter((category) => !category.archived);
  const archived = store.categories.filter((category) => category.archived);
  const date = new Intl.DateTimeFormat(uiLocale(), { dateStyle: "medium" });

  const formError = adding || editing ? validateCategory(store, { ...form, id: editing ?? undefined }) : null;
  const added = adding ? addCategory(store, form) : null;
  const edited = editing ? editCategory(store, editing, form) : null;

  return (
    <FieldErrorScope value={fieldErrors.report}><div ref={root} tabIndex={-1} className="modal open" role="dialog" aria-modal="true" aria-label={tr("Manage categories")}>
      <div className="modal-card cat-manager">
        <div className="cat-manager-head">
          <span className="test-ride-icon"><Tags size={18} aria-hidden="true" /></span>
          <div>
            <h3>{tr("Categories")}</h3>
            <small>{tr("Used in every country and zone. Each zone turns a category on or off and sets its own prices.")}</small>
          </div>
          <button data-command="admin.confirm.cancel" type="button" className="icon-ghost" aria-label={tr("Close categories")} onClick={onClose}><X size={16} aria-hidden="true" /></button>
        </div>

        <ul className="cat-list">
          {active.map((category) => {
            const usage = usageOf(category.id);
            const blocks = usageBlocks(usage);
            const isEditing = editing === category.id;
            const isDeleting = deleting === category.id;
            const archive = agentId ? archiveCategory(store, category.id, usage, agentId, "Category deleted", now) : { store, error: "Sign in again." };
            return (
              <li key={category.id} className={isDeleting ? "deleting" : undefined}>
                {isEditing ? (
                  <div className="cat-form">
                    <input aria-label={tr("Category name")} value={form.label} onChange={(event) => setForm({ ...form, label: event.target.value })} /><SettingInfo id="pricing.category.name" label={tr("Category name")} />
                    <LineFields form={form} setForm={setForm} prefix="Category" />
                    <WholeBox label={tr("Category seats")} value={form.seats} onChange={(seats) => setForm({ ...form, seats })} /><SettingInfo id="pricing.category.seats" label={tr("Category seats")} />
                    {formError ? <small className="form-error">{formError}</small> : null}
                    <div className="cat-actions">
                      <CommandButton command="admin.pricing.editCategory" className="dash-btn small" targetId={category.id} confirmTarget={false} scope="all" before={category.label} after={form.label} expectedSliceRev={store.draftRev} sliceKey={SLICE_KEY} value={edited?.store} disabled={!canEdit || Boolean(formError) || fieldErrors.first !== null} onDone={() => { setEditing(null); onNotice(tr("{0} saved.", [form.label])); }}>{tr("Save")}</CommandButton>
                      <button data-command="admin.pricing.cancelCategory" type="button" className="dash-btn small ghost" onClick={() => setEditing(null)}>{tr("Cancel")}</button>
                    </div>
                  </div>
                ) : (
                  <>
                    <div className="cat-info">
                      <strong>{trx(category.label)}</strong>
                      <small>{trn("{0} · {1} seats", category.lines ? categoryLine(category, language) : trx(category.line), category.seats)}</small>
                      <span className="cat-usage">{blocks.length ? blocks.join(" · ") : tr("Not used right now")}</span>
                    </div>
                    <div className="cat-actions">
                      <button data-command="admin.pricing.edit" type="button" className="icon-ghost" aria-label={tr("Edit {0}", [trx(category.label)])} disabled={!canEdit} onClick={() => { setEditing(category.id); setDeleting(null); setAdding(false); setForm({ label: category.label, line: category.line, lines: category.lines ?? { sv: category.line, fr: category.line, en: category.line }, seats: category.seats }); }}><Pencil size={15} aria-hidden="true" /></button>
                      <button data-command="admin.pricing.edit" type="button" className="icon-ghost danger" aria-label={tr("Delete {0}", [trx(category.label)])} disabled={!canEdit} onClick={() => setDeleting(isDeleting ? null : category.id)}><Archive size={15} aria-hidden="true" /></button>
                    </div>
                  </>
                )}
                {isDeleting ? (
                  <div className="delete-check" role="region" aria-label={tr("Delete {0}", [trx(category.label)])}>
                    <ShieldAlert size={18} aria-hidden="true" />
                    {blocks.length ? (
                      <div>
                        <strong>{trn("{0} cannot be deleted now", trx(category.label))}</strong>
                        <p>{trn("It is still in use: {0}. Move these to another category first.", blocks.join(", "))}</p>
                      </div>
                    ) : (
                      <div>
                        <strong>{trn("Delete {0}?", trx(category.label))}</strong>
                        <p>{tr("Riders stop seeing it in every zone. It is archived and can be restored for 30 days. You will type its name and give a reason.")}</p>
                        <CommandButton command="admin.pricing.archiveCategory" className="dash-btn small danger" targetId={category.label} scope="all" info={{ where: tr("Every zone of every country: riders stop seeing this category everywhere."), who: tr("Every rider who could choose this category, and the drivers who drive it.") }} before={`${category.label} active`} after={`${category.label} archived`} expectedSliceRev={store.draftRev} sliceKey={SLICE_KEY} value={archive.store} disabled={!canEdit || Boolean(archive.error)} title={archive.error} onDone={() => { setDeleting(null); onNotice(tr("{0} deleted. You can restore it for 30 days.", [trx(category.label)])); }}>{trn("{0} Delete safely", <Lock size={13} aria-hidden="true" />)}</CommandButton>
                      </div>
                    )}
                  </div>
                ) : null}
              </li>
            );
          })}
        </ul>

        {adding ? (
          <div className="cat-form add">
            <input aria-label={tr("New category name")} placeholder={tr("Name riders see, e.g. Women Driver")} value={form.label} onChange={(event) => setForm({ ...form, label: event.target.value })} /><SettingInfo id="pricing.category.name" label={tr("New category name")} />
            <LineFields form={form} setForm={setForm} prefix="New category" />
            <WholeBox label={tr("New category seats")} value={form.seats} onChange={(seats) => setForm({ ...form, seats })} /><SettingInfo id="pricing.category.seats" label={tr("New category seats")} />
            {formError ? <small className="form-error">{formError}</small> : <small className="fine">{tr("Starts off in every zone, with Movera's prices to edit.")}</small>}
            <div className="cat-actions">
              <CommandButton command="admin.pricing.createCategory" className="dash-btn small" targetId={form.label || "new-category"} confirmTarget={false} scope="all" before="none" after={form.label} expectedSliceRev={store.draftRev} sliceKey={SLICE_KEY} value={added?.store} disabled={!canEdit || Boolean(formError) || fieldErrors.first !== null} onDone={() => { setAdding(false); onNotice(tr("{0} added. Turn it on in the zones where it should be sold.", [trx(form.label)])); }}>{tr("Add category")}</CommandButton>
              <button data-command="admin.pricing.cancelCategory" type="button" className="dash-btn small ghost" onClick={() => setAdding(false)}>{tr("Cancel")}</button>
            </div>
          </div>
        ) : (
          <button data-command="admin.pricing.addCategory" type="button" className="dash-btn small" disabled={!canEdit} onClick={() => { setAdding(true); setEditing(null); setDeleting(null); setForm({ label: "", line: "", lines: NO_LINES, seats: 4 }); }}>{trn("{0} New category", <Plus size={14} aria-hidden="true" />)}</button>
        )}

        {archived.length ? (
          <div className="cat-archived">
            <h4>{tr("Deleted (can be restored for 30 days)")}</h4>
            <ul>
              {archived.map((category) => {
                const restore = restoreCategory(store, category.id, Date.now());
                const deadline = restoreDeadline(category);
                return (
                  <li key={category.id}>
                    <span><strong>{trx(category.label)}</strong><small>{trn("Deleted {0} by {1} · until {2}", date.format(Date.parse(category.archived!.at)), category.archived!.by, deadline ? date.format(deadline) : "—")}</small></span>
                    <CommandButton command="admin.pricing.restoreCategory" className="dash-btn small ghost" targetId={category.id} confirmTarget={false} scope="all" before="archived" after="active" expectedSliceRev={store.draftRev} sliceKey={SLICE_KEY} value={restore.store} disabled={!canEdit || Boolean(restore.error)} title={restore.error} onDone={() => onNotice(tr("{0} restored.", [category.label]))}>{trn("{0} Restore", <Undo2 size={13} aria-hidden="true" />)}</CommandButton>
                  </li>
                );
              })}
            </ul>
          </div>
        ) : null}
      </div>
    </div></FieldErrorScope>
  );
}
