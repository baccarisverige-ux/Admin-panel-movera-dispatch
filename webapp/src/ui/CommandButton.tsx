import { useDialogFocus } from "./useDialogFocus";
import { lazy, Suspense, useState, type ReactNode } from "react";
import { Loader2 } from "lucide-react";
import { useCommands } from "../api/hooks";
import type { CommandResult } from "../api/create";
import { can } from "../auth/permissions";
import { useSession } from "../auth/SessionContext";
import { OTHER_REASON, auditReason, initialReason, mustChooseReason, reasonsFor } from "../commands/reasons";
import { commandById } from "../commands/registry";
import { tr, trn, trSentences, trx } from "../i18n";
import { useLiveSessionMaybe } from "../live/LiveSessionContext";
import { liveHandles } from "../live/liveCommands";
import type { ShownTrip } from "../live/tripShown";
import type { WhereProps } from "../live/WhereItLands";
import { ConfirmInfo, type ConfirmInfoProps } from "./ConfirmInfo";
import { canConfirm, initialTicks, type WhereLoad } from "./confirmGate";
import { scopeNames } from "./scopeNames";

/**
 * The zone pick and its sentences are loaded with the first settings dialog (audit bundle budget,
 * scripts/check-bundle.mjs). Until they are in, Confirm stays off, also when the one place is ticked at open, and it
 * stays off when they could not be loaded (supervisor MF-R3-1, ui/confirmGate.ts).
 */
const whereModule = () => import("../live/WhereItLands");
let whereLoaded = false;
const whereFailed = () => <></>;
const WhereItLands = lazy(() => whereModule().then((module) => ({ default: module.WhereItLands }), () => ({ default: whereFailed })));
const WhereSentences = lazy(() => whereModule().then((module) => ({ default: module.WhereSentences }), () => ({ default: whereFailed })));

type CommandButtonProps = {
  command: string;
  className?: string;
  type?: "button" | "submit";
  disabled?: boolean;
  title?: string;
  targetId?: string;
  before?: string;
  after?: string;
  entityState?: string;
  /** Live: the ride as the page shows it (live/tripShown.ts); the dialog keeps the one it was opened with. */
  shown?: ShownTrip;
  amountOre?: number;
  collection?: string;
  patch?: Record<string, string | number | boolean | null>;
  scope?: string;
  expectedRev?: number;
  expectedSliceRev?: number;
  idempotencyKey?: string;
  validationError?: string;
  onValidationError?: (message: string) => void;
  sliceKey?: string;
  value?: unknown;
  confirmTarget?: boolean;
  storeReason?: boolean;
  onDone?: (result?: CommandResult) => void;
  /** A panel with a save of its own (e.g. Minimum app version): Confirm runs this with the chosen reason instead of the command. */
  onConfirmed?: (reason: string) => void;
  /** Called with the error when the command was refused (for a screen that explains a server refusal). */
  onError?: (error: unknown) => void;
  /** Also render a retry button. It is enabled only after an attempt that did not commit (unknown or rejected), re-sends with the same reason, and reuses the operation key when the outcome is unknown. */
  retryLabel?: string;
  /**
   * Large changes to confirm (A-O3): when the list is not empty the dialog asks "Are you sure?", lists them and
   * keeps Confirm disabled until "Yes, I'm sure" is ticked.
   */
  largeChanges?: readonly string[];
  /**
   * The dialog's reason list as codes with their texts (Q27: the trip cancel reason codes). None is preselected;
   * the chosen code goes into the patch under `reasonField`, and its text is the audit reason.
   */
  reasonChoices?: readonly { value: string; label: string; audit?: string }[];
  reasonField?: string;
  /** The label of the reason list ("Reason" by default). */
  reasonLabel?: string;
  /** Also offer an optional note in the same dialog; it is added to the audit reason. */
  optionalNote?: boolean;
  /** What the dialog says it will do, instead of "This acts on <target>" (for example "Send an exclusive offer to Erik"). */
  summary?: ReactNode;
  /** Plain lines the dialog lists in full (every one, never "and N more"), e.g. each document an Undo puts back. */
  details?: readonly string[];
  /** Steps to do in order, numbered, after the details. */
  steps?: { title: string; lines: readonly string[] };
  /** The dialog asks for the "Yes, I'm sure" tick without the "more than 50 %" wording of `largeChanges`. */
  sure?: boolean;
  /** Said in the dialog as an alert; Confirm stays off while it is set (e.g. a document that could not be read). */
  blockedReason?: string | null;
  /**
   * A setting that is saved per zone / Standard (live panel): the dialog shows the zones again, the admin ticks them
   * before Confirm, and it says where the setting lands (owner 2026-11-16). With `pick` the ticked ones are the scope.
   */
  where?: WhereProps;
  /** Overrides of the "?" explanation (what, where, from → to, who, how to undo); the rest comes from the command. */
  info?: Partial<ConfirmInfoProps>;
  children: ReactNode;
  "aria-label"?: string;
};

export function CommandButton({
  command,
  className,
  type = "button",
  disabled,
  title,
  targetId,
  before,
  after,
  entityState,
  shown,
  amountOre,
  collection,
  patch,
  scope,
  expectedRev,
  expectedSliceRev,
  idempotencyKey,
  validationError,
  onValidationError,
  sliceKey,
  value,
  confirmTarget = true,
  storeReason,
  onDone,
  onConfirmed,
  onError,
  retryLabel,
  largeChanges,
  reasonChoices,
  reasonField,
  reasonLabel = tr("Reason"),
  optionalNote = false,
  summary,
  details,
  steps,
  sure: askTick = false,
  blockedReason,
  where,
  info,
  children,
  "aria-label": ariaLabel,
}: CommandButtonProps) {
  const commands = useCommands();
  const session = useSession();
  const spec = commandById(command);
  const denied = Boolean(spec && session.agent && !can(session.agent.role, spec.permission));
  const disabledReason = !spec ? "Action is not registered." : denied ? "Your role cannot perform this action." : undefined;
  const reasons = reasonsFor(command);
  const coded = Boolean(reasonChoices);
  const choose = coded || mustChooseReason(command);
  const [open, setOpen] = useState(false);
  const [opened, setOpened] = useState(shown);
  const [reason, setReason] = useState<string>(() => initialReason(command));
  const [otherText, setOtherText] = useState("");
  const [typed, setTyped] = useState("");
  const [lastReason, setLastReason] = useState("");
  const [sure, setSure] = useState(false);
  const [note, setNote] = useState("");
  const askSure = Boolean(largeChanges && largeChanges.length);
  const [ticked, setTicked] = useState<string[]>([]);
  const [whereLoad, setWhereLoad] = useState<WhereLoad>(() => (whereLoaded ? "ready" : "loading"));
  const sentScope = where?.pick && ticked.length ? ticked.join(",") : scope;
  const mustType = confirmTarget ? (targetId ?? "") : "";
  const dialogRoot=useDialogFocus(open,()=>setOpen(false));
  // The audit keeps the reason in English (audit data is never translated); the list shows the admin's language.
  const codeChoice = reasonChoices?.find((item) => item.value === reason);
  const codeLabel = codeChoice ? codeChoice.audit ?? codeChoice.label : "";
  const chosen = coded ? (codeLabel ? [codeLabel, note.trim()].filter(Boolean).join(" · ") : "") : [auditReason(reason, otherText), optionalNote ? note.trim() : ""].filter(Boolean).join(" · ");
  // Every place is ticked again (with `pick` at least one, and only those are sent), and the zone text is in.
  const confirmed = canConfirm({ where, ticked, whereLoad, typedOk: mustType.length === 0 || typed === mustType, reasonOk: chosen.length > 0, sureOk: !(askSure || askTick) || sure });
  // While any command runs, every command button waits (C-16, Q31): disabled, with a spinner and "Please wait".
  const waiting = commands.busy || commands.phase === "submitting";
  const blocked = disabled || waiting || !spec || denied;
  // Live clean-up 1 (rule 1): the live build shows no button the server does not handle ("Not connected yet.").
  const live = useLiveSessionMaybe();

  // Every opening starts clean: no half-typed id or reason carried over from a cancelled dialog.
  // Cancel and refund dialogs open with no reason, so Confirm waits until one is picked (A-O1).
  function openDialog() {
    setReason(coded ? "" : initialReason(command));
    setNote("");
    setOtherText("");
    setTyped("");
    setSure(false);
    setTicked(initialTicks(where));
    if (where) {
      setWhereLoad(whereLoaded ? "ready" : "loading");
      void whereModule().then(() => {
        whereLoaded = true;
        setWhereLoad("ready");
      }, () => setWhereLoad("failed"));
    }
    setOpened(shown);
    setOpen(true);
  }

  function fire(why: string, code?: string) {
    if (!session.agent && command === "admin.auth.pickAgent") {
      onDone?.();
      return;
    }
    if (onConfirmed) return onConfirmed(why);
    setLastReason(why);
    void commands.run(command, {
      reason: why,
      targetId,
      before,
      after,
      entityState,
      shown: spec?.reason ? opened : shown,
      amountOre,
      collection,
      patch: patch ? { ...patch, ...(storeReason ? { notes: why } : {}), ...(reasonField && code ? { [reasonField]: code } : {}) } : undefined,
      scope: sentScope,
      expectedRev,
      expectedSliceRev,
      idempotencyKey,
      sliceKey,
      value,
    }, onError).then((result) => {
      if (result) onDone?.(result);
    });
  }

  if (live && !liveHandles(command)) return null;

  return (
    <>
      <button
        data-command={command}
        data-command-button=""
        className={className}
        type={type}
        aria-label={ariaLabel}
        disabled={blocked}
        aria-busy={waiting || undefined}
        title={waiting && !disabled ? tr("Please wait: another action is still running.") : title ?? disabledReason}
        onClick={(event) => {
          event.currentTarget.focus();
          if (!spec) return;
          if (spec.reason) openDialog();
          else fire("No person affected");
        }}
      >
        {children}
        {waiting && !disabled ? <span className="cmd-wait" data-testid="command-wait">{trn("{0} Please wait", <Loader2 size={13} className="cmd-spin" aria-hidden="true" />)}</span> : null}
      </button>
      {retryLabel ? (
        <button
          data-command={command}
          className="secondary-btn"
          type="button"
          disabled={blocked || !lastReason || commands.phase !== "rejected"}
          title={title ?? disabledReason ?? (commands.phase === "rejected" ? undefined : tr("Nothing to retry."))}
          onClick={() => fire(lastReason)}
        >
          {retryLabel}
        </button>
      ) : null}
      {commands.message ? <p className="state-line" role={commands.phase === "checking" ? "status" : undefined}>{trSentences(commands.message)}</p> : null}
      {open ? (
        <div ref={dialogRoot} tabIndex={-1} className="modal open" role="dialog" aria-modal="true" aria-label={spec ? trx(spec.label) : undefined}>
          <form
            className="modal-card"
            onSubmit={(event) => {
              event.preventDefault();
              if (!confirmed || blockedReason) return;
              setOpen(false);
              if (validationError) {
                onValidationError?.(validationError);
                return;
              }
              fire(chosen, coded ? reason : undefined);
            }}
          >
            <h3>{spec ? trx(spec.label) : null}</h3>
            {where && !summary ? null : <p>{summary ?? <>{trn("This acts on {0}.", targetId ?? (spec ? trx(spec.label) : ""))}</>}</p>}
            {where && whereLoad === "failed" ? <p className="state-line" role="alert" data-testid="where-failed">{tr("The zone list could not be loaded. Reload the page to save this.")}</p> : null}
            {where && whereLoad !== "failed" ? <Suspense fallback={<p className="fine-print">{tr("Loading…")}</p>}><WhereItLands {...where} ticked={ticked} onTicked={setTicked} /></Suspense> : null}
            <ConfirmInfo
              what={info?.what ?? (where ? (spec ? trx(spec.label) : "") : summary ?? (spec ? trx(spec.label) : ""))}
              where={info?.where ?? (where ? <WhereSentences zoneIds={where.pick ? ticked : where.zoneIds} doc={where.doc} keepFollowers={where.keepFollowers} /> : scopeNames(scope) || (targetId && !/^(pricing-rev-|[a-z]+ (rules|draft)$)/.test(targetId) ? targetId : undefined))}
              change={info?.change}
              // cfgundo SF-R4-3: the audit words stay English for the server; the "!" writes them in the admin's language (ui/fromTo.ts).
              changeOf={info?.changeOf ?? (before && after && before !== after ? { kind: "audit", before, after } : undefined)}
              who={info?.who}
              undo={info?.undo}
              command={command}
            />
            {details?.length ? <ul className="confirm-details" data-testid="command-details">{details.map((line) => <li key={line}>{line}</li>)}</ul> : null}
            {steps ? <div data-testid="command-steps"><p className="fine-print">{steps.title}</p><ol className="confirm-details">{steps.lines.map((line) => <li key={line}>{line}</li>)}</ol></div> : null}
            {blockedReason ? <p className="state-line" role="alert" data-testid="command-blocked">{blockedReason}</p> : null}
            {askSure ? (
              <div className="state-line" role="alert" data-testid="large-change-warning">{trn("{0} {1} by more than 50% from the published value:{2}", <strong>{tr("Are you sure?")}</strong>, largeChanges!.length === 1 ? tr("This value changes") : tr("These values change"), <ul>
                  {largeChanges!.slice(0, 8).map((line) => <li key={line}>{line}</li>)}
                  {largeChanges!.length > 8 ? <li>{trn("and {0} more", largeChanges!.length - 8)}</li> : null}
                </ul>)}</div>
            ) : null}
            <label>
              {reasonLabel}
              <select aria-label={reasonLabel} value={reason} required={choose} onChange={(event) => setReason(event.target.value)}>
                {choose ? <option value="" disabled>{tr("Choose a reason")}</option> : null}
                {reasonChoices
                  ? reasonChoices.map((item) => <option key={item.value} value={item.value}>{trx(item.label)}</option>)
                  : reasons.map((item) => (
                    <option key={item} value={item}>{trx(item)}</option>
                  ))}
              </select>
            </label>
            {coded || optionalNote ? (
              <label>{trn("Note (optional){0}", <input aria-label={tr("Note (optional)")} value={note} maxLength={200} onChange={(event) => setNote(event.target.value)} placeholder={tr("Anything the next admin should know")} />)}</label>
            ) : null}
            {!coded && reason === OTHER_REASON ? (
              <label>{trn("Describe the reason{0}", <input aria-label={tr("Describe the reason")} value={otherText} maxLength={200} required onChange={(event) => setOtherText(event.target.value)} />)}</label>
            ) : null}
            {mustType ? (
              <label>{trn("Type {0} to confirm{1}", mustType, <input value={typed} onChange={(event) => setTyped(event.target.value)} />)}</label>
            ) : null}
            {askSure || askTick ? (
              <label className="check-row">{trn("{0} Yes, I'm sure", <input type="checkbox" checked={sure} onChange={(event) => setSure(event.target.checked)} />)}</label>
            ) : null}
            <button data-command="admin.confirm.submit" className="primary-btn" type="submit" disabled={!confirmed || Boolean(blockedReason)}>{tr("Confirm")}</button>
            <button data-command="admin.confirm.cancel" className="secondary-btn" type="button" onClick={() => setOpen(false)}>{tr("Cancel")}</button>
          </form>
        </div>
      ) : null}
    </>
  );
}
